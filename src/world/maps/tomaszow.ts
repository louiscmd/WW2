// Tomaszów Lubelski, 17-20 September 1939: the Warsaw Armoured-Motorised Brigade (Col. Stefan Rowecki) and the
// infantry of the Kraków and Lublin Armies attack the German-held town to break through to the south.
//
// A compact, fictionalised version of the ground (not a survey). From the north: the Roztocze pine forest on
// its sandy plateau, cut by straight forest rides with stacks of cut timber, the brigade's assembly area in a
// clearing; the road from the north-west leaves the forest at a forester's lodge (gajówka) where the Germans
// keep an outpost (rifle pits along the edge, an MG covering the road into the trees, felled pines dragged
// half across it). South of the forest open strip fields, balks with wild pears, wayside crosses, run up the
// long north face of a bare sandy hill (grass, juniper, a few pines, blow-outs of white sand) which the Germans
// hold with their guns: a fire trench below the crest, machine-gun pits, a knocked-out 3.7 cm Pak. Behind the
// hill a wet meadow dip with a ditch, willows and alder clumps, culverts under the roads; then the town on its
// rise: wooden houses eaves-on to the streets, their yards, sheds, barns and gardens behind; the market square
// (rynek) closed by one- and two-storey brick houses with a few taller kamienice, a pump and old limes in it;
// east of the square the church of the Annunciation in its walled churchyard with a wooden belfry at the gate.
// The Luftwaffe bombed the town in the second week of September (much of it burnt) and the fighting of
// 17-18 September has holed more: there are ruins on the square and burnt plots in the streets. The Germans
// (4th Light Division) have barricaded the street mouths and sited machine guns at the square.
//
// Coordinates: x = east, z = south. The POLES attack from the north (negative z). Layout in
// src/sim/terrains/tomaszow.ts (TOMASZOW).
import { BoxGeometry, CylinderGeometry, Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { roadEdgeDistance, Vec2 } from '../../sim/terrain';
import { inRynek, TOMASZOW, TOMASZOW_ROADS, tomaszowRoadX } from '../../sim/terrains/tomaszow';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { buildingAsset } from '../models';
import { World } from '../world';
import { MapLayout, crates, EmplacementDef, gunNest } from './common';
import { burntCottage, cartBarricade, crater, fieldKitchen, foxhole, graves, haystack, sweepWell, tent, waysideCross, woodpile } from './kock';
import { cart, coverLine, poles, shrine } from './railwayTown';

type Fallback = (b: Builder, x: number, z: number, yaw: number) => void;

const T = TOMASZOW;
const NORTH = T.polishBase;
const SOUTH = T.germanBase;
const R = T.rynek;
/** The contract spawns and objectives (src/game/battles/tomaszow.ts): kept open, flat and free of buildings. */
const PL_FOB = { x: -150, z: -445 };
const PL_FOB2 = { x: -40, z: -215 };
const DE_EDGE = { x: -110, z: -330 };
const DE_HILL = { x: 40, z: -10 };
const DE_TOWN = { x: 30, z: 385 };
const rx = tomaszowRoadX;

const roadDist = (x: number, z: number): number => roadEdgeDistance(TOMASZOW_ROADS, x, z).d;

function half(id: string, fx: number, fz: number): { x: number; z: number } {
  const a = buildingAsset(id);
  return a ? { x: a.half.x, z: a.half.z } : { x: fx, z: fz };
}

/** A kit building, its _damaged variant when `damaged` (same footprint), the procedural stand-in if neither is loaded. */
function placeKit(b: Builder, id: string, damaged: boolean, x: number, z: number, yaw: number, fallback: Fallback): void {
  if (damaged && b.building(`${id}_damaged`, x, z, yaw)) return;
  if (!b.building(id, x, z, yaw)) fallback(b, x, z, yaw);
}

const fbCottage: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 10, 6.6, 2.8, 0xcfc7b0, PALETTE.roofThatch, 'wood');
const fbBrick: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 11, 7.5, 3, PALETTE.plaster, PALETTE.roofTile, 'brick');
const fbBarn: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 14, 8, 4.2, PALETTE.wood, PALETTE.roofThatch, 'wood');
const fbTown: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 12, 9, 5.5, 0xd8c48e, PALETTE.roofTile, 'brick');
const fbKam: Fallback = (b, x, z, yaw) => b.tenement(x, z, yaw, 16, 11, 3, 0xcdbf9e, 0x5a4a40);

const FALLBACK: Record<string, [Fallback, number, number]> = {
  pl_cottage_wood: [fbCottage, 5, 3.3],
  pl_cottage_brick: [fbBrick, 5.5, 3.75],
  pl_townhouse: [fbTown, 6, 4.5],
  pl_kamienica: [fbKam, 8, 5.5],
  pl_barn: [fbBarn, 7, 4],
};

/** Keep-clear spots (spawns, objectives, gun pits), with their radius. */
const KEEP: { x: number; z: number; r: number }[] = [
  { ...NORTH, r: 30 }, { ...SOUTH, r: 30 }, { ...PL_FOB, r: 16 }, { ...PL_FOB2, r: 16 }, { ...DE_EDGE, r: 16 },
  { ...DE_HILL, r: 16 }, { ...DE_TOWN, r: 16 },
  { x: T.forestEdge.x, z: T.forestEdge.z, r: 12 }, { x: T.hill.x, z: T.hill.z, r: 10 }, { x: R.x, z: R.z, r: 12 },
];
function clearOf(x: number, z: number, margin = 0): boolean {
  return KEEP.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + margin);
}

