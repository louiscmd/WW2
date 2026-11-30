// Pure fire planning for scripted artillery and air raids: where the shells go and when. No Battle or
// scene dependency, so it is unit-tested with a seeded Rng. events.ts gathers the battlefield picture
// (who is where, who fired recently) and turns these plans into muzzle flashes and explosions.

export interface RandomSource {
  next(): number;
}

export interface XZ {
  x: number;
  z: number;
}

/** Something worth shelling: a soldier, a vehicle, a gun. Weight grows with value and recent firing. */
export interface Contact extends XZ {
  weight: number;
}

export interface TargetOptions {
  /** Never aim where a firing-side unit stands within this distance of the aim point. */
  safeRadius: number;
  /** Contacts within this distance count towards a cluster. */
  clusterRadius: number;
  /** The authored aim area: contacts inside `prefer.r` of it are favoured (the battery's sector). */
  prefer?: XZ & { r: number; bonus: number };
  /** Extra no-go points (the player), with their own radius. */
  avoid?: (XZ & { r: number })[];
}

const gauss = (rng: RandomSource): number => {
  const u1 = Math.max(rng.next(), 1e-12);
  const u2 = rng.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
};

export const rand = (rng: RandomSource, lo: number, hi: number): number => lo + (hi - lo) * rng.next();

const near = (p: XZ, list: readonly XZ[], r: number): boolean => {
  const r2 = r * r;
  for (const q of list) if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 < r2) return true;
  return false;
};

/**
 * Weighted random choice of an aim point among enemy contacts. Each contact scores by the weight of
 * its cluster (bigger groups draw fire), boosted inside the preferred sector; contacts with friendly
 * troops close by are never chosen. The aim point is the cluster centre, or the contact itself when
 * the centre would be too close to friendlies. Returns null when nothing qualifies.
 */
export function pickTarget(rng: RandomSource, contacts: readonly Contact[], friendlies: readonly XZ[], o: TargetOptions): XZ | null {
  const cands: { p: XZ; score: number }[] = [];
  const c2 = o.clusterRadius * o.clusterRadius;
  const blocked = (p: XZ) => near(p, friendlies, o.safeRadius) || (o.avoid ?? []).some((a) => (a.x - p.x) ** 2 + (a.z - p.z) ** 2 < a.r * a.r);
  for (const c of contacts) {
    if (c.weight <= 0 || blocked(c)) continue;
    let w = 0, sx = 0, sz = 0;
    for (const d of contacts) {
      if ((d.x - c.x) ** 2 + (d.z - c.z) ** 2 > c2) continue;
      w += d.weight;
      sx += d.x * d.weight;
      sz += d.z * d.weight;
    }
    let score = w;
    if (o.prefer && Math.hypot(c.x - o.prefer.x, c.z - o.prefer.z) < o.prefer.r) score *= o.prefer.bonus;
    const centre = { x: sx / w, z: sz / w };
    cands.push({ p: blocked(centre) ? { x: c.x, z: c.z } : centre, score });
  }
  if (!cands.length) return null;
  let total = 0;
  for (const c of cands) total += c.score;
  let r = rng.next() * total;
  for (const c of cands) {
    r -= c.score;
    if (r <= 0) return c.p;
  }
  return cands[cands.length - 1].p;
}

export interface Impact extends XZ {
  /** Seconds after the barrage starts. */
  t: number;
  /** A ranging (adjusting) round rather than fire for effect. */
  ranging: boolean;
}

export interface BarrageOptions {
  target: XZ;
  /** Unit vector of the line of fire (from the guns towards the target), on the ground plane. */
  dir: XZ;
  /** Nominal number of shells and duration; both are randomised. */
  shells: number;
  seconds: number;
  /** Size of the beaten zone: dispersion is about this radius, longer along the line of fire. */
  radius: number;
  /** Impacts are kept out of these circles (friendly troops, the player). */
  keepOut?: (XZ & { r: number })[];
}

/**
 * A barrage as a list of impacts. When there are enough shells, the first one to three are ranging
 * rounds that bracket the target (over, short, closer each time) followed by a pause for the
 * correction; the rest fall as fire for effect in an ellipse stretched along the line of fire, at
 * irregular intervals. Impacts that would land in a keep-out circle are re-rolled, then dropped.
 */
