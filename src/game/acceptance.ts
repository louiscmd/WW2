// Map acceptance checks, run in the browser on a freshly built battle (before the AI has moved anything):
// window.__game.check() for the current battle, window.__game.checkAll() for every infantry battle.
// They catch the placement mistakes that are easy to make when a map is edited: spawns or objectives in
// the water or inside a wall, a spawn with no walking route to an objective, parked vehicles inside a
// building, cover points inside solid objects, and they report the distances that decide how a map plays
// (from each main base to the first objective, along the route a soldier would walk).
import type { Battle } from './battle';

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

  for (const s of b.spawns) {
    const { x, z } = s.pos;
    // Soldiers scatter up to 6 m round a spawn and are kept out of buildings (Battle.spawnPoint); the spawn
    // itself must be in the open and most of the area round it free, or they bunch up in a corner.
    if (w.insideBuilding(x, z, 0.5)) issues.push(`spawn ${s.def.id} is inside a building`);
    let blocked = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (w.insideBuilding(x + i * 3, z + j * 3, 0.4)) blocked++;
    if (blocked > 12) issues.push(`spawn ${s.def.id}: ${blocked} of 25 scatter points round it are inside buildings`);
    if (wet(x, z)) issues.push(`spawn ${s.def.id} is in the water`);
    if (solidAt(x, z, 0.4, w.heightAt(x, z))) issues.push(`spawn ${s.def.id} is inside a wall or object`);
    if (w.nav && !w.nav.isFree(x, z)) issues.push(`spawn ${s.def.id} is on a blocked navigation cell`);
  }
  for (const zn of sc.zones) {
    if (wet(zn.x, zn.z)) issues.push(`objective ${zn.id} centre is in the water`);
  }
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

  Object.assign(out.stats, {
    spawns: b.spawns.length, objectives: sc.zones.length, routes, cover: w.cover.length, coverInside: badCover,
    vehicles: b.vehicles.length, buildings: w.footprints.length, doorways: w.doorways.length,
  });
  out.ok = issues.length === 0;
  return out;
}