/** Inside (or within m of) a building footprint placed so far? */
function inFootprint(b: Builder, x: number, z: number, m: number): boolean {
  return b.footprints.some(([fx, fz, fw, fd, yaw]) => {
    const dx = x - fx, dz = z - fz, c = Math.cos(yaw), s = Math.sin(yaw);
    return Math.abs(dx * c - dz * s) < fw / 2 + m && Math.abs(dx * s + dz * c) < fd / 2 + m;
  });
}

/** A rectangle (half sizes hx, hz, turned by yaw) clear of the roads, the buildings so far and the keep-clear spots. */
function fits(b: Builder, x: number, z: number, hx: number, hz: number, yaw: number, roadM = 1.0): boolean {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const u of [-1, 0, 1]) {
    for (const v of [-1, 0, 1]) {
      const lx = u * (hx + 0.5), lz = v * (hz + 0.5);
      const px = x + lx * c + lz * s, pz = z - lx * s + lz * c;
      if (roadDist(px, pz) < roadM || inFootprint(b, px, pz, 0.6) || !clearOf(px, pz, 2) || inRynek(px, pz, -1)) return false;
    }
  }
  return true;
}

/** Orchard and garden trees wait until every building stands, so none grows through a neighbour's barn. */
const pending: [number, number, number][] = [];
function plantPending(b: Builder): void {
  for (const [x, z, h] of pending) if (!inFootprint(b, x, z, 1.2) && roadDist(x, z) > 2.5) b.tree(x, z, h, 'leaf');
  pending.length = 0;
}

// ------------------------------------------------------------------------------------------- road frames

/** A local frame on a road: origin on the centre line, local z along the road (direction of travel), local x across. */
interface Frame { x: number; z: number; yaw: number }

function lengthOf(pts: Vec2[]): number {
  let L = 0;
  for (let i = 0; i + 1 < pts.length; i++) L += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
  return L;
}

/** The frame at arc length s along a polyline. */
function frameAt(pts: Vec2[], s: number): Frame {
  let left = s;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    const L = Math.hypot(c.x - a.x, c.z - a.z);
    if (left <= L || i + 2 === pts.length) {
      const t = Math.min(1, Math.max(0, left / L));
      return { x: a.x + (c.x - a.x) * t, z: a.z + (c.z - a.z) * t, yaw: Math.atan2(c.x - a.x, c.z - a.z) };
    }
    left -= L;
  }
  return { x: pts[0].x, z: pts[0].z, yaw: 0 };
}

/** Arc length along a polyline of the point nearest to (x, z). */
function arcOf(pts: Vec2[], x: number, z: number): number {
  let best = Infinity, at = 0, acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    const vx = c.x - a.x, vz = c.z - a.z, L = Math.hypot(vx, vz);
    const t = Math.min(1, Math.max(0, ((x - a.x) * vx + (z - a.z) * vz) / (L * L)));
    const d = Math.hypot(a.x + vx * t - x, a.z + vz * t - z);
    if (d < best) { best = d; at = acc + t * L; }
    acc += L;
  }
  return at;
}

function framer(F: Frame): (lx: number, lz: number) => [number, number] {
  const c = Math.cos(F.yaw), s = Math.sin(F.yaw);
  return (lx, lz) => [F.x + lx * c + lz * s, F.z - lx * s + lz * c];
}

// ------------------------------------------------------------------------------------------- town plots

interface PlotOpts {
  id: string;
  damaged?: boolean;
  burnt?: boolean;
  /** A barn across the back of the yard (the plots at the edge of the town still farmed). */
  barn?: boolean;
}

/**
 * The houses along one side of a street, from arc length s0 to s1: each house eaves-on to the street, set a
 * little back behind a picket fence, the gate to the yard in the gap to the next house; a shed or a barn at the
 * back of the yard, a woodpile, the garden of fruit trees behind. Plot widths, setbacks and gaps vary.
 */
