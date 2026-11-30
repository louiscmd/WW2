// Scripted battle events: timed or conditional happenings that make a mission feel alive (naval
// barrages, a dive-bomber raid, reinforcements, radio reports) plus ambient activity (distant guns,
// smoke from burning buildings). The same director drives story-mode missions.
import { Vector3 } from 'three';
import { audio } from '../core/audio';
import { Rng } from '../core/math';
import { isThreat } from '../ai/soldierAI';
import { Faction, opponent } from '../sim/ballistics';
import { BZURA, WESTERPLATTE } from '../sim/terrain';
import type { Battle } from './battle';
import { bombStick, Contact, headingDir, jitterStart, pickTarget, planBarrage, rand, RandomSource, XZ } from './fireplan';

export interface ScriptedEvent {
  id: string;
  /** Earliest mission time (s). */
  at?: number;
  /** Extra condition, checked once the time has come. */
  when?: (b: Battle) => boolean;
  run: (b: Battle) => void;
  /** Repeat interval in seconds (random 0.6x to 1.4x); omitted = once. */
  repeat?: number;
  /**
   * Start-time window in seconds (+/-) so no two games run alike. Omitted: repeating events get
   * about a third of their interval, one-offs keep their authored time.
   */
  jitter?: number;
}

interface Pending extends ScriptedEvent {
  next: number;
  fired: boolean;
}

const startOf = (rng: RandomSource, e: ScriptedEvent): number => {
  const at = e.at ?? 0;
  const w = e.jitter ?? (e.repeat ? Math.min(e.repeat * 0.35, Math.max(at, 5) * 0.6) : 0);
  return w > 0 ? jitterStart(rng, at, w) : at;
};

export class EventDirector {
  private readonly list: Pending[];
  private readonly rng: RandomSource;

  constructor(events: ScriptedEvent[], rng: RandomSource = new Rng((Math.random() * 0x7fffffff) | 0)) {
    this.rng = rng;
    this.list = events.map((e) => ({ ...e, next: startOf(rng, e), fired: false }));
  }

  add(e: ScriptedEvent, now: number): void {
    this.list.push({ ...e, next: Math.max(now, e.at === undefined ? now : startOf(this.rng, e)), fired: false });
  }

