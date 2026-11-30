import { describe, expect, it } from 'vitest';
import { Scene, Vector3 } from 'three';
import { CollisionWorld } from '../src/world/collision';
import {
  breachSize, BreachSystem, confinedDamage, CUT_UNIFORMS, equivalentKg, roomBlastDamage, roomClosure, wallPieces,
} from '../src/world/breach';
import { blastDamage, findMunition } from '../src/sim/ballistics';
import type { TerrainDef } from '../src/sim/terrain';
import type { RubbleSystem } from '../src/entities/debris';
import type { Effects } from '../src/entities/effects';

const flat: TerrainDef = {
  id: 'flat', name: 'flat', minX: -60, maxX: 60, minZ: -60, maxZ: 60, cell: 2, waterLevel: -10, margin: 0, horizon: 100,
  sandyShore: false, height: () => 0, surface: () => 0 as never, forest: () => 0, farmland: () => 0, urban: () => 0,
  roads: [], typedRoads: [], rails: [], lakes: [],
};

/** A 6 x 5 m room with 0.5 m brick walls, a 3 m ceiling and a window (glass) in the south wall. */
function room(): { col: CollisionWorld; south: ReturnType<CollisionWorld['addBox']> } {
  const col = new CollisionWorld(flat);
  const south = col.addBox(0, 1.5, -2.75, 3.5, 1.5, 0.25, 0, 'brick');
  col.addBox(0, 1.5, 2.75, 3.5, 1.5, 0.25, 0, 'brick');
  col.addBox(-3.25, 1.5, 0, 0.25, 1.5, 2.5, 0, 'brick');
  col.addBox(3.25, 1.5, 0, 0.25, 1.5, 2.5, 0, 'brick');
  col.addBox(0, 3.1, 0, 3.5, 0.1, 3, 0, 'wood');
  return { col, south };
}

const rubble = { spawn: () => true } as unknown as RubbleSystem;
const effects = { buildingDust: () => undefined, burn: () => undefined } as unknown as Effects;

describe('breach size', () => {
  it('scales with the charge: a 37 mm HE shell holes a brick wall 0.6-1 m across', () => {
    const he37 = findMunition('37_kwk36_he'), he20 = findMunition('20_kwk30_he'), he47 = findMunition('47_vickers_he');
    const b37 = breachSize(he37.explosiveKg, 37, 'brick', 0.5);
    expect(b37.through).toBe(true);
    expect(b37.diameter).toBeGreaterThanOrEqual(0.6);
    expect(b37.diameter).toBeLessThanOrEqual(1.0);
    const b47 = breachSize(he47.explosiveKg, 47, 'brick', 0.5);
    expect(b47.diameter).toBeGreaterThan(b37.diameter);
    // a 2 cm shell only spalls brick
    const b20 = breachSize(he20.explosiveKg, 20, 'brick', 0.45);
    expect(b20.through).toBe(false);
    expect(b20.diameter).toBeLessThan(b37.diameter);
    // cube-root scaling: eight times the charge, twice the hole
    expect(breachSize(0.2, 50, 'brick', 0.1).diameter / breachSize(0.025, 37, 'brick', 0.1).diameter).toBeCloseTo(2, 1);
    // timber gives way more than brick, concrete less, a thick wall stops it
    expect(breachSize(0.025, 37, 'wood', 0.1).diameter).toBeGreaterThan(b37.diameter);
    expect(breachSize(0.025, 37, 'concrete', 0.5).through).toBe(false);
    expect(breachSize(0.025, 37, 'brick', 1.2).through).toBe(false);
    // an AP shot: a small hole about twice its calibre, never a breach
    const ap = breachSize(0, 37, 'brick', 0.5);
    expect(ap.through).toBe(false);
    expect(ap.diameter).toBeLessThan(0.12);
  });

  it('cuts an opening out of a wall box and keeps the rest', () => {
    const hL = 3, hY = 1.5, a = 0.3;
    const pieces = wallPieces(hL, hY, 0.5, 0.2, a);
    expect(pieces.length).toBe(4);
    const area = pieces.reduce((s, p) => s + 4 * p.hu * p.hy, 0);
    expect(area + 4 * a * a).toBeCloseTo(4 * hL * hY, 6);
    for (const p of pieces) {
      const overlapU = Math.min(p.u + p.hu, 0.5 + a) - Math.max(p.u - p.hu, 0.5 - a);
      const overlapY = Math.min(p.y + p.hy, 0.2 + a) - Math.max(p.y - p.hy, 0.2 - a);
      expect(overlapU <= 1e-9 || overlapY <= 1e-9).toBe(true);
    }
    // an opening at the end of a wall piece leaves only what is beside it
    expect(wallPieces(0.3, 1.5, 0.3, 0, 0.4).length).toBe(3);
  });
});

