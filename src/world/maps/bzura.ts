// The Bzura: river, bridge, village and manor (Bzura battles and the Retreat mission).
//
// The village is a Polish street village (ulicówka) as the Bzura villages were in 1939: narrow plots along
// the roads, a cottage on each plot (most of timber, some of brick), standing gable-end or long side to
// the street, the barn at the back of the yard, a fruit garden behind. A brick parish church stands south
// of the crossroads, as at Brochów on the Bzura, whose church was shelled in September 1939.
//
// Battle damage follows the fighting of 9-22 September 1939: the village was fought over for days and
// shelled by both sides (the Polish preparation before the assault across the river, German fire when it
// was lost), so the north end facing the river, the crossroads and the church tower (an observation post,
// the first thing the guns aim at) are badly hit; the south end and the German farmyard behind the village
// much less. The Polish farm north of the river took German counter-battery fire. The manor at the end of
// the west road was a German strongpoint on the flank of the village (the de_manor position) and was taken
// and retaken, as the Bzura manors were: it stands, but shelled (the damaged kit manor).
// Artillery craters dot the river meadows on both sides of the bridge. Loose debris comes in a later step.
//
// Buildings come from the Blender kit (Builder.building) where loaded, with procedural fallbacks.
// Coordinates: x = east, z = south (the Poles attack from negative z). Layout in src/sim/terrain.ts (BZURA).
import { CylinderGeometry, DodecahedronGeometry, LatheGeometry, Vector2, Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { BZURA, bzuraRiverZ, bzuraTerrain, roadEdgeDistance } from '../../sim/terrain';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { buildingAsset } from '../models';
import { World } from '../world';
import { MapLayout, crates, EmplacementDef, gunNest } from './common';

type Fallback = (b: Builder, x: number, z: number, yaw: number) => void;
interface Rect { x: number; z: number; hx: number; hz: number; yaw: number }
type P = { x: number; z: number };

/** Kit buildings placed on the Bzura map, intact and damaged (read by the map check in the browser). */
export const bzuraBuildingStats = { intact: 0, damaged: 0, fallback: 0 };

/** A stable pseudo-random number in [0, 1) for a world point (independent of the map's random sequence). */
function hash01(x: number, z: number): number {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * Chance (0..1) that the building at a world point is a battle-damaged one, after the fighting of September
 * 1939 (see the header). Heavy at the north end of the village and the crossroads, light toward the south
 * end, none in the German farmyard behind the village; some field barns and the Polish farm were hit too.
 */
export function bzuraDamageChance(x: number, z: number): number {
  const Z = BZURA;
  const V = Z.village;
  if (Math.hypot(x - Z.germanBase.x, z - Z.germanBase.z) < 75) return 0; // the German farmyard, out of the fight
  if (Math.hypot(x - Z.manor.x, z - Z.manor.z) < 30) return 1; // the manor: a German strongpoint, fought over
  if (Math.hypot(x - Z.polishBase.x, z - Z.polishBase.z) < 110) return 0.3; // German counter-battery fire
  const dv = Math.hypot(x - V.x, z - V.z);
  if (dv < 170) {
    if (dv < 45) return 0.75; // the crossroads: everybody's aiming point
    if (z < V.z - 50) return 0.7; // the north end, facing the river: the assault came in here
    if (z < V.z + 20) return 0.5;
    if (z < V.z + 75) return 0.3;
    return 0.15; // the south end
  }
  return 0.15; // farms and barns out in the fields
}

/** Do two rotated rectangles (half sizes, yaw as Builder.building uses it) overlap, with a margin? */
function rectsOverlap(a: Rect, b: Rect, margin: number): boolean {
  const axes = (r: Rect): [number, number][] => [[Math.cos(r.yaw), -Math.sin(r.yaw)], [Math.sin(r.yaw), Math.cos(r.yaw)]];
  const corners = (r: Rect): [number, number][] => {
    const c = Math.cos(r.yaw), s = Math.sin(r.yaw), hx = r.hx + margin / 2, hz = r.hz + margin / 2;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [r.x + u * hx * c + v * hz * s, r.z - u * hx * s + v * hz * c]);
  };
  const ca = corners(a), cb = corners(b);
  for (const [ax, az] of [...axes(a), ...axes(b)]) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of ca) { const p = x * ax + z * az; a0 = Math.min(a0, p); a1 = Math.max(a1, p); }
    for (const [x, z] of cb) { const p = x * ax + z * az; b0 = Math.min(b0, p); b1 = Math.max(b1, p); }
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}

