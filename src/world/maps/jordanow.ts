// Jordanów, 1-2 September 1939: the 10th Cavalry Brigade (motorised, Col. Stanisław Maczek) against the
// German 2nd Panzer Division on the Wysoka heights and the pass above Jordanów, in the Beskid foothills.
//
// A compact, fictionalised version of the ground (not a survey). From the south: the German assembly area in
// the valley (tents, a battery of light field howitzers laid on the pass, the motor park), the valley farms on
// their lane, burnt and holed by the first day's fighting; then the road climbing the open south slope in bends
// between strip fields and copses to the saddle of the Wysoka pass. At the pass the brigade's rifle squadrons
// are dug in across the saddle: a trench line on the forward edge of the meadows either side of the road, two
// 37 mm wz. 36 anti-tank guns in sandbagged pits covering the bends, ckm nests on the flanks, felled-tree abatis
// staggered across the road below the crest, barbed wire across the fields, a wayside shrine at the top. West of
// the pass the ridge track climbs through the beech wood to the cleared top of Wysoka hill: an arc of trenches
// on the forward slope at the wood edge, ckm nests, the mortars on the reverse slope, the observation post at the
// wooden triangulation tower, a cross on the summit. Behind the hill, Wysoka village's farms strung along the lane
// down the north slope. North of the range the strip fields fall to the Skawa valley and Jordanów on its terrace:
// the market square with its row houses and a few two-storey kamienice round it (some bombed and burnt), a pump and
// limes in the square, carts pushed across the street mouths, the church on its rise south-east of the square in
// its walled churchyard with the rectory behind, cottages and gardens along the roads out; north of the square the
// station on the Chabówka-Sucha line with its goods shed, a water tower and goods wagons left on the line, the
// level crossing on the road north; the brigade's rear and motor park beyond. The Skawa bends round the west.
//
// Coordinates: x = east, z = south (the Germans are at positive z). Layout in src/sim/terrains/jordanow.ts.
import { BoxGeometry, CylinderGeometry, Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import type { Vec2 } from '../../sim/terrain';
import { JORDANOW, jordanowRailZ, jordanowRoadX, skawaDistance } from '../../sim/terrains/jordanow';
import { mat, PALETTE } from '../assets';
import { Builder, BuildingVariant } from '../builder';
import { buildingAsset } from '../models';
import { World } from '../world';
import { MapLayout, crates, EmplacementDef, gunNest } from './common';
import { burntCottage, cartBarricade, crater, fieldKitchen, foxhole, graves, haystack, sweepWell, tent, waysideCross, woodpile } from './kock';
import { cart, coverLine, hedge, poles, shrine, StreetVariety } from './railwayTown';

type Fallback = (b: Builder, x: number, z: number, yaw: number) => void;

const J = JORDANOW;
const SOUTH = J.germanBase;
const NORTH = J.polishBase;
const SP = J.spawns;
const PASS = J.pass;
const TOP = J.wysoka;
const MK = J.market;
const rx = jordanowRoadX;

/** Spawns and zone centres (src/game/battles/jordanow.ts): kept open, flat and free of buildings. */
const KEEP: { x: number; z: number; r: number }[] = [
  { ...SOUTH, r: 28 }, { ...NORTH, r: 28 },
  ...Object.values(SP).map((p) => ({ ...p, r: 16 })),
  { ...PASS, r: 14 }, { ...TOP, r: 14 }, { x: MK.x, z: MK.z, r: 10 },
];
function clearOf(x: number, z: number, margin = 0): boolean {
  return KEEP.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + margin);
}

/** Distance from a point to the nearest road centre line. */
function roadDist(x: number, z: number): number {
  let best = Infinity;
  for (const line of J.roads) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], c = line[i + 1];
      const vx = c.x - a.x, vz = c.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz)));
      best = Math.min(best, Math.hypot(a.x + vx * t - x, a.z + vz * t - z));
    }
  }
  return best;
}

const railDist = (x: number, z: number): number => Math.abs(z - jordanowRailZ(x));

/** Free ground for a prop: off the roads and the railway, out of the keep-clear spots, off the river. */
function freeSpot(x: number, z: number, road = 7, margin = 3): boolean {
  return roadDist(x, z) > road && railDist(x, z) > 8 && clearOf(x, z, margin) && skawaDistance(x, z) > J.skawaHalfWidth + 6;
}

function half(id: string, fx: number, fz: number): { x: number; z: number } {
  const a = buildingAsset(id);
  return a ? { x: a.half.x, z: a.half.z } : { x: fx, z: fz };
}

function place(b: Builder, id: string, x: number, z: number, yaw: number, fallback: Fallback, variant: BuildingVariant = {}): void {
  if (!b.building(id, x, z, yaw, undefined, false, variant)) fallback(b, x, z, yaw);
}

/** A kit building, its _damaged variant when `damaged` (same footprint), the procedural stand-in if neither is loaded. */
function placeKit(b: Builder, id: string, damaged: boolean, x: number, z: number, yaw: number, fallback: Fallback, variant: BuildingVariant = {}): void {
  if (damaged && b.building(`${id}_damaged`, x, z, yaw, undefined, false, variant)) return;
  place(b, id, x, z, yaw, fallback, variant);
}

const fbCottage: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 10, 6.6, 2.8, 0xcfc7b0, PALETTE.roofThatch, 'wood');
const fbBrick: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 10.4, 8.2, 3.2, PALETTE.plaster, PALETTE.roofTile, 'brick');
const fbBarn: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 14, 8, 4.2, PALETTE.wood, PALETTE.roofThatch, 'wood');
const fbTown: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 10.4, 9, 5.5, 0xd8c48e, PALETTE.roofTile, 'brick');
const fbKamienica: Fallback = (b, x, z, yaw) => b.tenement(x, z, yaw, 20, 12, 2, 0xcdbf9f, 0x5a4a40);
const fbStation: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 18, 9, 6.5, PALETTE.brick, PALETTE.roofTile, 'brick');
const fbManor: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 25, 12, 6, PALETTE.plaster, PALETTE.roofTile, 'brick');
const FALLBACK: Record<string, Fallback> = {
  pl_townhouse: fbTown, pl_kamienica: fbKamienica, pl_cottage_brick: fbBrick, pl_cottage_wood: fbCottage,
};

// ------------------------------------------------------------------------------------------- frames

/** A local frame on a road: origin on the centre line, local z along the road, local x across (+1 side). */
interface Frame { x: number; z: number; yaw: number }

/** The main road at z, heading south (+1 side = east). */
function roadFrame(z: number): Frame {
  const dx = (rx(z + 2) - rx(z - 2)) / 4;
  return { x: rx(z), z, yaw: Math.atan2(dx, 1) };
}

