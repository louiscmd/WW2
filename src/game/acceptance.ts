// Map acceptance checks, run in the browser on a freshly built battle (before the AI has moved anything):
// window.__game.check() for the current battle, window.__game.checkAll() for every infantry battle.
// They catch the placement mistakes that are easy to make when a map is edited: spawns or objectives in
// the water or inside a wall, a spawn with no walking route to an objective, parked vehicles inside a
// building, cover points inside solid objects, and they report the distances that decide how a map plays
// (from each main base to the first objective, along the route a soldier would walk).
import type { Battle } from './battle';
import type { ScenarioDef } from './scenarios';
import { opponent } from '../sim/ballistics';
import { walkFloor } from '../sim/terrain';

/** How far soldiers scatter round a spawn point (m, each way: Battle.spawnPoint). */
export const SPAWN_SCATTER = 6;

/**
 * Defenders' forward spawns ('position' spawns tied to an objective) that lie so close to their objective that men
 * scattered round them land in or at the edge of the zone: they would reinforce straight into it and keep it
 * contested. Such a spawn should sit back from the zone by more than the scatter (plus `margin`).
 */
export function crowdedDefenderSpawns(sc: ScenarioDef, margin = 2): { spawn: string; zone: string; d: number; min: number }[] {
  const out: { spawn: string; zone: string; d: number; min: number }[] = [];
  const defender = opponent(sc.attacker);
  for (const s of sc.spawns) {
    if (s.kind !== 'position' || s.faction !== defender || !s.zone) continue;
    const zn = sc.zones.find((z) => z.id === s.zone);
    if (!zn) continue;
    const d = Math.hypot(s.x - zn.x, s.z - zn.z), min = zn.radius + SPAWN_SCATTER + margin;
    if (d < min) out.push({ spawn: s.id, zone: zn.id, d, min });
  }
  return out;
}

/**
 * For each objective after the first: the attackers' nearest spawn once the objective before it has fallen (the
 * spawns tied to that objective, else their bases), and its straight-line distance. A long last leg (a forward
 * spawn on the wrong side of the objective it opens with) makes the battle run out of time.
 */
export function objectiveLegs(sc: ScenarioDef): { zone: string; spawn: string; d: number }[] {
  const out: { zone: string; spawn: string; d: number }[] = [];
  for (let i = 1; i < sc.zones.length; i++) {
    const zn = sc.zones[i];
    const taken = new Set(sc.zones.slice(0, i).map((z) => z.id));
    const open = sc.spawns.filter((s) => s.faction === sc.attacker && s.kind !== 'boat' && s.kind !== 'airfield'
      && (s.kind === 'base' || (s.zone !== undefined && taken.has(s.zone))));
    let best: { zone: string; spawn: string; d: number } | null = null;
    for (const s of open) {
      const d = Math.hypot(s.x - zn.x, s.z - zn.z);
      if (!best || d < best.d) best = { zone: zn.id, spawn: s.id, d };
    }
    if (best) out.push(best);
  }
  return out;
}

export interface CheckResult {
  battle: string;
  ok: boolean;
  issues: string[];
  stats: Record<string, number | string>;
}

function pathLength(from: { x: number; z: number }, path: { x: number; z: number }[]): number {
  let d = 0, a = from;
  for (const p of path) {
    d += Math.hypot(p.x - a.x, p.z - a.z);
    a = p;
  }
  return d;
}