/** Points over a rectangle grown by `grow`, every ~2 m (edges included). */
function rectPoints(r: Rect, grow: number): P[] {
  const out: P[] = [];
  const c = Math.cos(r.yaw), s = Math.sin(r.yaw), hx = r.hx + grow, hz = r.hz + grow;
  const nx = Math.max(2, Math.ceil((hx * 2) / 2)), nz = Math.max(2, Math.ceil((hz * 2) / 2));
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= nz; j++) {
      const lx = -hx + (2 * hx * i) / nx, lz = -hz + (2 * hz * j) / nz;
      out.push({ x: r.x + lx * c + lz * s, z: r.z - lx * s + lz * c });
    }
  }
  return out;
}

/**
 * Places the map's buildings: keeps a list of footprints so nothing overlaps, keeps the roads (with a
 * verge), the spawns, the objectives and the parked vehicles clear, and swaps in the battle-damaged kit
 * variant where bzuraDamageChance says the building was hit (same footprint and doors, so the routes do
 * not change).
 */
class Planner {
  readonly placed: Rect[] = [];
  constructor(private readonly b: Builder, private readonly keepClear: { x: number; z: number; r: number }[],
    private readonly corridors: P[][]) {}

  /** Distance from a point to the nearest driving corridor (a convoy route). */
  private corridorDist(x: number, z: number): number {
    let best = Infinity;
    for (const line of this.corridors) {
      for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i], c = line[i + 1], abx = c.x - a.x, abz = c.z - a.z;
        const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz || 1)));
        best = Math.min(best, Math.hypot(a.x + abx * t - x, a.z + abz * t - z));
      }
    }
    return best;
  }

  half(id: string, fx: number, fz: number): { x: number; z: number } {
    const a = buildingAsset(id);
    return a ? { x: a.half.x, z: a.half.z } : { x: fx, z: fz };
  }

  /** Is the rectangle free of other buildings (margin m), roads (verge m), clear zones and the river? */
  fits(r: Rect, margin: number, verge: number): boolean {
    if (this.placed.some((o) => rectsOverlap(o, r, margin))) return false;
    for (const p of rectPoints(r, verge)) {
      if (roadEdgeDistance(bzuraTerrain.typedRoads, p.x, p.z).d < 0) return false;
      if (Math.abs(p.z - bzuraRiverZ(p.x)) < 45) return false;
    }
    for (const p of rectPoints(r, 0)) {
      if (this.keepClear.some((k) => Math.hypot(p.x - k.x, p.z - k.z) < k.r)) return false;
      if (this.corridorDist(p.x, p.z) < 5) return false; // a lorry is 2.3 m wide; room to pass and to steer
    }
    return true;
  }

  /** Places a kit building (damaged where history puts it) or its fallback; records the footprint. */
  put(id: string, r: Rect, fallback: Fallback, damage: 'auto' | 'yes' | 'no' = 'auto'): void {
    const b = this.b;
    this.placed.push(r);
    const hit = damage === 'yes' || (damage === 'auto' && hash01(r.x, r.z) < bzuraDamageChance(r.x, r.z));
    const dmg = `${id}_damaged`;
    if (hit && buildingAsset(dmg) && b.building(dmg, r.x, r.z, r.yaw)) {
      bzuraBuildingStats.damaged++;
      return;
    }
    if (b.building(id, r.x, r.z, r.yaw)) bzuraBuildingStats.intact++;
    else {
      bzuraBuildingStats.fallback++;
      fallback(b, r.x, r.z, r.yaw);
    }
  }

  /** Tries to place; returns false (and places nothing) if the spot is not free. */
  tryPut(id: string, x: number, z: number, yaw: number, fb: Fallback, fbHalf: [number, number], margin = 3, verge = 2,
    damage: 'auto' | 'yes' | 'no' = 'auto'): boolean {
    const h = this.half(id, fbHalf[0], fbHalf[1]);
    const r: Rect = { x, z, hx: h.x, hz: h.z, yaw };
    if (!this.fits(r, margin, verge)) return false;
    this.put(id, r, fb, damage);
    return true;
  }

  /** Keeps a small spot (a tree) clear of buildings placed later. */
  reserve(x: number, z: number, r: number): void {
    this.placed.push({ x, z, hx: r, hz: r, yaw: 0 });
  }

  /** Is a point clear of all placed buildings (by m)? */
  free(x: number, z: number, m: number): boolean {
    return !this.placed.some((o) => rectsOverlap(o, { x, z, hx: 0.01, hz: 0.01, yaw: 0 }, m * 2));
  }
}

/**
 * Shell crater: a scorched bowl of churned earth with a broken rim of thrown-up clods. With a threat, the
 * rim on that side is thrown up higher and gives cover from inside the crater.
 */