/** The frame at distance d along a polyline. */
function lineFrame(pts: Vec2[], d: number): Frame {
  let rest = d;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    const len = Math.hypot(c.x - a.x, c.z - a.z);
    if (rest <= len || i + 2 === pts.length) {
      const t = rest / len;
      return { x: a.x + (c.x - a.x) * t, z: a.z + (c.z - a.z) * t, yaw: Math.atan2(c.x - a.x, c.z - a.z) };
    }
    rest -= len;
  }
  return { x: pts[0].x, z: pts[0].z, yaw: 0 };
}

function framer(F: Frame): (lx: number, lz: number) => [number, number] {
  const c = Math.cos(F.yaw), s = Math.sin(F.yaw);
  return (lx, lz) => [F.x + lx * c + lz * s, F.z - lx * s + lz * c];
}

/** Yaw that turns a model's local +z (its front) toward a point. */
function faceToward(x: number, z: number, t: Vec2): number {
  return Math.atan2(t.x - x, t.z - z);
}

function inFootprint(b: Builder, x: number, z: number, m: number): boolean {
  return b.footprints.some(([fx, fz, fw, fd, yaw]) => {
    const dx = x - fx, dz = z - fz, c = Math.cos(yaw), s = Math.sin(yaw);
    return Math.abs(dx * c - dz * s) < fw / 2 + m && Math.abs(dx * s + dz * c) < fd / 2 + m;
  });
}

/** Orchard and yard trees wait until every building stands. */
const pending: [number, number, number][] = [];
function plantPending(b: Builder): void {
  for (const [x, z, h] of pending) if (!inFootprint(b, x, z, 1.2) && roadDist(x, z) > 5) b.tree(x, z, h, 'leaf');
  pending.length = 0;
}

/** Earthworks the woods must leave clear: [x, z, radius]. */
const noTrees: [number, number, number][] = [];
function treeFree(x: number, z: number): boolean {
  return noTrees.every(([nx, nz, r]) => Math.hypot(x - nx, z - nz) > r);
}
function keepLineClear(pts: Vec2[], r: number): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1], len = Math.hypot(c.x - a.x, c.z - a.z);
    for (let d = 0; d <= len; d += r) noTrees.push([a.x + ((c.x - a.x) * d) / len, a.z + ((c.z - a.z) * d) / len, r]);
  }
}

// ------------------------------------------------------------------------------------------- farmsteads

interface FarmOpts {
  burnt?: boolean; damaged?: boolean; barnDamaged?: boolean; brick?: boolean; eaves?: boolean;
  orchard?: boolean; barn?: boolean; town?: boolean;
}

/**
 * One plot (zagroda) beside a road, in the road's frame: the house set back behind a fence, gable-end or eaves to
 * the road, the yard beside it, the barn across the back (the Beskid farms kept house and barn apart), a shed, well
 * and woodpile, the orchard behind. In the town (`town`) a row house with a garden instead of the barn.
 */
function farm(b: Builder, F: Frame, side: 1 | -1, o: FarmOpts = {}): void {
  const at = framer(F);
  const toRoad = side > 0 ? -Math.PI / 2 : Math.PI / 2;
  const setback = o.town ? b.rng.range(4.2, 5.5) : b.rng.range(5, 8.5);
  const id = o.town ? 'pl_townhouse' : o.brick ? 'pl_cottage_brick' : 'pl_cottage_wood';
  const h = o.town ? half(id, 5.2, 4.5) : half(id, o.brick ? 5.2 : 5, o.brick ? 4.1 : 3.3);
  const eaves = o.town || o.eaves;
  const ext = eaves ? h.z : h.x;
  const [cx, cz] = at(side * (setback + ext), 0);
  const yaw = F.yaw + (eaves ? toRoad : 0) + b.rng.range(-0.05, 0.05);
  if (o.burnt) burntCottage(b, cx, cz, F.yaw, Math.min(h.x * 2, 10.6), Math.min(h.z * 2, 7));
  else placeKit(b, id, !!o.damaged, cx, cz, yaw, o.town ? fbTown : o.brick ? fbBrick : fbCottage,
    { mirror: b.rng.next() < 0.5 });
  const fl = side * 3.6;
  const along = eaves ? h.x : h.z;
  if (!o.town) {
    b.fence(...at(fl, -11), ...at(fl, along + 1.5));
    b.fence(...at(fl, along + 5.5), ...at(fl, 12));
  }
  const bh = half('pl_barn', 7, 4);
  const back = setback + 2 * ext + b.rng.range(6, 10);
  if (o.barn !== false && !o.town) {
    const [bx, bz] = at(side * (back + bh.z), b.rng.range(0, 5));
    placeKit(b, 'pl_barn', !!o.barnDamaged, bx, bz, F.yaw + toRoad, fbBarn);
  }
  if (b.rng.next() < 0.45) {
    const [sx, sz] = at(side * (setback + ext + b.rng.range(-1, 3)), along + 9.5);
    b.house(sx, sz, F.yaw + b.rng.range(-0.05, 0.05), b.rng.range(5, 7), 3.6, 2.1, 0x8a7356, o.town ? PALETTE.roofTile : PALETTE.roofThatch, 'wood');
  }
  if (!o.town && b.rng.next() < 0.55) sweepWell(b, ...at(side * (setback + ext + b.rng.range(-2, 2)), along + 4.5), F.yaw + (side > 0 ? 0 : Math.PI));
  if (!o.burnt) woodpile(b, ...at(side * (setback + ext), -along - 0.7), F.yaw);
  if (b.rng.next() < 0.6) b.fence(...at(fl, -11.5), ...at(side * back, -11.5));
  const ox = o.town ? back - 2 : back + 2 * bh.z + 5;
  if (o.orchard !== false) {
    for (let i = 0; i < 3; i++) for (let j = -1; j <= 1; j++) {
      if (b.rng.next() < 0.3) continue;
      const [tx, tz] = at(side * (ox + i * 6 + b.rng.range(-1, 1)), j * 7 + b.rng.range(-1, 1));
      if (clearOf(tx, tz, 2)) pending.push([tx, tz, b.rng.range(4.2, 6.2)]);
    }
  } else if (b.rng.next() < 0.7) {
    const [hx, hz] = at(side * (ox + 2), b.rng.range(-6, 6));
    if (freeSpot(hx, hz, 6, 3)) haystack(b, hx, hz, b.rng.range(0.85, 1.1));
  }
}

/** Plots along a polyline at the given distances; a plot is skipped where it would cover a keep-clear spot. */
function plotsAlong(b: Builder, line: Vec2[], plots: [number, 1 | -1, FarmOpts][]): void {
  for (const [d, side, o] of plots) {
    const F = lineFrame(line, d);
    const [px, pz] = framer(F)(side * 16, 0);
    if (clearOf(px, pz, 12) && railDist(px, pz) > 22) farm(b, F, side, o);
  }
}

