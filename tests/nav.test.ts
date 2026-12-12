import { describe, expect, it } from 'vitest';
import { Scene } from 'three';
import { CollisionWorld } from '../src/world/collision';
import { Builder } from '../src/world/builder';
import { NavGrid, type NavPoint } from '../src/world/nav';
import type { TerrainDef } from '../src/sim/terrain';

const flat: TerrainDef = {
  id: 'flat', name: 'flat', minX: -60, maxX: 60, minZ: -60, maxZ: 60, cell: 2, waterLevel: -10, margin: 0, horizon: 100,
  sandyShore: false, height: () => 0, surface: () => 0 as never, forest: () => 0, farmland: () => 0, urban: () => 0,
  roads: [], typedRoads: [], rails: [], lakes: [],
};

const setup = (carve: boolean) => {
  const col = new CollisionWorld(flat);
  const b = new Builder(new Scene(), col, 1);
  b.blockhouse(0, 0, 0.3, 9, 8, 'n');
  return { col, nav: new NavGrid(col, 2, 0.45, 0.6, carve ? b.doorways : []), door: b.doorways[0] };
};

/** Every point along the route stays clear of solid, body-height colliders (0.25 m body radius). */
const clearRoute = (col: CollisionWorld, from: NavPoint, path: NavPoint[]): boolean => {
  let a = from;
  for (const b of path) {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    for (let s = 0; s <= Math.ceil(d / 0.1); s++) {
      const t = s / Math.max(1, Math.ceil(d / 0.1));
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      for (const c of col.colliders) {
        if (!c.solid || c.cy + c.hy < 0.45 || c.cy - c.hy > 1.85) continue;
        if (col.pointInBoxXZ(c, x, z, 0.25)) return false;
      }
    }
    a = b;
  }
  return true;
};

describe('navigation through doorways', () => {
  it('registers the doorway with an outward normal', () => {
    const { door } = setup(true);
    expect(door).toBeDefined();
    // door on the north side (-z), yaw 0.3
    expect(door.nz).toBeLessThan(-0.9);
    expect(Math.hypot(door.nx, door.nz)).toBeCloseTo(1, 5);
  });

  it('finds a route from inside to behind the building, through the door and clear of every wall', () => {
    const { col, nav } = setup(true);
    const from = { x: 0, z: 0 }, to = { x: 0, z: 25 };
    const path = nav.findPath(from, to)!;
    const last = path[path.length - 1];
    expect(Math.hypot(last.x - to.x, last.z - to.z)).toBeLessThan(0.5);
    expect(clearRoute(col, from, path)).toBe(true);
  });

  it('finds the way back in', () => {
    const { col, nav } = setup(true);
    const from = { x: 3, z: 25 }, to = { x: 0, z: 0.5 };
    const path = nav.findPath(from, to)!;
    const last = path[path.length - 1];
    expect(Math.hypot(last.x - to.x, last.z - to.z)).toBeLessThan(0.5);
    expect(clearRoute(col, from, path)).toBe(true);
  });

  it('thin walls are not skipped by the grid: without the doorway the inside is sealed', () => {
    const { nav } = setup(false);
    const to = { x: 0, z: 25 };
    const path = nav.findPath({ x: 0, z: 0 }, to)!;
    const last = path[path.length - 1];
    expect(Math.hypot(last.x - to.x, last.z - to.z)).toBeGreaterThan(5);
  });
});

describe('path goals in blocked cells', () => {
  it('ends at the nearest free spot, never on a goal inside a blocked cell (a minefield, a wall)', () => {
    const col = new CollisionWorld(flat);
    const nav = new NavGrid(col, 2, 0.45, 0.6, []);
    // a belt of mined cells around the goal, like the El Alamein minefields written into the grid
    for (let x = 16; x <= 24; x += 2) for (let z = -4; z <= 4; z += 2) nav.blocked[nav.idx(x, z)] = 1;
    const to = { x: 17, z: 0 };
    expect(nav.isFree(to.x, to.z)).toBe(false);
    const path = nav.findPath({ x: 0, z: 0 }, to)!;
    expect(path.length).toBeGreaterThan(0);
    const last = path[path.length - 1];
    expect(nav.isFree(last.x, last.z)).toBe(true);
    expect(Math.hypot(last.x - to.x, last.z - to.z)).toBeLessThan(4);
  });
});