function street(b: Builder, pts: Vec2[], s0: number, s1: number, side: 1 | -1, roadHalf: number, pick: (i: number) => PlotOpts): void {
  let s = s0 + b.rng.range(0, 5);
  let i = 0;
  const toRoad = side > 0 ? -Math.PI / 2 : Math.PI / 2;
  while (s < s1) {
    const o = pick(i);
    const [fb, fx, fz] = FALLBACK[o.id] ?? FALLBACK.pl_cottage_wood;
    const h = half(o.id, fx, fz);
    const sc = s + h.x;
    if (sc + h.x > s1) break;
    const F = frameAt(pts, sc);
    const at = framer(F);
    const setback = roadHalf + b.rng.range(1.8, 4.5);
    const [cx, cz] = at(side * (setback + h.z), 0);
    const yaw = F.yaw + toRoad + b.rng.range(-0.035, 0.035);
    if (!fits(b, cx, cz, h.x, h.z, yaw)) {
      s += 3;
      continue;
    }
    i++;
    if (o.burnt) burntCottage(b, cx, cz, yaw + Math.PI / 2, Math.min(h.x * 2, 10.6), Math.min(h.z * 2, 7));
    else placeKit(b, o.id, !!o.damaged, cx, cz, yaw, fb);
    const gap = b.rng.range(3.5, 9);
    // picket fence along the street in the gap, the gate open; the boundary fence back to the yard
    const fl = side * (roadHalf + 1.2);
    if (gap > 5) b.fence(...at(fl, h.x + 3.2), ...at(fl, h.x + gap - 0.4));
    const back = setback + 2 * h.z;
    if (b.rng.next() < 0.7) b.fence(...at(fl, h.x + gap * 0.5), ...at(side * (back + 14), h.x + gap * 0.5));
    // the back of the yard: a barn or a shed, a woodpile against the house
    if (o.barn) {
      const bh = half('pl_barn', 7, 4);
      const [bx, bz] = at(side * (back + b.rng.range(6, 9) + bh.z), b.rng.range(-1, 2));
      if (fits(b, bx, bz, bh.x, bh.z, F.yaw + toRoad)) placeKit(b, 'pl_barn', !!o.damaged && b.rng.next() < 0.5, bx, bz, F.yaw + toRoad, fbBarn);
    } else if (b.rng.next() < 0.6) {
      const sw = b.rng.range(4.5, 6.5);
      const [sx, sz] = at(side * (back + b.rng.range(4, 6) + 1.8), b.rng.range(-h.x * 0.5, h.x * 0.5));
      if (fits(b, sx, sz, sw / 2, 1.8, F.yaw + toRoad)) b.house(sx, sz, F.yaw + toRoad + b.rng.range(-0.05, 0.05), sw, 3.6, 2.1, 0x7e6a50, PALETTE.roofThatch, 'wood');
    }
    if (!o.burnt && b.rng.next() < 0.6) {
      const [wx, wz] = at(side * (back + 1.2), b.rng.range(-h.x * 0.6, h.x * 0.6));
      if (!inFootprint(b, wx, wz, 0.3)) woodpile(b, wx, wz, F.yaw);
    }
    if (b.rng.next() < 0.3) {
      const [wx, wz] = at(side * (back + 3.5), h.x + gap * 0.5 + 1.5);
      if (!inFootprint(b, wx, wz, 1) && roadDist(wx, wz) > 2) sweepWell(b, wx, wz, F.yaw);
    }
    // the garden: plums, apples, cherries
    const gx = back + 12;
    for (let k = 0; k < 4; k++) {
      if (b.rng.next() < 0.35) continue;
      const [tx, tz] = at(side * (gx + b.rng.range(0, 14)), b.rng.range(-h.x, h.x));
      if (clearOf(tx, tz, 3)) pending.push([tx, tz, b.rng.range(4, 6.5)]);
    }
    s = sc + h.x + gap;
  }
}

/**
 * One frontage of the market square, from a to b along its edge, the fronts facing the square (yaw: the
 * fronts' direction). Brick houses shoulder to shoulder, a passage or a gateway between some of them, a few
 * taller kamienice; bomb- and shell-damaged houses, and here and there a burnt-out shell with rubble.
 */
function frontage(b: Builder, ax: number, az: number, bx: number, bz: number, yaw: number, damage: number): void {
  const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
  const ox = -Math.sin(yaw), oz = -Math.cos(yaw); // outward, away from the square
  let t = b.rng.range(0, 2);
  while (t < L) {
    const r = b.rng.next();
    const id = r < 0.5 ? 'pl_townhouse' : r < 0.66 ? 'pl_kamienica' : r < 0.86 ? 'pl_cottage_brick' : 'pl_cottage_wood';
    const [fb, fx, fz] = FALLBACK[id];
    const h = half(id, fx, fz);
    if (t + 2 * h.x > L) break;
    const tc = t + h.x;
    const cx = ax + ux * tc + ox * (1.2 + h.z), cz = az + uz * tc + oz * (1.2 + h.z);
    if (!fits(b, cx, cz, h.x, h.z, yaw, 0.6)) {
      t += 2;
      continue;
    }
    const roll = b.rng.next();
    if (roll < damage * 0.22) {
      // burnt out: the walls standing roofless, the rubble spilt onto the square
      b.ruin(cx, cz, yaw, h.x * 2, h.z * 2, b.rng.range(4, 7), id === 'pl_cottage_wood' ? 0x5a4a3a : PALETTE.plaster);
      const px = cx - ox * (h.z + 2.5), pz = cz - oz * (h.z + 2.5);
      if (!b.building('debris_rubble', px, pz, yaw + b.rng.range(-0.4, 0.4))) b.box(px, b.ground(px, pz) - 0.2, pz, 3, 0.7, 2, yaw, 0x8a7f6e, 'brick');
    } else {
      placeKit(b, id, roll < damage, cx, cz, yaw, fb);
      if (roll < damage && b.rng.next() < 0.4) {
        const px = cx - ox * (h.z + 1.8) + ux * b.rng.range(-h.x * 0.5, h.x * 0.5), pz = cz - oz * (h.z + 1.8) + uz * b.rng.range(-h.x * 0.5, h.x * 0.5);
        b.building(b.rng.next() < 0.5 ? 'debris_roof_tiles' : 'debris_wall_chunk', px, pz, b.rng.range(0, 6));
      }
    }
    t = tc + h.x + (b.rng.next() < 0.3 ? b.rng.range(2.5, 4.5) : b.rng.range(0.2, 0.8));
  }
}

// ------------------------------------------------------------------------------------------- props

/** A felled pine lying on the ground (axis along yaw), with its collider. */
function log(b: Builder, x: number, z: number, yaw: number, len: number, r: number): void {
  const g = b.ground(x, z);
  b.add(new CylinderGeometry(r, r * 1.15, len, 8), mat(0x5b4632), x, g + r, z, yaw, Math.PI / 2, 0);
  b.col.addBox(x, g + r, z, r, r, len / 2, yaw, 'wood', true, true);
}

/** A stack of cut pine (sąg) beside a forest ride, its length along yaw. */
function timberStack(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const len = b.rng.range(4, 6);
  const geom = new CylinderGeometry(0.16, 0.16, 2.2, 6);
  for (let row = 0; row < 4; row++) {
    for (let k = 0; k < 9 - row; k++) {
      const lx = (k - (8 - row) / 2) * 0.34;
      const lz = (len / 2) * (k % 2 ? 0.35 : -0.35);
      b.add(geom, mat(row % 2 ? 0x8a6a48 : 0x7a5c3e), x + lx * c + lz * s, g + 0.17 + row * 0.3, z - lx * s + lz * c, yaw, 0, Math.PI / 2);
    }
  }
  b.col.addBox(x, g + 0.6, z, 1.6, 0.6, len / 2, yaw, 'wood', true, true);
}