export function planBarrage(rng: RandomSource, o: BarrageOptions): Impact[] {
  const n = Math.max(2, Math.round(o.shells * rand(rng, 0.7, 1.4)));
  const total = o.seconds * rand(rng, 0.75, 1.3);
  const nRange = n >= 4 ? 1 + Math.floor(rng.next() * Math.min(3, n - 3)) : 0;
  const perp = { x: -o.dir.z, z: o.dir.x };
  const along = o.radius * 0.55, across = o.radius * 0.3;
  const keep = o.keepOut ?? [];
  const blocked = (p: XZ) => keep.some((k) => (k.x - p.x) ** 2 + (k.z - p.z) ** 2 < k.r * k.r);
  const out: Impact[] = [];
  // Initial aiming error of the battery: mostly in range, a little in line.
  const errAlong = (rng.next() < 0.5 ? -1 : 1) * rand(rng, 1.0, 2.2) * o.radius;
  const errAcross = gauss(rng) * o.radius * 0.35;
  let t = 0;
  for (let k = 0; k < nRange; k++) {
    const f = Math.pow(-0.5, k);
    for (let tries = 0; tries < 4; tries++) {
      const a = errAlong * f + gauss(rng) * along * 0.3, c = errAcross * Math.abs(f) + gauss(rng) * across * 0.3;
      const p = { x: o.target.x + o.dir.x * a + perp.x * c, z: o.target.z + o.dir.z * a + perp.z * c };
      if (blocked(p)) continue;
      out.push({ ...p, t, ranging: true });
      break;
    }
    t += rand(rng, 3, 7); // observer reports the fall of shot, the guns correct
  }
  const effect = n - nRange;
  const span = Math.max(1, total - t);
  // Irregular gaps: guns of a battery do not fire in lockstep.
  const gaps: number[] = [];
  for (let i = 0; i < effect; i++) gaps.push(-Math.log(Math.max(rng.next(), 1e-6)) + 0.25);
  const gsum = gaps.reduce((s, g) => s + g, 0);
  for (let i = 0; i < effect; i++) {
    for (let tries = 0; tries < 6; tries++) {
      const a = gauss(rng) * along, c = gauss(rng) * across;
      const p = { x: o.target.x + o.dir.x * a + perp.x * c, z: o.target.z + o.dir.z * a + perp.z * c };
      if (blocked(p)) continue;
      out.push({ ...p, t, ranging: false });
      break;
    }
    t += (gaps[i] / gsum) * span;
  }
  return out;
}

/** Unit ground vector for a compass heading (0 = -Z / north, 90 = +X), the aircraft convention. */
export const headingDir = (deg: number): XZ => ({ x: Math.sin((deg * Math.PI) / 180), z: -Math.cos((deg * Math.PI) / 180) });

/**
 * Aim points for a flight's bombs: a stick laid along the run, centred on the target, each aircraft
 * aiming a little further along with some lateral spread.
 */
export function bombStick(rng: RandomSource, target: XZ, headingDeg: number, count: number, spacing: number): XZ[] {
  const d = headingDir(headingDeg);
  const perp = { x: -d.z, z: d.x };
  const pts: XZ[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i - (count - 1) / 2) * spacing + gauss(rng) * spacing * 0.25;
    const c = gauss(rng) * 12;
    pts.push({ x: target.x + d.x * a + perp.x * c, z: target.z + d.z * a + perp.z * c });
  }
  return pts;
}

/** Event start time jittered within a window around the authored time (never before 1 s). */
export function jitterStart(rng: RandomSource, at: number, window: number): number {
  return Math.max(1, at + (rng.next() * 2 - 1) * window);
}

// ---------------------------------------------------------------------------------------------
// Air support: when the raids come
// ---------------------------------------------------------------------------------------------
/** One side's air support over a battle. */
export interface SortiePlan {
  side: number;
  /** Chance that the side gets any air support in this game at all. */
  chance: number;
  /** Raids in the game, inclusive range (scripted raids of the side count toward it). */
  min: number;
  max: number;
  /** No raid before this many seconds (the warning and the approach come on top). */
  firstAfter: number;
}

export interface Sortie {
  side: number;
  at: number;
}

/**
 * Random raid times for a game: each side with air support gets its raids at random times, never two
 * raids (of either side, scripted ones included) within `minGap` seconds of each other, none in the last
 * eighth of the time limit. Scripted raids of a side take places from its count. Deterministic for a seed.
 */
export function scheduleSorties(rng: RandomSource, plans: readonly SortiePlan[], timeLimitS: number, scripted: readonly Sortie[] = [], minGap = 150): Sortie[] {
  const taken: number[] = scripted.map((s) => s.at);
  const out: Sortie[] = [];
  const end = timeLimitS * 0.875;
  for (const p of plans) {
    if (rng.next() >= p.chance) continue;
    const n = p.min + Math.floor(rng.next() * (p.max - p.min + 1)) - scripted.filter((s) => s.side === p.side).length;
    for (let i = 0; i < n; i++) {
      for (let tries = 0; tries < 40; tries++) {
        const at = p.firstAfter + rng.next() * Math.max(0, end - p.firstAfter);
        if (taken.some((t) => Math.abs(t - at) < minGap)) continue;
        taken.push(at);
        out.push({ side: p.side, at });
        break;
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