describe('room confinement', () => {
  it('tells a closed room from the open', () => {
    const { col } = room();
    expect(roomClosure(col, new Vector3(0, 1.2, 0))).toBeGreaterThan(0.9);
    expect(roomClosure(col, new Vector3(20, 1.2, 20))).toBe(0);
  });

  it('a 37 mm HE burst kills the men in a room that it only wounds in the open', () => {
    const kg = findMunition('37_kwk36_he').explosiveKg;
    for (const d of [1, 2, 3, 4]) {
      expect(roomBlastDamage(kg, d, 1)).toBeGreaterThan(100);
      expect(blastDamage(kg, d)).toBeLessThan(100);
    }
    // the far corner of a big room: wounded, not torn apart
    expect(roomBlastDamage(kg, 6, 1)).toBeLessThan(60);
    // a cafe with its front window gone still counts as a closed room
    expect(roomBlastDamage(kg, 3, 0.7)).toBe(roomBlastDamage(kg, 3, 1));
    // half-open (a shop with its front blown out): in between
    expect(roomBlastDamage(kg, 3, 0.5)).toBeLessThan(roomBlastDamage(kg, 3, 1));
    expect(roomBlastDamage(kg, 3, 0)).toBe(blastDamage(kg, 3));
    expect(confinedDamage(kg, 20)).toBe(0);
  });

  it('hands the confined damage over as an equivalent open-air charge', () => {
    const kg = 0.025;
    for (const d of [0.8, 2, 3.5]) {
      const target = roomBlastDamage(kg, d, 1);
      const eq = equivalentKg(kg, d, target);
      expect(eq).toBeGreaterThanOrEqual(kg);
      expect(blastDamage(eq, d)).toBeGreaterThanOrEqual(target * 0.999);
      expect(blastDamage(eq, d)).toBeLessThan(target * 1.02);
    }
    expect(equivalentKg(kg, 1, 1)).toBe(kg);
  });
});

describe('breach system', () => {
  it('an HE shell breaches the wall, opens it to sight and bursts inside', () => {
    const { col, south } = room();
    const sys = new BreachSystem(new Scene(), col, rubble, effects);
    const from = new Vector3(0, 1.3, -20), dir = new Vector3(0, 0, 1);
    const hit = col.raycast(from, dir, 40)!;
    expect(hit.collider).toBe(south);
    const burst = sys.shellOnWall(hit, findMunition('37_kwk36_he'), dir, false);
    expect(burst).not.toBeNull();
    expect(burst!.z).toBeGreaterThan(-2.5); // inside the room
    expect(south.removed).toBe(true);
    expect(sys.stats.breaches).toBe(1);
    expect(CUT_UNIFORMS.cutHoles.value).toBe(1);
    // the man outside now sees (and can shoot) into the room through the hole
    expect(col.lineOfSight(new Vector3(0, 1.3, -10), new Vector3(0, 1.3, 1))).toBe(true);
    // the wall beside the hole still stands
    expect(col.lineOfSight(new Vector3(2, 1.3, -10), new Vector3(2, 1.3, 1))).toBe(false);
    // a 2 cm shell only spalls it
    const hit2 = col.raycast(new Vector3(-2, 1.3, -20), dir, 40)!;
    expect(sys.shellOnWall(hit2, findMunition('20_kwk30_he'), dir, false)).toBeNull();
    expect(sys.stats.craters).toBe(1);
  });

  it('a window pane shatters once and stops blocking', () => {
    const col = new CollisionWorld(flat);
    const pane = col.addBox(0, 1.5, 0, 0.6, 0.7, 0.05, 0, 'glass', true, false);
    const sys = new BreachSystem(new Scene(), col, rubble, effects);
    expect(sys.breakWindow(pane, new Vector3(0, 1.5, 0), new Vector3(0, 0, 1))).toBe(true);
    expect(sys.breakWindow(pane, null, null)).toBe(false);
    expect(col.raycast(new Vector3(0, 1.5, -5), new Vector3(0, 0, 1), 10)).toBeNull();
    expect(CUT_UNIFORMS.cutGlass.value).toBe(1);
    // a blast breaks the windows it can see
    const pane2 = col.addBox(3, 1.5, 0, 0.6, 0.7, 0.05, 0, 'glass', true, false);
    expect(sys.blastWindows(new Vector3(3, 1.5, -3), 0.025)).toBe(1);
    expect(pane2.removed).toBe(true);
  });
});