// ------------------------------------------------------------------------------------------- the town

/**
 * One side of the market square: kit row houses shoulder to shoulder from a to b, fronts toward the square
 * (`n` is the outward normal: the side the houses stand on), gaps where the streets come in. No house is the copy
 * of its neighbour (StreetVariety). Some were hit by the bombs of 1 September: damaged, or burnt to the walls.
 */
function squareRow(b: Builder, a: Vec2, c: Vec2, n: Vec2, gaps: [number, number][], ids: string[], damage: number): void {
  const len = Math.hypot(c.x - a.x, c.z - a.z), ux = (c.x - a.x) / len, uz = (c.z - a.z) / len;
  const yaw = Math.atan2(-n.x, -n.z);
  const street = new StreetVariety(() => b.rng.next());
  let t = 0;
  while (t < len - 6) {
    const g = gaps.find(([g0, g1]) => t >= g0 - 0.5 && t < g1);
    if (g) {
      t = g[1];
      street.gap();
      continue;
    }
    const { id, variant } = street.next(ids);
    const h = half(id, id === 'pl_kamienica' ? 10 : 5.2, id === 'pl_kamienica' ? 6 : 4.5);
    let w = h.x * 2;
    const next = gaps.find(([g0]) => g0 > t);
    if (t + w > (next ? next[0] : len) + 0.5) {
      // no room for this one: a narrower house, or the end of the row
      if (id !== 'pl_cottage_brick' && t + 10.6 <= (next ? next[0] : len) + 0.5) {
        const hb = half('pl_cottage_brick', 5.2, 4.1);
        w = hb.x * 2;
        const cx = a.x + ux * (t + hb.x) + n.x * (hb.z + 0.3), cz = a.z + uz * (t + hb.x) + n.z * (hb.z + 0.3);
        placeKit(b, 'pl_cottage_brick', b.rng.next() < damage, cx, cz, yaw, fbBrick, variant);
        t += w + 0.4;
        continue;
      }
      if (next) {
        t = next[1];
        street.gap();
        continue;
      }
      break;
    }
    const set = b.rng.range(0, 0.6);
    const cx = a.x + ux * (t + h.x) + n.x * (h.z + set), cz = a.z + uz * (t + h.x) + n.z * (h.z + set);
    const r = b.rng.next();
    if (r < damage * 0.25 && id !== 'pl_kamienica') {
      // burnt out: the walls of a cottage-sized house, rubble from the kit in front
      burntCottage(b, cx, cz, yaw, Math.min(w, 10.4), Math.min(h.z * 2, 8.5));
      b.building('debris_rubble', cx + n.x * -(h.z + 1.5), cz + n.z * -(h.z + 1.5), yaw + 0.4);
    } else {
      placeKit(b, id, r < damage, cx, cz, yaw, FALLBACK[id] ?? fbTown, variant);
    }
    // the back yard: a shed or a woodshed against the back fence, now and then
    if (b.rng.next() < 0.45) {
      const bd = h.z * 2 + set + b.rng.range(5, 9);
      const sx = a.x + ux * (t + h.x + b.rng.range(-2, 2)) + n.x * bd, sz = a.z + uz * (t + h.x) + n.z * bd;
      if (clearOf(sx, sz, 6) && roadDist(sx, sz) > 7) b.house(sx, sz, yaw, b.rng.range(4.5, 7), 3.4, 2.3, 0x7d6a52, PALETTE.roofTile, 'wood');
    }
    t += w + b.rng.range(0, 0.5);
  }
}

/** A cast-iron street pump on a stone base, its trough. */
function pump(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  b.box(x, g - 0.2, z, 1.4, 0.35, 1.4, yaw, 0x8c877c, 'concrete');
  b.cylinder(x, g + 0.15, z, 0.14, 0.18, 1.6, 0x2f3a33, 'steel', 8);
  b.add(new CylinderGeometry(0.05, 0.05, 0.9, 6), mat(0x2f3a33), x + 0.3, g + 1.55, z, yaw, 0, 0.9);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  b.box(x + s * 1.2, g, z + c * 1.2, 1.6, 0.5, 0.6, yaw, 0x7a766c, 'concrete');
}

// ------------------------------------------------------------------------------------------- the railway

/** Sleepers along the line (the terrain draws the ballast and the rails), planks at the level crossing. */
function sleepers(b: Builder, crossingX: number): void {
  const line = J.rail;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], c = line[i + 1];
    const len = Math.hypot(c.x - a.x, c.z - a.z), ux = (c.x - a.x) / len, uz = (c.z - a.z) / len;
    const yaw = Math.atan2(-uz, ux);
    for (let d = 0; d < len; d += 1.6) {
      const x = a.x + ux * d, z = a.z + uz * d;
      if (Math.abs(x) > 820 || Math.abs(z) > 820) continue;
      if (Math.abs(x - crossingX) < 4) continue;
      b.add(new BoxGeometry(0.22, 0.14, 2.5), mat(PALETTE.woodDark), x, b.ground(x, z) + 0.07, z, yaw);
    }
  }
  const cz = jordanowRailZ(crossingX);
  const yaw = Math.atan2(-(jordanowRailZ(crossingX + 1) - cz), 1);
  for (const o of [-1.25, 0, 1.25]) b.add(new BoxGeometry(6.5, 0.2, 0.9), mat(0x5a4a38), crossingX, b.ground(crossingX, cz + o) + 0.2, cz + o, yaw);
}

/** Level-crossing barrier (rogatka): a post, the pole raised, red and white. */
function barrier(b: Builder, x: number, z: number, side: 1 | -1): void {
  const g = b.ground(x, z);
  b.box(x, g, z, 0.3, 1.2, 0.3, 0, 0x2e2e2c, 'steel');
  const len = 6.5, ang = 1.35;
  for (let i = 0; i < 6; i++) {
    const r = (i + 0.5) * (len / 6);
    b.add(new BoxGeometry(len / 6, 0.12, 0.12), mat(i % 2 ? 0xb0322a : 0xe8e4da), x - side * Math.cos(ang) * r, g + 1.15 + Math.sin(ang) * r, z, 0, 0, side * ang);
  }
  b.add(new BoxGeometry(0.4, 0.4, 0.4), mat(0x3a3a3a), x + side * 0.6, g + 1.15, z);
}

/** A covered goods wagon (kryty) standing on the line: body, roof, buffers, wheels. */
function wagon(b: Builder, x: number, color: number): void {
  const z = jordanowRailZ(x), yaw = Math.atan2(-(jordanowRailZ(x + 1) - z), 1);
  const g = b.ground(x, z) + 0.35;
  b.box(x, g + 0.75, z, 8.6, 2.4, 2.8, yaw, color, 'wood');
  b.add(new BoxGeometry(8.8, 0.18, 3.0), mat(0x55504a), x, g + 3.24, z, yaw);
  b.box(x, g + 0.45, z, 8.2, 0.3, 2.2, yaw, 0x2b2a28, null);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const lx of [-2.6, 2.6]) for (const lz of [-0.72, 0.72]) {
    b.add(new CylinderGeometry(0.48, 0.48, 0.12, 12), mat(0x262524), x + lx * c + lz * s, g + 0.13, z - lx * s + lz * c, yaw, Math.PI / 2, 0);
  }
}