export function checkBattle(b: Battle): CheckResult {
  const issues: string[] = [];
  const w = b.world, col = w.col, t = w.terrain, sc = b.scenario;
  const out: CheckResult = { battle: sc.id, ok: false, issues, stats: {} };
  /** A solid collider at body height (0.45-1.85 m above y) within r of (x, z)? */
  const solidAt = (x: number, z: number, r: number, y: number): boolean => {
    let hit = false;
    col.forEachNear(x - r - 1, x + r + 1, z - r - 1, z + r + 1, (c) => {
      if (hit || !c.solid || !c.opaque) return;
      if (c.cy + c.hy < y + 0.45 || c.cy - c.hy > y + 1.85) return;
      if (col.pointInBoxXZ(c, x, z, r)) hit = true;
    });
    return hit;
  };
  const wet = (x: number, z: number): boolean => w.heightAt(x, z) < t.waterLevel + 0.3;
  // spawns: a beach men wade ashore on (TerrainDef.wadeDepth) may have them in shallow water
  const tooDeep = (x: number, z: number): boolean => w.heightAt(x, z) < walkFloor(t, 0.3);

  for (const s of b.spawns) {
    const { x, z } = s.pos;
    // Soldiers scatter up to 6 m round a spawn and are kept out of buildings (Battle.spawnPoint); the spawn
    // itself must be in the open and most of the area round it free, or they bunch up in a corner.
    if (w.insideBuilding(x, z, 0.5)) issues.push(`spawn ${s.def.id} is inside a building`);
    let blocked = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (w.insideBuilding(x + i * 3, z + j * 3, 0.4)) blocked++;
    if (blocked > 12) issues.push(`spawn ${s.def.id}: ${blocked} of 25 scatter points round it are inside buildings`);
    if (tooDeep(x, z)) issues.push(`spawn ${s.def.id} is in the water`);
    if (solidAt(x, z, 0.4, w.heightAt(x, z))) issues.push(`spawn ${s.def.id} is inside a wall or object`);
    if (w.nav && !w.nav.isFree(x, z)) issues.push(`spawn ${s.def.id} is on a blocked navigation cell`);
  }
  for (const zn of sc.zones) {
    if (wet(zn.x, zn.z)) issues.push(`objective ${zn.id} centre is in the water`);
  }
  for (const c of crowdedDefenderSpawns(sc)) {
    issues.push(`defenders' spawn ${c.spawn} is ${c.d.toFixed(0)} m from the centre of ${c.zone} (under ${c.min.toFixed(0)} m: men scatter into the zone)`);
  }
  for (const l of objectiveLegs(sc)) out.stats[`${l.zone} from nearest open spawn ${l.spawn} (m)`] = Math.round(l.d);
  // Walking routes: every spawn to every objective (attackers must reach them, defenders must man them)
  let routes = 0;
  if (w.nav && sc.mode === 'infantry') {
    for (const s of b.spawns) {
      for (const zn of sc.zones) {
        const from = { x: s.pos.x, z: s.pos.z };
        const path = w.nav.findPath(from, { x: zn.x, z: zn.z });
        routes++;
        if (!path || !path.length) {
          issues.push(`no walking route from spawn ${s.def.id} to objective ${zn.id}`);
          continue;
        }
        const last = path[path.length - 1];
        const short = Math.hypot(last.x - zn.x, last.z - zn.z);
        if (short > zn.radius) issues.push(`route from ${s.def.id} to ${zn.id} ends ${short.toFixed(0)} m short of the objective`);
      }
    }
  }
  // From each main base to the first objective
  const first = sc.zones[0];
  if (first && w.nav) {
    for (const s of b.spawns) {
      if (s.def.kind !== 'base') continue;
      const from = { x: s.pos.x, z: s.pos.z };
      const path = w.nav.findPath(from, { x: first.x, z: first.z });
      const straight = Math.hypot(first.x - from.x, first.z - from.z);
      out.stats[`${s.def.id} to ${first.id} (m)`] = path ? Math.round(pathLength(from, path)) : `no route (${Math.round(straight)} straight)`;
    }
  }
  // Parked vehicles: not inside anything, not in the water
  for (const v of b.vehicles) {
    const s = v.spec;
    if (wet(v.pos.x, v.pos.z)) issues.push(`vehicle ${s.id} at ${v.pos.x.toFixed(0)}, ${v.pos.z.toFixed(0)} is in the water`);
    const c = col.overlapsFootprint(v.pos.x, v.pos.z, s.width / 2, s.length / 2, v.yaw, v.pos.y + 0.3, v.pos.y + s.height, true);
    if (c) issues.push(`vehicle ${s.id} at ${v.pos.x.toFixed(0)}, ${v.pos.z.toFixed(0)} overlaps a ${c.material} object`);
  }
  // Cover points inside solid objects
  let badCover = 0;
  for (const cp of w.cover) if (solidAt(cp.x, cp.z, 0.15, cp.y)) badCover++;
  if (w.cover.length && badCover / w.cover.length > 0.03) issues.push(`${badCover} of ${w.cover.length} cover points are inside solid objects`);
  if (sc.mode === 'infantry' && w.cover.length < 50) issues.push(`only ${w.cover.length} cover points`);

  // Machine-gun nests and anti-aircraft guns: on dry ground, not inside a building, the crew's place reachable,
  // and a field of fire (machine guns: most of the arc clear to 150 m at the height of a man; anti-aircraft
  // guns: the sky clear above 25 degrees all round)
  let fieldSum = 0;
  for (const g of b.emplaced) {
    const name = `${g.spec.id} at ${g.pos.x.toFixed(0)}, ${g.pos.z.toFixed(0)}`;
    if (wet(g.pos.x, g.pos.z)) issues.push(`gun ${name} is in the water`);
    if (w.insideBuilding(g.pos.x, g.pos.z, 0.3)) issues.push(`gun ${name} is inside a building`);
    const seat = g.approachPoint();
    if (w.nav && !w.nav.isFree(seat.x, seat.z) && !w.nav.nearestFree(seat.x, seat.z, 1.5)) issues.push(`gun ${name}: its crew cannot get to it`);
    const field = emplacedFieldOfFire(b, g);
    fieldSum += field;
    out.stats[`field ${g.spec.id} ${g.pos.x.toFixed(0)},${g.pos.z.toFixed(0)}`] = Math.round(field * 100) / 100;
    if (field < (g.spec.antiAircraft ? 0.75 : 0.45)) issues.push(`gun ${name}: field of fire only ${Math.round(field * 100)} % clear`);
  }
  if (b.emplaced.length) out.stats.guns = b.emplaced.length;
  // two guns on one spot: overlapping nests, crews and rifle pits (a nest placed blind to the guns already there)
  for (let i = 0; i < b.emplaced.length; i++) {
    for (let j = i + 1; j < b.emplaced.length; j++) {
      const p = b.emplaced[i].pos, q = b.emplaced[j].pos;
      if (Math.hypot(p.x - q.x, p.z - q.z) < 6) {
        issues.push(`guns ${b.emplaced[i].spec.id} at ${p.x.toFixed(0)}, ${p.z.toFixed(0)} and ${b.emplaced[j].spec.id} at ${q.x.toFixed(0)}, ${q.z.toFixed(0)} are under 6 m apart`);
      }
    }
  }

  Object.assign(out.stats, {
    spawns: b.spawns.length, objectives: sc.zones.length, routes, cover: w.cover.length, coverInside: badCover,
    vehicles: b.vehicles.length, buildings: w.footprints.length, doorways: w.doorways.length,
  });
  out.ok = issues.length === 0;
  return out;
}