/** A knocked-out 3.7 cm Pak 36 in its pit: the shield, the barrel, the split trail, a wheel off. */
function wreckedPak(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const grey = 0x4b4f47;
  b.add(new BoxGeometry(1.6, 1.0, 0.06), mat(grey), x, g + 0.75, z, yaw, 0.25, 0.3);
  const [bx, bz] = at(0.2, 1.2);
  b.add(new CylinderGeometry(0.05, 0.07, 2.6, 8), mat(0x3a3d38), bx, g + 0.55, bz, yaw, Math.PI / 2 - 0.12, 0);
  for (const side of [-1, 1]) {
    const [tx, tz] = at(side * 0.6, -1.4);
    b.add(new BoxGeometry(0.12, 0.12, 2.2), mat(grey), tx, g + 0.2, tz, yaw + side * 0.35);
  }
  const [wx, wz] = at(0.9, 0.4);
  b.add(new CylinderGeometry(0.4, 0.4, 0.14, 12), mat(0x2a2a28), wx, g + 0.4, wz, yaw, 0, Math.PI / 2);
  const [w2x, w2z] = at(-1.7, 1.0);
  b.add(new CylinderGeometry(0.4, 0.4, 0.14, 12), mat(0x2a2a28), w2x, g + 0.08, w2z, yaw); // the wheel lying off
  b.col.addBox(x, g + 0.6, z, 0.9, 0.6, 0.4, yaw, 'steel', true, false);
}

/** The town pump on the square: a cast-iron column on a stone step, a trough. */
function pump(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  b.box(x, g - 0.2, z, 1.6, 0.35, 1.6, 0, 0x8c877c, 'concrete');
  b.cylinder(x, g + 0.15, z, 0.14, 0.18, 1.7, 0x2f3330, 'steel', 8);
  b.add(new BoxGeometry(0.06, 0.06, 0.6), mat(0x2f3330), x, g + 1.5, z + 0.3, 0, 0.5, 0);
  b.box(x, g - 0.1, z + 1.3, 1.4, 0.5, 0.6, 0, 0x7a776e, 'concrete');
}

/** A wooden belfry (dzwonnica) at a churchyard gate: a shingled tower on a log frame. */
function belfry(b: Builder, x: number, z: number, yaw: number): void {
  b.footprint(x, z, 4.2, 4.2, yaw);
  const g = b.ground(x, z) - 0.3;
  b.box(x, g, z, 4.2, 6.5, 4.2, yaw, 0x5e4a34, 'wood');
  b.box(x, g + 6.5, z, 3.4, 2.4, 3.4, yaw, 0x6b5640, 'wood');
  b.add(new CylinderGeometry(0.1, 3.3, 3.4, 4), mat(0x3f3a33), x, g + 8.9 + 1.7, z, yaw + Math.PI / 4);
  b.box(x, g + 12.6, z, 0.08, 1.1, 0.08, yaw, 0x2a2a2a, null);
}

/** A wayside cross of the Roztocze kind on a field balk, sometimes with a small fence round it. */
function fieldCross(b: Builder, x: number, z: number, yaw: number): void {
  waysideCross(b, x, z, yaw);
  if (b.rng.next() < 0.5) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
    b.fence(...at(-1.6, -1.6), ...at(1.6, -1.6));
    b.fence(...at(1.6, -1.6), ...at(1.6, 1.6));
    b.fence(...at(-1.6, -1.6), ...at(-1.6, 1.6));
  }
}

/** Trees and bushes along a field balk, leaving the roads and the keep-clear spots open. */
function balk(b: Builder, ax: number, az: number, bx: number, bz: number, every = 9): void {
  const len = Math.hypot(bx - ax, bz - az);
  for (let d = 0; d < len; d += b.rng.range(every * 0.6, every * 1.4)) {
    const x = ax + ((bx - ax) * d) / len + b.rng.range(-1, 1), z = az + ((bz - az) * d) / len + b.rng.range(-1, 1);
    if (roadDist(x, z) < 4 || !clearOf(x, z, 6) || inFootprint(b, x, z, 2)) continue;
    const r = b.rng.next();
    if (r < 0.25) b.tree(x, z, b.rng.range(7, 11), 'leaf'); // wild pear
    else if (r < 0.45) b.tree(x, z, b.rng.range(8, 13), 'birch');
    else b.tree(x, z, b.rng.range(2, 3.6), r < 0.75 ? 'leaf' : 'pine'); // blackthorn, juniper
  }
}

// ------------------------------------------------------------------------------------------- the map

