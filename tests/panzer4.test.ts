import { describe, expect, it } from 'vitest';
import { Scene, Vector3 } from 'three';
import { CollisionWorld } from '../src/world/collision';
import { breachSize, BreachSystem, CRATER_MAX, CUT_UNIFORMS, pierCollapse, roomBlastDamage, standoffBreach, wallPieces, type WallPiece } from '../src/world/breach';
import { blastDamage, findMunition, penetrationAt } from '../src/sim/ballistics';
import { findTank, TANKS } from '../src/sim/armor';
import { sightFor } from '../src/ui/gunsight';
import type { TerrainDef } from '../src/sim/terrain';
import type { RubbleSystem } from '../src/entities/debris';
import type { Effects } from '../src/entities/effects';

const flat: TerrainDef = {
  id: 'flat', name: 'flat', minX: -60, maxX: 60, minZ: -60, maxZ: 60, cell: 2, waterLevel: -10, margin: 0, horizon: 100,
  sandyShore: false, height: () => 0, surface: () => 0 as never, forest: () => 0, farmland: () => 0, urban: () => 0,
  roads: [], typedRoads: [], rails: [], lakes: [],
};
const rubble = { spawn: () => true } as unknown as RubbleSystem;
const effects = { buildingDust: () => undefined, burn: () => undefined } as unknown as Effects;

/**
 * A 6 x 5 m room, 0.5 m brick walls, 3 m ceiling. The south wall is a tenement front: two windows (glass)
 * with 1.2 m brick piers between and beside them, a sill below and a lintel above each window.
 */
function tenementRoom(): CollisionWorld {
  const col = new CollisionWorld(flat);
  // south front at z = -2.75: piers x in [-3.5,-2.6], [-1.4,-0.6]... built as separate boxes like the kit
  col.addBox(-3.05, 1.5, -2.75, 0.45, 1.5, 0.25, 0, 'brick'); // west end pier
  col.addBox(0, 1.5, -2.75, 0.6, 1.5, 0.25, 0, 'brick'); // middle pier (1.2 m)
  col.addBox(3.05, 1.5, -2.75, 0.45, 1.5, 0.25, 0, 'brick'); // east end pier
  for (const x of [-1.6, 1.6]) {
    col.addBox(x, 0.45, -2.75, 1.0, 0.45, 0.25, 0, 'brick'); // sill
    col.addBox(x, 2.7, -2.75, 1.0, 0.3, 0.25, 0, 'brick'); // lintel
    col.addBox(x, 1.65, -2.75, 1.0, 0.75, 0.04, 0, 'glass', true, false);
  }
  col.addBox(0, 1.5, 2.75, 3.5, 1.5, 0.25, 0, 'brick');
  col.addBox(-3.25, 1.5, 0, 0.25, 1.5, 2.5, 0, 'brick');
  col.addBox(3.25, 1.5, 0, 0.25, 1.5, 2.5, 0, 'brick');
  col.addBox(0, 3.1, 0, 3.5, 0.1, 3, 0, 'wood');
  return col;
}

describe('Panzer IV Ausf. C', () => {
  it('has the 1939 specification', () => {
    const t = findTank('pz4c');
    expect(t.side).toBe(TANKS.find((x) => x.id === 'pz3e')!.side);
    expect(t.massT).toBeCloseTo(18.5, 1);
    expect(t.powerKw).toBeCloseTo(221, 0); // 300 PS Maybach HL 120
    expect(t.maxRoadKmh).toBe(40);
    expect(t.crew.length).toBe(5);
    expect(t.armor.hullFront).toBe(30);
    expect(t.armor.turretFront).toBe(30);
    expect(t.armor.hullSide).toBe(15);
    expect(t.armor.turretSide).toBe(15);
    expect(t.gunName).toContain('7.5 cm KwK 37');
    expect(t.mg).toBe('mg34');
    expect(t.clipSize).toBe(1);
    expect(t.ammo.reduce((s, a) => s + a.count, 0)).toBe(80);
    expect(sightFor('pz4c', 'de').label).toBe('T.Z.F. 5b');
  });

  it('fires the Sprgr. 34 HE and the K.Gr.rot Pz. AP shell', () => {
    const t = findTank('pz4c');
    const he = findMunition('75_kwk37_he'), ap = findMunition('75_kwk37_ap');
    expect(t.ammo.map((a) => a.munition)).toEqual(['75_kwk37_he', '75_kwk37_ap']);
    expect(he.kind).toBe('shellHE');
    expect(he.explosiveKg).toBeCloseTo(0.66, 2);
    expect(he.massKg).toBeCloseTo(5.74, 2);
    expect(ap.massKg).toBeCloseTo(6.8, 1);
    expect(ap.muzzleVelocity).toBe(385);
    // about 41 mm at the muzzle: through a 7TP's front (17 mm), not a Panzer IV's own 30 mm at a steep angle
    expect(penetrationAt(ap, 380)).toBeGreaterThan(35);
    expect(penetrationAt(ap, 380)).toBeLessThan(45);
  });
});