// ------------------------------------------------------------------------------------------- guns and works

/**
 * A 37 mm armata ppanc. wz. 36 (Bofors) in its pit: low carriage, small shield, long thin barrel, split trail;
 * a horseshoe of sandbags in front, ammunition boxes behind. `toward`: the point it covers.
 */
function atGun(b: Builder, x: number, z: number, toward: Vec2): void {
  const yaw = faceToward(x, z, toward);
  const g = b.ground(x, z), c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const green = 0x4c5236;
  b.box(x, g + 0.4, z, 1.1, 0.25, 0.9, yaw, green, 'steel');
  const [shx, shz] = at(0, 0.55);
  b.box(shx, g + 0.45, shz, 1.5, 0.85, 0.06, yaw, green, 'steel'); // shield
  for (const sd of [-1, 1]) {
    const [wx, wz] = at(sd * 0.75, 0.1);
    b.add(new CylinderGeometry(0.42, 0.42, 0.16, 14), mat(0x2b2b28), wx, g + 0.42, wz, yaw + Math.PI / 2, 0, Math.PI / 2);
    const [tx, tz] = at(sd * 0.5, -1.4);
    b.add(new BoxGeometry(0.14, 0.14, 2.4), mat(green), tx, g + 0.22, tz, yaw - sd * 0.22, 0.08, 0);
  }
  const [bx, bz] = at(0, 1.6);
  b.add(new CylinderGeometry(0.035, 0.05, 2.2, 8), mat(0x30332b), bx, g + 0.72, bz, yaw, Math.PI / 2 - 0.03, 0);
  // the pit's sandbags, open at the back
  for (let i = 0; i < 5; i++) {
    const a0 = -1.2 + i * 0.48, a1 = a0 + 0.48;
    const [ax, az] = at(Math.sin(a0) * 3, Math.cos(a0) * 3), [cx, cz] = at(Math.sin(a1) * 3, Math.cos(a1) * 3);
    b.sandbags(ax, az, cx, cz, toward, 0.6);
  }
  for (let i = 0; i < 3; i++) {
    const [px, pz] = at(-1.6 + i * 0.6, -2.6);
    b.box(px, b.ground(px, pz), pz, 0.5, 0.25, 0.3, yaw, 0x4a4a32, null);
  }
}

/** A German le.FH 18 light field howitzer in battery: split trail, shield, barrel raised; ammunition behind. */
function fieldGun(b: Builder, x: number, z: number, toward: Vec2): void {
  const yaw = faceToward(x, z, toward);
  const g = b.ground(x, z), c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const grey = 0x4f5548;
  b.box(x, g + 0.5, z, 1.6, 0.35, 1.0, yaw, grey, 'steel');
  const [shx, shz] = at(0, 0.6);
  b.box(shx, g + 0.85, shz, 2.2, 1.3, 0.08, yaw, grey, 'steel');
  for (const sd of [-1, 1]) {
    const [wx, wz] = at(sd * 0.95, 0);
    b.add(new CylinderGeometry(0.62, 0.62, 0.18, 14), mat(0x2b2b28), wx, g + 0.62, wz, yaw + Math.PI / 2, 0, Math.PI / 2);
    const [tx, tz] = at(sd * 0.7, -2.2);
    b.add(new BoxGeometry(0.22, 0.2, 3.6), mat(grey), tx, g + 0.3, tz, yaw - sd * 0.25, 0.12, 0);
  }
  const [bx, bz] = at(0, 1.3);
  b.add(new CylinderGeometry(0.09, 0.12, 3.2, 10), mat(0x3b3f36), bx, g + 1.4, bz, yaw, Math.PI / 2 - 0.35, 0);
  crates(b, ...at(1.5, -4.5), 3);
  const [kx, kz] = at(0, 4);
  b.berm(kx - c * 4, kz + s * 4, kx + c * 4, kz - s * 4, toward);
}

/** A mortar pit (81 mm wz. 31) on the reverse slope: a ring of sandbags, the tube on its bipod, bombs in boxes. */
function mortarPit(b: Builder, x: number, z: number, toward: Vec2): void {
  const g = b.ground(x, z);
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
    if (i === 4) continue;
    b.sandbags(x + Math.cos(a0) * 2.2, z + Math.sin(a0) * 2.2, x + Math.cos(a1) * 2.2, z + Math.sin(a1) * 2.2, null, 0.55);
  }
  const yaw = faceToward(x, z, toward);
  b.add(new CylinderGeometry(0.05, 0.05, 1.3, 8), mat(0x30332b), x, g + 0.55, z, yaw, 0.75, 0);
  b.add(new CylinderGeometry(0.22, 0.22, 0.05, 10), mat(0x30332b), x - Math.sin(yaw) * 0.45, g + 0.03, z - Math.cos(yaw) * 0.45);
  b.box(x + 1, g, z - 0.6, 0.6, 0.3, 0.4, yaw, 0x4a4a32, null);
}

/** Felled-tree abatis (zasieki): trunks dragged across the road, crowns toward the enemy, branches tangled. */
function abatis(b: Builder, x: number, z: number, len: number, threat: Vec2): void {
  const yaw0 = faceToward(x, z, threat);
  for (let i = 0; i < 3; i++) {
    const yaw = yaw0 + Math.PI / 2 + b.rng.range(-0.35, 0.35);
    const ox = x + b.rng.range(-1.5, 1.5), oz = z + b.rng.range(-1.5, 1.5);
    const g = b.ground(ox, oz);
    b.add(new CylinderGeometry(0.22, 0.32, len, 8), mat(0x4f4232), ox, g + 0.35, oz, yaw, 0, Math.PI / 2);
    b.col.addBox(ox, g + 0.35, oz, len / 2, 0.35, 0.35, yaw, 'wood');
    for (let k = 0; k < 6; k++) {
      const t = b.rng.range(-0.45, 0.45) * len;
      const bx = ox + Math.sin(yaw + Math.PI / 2) * t, bz = oz + Math.cos(yaw + Math.PI / 2) * t;
      b.add(new BoxGeometry(0.08, b.rng.range(1.2, 2.2), 0.08), mat(0x5a4a36), bx, g + 0.8, bz, b.rng.range(0, 3), b.rng.range(-0.8, 0.8), b.rng.range(-0.8, 0.8));
    }
  }
  b.tree(x + Math.sin(yaw0) * 2, z + Math.cos(yaw0) * 2, 2.4, 'leaf'); // the felled crown, leaves still on
}