export function buildTomaszow(w: World): MapLayout {
  const b = new Builder(w.scene, w.col, 1939_09_18);
  pending.length = 0;
  const guns: EmplacementDef[] = [];
  const t = w.terrain;
  const nestKeep = (g: EmplacementDef): void => { KEEP.push({ x: g.x, z: g.z, r: 4 }); };
  const KEEP0 = KEEP.length;

  // ======================== The forest edge: the forester's lodge and the German outpost ========================
  {
    const L = T.forestLodge;
    // the lodge faces the road (west), the barn and the yard behind it, the yard fenced
    const lh = half('pl_cottage_wood', 5, 3.3);
    placeKit(b, 'pl_cottage_wood', true, L.x, L.z, -Math.PI / 2, fbCottage);
    const bh = half('pl_barn', 7, 4);
    const bx = L.x + lh.z + 12 + bh.z;
    placeKit(b, 'pl_barn', false, bx, L.z + 4, -Math.PI / 2, fbBarn);
    b.fence(L.x - lh.z - 3, L.z - lh.x - 4, bx + bh.z + 2, L.z - lh.x - 4);
    b.fence(L.x - lh.z - 3, L.z + lh.x + 6, bx - bh.z - 2, L.z + lh.x + 6);
    sweepWell(b, L.x + lh.z + 5, L.z + lh.x + 2, 0.3);
    woodpile(b, L.x + lh.z + 1.2, L.z - 2, Math.PI / 2);
    for (let i = 0; i < 4; i++) timberStack(b, bx + bh.z + 8, L.z - 10 + i * 6.5, 0);
    shrine(b, rx(-400) + 6, -400, 0.2); // where the forest road comes out into the fields
  }
  // rifle pits along the edge facing into the trees, the MG covering the road where it comes out of the forest
  for (const [fx, fz] of [[-238, -378], [-214, -372], [-190, -380], [-170, -372], [-124, -366], [-104, -374], [-76, -368], [-52, -376]]) {
    foxhole(b, fx, fz, { x: fx, z: fz - 100 });
  }
  {
    const g = gunNest(b, 'mg34_lafette', -122, -366, { x: rx(-520), z: -520 }, 'Forest edge outpost: up the road into the forest');
    guns.push(g);
    nestKeep(g);
  }
  // felled pines dragged across the road inside the forest, pushed half aside by the first tanks
  {
    const z0 = -478, x0 = rx(z0);
    log(b, x0 - 10, z0, 1.25, 12, 0.24);
    log(b, x0 - 11, z0 + 3.5, 1.45, 11, 0.21);
    log(b, x0 + 10, z0 - 1.5, 1.9, 12, 0.23);
    log(b, x0 + 9, z0 + 3, 1.6, 9, 0.2);
  }
  // the Polish approach through the edge: shell holes from the German guns registering on the forest road
  for (let i = 0; i < 10; i++) {
    const x = b.rng.range(-260, -20), z = b.rng.range(-430, -340);
    if (clearOf(x, z, 6) && roadDist(x, z) > 3 && !inFootprint(b, x, z, 3)) crater(b, x, z, b.rng.range(1.5, 2.6));
  }

  // ======================== The hill north of the town ========================
  const H = T.hill;
  const threatN = { x: H.x - 60, z: H.z - 300 };
  // the fire trench below the crest (the "military crest": the whole north face in view), broken for the road
  const roadAtCrest = rx(-100);
  b.trench([{ x: roadAtCrest - 70, z: -96 }, { x: roadAtCrest - 48, z: -104 }, { x: roadAtCrest - 26, z: -99 }, { x: roadAtCrest - 10, z: -106 }], threatN);
  b.trench([{ x: roadAtCrest + 11, z: -112 }, { x: 12, z: -118 }, { x: 36, z: -113 }, { x: 58, z: -121 }, { x: 82, z: -116 }, { x: 104, z: -122 }, { x: 128, z: -110 }, { x: 150, z: -102 }], threatN);
  // machine guns in place of the Pak: one on the road, one in the centre over the open fields, one on the east
  // end over the Krasnobród road
  for (const [gx, gz, to, note] of [
    [roadAtCrest + 16, -124, { x: rx(-300), z: -300 }, 'Hill, west: down the road to the forest edge'],
    [64, -130, { x: -40, z: -380 }, 'Hill, centre: over the open fields to the forest'],
    [164, -136, 34, 'Hill, east: a forward pit on the slope, across the Krasnobród road'],
  ] as [number, number, Vec2 | number, string][]) {
    const g = gunNest(b, 'mg34_lafette', gx, gz, to, note);
    guns.push(g);
    nestKeep(g);
  }
  // a Pak 36 knocked out by the 7TPs' 37 mm in the first attack, its pit of sandbags
  {
    const px = 100, pz = -128;
    const yaw = Math.atan2(-60, -260);
    b.sandbags(px - 2.6, pz - 2.2, px + 2.6, pz - 2.4, threatN, 0.7);
    wreckedPak(b, px, pz, yaw);
    crater(b, px + 4, pz - 5, 1.8);
  }
  // rifle pits along the crest and the reverse slope, ammunition, the cable to the town
  for (let i = 0; i < 14; i++) {
    const x = b.rng.range(-70, 170), z = b.rng.range(-108, -70);
    if (roadDist(x, z) > 4 && clearOf(x, z, 4)) foxhole(b, x, z, threatN);
  }
  crates(b, DE_HILL.x + 20, DE_HILL.z - 8, 5);
  crates(b, H.x - 30, H.z + 12, 3);
  coverLine(b, -10, -70, 120, -70, threatN);
  // juniper and a few wind-bent pines on the sandy crest; a wayside cross on the top
  for (let i = 0; i < 70; i++) {
    const x = H.x + b.rng.range(-210, 210), z = H.z + b.rng.range(-110, 90);
    if (roadDist(x, z) < 4 || !clearOf(x, z, 5) || inFootprint(b, x, z, 2) || t.forest(x, z) > 0.2) continue;
    if (Math.abs(z + 112) < 10 && x > roadAtCrest - 80 && x < 160) continue; // the trench and the pits
    if (b.rng.next() < 0.8) b.tree(x, z, b.rng.range(1.4, 3), b.rng.next() < 0.7 ? 'pine' : 'leaf');
    else b.tree(x, z, b.rng.range(7, 13), 'pine');
  }
  fieldCross(b, H.x + 66, H.z + 14, 0.2);
  // the Polish preparation on the hill: the brigade's guns pitted the crest and the north face
  for (let i = 0; i < 22; i++) {
    const x = b.rng.range(-90, 190), z = b.rng.range(-190, -60);
    if (roadDist(x, z) > 3 && clearOf(x, z, 5) && !inFootprint(b, x, z, 3)) crater(b, x, z, b.rng.range(1.4, 2.4));
  }

  // ======================== The open fields between the forest and the hill ========================
  poles(b, rx(-380) + 6, -380, rx(-250) + 6, -250);
  poles(b, rx(-250) + 6, -250, rx(-130) + 6, -130);
  poles(b, rx(-130) + 6, -130, rx(60) + 6, 60);
  balk(b, -480, -300, -250, -282);
  balk(b, -470, -190, -180, -205);
  balk(b, 60, -300, 260, -268);
  balk(b, 250, -350, 420, -330);
  balk(b, -360, -360, -340, -150, 12);
  balk(b, 300, -120, 420, -60);
  fieldCross(b, rx(-300) - 7, -300, 0.1);
  fieldCross(b, -330, -205, 0.4);
  // the German guns on the Polish attack: shell holes across the fields in front of the hill
  for (let i = 0; i < 26; i++) {
    const x = b.rng.range(-300, 260), z = b.rng.range(-330, -200);
    if (roadDist(x, z) > 3 && clearOf(x, z, 5)) crater(b, x, z, b.rng.range(1.5, 2.8));
  }

  // ======================== The meadow dip: the ditch, willows, culverts ========================
  {
    let onRoad = -1;
    for (let x = -620; x <= 620; x += 6) {
      const z = T.dipZ(x);
      const near = roadDist(x, z) < 3.5;
      if (near) {
        if (onRoad < 0) onRoad = x;
        continue;
      }
      if (onRoad >= 0) {
        // a culvert under the road: concrete headwalls either side
        const cx = (onRoad + x - 6) / 2, cz = T.dipZ(cx);
        for (const s of [-1, 1]) {
          const hx = cx + s * 5.5, g = b.ground(hx, cz);
          b.box(hx, g - 0.4, cz, 0.4, 1.3, 2.6, 0, 0x8a877e, 'concrete');
        }
        onRoad = -1;
      }
      const yaw = Math.atan2(6, T.dipZ(x + 3) - T.dipZ(x - 3));
      b.add(new BoxGeometry(1.3, 0.04, 6.3), mat(0x34403a, { roughness: 0.15 }), x, b.ground(x, z) + 0.05, z, yaw);
      if (b.rng.next() < 0.22) {
        const o = (b.rng.next() < 0.5 ? -1 : 1) * b.rng.range(3, 6);
        if (roadDist(x, z + o) > 4) b.tree(x + b.rng.range(-2, 2), z + o, b.rng.range(5, 9), 'leaf'); // pollard willows
      }
    }
  }

  // ======================== The market square (rynek) ========================
  // German positions at the street mouths and barricades first (the plots keep clear of them): half of each
  // street closed (their own vehicles use the other half)
  {
    const g1 = gunNest(b, 'mg34_lafette', 60, 244, 310, 'North street mouth: over the gardens to the dip and the hill');
    // the west road: a sandbag wall across its south half, the MG behind it
    const wz = 289.7;
    // (riflemen behind the wall; the MG itself sits at the north-west edge of the town, where it sees over the
    // gardens: down the street the houses close every line of fire within 30 m)
    b.sandbags(-38, wz - 8, -38, wz - 4.5, { x: -200, z: 268 }, 1.1);
    const g2 = gunNest(b, 'mg34_lafette', -110, 240, 310, 'North-west edge of the town: over the gardens to the dip and the Józefów road');
    for (const g of [g1, g2]) {
      guns.push(g);
      nestKeep(g);
    }
    KEEP.push({ x: -38, z: wz - 4, r: 6 });
    cartBarricade(b, rx(214) - 7.5, 214, { x: rx(150), z: 150 });
    KEEP.push({ x: rx(214) - 7.5, z: 214, r: 8 });
    b.sandbags(147, 168, 153, 170, { x: 190, z: 0 }, 1.05);
    KEEP.push({ x: 150, z: 169, r: 5 });
  }
  const x0 = R.x - R.hx, x1 = R.x + R.hx, z0 = R.z - R.hz, z1 = R.z + R.hz;
  frontage(b, x0, z0, x1, z0, 0, 0.45); // north side, facing south (the side the shells came from)
  frontage(b, x1, z1, x0, z1, Math.PI, 0.3); // south side, facing north
  frontage(b, x0, z1, x0, z0, Math.PI / 2, 0.35); // west side, facing east
  frontage(b, x1, z0, x1, z1, -Math.PI / 2, 0.35); // east side, facing west
  // on the square: the pump, old limes, a stone figure, carts left by the refugees, German sandbags
  pump(b, R.x - 16, R.z + 18);
  for (const [lx, lz] of [[x0 + 9, z0 + 9], [x1 - 9, z1 - 10], [x0 + 10, z1 - 9]]) b.tree(lx, lz, b.rng.range(15, 19), 'leaf');
  shrine(b, R.x + 20, R.z - 16, 0);
  cart(b, R.x + 26, R.z + 20, 0.7, true, false);
  cart(b, R.x - 30, R.z - 6, 2.1, true, true);
  cart(b, R.x + 6, R.z + 30, 1.4, false, false);
  b.sandbags(R.x - 34, z0 + 10, R.x - 18, z0 + 10, { x: R.x - 26, z: 100 }, 1.05);
  b.sandbags(R.x + 18, z0 + 12, R.x + 32, z0 + 12, { x: R.x + 25, z: 100 }, 1.05);
  coverLine(b, x0 + 4, z0 + 6, x1 - 4, z0 + 6, { x: R.x, z: 100 });
  for (let i = 0; i < 4; i++) {
    const x = R.x + b.rng.range(-38, 38), z = R.z + b.rng.range(-30, 30);
    if (clearOf(x, z, 5) && !inFootprint(b, x, z, 3)) crater(b, x, z, b.rng.range(1.2, 1.9));
  }

  // ======================== The church of the Annunciation ========================
  {
    const C = T.church;
    KEEP.push({ x: C.x, z: C.z, r: 40 });
    // tower front to the west, toward the lane from the square
    placeKit(b, 'pl_church', false, C.x, C.z, -Math.PI / 2, (bb) => bb.church(C.x, C.z, Math.PI / 2));
    const cy0 = C.z - 27, cy1 = C.z + 27, cx0 = C.x - 30, cx1 = C.x + 28;
    const wallC = 0xa49c8c; // whitewashed fieldstone
    b.wall(cx0, cy0, cx1, cy0, 1.6, 0.6, wallC, 'concrete');
    b.wall(cx0, cy1, cx1, cy1, 1.6, 0.6, wallC, 'concrete', [[40, 44]]);
    b.wall(cx0, cy0, cx0, cy1, 1.6, 0.6, wallC, 'concrete', [[24, 30]]); // the gate on the lane
    b.wall(cx1, cy0, cx1, cy1, 1.6, 0.6, wallC, 'concrete', [[20, 24]]);
    belfry(b, cx0 + 4, C.z + 13, 0);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.25;
      const tx = C.x + Math.cos(a) * 25, tz = C.z + Math.sin(a) * 22;
      if (Math.abs(tz - C.z) < 6 && tx < C.x) continue;
      if (inFootprint(b, tx, tz, 2)) continue;
      b.tree(tx, tz, b.rng.range(16, 22), 'leaf'); // old limes
    }
    graves(b, C.x + 6, C.z - 23, C.x + 24, C.z - 13, () => false);
    graves(b, C.x + 6, C.z + 13, C.x + 24, C.z + 22, (x, z) => inFootprint(b, x, z, 1));
    coverLine(b, cx0 + 2, cy0 + 1, cx1 - 2, cy0 + 1, { x: C.x, z: C.z - 200 });
    // (outside the north wall: from inside, the wall stands higher than the gun's muzzle)
    const g = gunNest(b, 'mg34_lafette', cx0 + 16, cy0 - 5.6, 2, 'Outside the north wall of the churchyard: over the Krasnobród road and the dip');
    guns.push(g);
    nestKeep(g);
    // the presbytery and its garden south of the churchyard
    placeKit(b, 'pl_cottage_brick', false, C.x - 4, cy1 + 16, Math.PI, fbBrick);
  }

  // ======================== The streets: wooden houses, yards, gardens ========================
  const RD = TOMASZOW_ROADS.map((r) => r.points);
  const mix = (edge: number) => (i: number): PlotOpts => {
    const r = b.rng.next();
    const id = r < 0.72 ? 'pl_cottage_wood' : r < 0.9 ? 'pl_cottage_brick' : 'pl_townhouse';
    const d = b.rng.next();
    return { id, burnt: d < 0.13, damaged: d >= 0.13 && d < 0.38, barn: i >= edge && b.rng.next() < 0.6 };
  };
  // the north street (the road from the hill) between the dip and the square
  {
    const P = RD[0], s0 = arcOf(P, rx(165), 165), s1 = arcOf(P, rx(252), 252);
    street(b, P, s0, s1, 1, 2.5, mix(99));
    street(b, P, s0, s1, -1, 2.5, mix(99));
  }
  // the Krasnobród road coming in from the north-east
  {
    const P = RD[1], s0 = arcOf(P, 160, 120), s1 = arcOf(P, 114, 252);
    street(b, P, s0, s1, 1, 2.25, mix(99));
    street(b, P, s0, s1, -1, 2.25, mix(99));
  }
  // the long west road (from Józefów): wooden houses all the way, the outer ones still farming
  {
    const P = RD[2], s0 = arcOf(P, -230, 264), s1 = arcOf(P, 16, 292);
    street(b, P, s0, s1, 1, 2.25, mix(0));
    street(b, P, s0, s1, -1, 2.25, (i) => ({ ...mix(0)(i), barn: b.rng.next() < 0.5 }));
  }
  // the road out to Bełżec and Lwów
  {
    const P = RD[3], s0 = arcOf(P, 124, 336), s1 = arcOf(P, 360, 410);
    street(b, P, s0, s1, 1, 2.5, mix(5));
    street(b, P, s0, s1, -1, 2.5, mix(5));
  }
  // the south street toward the German rear
  {
    const P = RD[0], s0 = arcOf(P, rx(352), 352), s1 = arcOf(P, rx(470), 470);
    street(b, P, s0, s1, 1, 2.5, mix(4));
    street(b, P, s0, s1, -1, 2.5, mix(4));
  }
  // barns along the back lane behind the north frontage
  {
    const P = RD[7], L = lengthOf(P);
    for (let s = 6; s < L - 6; s += b.rng.range(18, 26)) {
      const F = frameAt(P, s), at = framer(F);
      const bh = half('pl_barn', 7, 4);
      const side = 1; // the lane runs east: local +x is its north side
      const [bx, bz] = at(side * (2.6 + 2 + bh.z), 0);
      const yaw = F.yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      if (fits(b, bx, bz, bh.x, bh.z, yaw)) placeKit(b, 'pl_barn', b.rng.next() < 0.3, bx, bz, yaw, fbBarn);
    }
  }
  // foxholes in the gardens on the north edge of the town
  for (let i = 0; i < 12; i++) {
    const x = b.rng.range(-80, 200), z = b.rng.range(170, 210);
    if (roadDist(x, z) > 3 && clearOf(x, z, 4) && !inFootprint(b, x, z, 2)) foxhole(b, x, z, { x, z: z - 100 });
  }
  plantPending(b);
  waysideCross(b, rx(160) + 6, 160, 0);
  waysideCross(b, -235, 258, 0.1);

  // ======================== Fields south of the town; balks, haystacks, lone pears ========================
  for (let i = 0; i < 60; i++) {
    const x = b.rng.range(-760, 760), z = b.rng.range(-330, 760);
    if (t.forest(x, z) > 0.1 || t.farmland(x, z) < 0.4) continue;
    if (roadDist(x, z) < 20 || !clearOf(x, z, 25) || inFootprint(b, x, z, 6)) continue;
    if (z > -230 && z < 60 && Math.abs(x - H.x) < 260) continue; // the hill's fields of fire
    if (b.rng.next() < 0.6) haystack(b, x, z, b.rng.range(0.85, 1.15));
    else b.tree(x, z, b.rng.range(7, 11), 'leaf');
  }
  balk(b, -520, 470, -150, 440);
  balk(b, 260, 520, 520, 560);
  balk(b, -300, 560, -260, 760, 12);
  fieldCross(b, rx(540) + 7, 540, 0);

  // ======================== The brigade's clearing in the forest (north) ========================
  {
    const N = NORTH;
    // the men's shelter-half tents under the trees at the edge of the clearing, the kitchen, the dump
    for (let i = 0; i < 8; i++) tent(b, N.x - 62 + (i % 4) * 6.5, N.z - 40 + Math.floor(i / 4) * 6, 0.1);
    fieldKitchen(b, N.x + 44, N.z - 22, 1.1, 0x5a5a3c);
    crates(b, N.x - 44, N.z + 30, 8);
    // the brigade ran short of petrol: the last drums, most of them empty
    for (let i = 0; i < 9; i++) {
      const dx = N.x + 50 + (i % 3) * 0.75, dz = N.z + 18 + Math.floor(i / 3) * 0.75;
      if (i === 4 || i === 7) b.cylinder(dx + 1.5, b.ground(dx, dz), dz, 0.3, 0.3, 0.88, 0x4a4f3c, 'steel', 10, { pitch: Math.PI / 2 });
      else b.cylinder(dx, b.ground(dx, dz), dz, 0.3, 0.3, 0.88, 0x4a4f3c, 'steel', 10);
    }
    b.box(N.x - 8, b.ground(N.x - 8, N.z - 34), N.z - 34, 1.8, 0.8, 0.9, 0, PALETTE.wood, 'wood'); // the brigade's map table
  }
  // forest rides: stacks of cut pine along them
  for (const P of [RD[5], RD[6]]) {
    const L = lengthOf(P);
    for (let s = 0; s < L; s += b.rng.range(30, 70)) {
      const F = frameAt(P, s);
      if (Math.abs(F.x) > 790 || Math.abs(F.z) > 790) continue;
      const side = b.rng.next() < 0.5 ? -1 : 1;
      const [px, pz] = framer(F)(side * b.rng.range(4.5, 5.5), 0);
      if (clearOf(px, pz, 10) && roadDist(px, pz) > 1.5) timberStack(b, px, pz, F.yaw);
    }
  }

  // ======================== German assembly area (south) ========================
  {
    const S = SOUTH;
    for (let i = 0; i < 8; i++) tent(b, S.x + 40 + (i % 4) * 7, S.z + 28 + Math.floor(i / 4) * 6, 0);
    crates(b, S.x - 36, S.z + 24, 8);
    fieldKitchen(b, S.x + 44, S.z - 6, 0.3, 0x4c5246);
    for (let i = 0; i < 6; i++) b.cylinder(S.x - 46 + (i % 3) * 0.7, b.ground(S.x - 46, S.z - 8), S.z - 8 + Math.floor(i / 3) * 0.7, 0.3, 0.3, 0.88, 0x3d4436, 'steel', 10);
    b.box(S.x - 6, b.ground(S.x - 6, S.z + 30), S.z + 30, 1.8, 0.8, 0.9, 0, PALETTE.wood, 'wood'); // the command post's map table
  }

  // ======================== The forests ========================
  for (let z = -800; z < 800; z += 10) {
    for (let x = -800; x < 800; x += 10) {
      const px = x + b.rng.range(-4.5, 4.5), pz = z + b.rng.range(-4.5, 4.5);
      const dens = t.forest(px, pz);
      if (dens <= 0.05 || b.rng.next() > dens) continue;
      if (!clearOf(px, pz, 8) || inFootprint(b, px, pz, 2) || roadDist(px, pz) < 4.5) continue;
      const r = b.rng.next();
      // Roztocze: Scots pine above all, birch at the edges, oak and beech in the southern woods and the dip
      const pine = pz > 400 ? 0.45 : Math.abs(pz - T.dipZ(px)) < 45 ? 0.1 : 0.8;
      b.tree(px, pz, b.rng.range(14, 26), r < pine ? 0 : r < pine + (1 - pine) * 0.5 ? 2 : 1);
    }
  }

  KEEP.length = KEEP0;
  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  w.finalize(b.trees, new Vector3(0, 30, 0));
  w.buildNav(2, 0.45);
  w.buildVehicleNav(4, 2.2);
  return {
    emplacements: guns,
    spawns: {
      [Faction.Poland]: [NORTH, PL_FOB, PL_FOB2],
      [Faction.Germany]: [SOUTH, DE_TOWN, DE_HILL],
    },
  };
}