describe('breach size scales continuously with the charge', () => {
  const brick = (kg: number): { diameter: number; through: boolean } => breachSize(kg, 75, 'brick', 0.5);
  it('0.03 / 0.07 / 0.66 / 2+ kg on a 2-brick wall', () => {
    const b37 = brick(0.03), b47 = brick(0.07), b75 = brick(0.66), b105 = brick(2.2), bomb = brick(25);
    expect(b37.through && b47.through && b75.through && b105.through && bomb.through).toBe(true);
    expect(b37.diameter).toBeGreaterThan(0.8);
    expect(b37.diameter).toBeLessThan(1.0);
    expect(b47.diameter).toBeGreaterThan(1.1);
    expect(b47.diameter).toBeLessThan(1.4);
    // the 7.5 cm HE: a 2-3 m hole
    expect(b75.diameter).toBeGreaterThanOrEqual(2.0);
    expect(b75.diameter).toBeLessThanOrEqual(3.0);
    expect(b105.diameter).toBeGreaterThan(3.5);
    expect(bomb.diameter).toBe(CRATER_MAX);
    // monotonic and continuous
    let prev = brick(0.012).diameter;
    for (let kg = 0.0132; kg < 30; kg *= 1.1) {
      const d = brick(kg).diameter;
      expect(d).toBeGreaterThanOrEqual(prev);
      expect(d - prev).toBeLessThan(0.35);
      prev = d;
    }
    // 2 cm: no breach
    expect(brick(0.006).through).toBe(false);
  });

  it('a burst beside the wall makes a smaller hole, none from a few metres', () => {
    expect(standoffBreach(0.66, 'brick', 0.5, 0).diameter).toBeCloseTo(brick(0.66).diameter, 6);
    expect(standoffBreach(6, 'brick', 0.5, 1).through).toBe(true);
    expect(standoffBreach(6, 'brick', 0.5, 1).diameter).toBeLessThan(standoffBreach(6, 'brick', 0.5, 0).diameter);
    expect(standoffBreach(6, 'brick', 0.5, 4).diameter).toBe(0);
    expect(standoffBreach(12, 'brick', 0.5, 2).through).toBe(true);
  });

  it('a thin pier beside a big hole comes down; beside a small hole it stands', () => {
    const fallen: WallPiece[] = [];
    // a 1.2 m pier, a 7.5 cm hole (r 1.3, opening half size 0.88) slightly off its middle
    const kept = wallPieces(0.6, 1.5, 0.2, 0, 1.3 * 0.68, pierCollapse(1.3), pierCollapse(1.3) * 0.6, fallen);
    expect(kept.every((p) => p.hu * 2 >= pierCollapse(1.3))).toBe(true);
    expect(fallen.length + kept.length).toBeGreaterThan(0);
    const small: WallPiece[] = [];
    wallPieces(0.6, 1.5, 0, 0, 0.44 * 0.68, pierCollapse(0.44), pierCollapse(0.44) * 0.6, small);
    expect(small.length).toBe(0);
  });
});