/** A wooden triangulation tower (wieża triangulacyjna) on the summit: four raked legs, a platform, the signal mast. */
function trigTower(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z), H = 9;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    b.add(new BoxGeometry(0.2, H + 0.4, 0.2), mat(0x5d4a36), x + sx * 1.7, g + H / 2, z + sz * 1.7, 0, sz * 0.16, -sx * 0.16);
    b.col.addBox(x + sx * 2.2, g + 1, z + sz * 2.2, 0.15, 1, 0.15, 0, 'wood');
  }
  for (const y of [2.5, 5.5]) {
    const r = 2.2 - y * 0.12;
    b.add(new BoxGeometry(r * 2, 0.1, 0.1), mat(0x5d4a36), x, g + y, z - r);
    b.add(new BoxGeometry(r * 2, 0.1, 0.1), mat(0x5d4a36), x, g + y, z + r);
    b.add(new BoxGeometry(0.1, 0.1, r * 2), mat(0x5d4a36), x - r, g + y, z);
    b.add(new BoxGeometry(0.1, 0.1, r * 2), mat(0x5d4a36), x + r, g + y, z);
  }
  b.add(new BoxGeometry(1.8, 0.12, 1.8), mat(0x6a5640), x, g + H - 1.2, z);
  b.add(new BoxGeometry(0.12, 3, 0.12), mat(0x4a3b2a), x, g + H + 0.6, z);
}

/** A tall wooden cross on the summit (the hill crosses of the Beskidy). */
function summitCross(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  b.box(x, g, z, 0.3, 6.5, 0.3, 0.3, 0x5a4a38, 'wood');
  b.add(new BoxGeometry(2.4, 0.26, 0.26), mat(0x5a4a38), x, g + 4.9, z, 0.3);
  b.box(x, g - 0.1, z, 1.4, 0.5, 1.4, 0.3, 0x86827a, 'concrete');
}

/** Observation post: a sandbagged scissors-telescope position. */
function observationPost(b: Builder, x: number, z: number, toward: Vec2): void {
  const dx = toward.x - x, dz = toward.z - z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
  b.sandbags(x + ux * 1.8 - uz * 1.8, z + uz * 1.8 + ux * 1.8, x + ux * 1.8 + uz * 1.8, z + uz * 1.8 - ux * 1.8, toward, 0.7);
  for (const sd of [-1, 1]) b.sandbags(x + ux * 1.6 - sd * uz * 2, z + uz * 1.6 + sd * ux * 2, x - ux * 1.2 - sd * uz * 2, z - uz * 1.2 + sd * ux * 2, null, 0.7);
  const g = b.ground(x, z);
  b.cylinder(x, g, z, 0.04, 0.05, 1.5, 0x2a2a2a, null, 6);
  b.add(new BoxGeometry(0.12, 0.3, 0.12), mat(0x3a3a2e), x, g + 1.6, z);
}

/** Craters scattered round a point (not on keep-clear spots, roads or buildings). */
function shelled(b: Builder, cx: number, cz: number, r: number, n: number, size: [number, number] = [1.4, 2.6]): void {
  for (let i = 0; i < n; i++) {
    const a = b.rng.range(0, Math.PI * 2), d = Math.sqrt(b.rng.next()) * r;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (freeSpot(x, z, 5, 4) && !inFootprint(b, x, z, 2)) crater(b, x, z, b.rng.range(size[0], size[1]));
  }
}

// ------------------------------------------------------------------------------------------- the map