/**
 * Share of an emplaced gun's field of fire that is clear: a fan of rays across its arc from the muzzle to
 * a man's chest height 150 m out (machine guns: the share of that distance clear, averaged), or rays at 25 degrees of elevation all round to 300 m
 * (anti-aircraft guns). The gun's own nest does not count.
 */
export function emplacedFieldOfFire(b: Battle, g: Battle['emplaced'][number]): number {
  const col = b.world.col;
  const from = g.muzzle();
  let clear = 0, n = 0;
  const dir = from.clone();
  if (g.spec.antiAircraft) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, e = 25 * Math.PI / 180;
      dir.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
      const hit = col.raycast(from.clone().addScaledVector(dir, 4), dir, 300);
      n++;
      if (!hit) clear++;
    }
    return clear / n;
  }
  const half = g.spec.traverseDeg * Math.PI / 180;
  for (let i = 0; i <= 10; i++) {
    const yaw = g.facing - half + (2 * half * i) / 10;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const tx = from.x + fx * 150, tz = from.z + fz * 150;
    const to = { x: tx, y: col.heightAt(tx, tz) + 1.0, z: tz };
    dir.set(to.x - from.x, to.y - from.y, to.z - from.z);
    const len = dir.length();
    dir.normalize();
    const start = from.clone().addScaledVector(dir, 2.6); // past the nest's breastwork
    const hit = col.raycast(start, dir, len - 2.6);
    n++;
    // clear to 150 m counts in full, a ray stopped short in proportion; ground rising beyond 80 m is the
    // dead ground any position has, not a fault of the siting
    const d = hit ? hit.distance + 2.6 : 150;
    clear += hit && hit.terrain && d > 80 ? 1 : Math.min(d, 150) / 150;
  }
  return clear / n;
}