describe('7.5 cm HE in a house', () => {
  it('blows a 2-3 m breach in a tenement front, takes the pier out and bursts in the room', () => {
    const col = tenementRoom();
    const sys = new BreachSystem(new Scene(), col, rubble, effects);
    const holes0 = CUT_UNIFORMS.cutHoles.value;
    const dir = new Vector3(0, 0, 1);
    const hit = col.raycast(new Vector3(0, 1.3, -40), dir, 60)!;
    expect(hit.collider!.material).toBe('brick');
    const burst = sys.shellOnWall(hit, findMunition('75_kwk37_he'), dir, false);
    expect(burst).not.toBeNull();
    expect(burst!.z).toBeGreaterThan(-2.5);
    expect(CUT_UNIFORMS.cutHoles.value).toBe(holes0 + 1);
    const hole = sys.holes[sys.holes.length - 1];
    expect(hole.radius * 2).toBeGreaterThanOrEqual(2);
    // the whole pier between the windows is gone: a man walks through 1.5 m either side of its centre
    for (const x of [-0.5, 0, 0.5]) expect(col.lineOfSight(new Vector3(x, 1.3, -10), new Vector3(x, 1.3, 1))).toBe(true);
    // the windows either side were blown in
    expect(sys.stats.windows).toBeGreaterThanOrEqual(1);
    // the far end piers still stand
    expect(col.lineOfSight(new Vector3(-3.05, 1.3, -10), new Vector3(-3.05, 1.3, 1))).toBe(false);
    // the men in the room: killed by the confined burst anywhere within 4 m, badly hurt at the back
    const closure = sys.closure(burst!);
    expect(closure).toBeGreaterThan(0.5);
    for (const d of [1, 2, 3, 4]) expect(roomBlastDamage(0.66, d, closure)).toBeGreaterThan(100);
    expect(roomBlastDamage(0.66, 5.5, closure)).toBeGreaterThan(60);
    // the same shell in the open does far less at 4 m
    expect(blastDamage(0.66, 4)).toBeLessThan(roomBlastDamage(0.66, 4, closure));
  });

  it('a 3.7 cm HE shell on the same pier leaves it standing, a 2 cm shell only spalls it', () => {
    const col = tenementRoom();
    const sys = new BreachSystem(new Scene(), col, rubble, effects);
    const dir = new Vector3(0, 0, 1);
    const hit = col.raycast(new Vector3(0.3, 1.3, -40), dir, 60)!;
    expect(sys.shellOnWall(hit, findMunition('37_kwk36_he'), dir, false)).not.toBeNull();
    expect(sys.stats.piersDown).toBe(0);
    expect(col.lineOfSight(new Vector3(-0.5, 1.3, -10), new Vector3(-0.5, 1.3, 1))).toBe(false);
    const hit2 = col.raycast(new Vector3(-3.05, 1.3, -40), dir, 60)!;
    expect(sys.shellOnWall(hit2, findMunition('20_kwk30_he'), dir, false)).toBeNull();
  });

  it('an artillery shell landing by the house breaches the wall it reaches (capped per burst)', () => {
    const col = tenementRoom();
    const sys = new BreachSystem(new Scene(), col, rubble, effects);
    // a 10.5 cm shell (about 2 kg) bursting 0.8 m in front of the middle pier
    expect(sys.blastWalls(new Vector3(0, 0.5, -3.8), 2.2)).toBeGreaterThanOrEqual(1);
    expect(col.lineOfSight(new Vector3(0, 1.0, -10), new Vector3(0, 1.0, 1))).toBe(true);
    // a heavy bomb: never more than three walls per burst
    const col2 = tenementRoom();
    const sys2 = new BreachSystem(new Scene(), col2, rubble, effects);
    expect(sys2.blastWalls(new Vector3(0, 1.0, 0), 25)).toBeLessThanOrEqual(3);
    // far from any wall: nothing
    const col3 = tenementRoom();
    const sys3 = new BreachSystem(new Scene(), col3, rubble, effects);
    expect(sys3.blastWalls(new Vector3(0, 0.5, -20), 6)).toBe(0);
    // a small charge is never routed here
    expect(sys3.blastWalls(new Vector3(0, 1.0, -3.0), 0.1)).toBe(0);
  });
});