function crater(b: Builder, x: number, z: number, r: number, threat: P | null): void {
  const g = b.ground(x, z);
  let nx = 0, nz = 0;
  if (threat) {
    const dx = threat.x - x, dz = threat.z - z, l = Math.hypot(dx, dz) || 1;
    nx = dx / l;
    nz = dz / l;
  }
  // The rim: a ring of thrown-up earth, highest just outside the bowl, running out flat into the ground
  // (its outer edge is below ground level). Irregular outline and height; higher toward the threat.
  const prof = [[0.55, 0.03], [0.72, 0.1], [0.86, 0.24], [0.98, 0.34], [1.1, 0.32], [1.25, 0.2], [1.42, 0.08], [1.62, -0.1]];
  const ph = [b.rng.range(0, 6.28), b.rng.range(0, 6.28), b.rng.range(0, 6.28)];
  const wob = (a: number): number => 0.09 * Math.sin(3 * a + ph[0]) + 0.06 * Math.sin(5 * a + ph[1]) + 0.04 * Math.sin(8 * a + ph[2]);
  // (outer edge first, so the faces point up and out)
  const ring = new LatheGeometry(prof.map(([pr, ph2]) => new Vector2(pr * r, ph2 * Math.min(1.4, r / 2.2 + 0.3))).reverse(), 36);
  const pos = ring.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
    const a = Math.atan2(vx, vz), rad = Math.hypot(vx, vz) || 1;
    const k = 1 + wob(a);
    const toward = threat ? Math.max(0, (vx * nx + vz * nz) / rad) : 0;
    pos.setXYZ(i, vx * k, vy > 0 ? vy * (1 + 2 * wob(a + 1.3)) * (1 + 1.3 * toward) : vy, vz * k);
  }
  ring.computeVertexNormals();
  b.add(ring, mat(0x54422f, { roughness: 1 }), x, g, z);
  // the bowl floor: scorched, churned earth
  b.add(new CylinderGeometry(r * 0.62, r * 0.62, 0.1, 20), mat(0x2e251c, { roughness: 1 }), x, g - 0.02, z);
  // a few clods thrown out over the rim
  const n = Math.round(6 + r * 2);
  for (let i = 0; i < n; i++) {
    const a = b.rng.range(0, 6.28), rr = r * b.rng.range(1.05, 1.8);
    const px = x + Math.sin(a) * rr, pz = z + Math.cos(a) * rr;
    const sz = b.rng.range(0.1, 0.26);
    const clod = new DodecahedronGeometry(sz, 0);
    clod.scale(b.rng.range(1, 1.5), b.rng.range(0.5, 0.75), b.rng.range(0.9, 1.3));
    b.add(clod, mat([0x54422f, 0x463727, 0x5e4b35][i % 3], { roughness: 1, flatShading: true }), px, b.ground(px, pz) + sz * 0.2, pz, b.rng.range(0, 6.28));
  }
  if (threat) {
    // the higher rim toward the enemy gives a man lying in the bowl cover
    const cx = x + nx * r * 1.05, cz = z + nz * r * 1.05;
    const yaw = Math.atan2(-nx, -nz); // local x along the rim (across the line of fire)
    b.col.addBox(cx, b.ground(cx, cz) + 0.3, cz, r * 0.8, 0.35, 0.5, yaw, 'earth');
    for (const k of [-0.5, 0.5]) {
      const px = x + nx * r * 0.2 - nz * k * r, pz = z + nz * r * 0.2 + nx * k * r;
      b.cover.push({ x: px, y: b.ground(px, pz), z: pz, nx, nz, claimedBy: -1 });
    }
  }
}

/** Unit direction and length of a road segment. */
function seg(a: P, c: P): { ux: number; uz: number; len: number } {
  const len = Math.hypot(c.x - a.x, c.z - a.z);
  return { ux: (c.x - a.x) / len, uz: (c.z - a.z) / len, len };
}