export function buildJordanow(w: World): MapLayout {
  const b = new Builder(w.scene, w.col, 1939_09_02);
  pending.length = 0;
  noTrees.length = 0;
  const guns: EmplacementDef[] = [];
  const T = w.terrain;

  // ======================== Jordanów: the market square ========================
  const x0 = MK.x - MK.hx, x1 = MK.x + MK.hx, zN = MK.z - MK.hz, zS = MK.z + MK.hz;
  const along = (z: number): number => rx(z);
  // gaps where the streets come in (in metres along each side, from its west / north end)
  const nGap = along(zN - 6) - x0;
  squareRow(b, { x: x0, z: zN }, { x: x1, z: zN }, { x: 0, z: -1 }, [[nGap - 9, nGap + 8]], ['pl_townhouse', 'pl_kamienica', 'pl_townhouse', 'pl_cottage_brick'], 0.3);
  const sGap = along(zS + 6) - x0;
  squareRow(b, { x: x0, z: zS }, { x: x1, z: zS }, { x: 0, z: 1 }, [[sGap - 8, sGap + 8]], ['pl_townhouse', 'pl_cottage_brick', 'pl_townhouse'], 0.45);
  squareRow(b, { x: x0, z: zN }, { x: x0, z: zS }, { x: -1, z: 0 }, [[MK.hz - 9, MK.hz + 8]], ['pl_townhouse', 'pl_cottage_brick'], 0.3);
  squareRow(b, { x: x1, z: zN }, { x: x1, z: zS }, { x: 1, z: 0 }, [[MK.hz - 9, MK.hz + 8]], ['pl_townhouse', 'pl_kamienica', 'pl_cottage_brick'], 0.35);
  // in the square: the pump, old limes along the south side, a shrine, market carts left standing
  pump(b, MK.x - 14, MK.z - 6, 0.2);
  for (const [tx, tz] of [[x0 + 8, zS - 8], [x0 + 20, zS - 7], [x1 - 20, zS - 7], [x1 - 8, zS - 8], [x1 - 8, zN + 9]]) b.tree(tx, tz, b.rng.range(13, 17), 'leaf');
  shrine(b, x0 + 6, zN + 7, 0.2);
  cart(b, MK.x + 18, MK.z + 6, 0.4, true);
  cart(b, MK.x - 22, MK.z + 12, -1.1, false);
  crates(b, MK.x + 24, MK.z - 14, 4);
  // the defence of the town: carts pushed across the half of each street mouth, sandbags, a ckm covering the
  // street up from the pass
  cartBarricade(b, rx(zS + 10) - 4.5, zS + 10, PASS);
  cart(b, x1 + 10, -406.5, 0.15, true, true);
  b.sandbags(x1 + 13, -404, x1 + 13, -396, { x: 400, z: -380 }, 0.9);
  cart(b, x0 - 9, -404.5, -0.1, false, true);
  b.sandbags(x0 - 12, -402, x0 - 12, -395, { x: -200, z: -300 }, 0.9);
  b.sandbags(MK.x + 6, zS - 5, MK.x + 16, zS - 5, PASS, 1.05);
  b.sandbags(MK.x - 16, zS - 5, MK.x - 6, zS - 5, PASS, 1.05);
  coverLine(b, MK.x - 16, zS - 6, MK.x + 16, zS - 6, PASS);
  // (sited at the south street mouth beside the cart barricade, where it sees up the road; from inside the
  // square the house fronts and limes would mask it)
  guns.push(gunNest(b, 'ckm_wz30', 46, -368, 180, 'Jordanów, south street mouth by the cart barricade: up the road toward the pass'));
  shelled(b, MK.x, MK.z, 80, 8, [1.2, 2]);

  // ---- the streets out of the square ----
  // south, up the road toward the pass: the town's last houses, then cottages with gardens
  const south: [number, 1 | -1, FarmOpts][] = [
    [-362, -1, { town: true, damaged: true }], [-334, -1, { town: true }], [-322, 1, { town: true, orchard: false }],
    [-304, -1, { brick: true, eaves: true }], [-290, 1, { burnt: true }], [-270, -1, { damaged: true }], [-256, 1, { brick: true }],
    [-232, -1, {}], [-214, 1, { eaves: true, barnDamaged: true }],
  ];
  for (const [z, side, o] of south) farm(b, roadFrame(z), side, o);
  // east, the road out past the church
  plotsAlong(b, J.roads[3], [
    [40, 1, { town: true }], [62, 1, { town: true, damaged: true }], [130, -1, { brick: true }], [150, 1, { eaves: true }],
    [186, -1, {}], [212, 1, { brick: true, orchard: false }], [250, -1, { damaged: true }], [290, 1, {}],
  ]);
  // west, the lane toward Wysoka: suburb cottages
  plotsAlong(b, J.roads[1], [
    [36, 1, { town: true }], [40, -1, { town: true, orchard: false }], [70, 1, { brick: true }], [92, -1, { eaves: true }],
    [128, 1, {}], [160, -1, { damaged: true }], [196, 1, { brick: true }],
  ]);
  // north, between the square and the railway, west of the road
  for (const [z, o] of [[-468, { town: true }], [-502, { brick: true, orchard: false }], [-536, { eaves: true }]] as [number, FarmOpts][]) farm(b, roadFrame(z), -1, o);
  poles(b, rx(-300) + 4.5, -300, rx(-60) + 4.5, -60);
  poles(b, rx(-60) + 4.5, -60, rx(150) + 4.5, 150);
  for (let z = -240; z < -60; z += b.rng.range(10, 16)) if (b.rng.next() < 0.7) b.tree(rx(z) - 5, z, b.rng.range(9, 13), 'leaf');

  // ---- the church on its rise, the walled churchyard, the rectory ----
  const C = J.church;
  placeKit(b, 'pl_church', false, C.x, C.z, -Math.PI / 2, (bb) => bb.church(C.x, C.z, Math.PI / 2));
  const cx0 = C.x - 34, cx1 = C.x + 36, cy0 = C.z - 32, cy1 = C.z + 32;
  const wallC = 0x8c857a;
  b.wall(cx0, cy0, cx1, cy0, 1.6, 0.6, wallC, 'concrete');
  b.wall(cx0, cy1, cx1, cy1, 1.6, 0.6, wallC, 'concrete', [[30, 34]]);
  b.wall(cx0, cy0, cx0, cy1, 1.6, 0.6, wallC, 'concrete', [[27, 37]]); // the gate on the church lane
  b.wall(cx1, cy0, cx1, cy1, 1.6, 0.6, wallC, 'concrete');
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.15;
    const tx = C.x + Math.cos(a) * 30, tz = C.z + Math.sin(a) * 26;
    if (Math.abs(tz - C.z) < 8 && tx < C.x) continue;
    b.tree(tx, tz, b.rng.range(15, 21), 'leaf');
  }
  graves(b, C.x + 4, C.z - 28, C.x + 30, C.z - 16, () => false);
  graves(b, C.x + 4, C.z + 16, C.x + 30, C.z + 27, () => false);
  coverLine(b, cx0 + 2, cy1 - 1, cx1 - 2, cy1 - 1, PASS);
  guns.push(gunNest(b, 'ckm_wz08', cx0 - 3, cy1 + 3, { x: rx(-200), z: -200 }, 'Outside the churchyard wall, south-west corner: up the road toward the pass'));
  placeKit(b, 'pl_manor', false, C.x + 4, C.z + 60, Math.PI, fbManor); // the rectory (plebania), front toward the church
  hedge(b, C.x - 30, C.z + 80, C.x + 40, C.z + 82, null);

  // ======================== The station and the railway ========================
  const crossingX = 6;
  sleepers(b, crossingX);
  {
    // the level crossing on the road north: barriers raised for the brigade's lorries
    const cz = jordanowRailZ(crossingX);
    barrier(b, rx(cz + 8) + 3.6, cz + 8, 1);
    barrier(b, rx(cz - 8) - 3.6, cz - 8, -1);
    b.house(rx(cz + 14) + 9, cz + 14, 0.1, 4.2, 3.4, 2.5, 0xb9a47e, PALETTE.roofTile, 'brick'); // the crossing keeper's hut
  }
  {
    const sx = 175, st = half('pl_station', 9, 4.5);
    const rz = jordanowRailZ(sx), dz = jordanowRailZ(sx + 1) - rz, L = Math.hypot(1, dz);
    const nx = -dz / L, nz = 1 / L; // unit normal from the rails toward the town (south)
    const yaw = Math.atan2(nx, nz);
    const d = st.z + 12.5;
    placeKit(b, 'pl_station', false, sx + nx * d, rz + nz * d, yaw, fbStation);
    // the platform: packed cinders edged with planks along the track
    const px = sx + nx * 2.9, pz = rz + nz * 2.9, pg = b.ground(px, pz), pYaw = Math.atan2(-dz, 1);
    b.box(px, pg - 0.25, pz, 48, 0.55, 2.0, pYaw, 0x4e4a44, 'earth');
    b.box(sx + nx * 1.95, pg - 0.25, rz + nz * 1.95, 48, 0.57, 0.12, pYaw, 0x5a4632, null);
    for (const o of [-0.9, 0.9]) b.box(sx - 14 + o + nx * 3.6, b.ground(sx - 14, rz + nz * 3.6), rz + nz * 3.6, 0.1, 2.2, 0.1, pYaw, 0x2a2a2a, null);
    b.add(new BoxGeometry(2.4, 0.5, 0.05), mat(0xeeeae0), sx - 14 + nx * 3.6, b.ground(sx - 14, rz + nz * 3.6) + 2.3, rz + nz * 3.6, pYaw);
    // the goods shed east of the station, its loading ramp to the track
    const gx = 240, gz = jordanowRailZ(240) + 11;
    b.house(gx, gz, pYaw, 20, 9, 5, 0x7a6248, PALETTE.roofTile, 'wood');
    b.box(gx, b.ground(gx, gz - 5.5), gz - 5.5, 18, 1.0, 2, pYaw, 0x6a5a48, 'wood');
    crates(b, gx - 6, gz + 8, 6);
    // the water tower for the locomotives, west of the station
    const wx = 112, wz = jordanowRailZ(112) + 10, wg = b.ground(wx, wz);
    b.cylinder(wx, wg, wz, 2.6, 2.8, 7, PALETTE.brick, 'brick', 14);
    b.cylinder(wx, wg + 7, wz, 3.4, 3.2, 3.2, 0x4d4a44, 'steel', 16);
    b.add(new CylinderGeometry(0.2, 3.8, 1.6, 16), mat(0x3d3a36), wx, wg + 11, wz);
    // goods wagons left on the line east of the station when the traffic stopped
    wagon(b, 300, 0x6b3b2a);
    wagon(b, 309.5, 0x5e3a2c);
    wagon(b, 319, 0x6b4430);
  }
  poles(b, -300, jordanowRailZ(-300) - 9, 780, jordanowRailZ(780) - 9);

  // ======================== The road south: the climb to the pass ========================
  // telegraph poles up the road, trees along it below the pass
  poles(b, rx(150) + 4.5, 150, rx(250) + 4.5, 250);
  // two farms of the pass hamlet on the north side of the saddle, a wayside shrine at the top
  farm(b, roadFrame(205), -1, { damaged: true, orchard: false });
  farm(b, roadFrame(120), -1, { eaves: true, barnDamaged: true });
  shrine(b, rx(232) + 9, 232, 0.2);

  // ---- the Polish defence of the pass ----
  // the trench line on the forward edge of the saddle meadows, astride the road; the threat comes up the bends
  const threatS = { x: 30, z: 520 };
  const rw = (z: number): number => rx(z);
  // (each line broken where a ckm nest stands in it, so its crew can reach it from the rear)
  const tW: Vec2[] = [{ x: -130, z: 296 }, { x: -95, z: 304 }, { x: -72, z: 300 }];
  const tW2: Vec2[] = [{ x: -50, z: 300.3 }, { x: -25, z: 306 }, { x: 10, z: 300 }, { x: rw(300) - 12, z: 302 }];
  const tE: Vec2[] = [{ x: rw(306) + 12, z: 306 }, { x: 110, z: 300 }, { x: 128, z: 304.1 }];
  const tE2: Vec2[] = [{ x: 152, z: 306 }, { x: 180, z: 298 }, { x: 215, z: 304 }];
  for (const line of [tW, tW2, tE, tE2]) {
    b.trench(line, threatS);
    keepLineClear(line, 8);
  }
  // communication trench back to the saddle
  b.trench([{ x: -20, z: 300 }, { x: -12, z: 270 }, { x: 0, z: 245 }], { x: -120, z: 260 });
  // the anti-tank guns: one each side of the road, laid on the bends below
  atGun(b, 18, 284, { x: rx(440), z: 440 });
  atGun(b, 112, 284, { x: rx(380), z: 380 });
  noTrees.push([18, 284, 10], [112, 284, 10]);
  // both ckm sit in the trench line on the military crest: further back the convex slope hides the bends
  guns.push(gunNest(b, 'ckm_wz30', -61, 302, 158, 'Wysoka pass, west: across the fields below the road bends'));
  guns.push(gunNest(b, 'ckm_wz30', 140, 310, 245, 'Wysoka pass, east: flanking fire across the road bends'));
  // barbed wire across the fields in front, clear of the road
  b.barbedWire(-150, 330, -48, 336);
  b.barbedWire(5, 330, rw(332) - 10, 332);
  b.barbedWire(rw(340) + 14, 342, 210, 336);
  // felled-tree abatis staggered on the road below the crest (each blocks half the road, a chicane)
  abatis(b, rx(345) - 2.5, 345, 9, threatS);
  abatis(b, rx(372) + 2.5, 372, 9, threatS);
  // foxholes of the outposts along the edge of the east wood and the west copses
  for (const [fx, fz] of [[230, 320], [248, 296], [-160, 316], [-182, 300], [-150, 270]]) {
    foxhole(b, fx, fz, threatS);
    noTrees.push([fx, fz, 6]);
  }
  shelled(b, 40, 320, 170, 26);
  shelled(b, PASS.x, PASS.z - 40, 60, 5, [1.2, 2]);

  // ---- the German approach: MG 34s on the lower slopes ----
  guns.push(gunNest(b, 'mg34_lafette', -120, 470, { x: -30, z: 300 }, 'South slope, west of the road: up onto the pass trenches'));
  guns.push(gunNest(b, 'mg34_lafette', 160, 478, { x: 95, z: 300 }, 'South slope, east: onto the anti-tank gun and the east trench'));
  noTrees.push([-120, 470, 12], [160, 478, 12]);

  // ======================== Wysoka hill ========================
  // the arc of trenches on the forward slope, at the wood edge, facing the pass and the south slope
  const hillThreat = { x: -60, z: 330 };
  // (a gap where the ridge track comes through)
  const tH: Vec2[] = [{ x: -330, z: 105 }, { x: -296, z: 118 }, { x: -262, z: 112 }, { x: -228, z: 120 }, { x: -200, z: 106 }];
  const tH2: Vec2[] = [{ x: -176, z: 74 }, { x: -168, z: 44 }];
  b.trench(tH, hillThreat);
  b.trench(tH2, hillThreat);
  keepLineClear(tH, 9);
  keepLineClear(tH2, 9);
  keepLineClear(J.roads[2], 6);
  guns.push(gunNest(b, 'ckm_wz30', -214, 116, { x: 0, z: 300 }, 'Wysoka, south-east: down the ridge track toward the pass'));
  guns.push(gunNest(b, 'ckm_wz30', -322, 126, 217, 'Wysoka, south: a forward nest below the trench, over the open south slope'));
  guns.push(gunNest(b, 'ckm_wz08', -166, 26, { x: 22, z: 175 }, 'Wysoka, east shoulder: along the ridge to the road below the pass'));
  noTrees.push([-214, 116, 12], [-322, 126, 12], [-166, 26, 12]);
  for (let x = -310; x <= -190; x += b.rng.range(14, 22)) {
    const z = 140 + b.rng.range(-4, 6);
    foxhole(b, x, z, hillThreat);
    noTrees.push([x, z, 6]);
  }
  // the summit: the observation post by the triangulation tower, the cross; the mortars on the reverse slope
  trigTower(b, TOP.x + 18, TOP.z - 22);
  observationPost(b, TOP.x + 4, TOP.z + 22, PASS);
  summitCross(b, TOP.x + 14, TOP.z - 6);
  mortarPit(b, TOP.x - 10, TOP.z - 58, PASS);
  mortarPit(b, TOP.x + 16, TOP.z - 52, PASS);
  crates(b, TOP.x + 3, TOP.z - 66, 4);
  shelled(b, TOP.x + 10, TOP.z + 60, 110, 18);

  // ---- Wysoka village on the lane down the north slope ----
  plotsAlong(b, J.roads[1], [
    [300, -1, {}], [334, 1, { brick: true }], [372, -1, { eaves: true }], [404, 1, { damaged: true }], [440, -1, { orchard: false }],
    [470, 1, {}], [520, -1, { barnDamaged: true }],
  ]);
  {
    const F = lineFrame(J.roads[1], 420);
    const [cx, cz] = framer(F)(9, 6);
    waysideCross(b, cx, cz, F.yaw);
  }

  // ======================== The south valley: farms on the lane, the German assembly area ========================
  plotsAlong(b, J.roads[6], [
    [380, -1, { burnt: true }], [420, 1, { damaged: true }], [470, -1, {}], [520, 1, { barnDamaged: true }], [760, -1, { damaged: true }], [800, 1, {}],
    [1010, -1, { damaged: true }], [1060, 1, {}], [1110, -1, { burnt: true, orchard: false }], [1160, 1, { brick: true }],
  ]);
  {
    const N = SOUTH;
    for (let i = 0; i < 10; i++) tent(b, N.x + 50 + (i % 5) * 7 + b.rng.range(-1, 1), N.z + 34 + Math.floor(i / 5) * 7, Math.PI + b.rng.range(-0.1, 0.1));
    crates(b, N.x - 36, N.z + 30, 9);
    fieldKitchen(b, N.x + 44, N.z - 8, 0.3, 0x4c5246);
    for (let i = 0; i < 8; i++) b.cylinder(N.x - 48 + (i % 4) * 0.7, b.ground(N.x - 48, N.z + 12), N.z + 12 + Math.floor(i / 4) * 0.7, 0.3, 0.3, 0.88, 0x3d4436, 'steel', 10);
    b.box(N.x - 14, b.ground(N.x - 14, N.z + 36), N.z + 36, 1.8, 0.8, 0.9, 0, PALETTE.wood, 'wood'); // the command post's map table
    // a battery of light field howitzers on the rise west of the road, laid on the pass
    for (let i = 0; i < 4; i++) {
      const gx = -150 + i * 22 + b.rng.range(-3, 3), gz = 735 + i * 3;
      fieldGun(b, gx, gz, PASS);
    }
    crates(b, -120, 760, 8);
  }

  // ======================== The brigade's rear north of the town ========================
  {
    const P = NORTH, px = rx(P.z);
    tent(b, px - 34, P.z - 18, 0.1);
    tent(b, px - 42, P.z - 16, 0.1);
    b.box(px - 30, b.ground(px - 30, P.z + 6), P.z + 6, 1.8, 0.8, 0.9, 0.2, PALETTE.wood, 'wood'); // the staff's map table
    fieldKitchen(b, px + 30, P.z + 14, 1.2, 0x5a5a3c);
    crates(b, px - 30, P.z + 26, 8);
    for (let i = 0; i < 10; i++) b.cylinder(px + 34 + (i % 5) * 0.7, b.ground(px + 34, P.z - 20), P.z - 20 + Math.floor(i / 5) * 0.7, 0.3, 0.3, 0.88, 0x4a4f3a, 'steel', 10);
  }

  plantPending(b);

  // ======================== Fields: balks and hedges, stooks and haystacks ========================
  // balks (miedze) with bushes along the strip boundaries, up and down the slopes
  for (const [hx, hz0, hz1] of [[-230, -260, -120], [-120, -200, -40], [180, -240, -60], [300, -200, -30], [-260, 380, 520], [-60, 380, 470], [220, 420, 540]]) {
    if (b.rng.next() < 0.85) hedge(b, hx, hz0, hx + b.rng.range(-8, 8), hz1, null);
  }
  hedge(b, -330, 440, -120, 430, PASS);
  for (let i = 0; i < 70; i++) {
    const x = b.rng.range(-760, 760), z = b.rng.range(-640, 640);
    if (T.forest(x, z) > 0.1 || T.farmland(x, z) < 0.5 || !freeSpot(x, z, 18, 20) || inFootprint(b, x, z, 6)) continue;
    if (Math.hypot(x - PASS.x, z - PASS.z) < 120 || Math.hypot(x - TOP.x, z - TOP.z) < 90) continue;
    if (b.rng.next() < 0.75) haystack(b, x, z, b.rng.range(0.8, 1.1));
    else b.tree(x, z, b.rng.range(7, 11), 'leaf'); // a lone pear or wild cherry on a balk
  }
  // willows and alders along the Skawa
  for (let i = 0; i + 1 < J.skawa.length; i++) {
    const a = J.skawa[i], c = J.skawa[i + 1], len = Math.hypot(c.x - a.x, c.z - a.z);
    const ux = (c.x - a.x) / len, uz = (c.z - a.z) / len;
    for (let d = 0; d < len; d += 8) {
      if (b.rng.next() > 0.6) continue;
      const s = b.rng.next() < 0.5 ? -1 : 1, o = J.skawaHalfWidth + b.rng.range(5, 12);
      const x = a.x + ux * d - uz * o * s, z = a.z + uz * d + ux * o * s;
      if (Math.abs(x) < 800 && Math.abs(z) < 800 && freeSpot(x, z, 6, 4)) b.tree(x, z, b.rng.range(6, 11), 'leaf');
    }
  }

  // ======================== Woods (beech, fir and spruce on the ridges) ========================
  for (let z = -800; z < 800; z += 11) {
    for (let x = -800; x < 800; x += 11) {
      const px = x + b.rng.range(-5, 5), pz = z + b.rng.range(-5, 5);
      const dens = T.forest(px, pz);
      if (dens <= 0.05 || b.rng.next() > dens) continue;
      if (!clearOf(px, pz, 8) || inFootprint(b, px, pz, 2) || roadDist(px, pz) < 5 || !treeFree(px, pz)) continue;
      const r = b.rng.next();
      const conifer = T.height(px, pz) > 55 ? 0.6 : 0.35; // fir and spruce higher up, beech below
      b.tree(px, pz, b.rng.range(13, 25), r < conifer ? 0 : r < 0.9 ? 1 : 2);
    }
  }

  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  w.finalize(b.trees, new Vector3(0, 40, 0));
  w.buildNav(2, 0.45);
  w.buildVehicleNav(4, 2.2);
  return {
    emplacements: guns,
    spawns: {
      [Faction.Poland]: [NORTH, SP.pl_town, SP.pl_hill, SP.pl_pass],
      [Faction.Germany]: [SOUTH, { x: SOUTH.x + 30, z: SOUTH.z + 10 }, { x: SOUTH.x - 30, z: SOUTH.z + 10 }],
    },
  };
}