  update(b: Battle): void {
    if (b.mission.result) return;
    for (const e of this.list) {
      if (e.fired || b.time < e.next) continue;
      if (e.when && !e.when(b)) continue;
      e.run(b);
      if (e.repeat) e.next = b.time + e.repeat * (0.6 + this.rng.next() * 0.8);
      else e.fired = true;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------------------------
/** Per-game randomness for scripted fire (the battle's own Rng, seeded from the clock). */
const rngOf = (b: Battle): RandomSource => b.rng;

/** Weight of a unit as an artillery target; recent firing gives a position away. */
function contactsOf(b: Battle, f: Faction): Contact[] {
  const out: Contact[] = [];
  const zone = b.mission.activeCapture?.zone?.def;
  const push = (x: number, z: number, w: number) => {
    if (zone && Math.hypot(x - zone.x, z - zone.z) < zone.radius + 60) w *= 2; // the contested ground
    out.push({ x, z, weight: w });
  };
  for (const s of b.soldiers) {
    if (!s.alive || s.inVehicle || s.faction !== f) continue;
    const w = s.weapons[s.weaponIndex];
    push(s.center.x, s.center.z, w && w.sinceShot < 8 ? 2.5 : 1);
  }
  for (const t of b.tanks) if (t.alive && t.faction === f) push(t.center.x, t.center.z, 4);
  // Parked, empty lorries and bicycles are not the fighting (shells and bombs went to the motor pool).
  for (const v of b.vehicles) if (v.alive && v.faction === f && isThreat(v)) push(v.center.x, v.center.z, 2);
  for (const g of b.aaGuns) if (g.alive && g.faction === f) push(g.center.x, g.center.z, 2);
  return out;
}

/** Ground positions of a side's troops and vehicles (the ones its own fire must not hit). */
function positionsOf(b: Battle, f: Faction): XZ[] {
  const out: XZ[] = [];
  for (const s of b.soldiers) if (s.alive && !s.inVehicle && s.faction === f) out.push({ x: s.center.x, z: s.center.z });
  for (const t of b.tanks) if (t.alive && t.faction === f) out.push({ x: t.center.x, z: t.center.z });
  for (const v of b.vehicles) if (v.alive && v.faction === f && isThreat(v)) out.push({ x: v.center.x, z: v.center.z });
  for (const g of b.aaGuns) if (g.alive && g.faction === f) out.push({ x: g.center.x, z: g.center.z });
  return out;
}

/** When a script does not say who is firing: the side NOT holding the area is the one shelling it. */
function guessFiringSide(b: Battle, center: XZ, radius: number): Faction | null {
  let pl = 0, de = 0;
  const r = Math.max(radius * 2.5, 150);
  for (const p of positionsOf(b, Faction.Poland)) if (Math.hypot(p.x - center.x, p.z - center.z) < r) pl++;
  for (const p of positionsOf(b, Faction.Germany)) if (Math.hypot(p.x - center.x, p.z - center.z) < r) de++;
  if (pl === de) return null;
  return pl > de ? Faction.Germany : Faction.Poland;
}

/** Each side's guns sit on one bearing for the whole game (different every game). */
const batteryBearing = new WeakMap<Battle, Map<Faction, number>>();
function lineOfFire(b: Battle, firing: Faction | null, target: XZ, from: Vector3 | null): XZ {
  let dx: number, dz: number;
  if (from) {
    dx = target.x - from.x;
    dz = target.z - from.z;
  } else {
    let m = batteryBearing.get(b);
    if (!m) batteryBearing.set(b, (m = new Map()));
    const key = firing ?? Faction.None;
    let brg = m.get(key);
    if (brg === undefined) {
      // Guns behind the firing side's own lines when we can tell where those are.
      const own = firing !== null ? positionsOf(b, firing) : [];
      if (own.length) {
        let sx = 0, sz = 0;
        for (const p of own) { sx += p.x; sz += p.z; }
        brg = (Math.atan2(target.x - sx / own.length, -(target.z - sz / own.length)) * 180) / Math.PI;
      } else brg = rand(rngOf(b), 0, 360);
      m.set(key, brg);
    }
    const d = headingDir(brg + rand(rngOf(b), -12, 12));
    dx = d.x;
    dz = d.z;
  }
  const l = Math.hypot(dx, dz) || 1;
  return { x: dx / l, z: dz / l };
}

export interface FireOptions {
  /** The side firing; its troops are never targeted. Guessed from who holds the area when omitted. */
  firing?: Faction;
}

/**
 * Shells landing over a few seconds. The aim point is drawn from where the enemy actually is
 * (clusters, vehicles, men who have just fired), favouring the authored area, and falls back to
 * that area when nobody is there. Ranging rounds bracket the target before fire for effect; shells
 * scatter in an ellipse along the line of fire, keeping clear of friendly troops and the player.
 */
export function barrage(b: Battle, center: { x: number; z: number }, radius: number, shells: number, kg: number, from: Vector3 | null, seconds = 20, opts: FireOptions = {}): void {
  const rng = rngOf(b);
  const firing = opts.firing ?? guessFiringSide(b, center, radius);
  const friendlies = firing !== null ? positionsOf(b, firing) : [];
  const pp = b.playerPosition();
  const avoid = pp ? [{ x: pp.x, z: pp.z, r: 60 }] : [];
  const enemies = firing !== null ? contactsOf(b, opponent(firing)) : [];
  const safe = Math.max(35, radius * 0.6);
  let target = pickTarget(rng, enemies, friendlies, {
    safeRadius: safe, clusterRadius: 40, avoid,
    prefer: { x: center.x, z: center.z, r: Math.max(radius * 3, 250), bonus: 4 },
  });
  if (!target) {
    const a = rand(rng, 0, Math.PI * 2), r = Math.sqrt(rng.next()) * radius * 0.6;
    target = { x: center.x + Math.cos(a) * r, z: center.z + Math.sin(a) * r };
  }
  const dir = lineOfFire(b, firing, target, from);
  const keepOut = [...friendlies.map((p) => ({ x: p.x, z: p.z, r: Math.min(safe, 30) })), ...(pp ? [{ x: pp.x, z: pp.z, r: 45 }] : [])];
  const plan = planBarrage(rng, { target, dir, shells, seconds, radius: radius * rand(rng, 0.8, 1.2), keepOut });
  const flight = from ? rand(rng, 1.3, 2.0) : 0;
  for (const s of plan) {
    b.later(s.t, () => {
      if (b.mission.result) return;
      // The player may have walked in since the plan was made.
      const now = b.playerPosition();
      if (now && Math.hypot(now.x - s.x, now.z - s.z) < 40) return;
      if (from) {
        b.effects.muzzleFlash(from, new Vector3(s.x - from.x, 0, s.z - from.z).normalize(), 12);
        audio.shot('tankGun', from);
      }
      const p = new Vector3(s.x, b.world.col.heightAt(s.x, s.z) + 0.5, s.z);
      b.later(flight, () => b.explode(p, s.ranging ? kg * 0.8 : kg * rand(rng, 0.85, 1.15), null));
    });
  }
}

/**
 * A scripted air raid on the fighting near an authored point: the flight size, altitude and
 * approach bearing vary each time, the target is drawn from the enemy actually there, and the
 * aircraft lay their sticks along the run.
 */
export function raid(b: Battle, f: Faction, id: string, count: number, near: Vector3, alt: number, approachDeg = 0, spreadDeg = 60): void {
  const rng = rngOf(b);
  const target = pickTarget(rng, contactsOf(b, opponent(f)), positionsOf(b, f), {
    safeRadius: 90, clusterRadius: 50,
    prefer: { x: near.x, z: near.z, r: 220, bonus: 6 },
  }) ?? { x: near.x + rand(rng, -40, 40), z: near.z + rand(rng, -40, 40) };
  const n = Math.max(1, count + Math.round(rand(rng, -1.4, 1.4)));
  const height = alt * rand(rng, 0.85, 1.2);
  const heading = (approachDeg + rand(rng, -spreadDeg, spreadDeg) + 360) % 360;
  const d = headingDir(heading);
  const right = { x: -d.z, z: d.x };
  const t = b.world.terrain;
  const far = Math.hypot(t.maxX - t.minX, t.maxZ - t.minZ) / 2 + rand(rng, 2400, 3200);
  const start = new Vector3(target.x - d.x * far, height, target.z - d.z * far);
  const aims = bombStick(rng, target, heading, n, rand(rng, 25, 45));
  let leader: ReturnType<Battle['spawnAircraft']> | null = null;
  for (let i = 0; i < n; i++) {
    const side = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 45, back = Math.ceil(i / 2) * 55;
    const pos = start.clone().add(new Vector3(right.x * side - d.x * back, 0, right.z * side - d.z * back));
    const a = b.spawnAircraft(f, id, true, 'bomber', pos, heading, 85);
    a.tag = 'raid';
    const ai = b.planeAI.get(a);
    if (!ai) continue;
    const aim = aims[i];
    ai.bombTarget = new Vector3(aim.x, b.world.heightAt(aim.x, aim.z), aim.z);
    ai.cruiseAlt = height;
    if (leader) {
      ai.leader = leader;
      ai.formation.set(side, 0, back); // leader-local frame: +X right, +Z behind
    } else leader = a;
  }
}

/** Distant gunfire: a rumble and a flash beyond the battlefield. */
export function distantGuns(b: Battle, bearingDeg: number, distance: number): void {
  const rng = rngOf(b);
  const pp = b.playerPosition() ?? new Vector3();
  const a = ((bearingDeg + rand(rng, -25, 25)) * Math.PI) / 180;
  const dist = distance * rand(rng, 0.8, 1.25);
  const p = new Vector3(pp.x + Math.sin(a) * dist, 0, pp.z - Math.cos(a) * dist);
  p.y = b.world.heightAt(p.x, p.z) + 2;
  const salvo = 1 + Math.floor(rng.next() * 6);
  let t = 0;
  for (let i = 0; i < salvo; i++) {
    const q = p.clone().add(new Vector3(rand(rng, -60, 60), 0, rand(rng, -60, 60)));
    b.later(t, () => {
      audio.explosion(q, rand(rng, 22, 36));
      b.effects.flakBurst(q.clone().setY(q.y + rand(rng, 2, 7)));
    });
    t += rand(rng, 0.2, 1.2);
  }
}

/** A building smoulders: a smoke column for the rest of the mission (spot and size vary a little). */
export function smoke(b: Battle, x: number, z: number, scale = 1.5, seconds = 3600): void {
  const rng = rngOf(b);
  const px = x + rand(rng, -5, 5), pz = z + rand(rng, -5, 5);
  const p = new Vector3(px, b.world.heightAt(px, pz) + 4, pz);
  b.effects.burn(() => p, seconds, 'smoke', scale * rand(rng, 0.8, 1.2));
}

const side = (b: Battle, pl: string, de: string): string => (b.playerFaction === Faction.Poland ? pl : de);

// ---------------------------------------------------------------------------------------------
// Per-map scripts
// ---------------------------------------------------------------------------------------------
export function eventsFor(b: Battle): ScriptedEvent[] {
  const map = b.scenario.map;
  if (map === 'westerplatte') {
    const W = WESTERPLATTE;
    const ship = new Vector3(W.battleship.x, 12, W.battleship.z);
    return [
      {
        id: 'opening-salvo', at: 4, jitter: 3,
        run: (bb) => {
          bb.say('Radio', side(bb, '04:45. The battleship in the canal has opened fire on the depot!', '04:45. Schleswig-Holstein opens fire. Assault groups, stand by.'));
          barrage(bb, { x: W.gate.x - 40, z: W.wallZ - 30 }, 60, 7, 18, ship, 25, { firing: Faction.Germany });
        },
      },
      {
        id: 'assault-1', at: 70, jitter: 15,
        run: (bb) => bb.say(side(bb, 'Guardhouse No. 1', 'Assault group'), side(bb, 'Germans massing south of the wall, at the railway gate!', 'Forward to the railway gate. Cut the wire.')),
      },
      {
        id: 'gate-falls', when: (bb) => bb.zoneOwner('gate') === Faction.Germany,
        run: (bb) => bb.say('Radio', side(bb, 'They are through the railway gate! Fall back on Guardhouse No. 1.', 'Railway gate taken. Next objective: Guardhouse No. 1.')),
      },
      {
        // The heavy dive-bomber raid on the depot took place on 2 September; this mission compresses time.
        id: 'stuka-raid', at: 260, jitter: 70,
        run: (bb) => {
          bb.say('Radio', side(bb, 'Aircraft overhead! Dive bombers! Take cover!', 'Stukas inbound on the barracks. Keep your heads down.'));
          raid(bb, Faction.Germany, 'ju87b1', 3, new Vector3(W.barracks.x, 0, W.barracks.z), 380, 0, 75);
          // Something catches fire once the bombs are down.
          bb.later(rand(bb.rng, 30, 70), () => smoke(bb, W.barracks.x - 8, W.barracks.z, 2.2));
        },
      },
      {
        id: 'naval-fire', at: 420, repeat: 240, jitter: 90,
        run: (bb) => {
          const z = bb.mission.activeCapture?.zone?.def;
          if (!z) return;
          bb.say('Radio', side(bb, `Heavy shells on ${z.name}!`, `Naval gunfire on ${z.name}. Assault after the barrage.`));
          barrage(bb, z, z.radius + 30, 5, 18, ship, 18, { firing: Faction.Germany });
        },
      },
      { id: 'distant-guns', at: 30, repeat: 35, run: (bb) => distantGuns(bb, rand(bb.rng, 200, 260), rand(bb.rng, 2500, 4000)) },
      { id: 'nowy-port-smoke', at: 1, run: (bb) => smoke(bb, -800, 120, 2.5) },
    ];
  }
  if (map === 'bzura') {
    const B = BZURA;
    return [
      {
        id: 'counterattack', at: 4,
        run: (bb) => bb.say('Radio', side(bb, 'The counter-offensive across the Bzura has begun. Take the bridge, then the village.', 'Polish forces are attacking across the Bzura. Hold the bridge and the village.')),
      },
      { id: 'village-smoke', at: 1, run: (bb) => { smoke(bb, B.village.x + 25, B.village.z + 30, 2); smoke(bb, B.manor.x - 20, B.manor.z + 15, 1.6); } },
      {
        id: 'bridge-barrage', at: 170, repeat: 260, jitter: 80,
        run: (bb) => {
          bb.say('Radio', side(bb, 'German artillery is shelling our attack!', 'Our artillery is firing on the Polish attack.'));
          barrage(bb, { x: B.bridge.x, z: B.bridge.z - 60 }, 70, 6, 12, null, 22, { firing: Faction.Germany });
        },
      },
      {
        id: 'convoy-report', at: 40, jitter: 15,
        run: (bb) => bb.say(side(bb, 'Reconnaissance', 'Radio'), side(bb, 'Enemy lorries on the east road, heading for the village.', 'Reinforcements are coming up the east road.')),
      },
      { id: 'distant-guns', at: 20, repeat: 30, run: (bb) => distantGuns(bb, rand(bb.rng, 0, 360), rand(bb.rng, 3000, 5000)) },
    ];
  }
  // Air theatre
  return [
    { id: 'distant-guns', at: 60, repeat: 60, run: (bb) => distantGuns(bb, rand(bb.rng, 250, 310), 8000) },
    {
      id: 'town-burning', when: (bb) => bb.bombRuns > 0,
      run: (bb) => {
        if (bb.bombTargetPos) smoke(bb, bb.bombTargetPos.x, bb.bombTargetPos.z, 4);
      },
    },
  ];
}