// ============================================================================================
export function buildBzura(w: World): MapLayout {
  const Z = BZURA;
  const b = new Builder(w.scene, w.col, 1709);
  const V = Z.village;
  const north = { x: 0, z: -1000 };
  bzuraBuildingStats.intact = bzuraBuildingStats.damaged = bzuraBuildingStats.fallback = 0;

  // Spawns of every scenario on this map, the objectives and the motor pools are kept clear of buildings.
  const keepClear = [
    { x: Z.polishBase.x, z: Z.polishBase.z, r: 26 }, { x: -150, z: -150, r: 16 }, { x: 20, z: 60, r: 16 },
    { x: Z.germanBase.x, z: Z.germanBase.z, r: 30 }, { x: Z.manor.x + 30, z: Z.manor.z - 20, r: 12 },
    { x: Z.bridge.x, z: Z.bridge.z + 40, r: 12 }, { x: V.x, z: V.z, r: 16 },
    { x: Z.polishBase.x + 34, z: Z.polishBase.z - 10, r: 10 }, { x: Z.polishBase.x - 27, z: Z.polishBase.z + 3, r: 10 },
    { x: Z.germanBase.x + 30, z: Z.germanBase.z + 14, r: 10 }, { x: Z.germanBase.x - 25, z: Z.germanBase.z + 7, r: 14 },
  ];
  // Convoy routes that cut corners off the roads (src/game/battle.ts and the Retreat mission in
  // src/game/campaign.ts): the lorries drive straight between these points, so no building may stand on them.
  const corridors: P[][] = [
    [{ x: 40, z: 250 }, { x: 20, z: 120 }, { x: 0, z: 40 }, { x: 0, z: -60 }],
    [{ x: 40, z: 250 }, { x: 50.2, z: 315.2 }], // where the Retreat convoy's last lorries start, behind the first
    [{ x: 600, z: 380 }, { x: 300, z: 325 }, { x: 170, z: 290 }],
  ];
  const pl = new Planner(b, keepClear, corridors);
  const hr = (h: { x: number; z: number }): { hx: number; hz: number } => ({ hx: h.x, hz: h.z });
  /** A tree that later buildings keep clear of. */
  const tree = (x: number, z: number, h: number): void => {
    b.tree(x, z, h, 'leaf');
    pl.reserve(x, z, 0.6);
  };

  const fbCottage = (thatch: boolean): Fallback => (bb, x, z, yaw) =>
    bb.house(x, z, yaw, 10.5, 7.2, 3.1, thatch ? 0xc4b99c : PALETTE.plaster, thatch ? PALETTE.roofThatch : PALETTE.roofTile, thatch ? 'wood' : 'brick');
  const fbBarn: Fallback = (bb, x, z, yaw) => bb.house(x, z, yaw, 14, 8, 4, PALETTE.wood, PALETTE.roofThatch, 'wood');
  const fbShop: Fallback = (bb, x, z, yaw) => bb.house(x, z, yaw, 10, 9, 6, 0xcdb37a, PALETTE.roofTile, 'brick');
  const fbChurch: Fallback = (bb, x, z, yaw) => bb.church(x, z, yaw);
  /** A building at a set place in the layout: placed even if the planner's check fails (and reported). */
  const fixed = (id: string, x: number, z: number, yaw: number, fb: Fallback, fbHalf: [number, number], damage: 'auto' | 'yes' | 'no' = 'auto'): void => {
    if (pl.tryPut(id, x, z, yaw, fb, fbHalf, 2, 1, damage)) return;
    console.warn(`bzura: ${id} at ${x.toFixed(0)}, ${z.toFixed(0)} overlaps a road, a building or a spawn`);
    pl.put(id, { x, z, ...hr(pl.half(id, fbHalf[0], fbHalf[1])), yaw }, fb, damage);
  };

  // ---- The parish church south-west of the crossroads, its tower facing the road to the manor ----
  // Its tower was the observation post that both sides' guns went for: the damaged variant (tower top gone).
  {
    const roadZ = V.z + ((Z.manor.z - V.z) * (V.x - 2)) / (V.x - Z.manor.x); // the manor road at x = 2
    const h = pl.half('pl_church', 6, 12);
    pl.put('pl_church', { x: 2, z: roadZ + 1.75 + 9 + h.z, hx: h.x, hz: h.z, yaw: Math.PI }, fbChurch, 'yes');
    const c = pl.placed[pl.placed.length - 1];
    // churchyard lindens round the church (old trees, planted when it was built)
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] as const) {
      const tx = c.x + lx * (c.hx + 4), tz = c.z + lz * (c.hz - 2);
      tree(tx, tz, b.rng.range(15, 20));
    }
  }

  // ---- The manor (dwór) at the end of the west road, with a farmhands' house and a barn ----
  const M = Z.manor;
  pl.put('pl_manor', { x: M.x, z: M.z, ...hr(pl.half('pl_manor', 13, 7)), yaw: 0.1 }, (bb, x, z, yaw) => bb.house(x, z, yaw, 26, 14, 7, 0xd9d0bb, 0x4b4a46, 'brick'), 'yes');
  fixed('pl_barn', M.x - 46, M.z + 34, 0.1 + Math.PI / 2, fbBarn, [7, 4]);
  fixed('pl_cottage_brick', M.x + 34, M.z + 40, 0.1, fbCottage(false), [5.25, 3.6]);
  // Park round the manor: an avenue of limes up to the house
  for (let i = -5; i <= 5; i++) {
    for (const side of [-1, 1]) {
      const tx = M.x + side * 9, tz = M.z - 30 + i * 7 - 40;
      if (pl.free(tx, tz, 2)) tree(tx, tz, b.rng.range(14, 19));
    }
  }

  // ---- Polish staging area (a farm, folwark, north of the river) ----
  const S = Z.polishBase;
  fixed('pl_cottage_brick', S.x + 6, S.z - 42, 0, fbCottage(false), [5.25, 3.6]);
  fixed('pl_barn', S.x - 38, S.z - 46, 0.05, fbBarn, [7, 4], 'yes'); // hit by German counter-battery fire
  fixed('pl_barn', S.x + 44, S.z - 50, -0.05, fbBarn, [7, 4], 'no');

  // ---- German headquarters in a farmyard behind the village (out of the fight: intact) ----
  const H = Z.germanBase;
  fixed('pl_cottage_wood', H.x - 36, H.z + 40, Math.PI, fbCottage(true), [5.25, 3.6], 'no');
  fixed('pl_barn', H.x + 36, H.z + 44, Math.PI, fbBarn, [7, 4], 'no');

  // ---- The village: plots along the streets out from the crossroads ----
  // Each street runs out from the crossroads; on each side a plot every 17-24 m: the cottage near the
  // street (timber ones mostly gable-end on, brick ones long side on), the barn across the back of the
  // yard, fruit trees behind. A village shop on the crossroads. Plots are skipped where they do not fit.
  const streets: { from: P; to: P; max: number }[] = [
    { from: V, to: { x: 0, z: 60 }, max: 120 }, // north, toward the bridge
    { from: V, to: { x: 80, z: 1150 }, max: 108 }, // south, toward the German farmyard
    { from: V, to: { x: -20, z: 180 }, max: 100 }, // the cobbled lane north-west
    { from: V, to: { x: 90, z: 340 }, max: 92 }, // the cobbled lane south-east
    { from: V, to: Z.manor, max: 150 }, // west, toward the manor
    { from: V, to: { x: 600, z: 380 }, max: 160 }, // east road
  ];
  let shops = 0;
  for (const st of streets) {
    const d = seg(st.from, st.to);
    for (const side of [-1, 1] as const) {
      // normal pointing away from the street, on this side
      const nx = -d.uz * side, nz = d.ux * side;
      let t = 16 + b.rng.range(0, 6);
      while (t < st.max) {
        const px = st.from.x + d.ux * t, pz = st.from.z + d.uz * t;
        const plotW = b.rng.range(17, 24);
        const nearCross = t < 40;
        const r = b.rng.next();
        const shop = nearCross && shops < 2 && r < 0.5;
        const id = shop ? 'pl_townhouse' : r < 0.6 ? 'pl_cottage_wood' : 'pl_cottage_brick';
        const h = pl.half(id, 5.25, 3.6);
        // gable-end to the street: local x along the normal; long side on: local +z (the front) toward the street
        const gable = id === 'pl_cottage_wood' && b.rng.next() < 0.7;
        const jitter = b.rng.range(-0.05, 0.05);
        const verge = 2.6 + (shop ? 0.4 : b.rng.range(1, 4));
        const depth = gable ? h.x : h.z;
        const off = 2.6 + verge + depth;
        const yaw = (gable ? Math.atan2(-nz, nx) : Math.atan2(-nx, -nz)) + jitter;
        const hx = px + nx * off, hz = pz + nz * off;
        const fb = shop ? fbShop : fbCottage(id === 'pl_cottage_wood');
        if (pl.tryPut(id, hx, hz, yaw, fb, [5.25, 3.6], 4, 1.5)) {
          if (shop) shops++;
          // the barn across the back of the yard, long side parallel to the street
          const yard = b.rng.range(9, 14);
          if (b.rng.next() < 0.6) {
            const bh = pl.half('pl_barn', 7, 4);
            const boff = off + depth + yard + bh.z;
            const byaw = Math.atan2(-d.uz, d.ux) + (b.rng.next() < 0.5 ? Math.PI : 0) + b.rng.range(-0.04, 0.04);
            pl.tryPut('pl_barn', px + nx * boff + d.ux * b.rng.range(-3, 3), pz + nz * boff + d.uz * b.rng.range(-3, 3), byaw, fbBarn, [7, 4], 3, 2);
          }
          // fruit trees in the garden behind and beside the house
          for (let k = 0; k < 3; k++) {
            const fo = off + depth + b.rng.range(4, 26), fs = b.rng.range(-plotW / 2 + 2, plotW / 2 - 2);
            const fx = px + nx * fo + d.ux * fs, fz = pz + nz * fo + d.uz * fs;
            if (pl.free(fx, fz, 3) && roadEdgeDistance(bzuraTerrain.typedRoads, fx, fz).d > 3) tree(fx, fz, b.rng.range(4.5, 7));
          }
          // a picket fence along the street front of the plot, with a gate; none where the house was hit
          if (hash01(hx, hz) >= bzuraDamageChance(hx, hz)) {
            const fo = 2.6 + 1.2, a0 = t - plotW / 2 + 1, a1 = t + plotW / 2 - 1, gate = t + plotW * 0.25;
            for (const [s0, s1] of [[a0, gate - 1.6], [gate + 1.6, a1]] as const) {
              const ax = st.from.x + d.ux * s0 + nx * fo, az = st.from.z + d.uz * s0 + nz * fo;
              const bx = st.from.x + d.ux * s1 + nx * fo, bz = st.from.z + d.uz * s1 + nz * fo;
              const mid = { x: (ax + bx) / 2, z: (az + bz) / 2 };
              const clear = (q: P): boolean => pl.free(q.x, q.z, 0.8) && roadEdgeDistance(bzuraTerrain.typedRoads, q.x, q.z).d > 0.6;
              if (s1 - s0 > 2 && clear(mid) && clear({ x: ax, z: az }) && clear({ x: bx, z: bz })) b.fence(ax, az, bx, bz);
            }
          }
        }
        t += plotW;
      }
    }
  }

  // ---- Barns out in the fields round the village ----
  for (let i = 0, n = 0; i < 40 && n < 8; i++) {
    const x = V.x + b.rng.range(-240, 240), z = V.z + b.rng.range(-70, 230), yaw = b.rng.range(0, 3);
    if (Math.abs(x - V.x) < 60 && Math.abs(z - V.z) < 130) continue; // not in the village street
    if (w.terrain.forest(x, z) > 0.1) continue;
    if (pl.tryPut('pl_barn', x, z, yaw, fbBarn, [7, 4], 8, 3)) n++;
  }

  // ---- Haystacks in the fields (stacked round a pole, the hay cap pulled down over the top) ----
  for (let i = 0; i < 40; i++) {
    const x = b.rng.range(-1000, 1000), z = b.rng.range(-1000, 1000);
    if (Math.abs(z - bzuraRiverZ(x)) < 60 || w.terrain.forest(x, z) > 0.2) continue;
    if (roadEdgeDistance(bzuraTerrain.typedRoads, x, z).d < 3 || !pl.free(x, z, 4)) continue;
    if (keepClear.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + 4)) continue;
    const g = b.ground(x, z);
    b.add(new CylinderGeometry(1.6, 2.2, 3.2, 10), mat(0xb59d5c), x, g + 1.5, z);
    b.add(new CylinderGeometry(0.1, 1.7, 1.4, 10), mat(0xa58f52), x, g + 3.8, z);
    w.col.addBox(x, g + 1.6, z, 1.8, 1.6, 1.8, 0, 'earth');
  }

  // Bridge over the Bzura
  const br = Z.bridge;
  // Earth approach ramps (abutments) up to the deck at both ends, so men and vehicles walk and drive straight on:
  // the north bank lies 0.9 m below the deck, more than a step. Full height at the deck end, sloping down to the
  // bank over 14 m (north) and 8 m (south), with sides that fall away over 4 m.
  const DECK_TOP = 2.1, HALF = 26;
  const c = w.col, t = c.terrain;
  for (const [dir, len] of [[-1, 14], [1, 8]] as const) {
    const bank = c.heightAt(br.x, br.z + dir * (HALF + len)); // read before the ramp raises it
    for (let j = 0; j < c.rows; j++) {
      const z = t.minZ + j * c.cell;
      const k = (z - br.z) * dir - HALF; // distance out from the deck end
      if (k < -2 || k > len + 4) continue;
      // crest level with the deck (and 2 m under its end), then an even slope down to the bank
      const top = DECK_TOP - (DECK_TOP - bank) * Math.min(1, Math.max(0, k) / len);
      for (let i = 0; i < c.cols; i++) {
        const dx = Math.abs(t.minX + i * c.cell - br.x);
        if (dx > 8) continue;
        const idx = j * c.cols + i;
        const old = c.heights[idx];
        // 3.5 m wide road crest, sides falling away over 4.5 m; beyond the slope's foot blend back over 4 m
        let h = dx <= 3.5 ? top : top - (top - old) * Math.min(1, (dx - 3.5) / 4.5);
        if (k > len) h = h - (h - old) * ((k - len) / 4);
        if (h > old) c.heights[idx] = h;
      }
    }
  }
  b.box(br.x, 1.6, br.z, 6, 0.5, 52, 0, PALETTE.woodDark, 'wood');
  // timber kerbs where the deck meets the ramps
  for (const dir of [-1, 1]) b.box(br.x, DECK_TOP - 0.05, br.z + dir * (HALF - 0.15), 6, 0.06, 0.3, 0, PALETTE.wood, null);
  for (const side of [-3.1, 3.1]) b.box(br.x + side, 2.1, br.z, 0.2, 1, 52, 0, PALETTE.wood, 'wood', { opaque: false });
  for (let zz = -20; zz <= 20; zz += 10) for (const side of [-2.5, 2.5]) b.box(br.x + side, -3, br.z + zz, 0.5, 4.6, 0.5, 0, PALETTE.woodDark, 'wood');
  // Defensive positions: German side faces north
  // (the west berm stops short of the road from the bridge, so lorries and tanks can still drive into the village)
  b.berm(V.x - 60, V.z - 120, V.x - 32, V.z - 119, north);
  b.berm(V.x + 25, V.z - 118, V.x + 80, V.z - 122, north);
  b.sandbags(V.x - 8, V.z - 95, V.x + 8, V.z - 95, north);
  b.sandbags(br.x + 4, br.z + 42, br.x + 14, br.z + 45, north);
  // German machine guns of the bridge and village defence: one at the bridgehead laid across the river on the
  // meadow (the approach the Polish attack must cross), one in the gap between the ramparts before the village,
  // one at the manor firing obliquely across the whole meadow from the flank.
  const guns: EmplacementDef[] = [];
  guns.push(gunNest(b, 'mg34_lafette', br.x - 9, br.z + 44, { x: -30, z: -150 }, 'Bridgehead: across the river onto the north meadow'));
  guns.push(gunNest(b, 'mg34_lafette', V.x - 16, V.z - 146, { x: 0, z: -100 }, 'Forward of the village rampart: the bridge exit and the road'));
  guns.push(gunNest(b, 'mg34_lafette', Z.manor.x + 28, Z.manor.z - 38, { x: -150, z: -20 }, 'Manor: flanking fire across the meadow and the river'));

  // ---- Polish staging area: fences, orchard, stores and the field kitchen ----
  b.fence(S.x - 60, S.z - 70, S.x + 70, S.z - 70);
  b.fence(S.x - 60, S.z - 70, S.x - 60, S.z + 20);
  for (let i = 0; i < 16; i++) b.tree(S.x + 70 + b.rng.range(0, 40), S.z - 60 + b.rng.range(0, 70), b.rng.range(4.5, 6.5), 'leaf'); // orchard
  crates(b, S.x - 15, S.z + 12, 6);
  {
    const g = b.ground(S.x + 12, S.z + 14); // field kitchen
    b.cylinder(S.x + 12, g + 0.6, S.z + 14, 0.6, 0.6, 1.1, 0x4a4c36, 'steel', 12);
    b.box(S.x + 12, g, S.z + 14, 1.6, 0.6, 1.0, 0, 0x4a4c36, 'steel');
  }
  b.sandbags(S.x - 20, S.z + 30, S.x + 20, S.z + 32, { x: 0, z: 400 }, 1.0);
  // Polish heavy machine guns supporting the crossing: Nowicki's ckm on the north bank by the bridge, laid on
  // the bridgehead and the far bank, and a Maxim on the willow-lined ditch firing on the village rampart
  guns.push(gunNest(b, 'ckm_wz30', br.x - 34, br.z - 48, { x: 0, z: 140 }, 'North bank by the bridge: the far bank and the bridgehead'));
  guns.push(gunNest(b, 'ckm_wz08', 88, -110, { x: 60, z: 140 }, 'Willow ditch east of the road: the village rampart'));
  // a 40 mm Bofors with the staging area: the armies on the Bzura had their anti-aircraft batteries with them
  guns.push(gunNest(b, 'bofors_wz36', S.x - 34, S.z - 30, 180, 'Staging farm: air defence of the assembly area'));

  // ---- The meadow between the farm and the river: willow lines on the drainage ditches ----
  // (covered routes; the road itself is exposed)
  const southward = { x: 0, z: 400 };
  const willows = (ax: number, az: number, bx: number, bz: number): void => {
    const len = Math.hypot(bx - ax, bz - az);
    for (let d = 0; d < len; d += 5.5) {
      const x = ax + ((bx - ax) * d) / len + b.rng.range(-1.5, 1.5), z = az + ((bz - az) * d) / len + b.rng.range(-1.5, 1.5);
      b.tree(x, z, b.rng.range(5, 8), 'leaf');
      if (d % 4 < 2) b.cover.push({ x, y: b.ground(x, z), z: z - 1.2, nx: 0, nz: 1, claimedBy: -1 });
    }
  };
  willows(-260, -220, 160, -205);
  willows(-220, -130, 120, -118);
  willows(-150, -260, -150, -110);
  willows(110, -250, 130, -120);

  // ---- Artillery craters on the approaches ----
  // North meadow: German fire on the Polish assembly and the approach to the bridge (the big ones give
  // cover from the village side). South bank: Polish preparation on the German positions before the village.
  // Each crater is centred on a terrain vertex (every 8 m): there the ground round it is turned to bare,
  // churned earth (see the end of this function), so no grass grows in the bowl.
  const craters: P[] = [];
  const snap = (v: number): number => Math.round(v / w.col.cell) * w.col.cell;
  const shell = (x: number, z: number, r: number, threat: P | null): void => {
    crater(b, x, z, r, threat);
    craters.push({ x, z });
  };
  for (const [cx, cz] of [[-64, -168], [40, -152], [-24, -88], [72, -64], [-88, -56]]) shell(cx, cz, 3, southward);
  const craterOk = (x: number, z: number, r: number): boolean =>
    roadEdgeDistance(bzuraTerrain.typedRoads, x, z).d > r + 1 && Math.abs(z - bzuraRiverZ(x)) > 22 + r && pl.free(x, z, r + 2) &&
    !keepClear.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + r) && !craters.some((c) => Math.hypot(c.x - x, c.z - z) < 12);
  for (let i = 0, n = 0; i < 80 && n < 16; i++) {
    const x = snap(b.rng.range(-220, 200)), z = snap(b.rng.range(-240, -40)), r = b.rng.range(1.4, 2.4);
    if (!craterOk(x, z, r)) continue;
    shell(x, z, r, null);
    n++;
  }
  for (let i = 0, n = 0; i < 80 && n < 18; i++) {
    const x = snap(b.rng.range(-120, 160)), z = snap(b.rng.range(50, 170)), r = b.rng.range(1.4, 2.6);
    if (!craterOk(x, z, r)) continue;
    shell(x, z, r, null);
    n++;
  }

  // ---- German headquarters in a farmyard behind the village ----
  b.fence(H.x - 60, H.z + 60, H.x + 70, H.z + 60); // German HQ farmyard
  crates(b, H.x + 10, H.z + 30, 6);
  b.sandbags(H.x - 15, H.z - 26, H.x + 15, H.z - 26, { x: 0, z: -400 }, 1.0);
  // 2 cm Flak 30 at the headquarters farm (the Bzura was where the Polish bombers came over)
  guns.push(gunNest(b, 'flak30', H.x + 46, H.z + 36, 0, 'German headquarters farm: air defence'));
  // woods (Builder.forest's density rule, but no tree inside or against a building)
  for (let z = -1180; z < 1180; z += 12) {
    for (let x = -1180; x < 1180; x += 12) {
      const px = x + b.rng.range(-5.4, 5.4), pz = z + b.rng.range(-5.4, 5.4);
      const dens = w.terrain.forest(px, pz);
      if (dens <= 0.05 || b.rng.next() > dens) continue;
      if (b.ground(px, pz) < w.terrain.waterLevel + 0.6 || !pl.free(px, pz, 2.5)) continue;
      const r = b.rng.next();
      b.tree(px, pz, b.rng.range(12, 24), r < 0.4 ? 0 : r < 0.4 + 0.6 * 0.7 ? 1 : 2);
    }
  }
  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  // World.finalize turns the ground under every footprint (and its terrain vertices) to bare earth: a tiny
  // footprint on each crater does that for the crater's vertex, and is taken out again straight after, so
  // the craters are not buildings for the tactical map, the spawn checks or the navigation.
  const nFootprints = w.footprints.length;
  for (const c of craters) w.footprints.push([c.x, c.z, 0.1, 0.1, 0]);
  w.finalize(b.trees, new Vector3(Z.polishBase.x, 5, Z.polishBase.z));
  w.footprints.length = nFootprints;
  w.buildNav(2, 0.45); // infantry
  w.buildVehicleNav(4, 2.2); // tanks and lorries
  return {
    emplacements: guns,
    spawns: {
      [Faction.Poland]: [Z.polishBase, { x: Z.polishBase.x + 30, z: Z.polishBase.z + 10 }, { x: Z.polishBase.x - 30, z: Z.polishBase.z + 10 }],
      [Faction.Germany]: [Z.germanBase, { x: Z.germanBase.x + 30, z: Z.germanBase.z - 10 }, { x: Z.germanBase.x - 30, z: Z.germanBase.z - 10 }],
    },
  };
}
