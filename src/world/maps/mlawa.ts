// Mława, 1-3 September 1939: the fortified Mława position of the Polish 20th Infantry Division (Col. Wilhelm
// Liszka-Lawicz) against the Panzer Division Kempf and the 11th and 61st Infantry Divisions from East Prussia.
//
// A compact, fictionalised version of the ground (not a survey). From the north: the German assembly area on the
// higher ground by the Nidzica road (tents, a battery of light field howitzers, the pioneers' park), woods on
// both flanks; the fields falling gently to the brook and its wet meadows (alders, haystacks, the road on a low
// dyke); the forward outpost village of Uniszki Zawadzkie on the dry rise south of the meadows, its farms along
// the street, some burnt, rifle pits and a ckm at its north edge; then the open field of fire the garrison
// cleared, two rows of railway rails driven into the ground at a slant toward the enemy, and the anti-tank
// ditch at the foot of the hills (a gentle counterscarp, a steep timber-revetted escarp) running the whole
// width of the front. Narrow gaps in the rails and in the revetment let the infantry through on foot; the only
// opening a tank can use is where the road crosses, and that is closed by a roadblock of rails in sockets and
// a timber barrier (src/game/battles/mlawa.ts lets the German pioneers blow it).
//
// On the Uniszki hill (west of the road) and the Rzęgnowo hill (east): reinforced-concrete bunkers with ckm
// embrasures, two of them with a steel observation cupola, connecting trenches, wire on the forward slope,
// ckm nests beside the bunkers. Behind the line the lanes to Rzęgnowo and west, Rzęgnowo village behind its
// hill, and on the rear hill the redoubt: the command shelter and two personnel shelters dug into the hill
// with trenches round them. At the south edge the north end of Mława: townhouses and tenements on the street,
// the railway station on the Warsaw-Gdańsk line, the division's reserve on the road.
//
// Coordinates: x = east, z = south (the Germans are at negative z). Layout in src/sim/terrains/mlawa.ts (MLAWA).
import { BoxGeometry, CylinderGeometry, Group, Mesh, Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { Vec2 } from '../../sim/terrain';
import { MLAWA, mlawaRoadX } from '../../sim/terrains/mlawa';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import type { Collider } from '../collision';
import { buildingAsset } from '../models';
import { World } from '../world';
import { MapLayout, crates, EmplacementDef, gunNest, railway } from './common';
import { burntCottage, crater, fieldKitchen, foxhole, haystack, sweepWell, tent, waysideCross, woodpile } from './kock';
import { cart, coverLine, hedge, poles, shrine } from './railwayTown';

type Fallback = (b: Builder, x: number, z: number, yaw: number) => void;

const M = MLAWA;
const NORTH = M.germanBase;
const SOUTH = M.polishBase;
const rx = mlawaRoadX;
const SP = M.spawns, ZN = M.zones;

const KEEP: { x: number; z: number; r: number }[] = [
  { ...NORTH, r: 28 }, { ...SOUTH, r: 28 },
  ...Object.values(SP).map((p) => ({ ...p, r: 16 })),
  { ...ZN.outposts, r: 12 }, { ...ZN.uniszki, r: 12 }, { ...ZN.redoubt, r: 10 },
];
function clearOf(x: number, z: number, margin = 0): boolean {
  return KEEP.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + margin);
}

/** Distance from a point to the nearest road centre line. */
function roadDist(x: number, z: number): number {
  let best = Infinity;
  for (const line of M.roads) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], c = line[i + 1];
      const vx = c.x - a.x, vz = c.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz)));
      best = Math.min(best, Math.hypot(a.x + vx * t - x, a.z + vz * t - z));
    }
  }
  return best;
}

/** Off the obstacle belt: the rail rows and the ditch (with a margin), where nothing else is built. */
function offBelt(x: number, z: number, margin = 4): boolean {
  const dz = z - M.ditchZ(x);
  return dz < M.railRows[M.railRows.length - 1] - margin || dz > 6 + margin;
}

/** Free ground for a prop: off the roads, the keep-clear spots, the brook and the obstacle belt. */
function freeSpot(x: number, z: number, road = 7, margin = 3): boolean {
  return roadDist(x, z) > road && clearOf(x, z, margin) && Math.abs(z - M.streamZ(x)) > 7 && offBelt(x, z) && Math.abs(z - M.railZ(x)) > 8;
}

function half(id: string, fx: number, fz: number): { x: number; z: number } {
  const a = buildingAsset(id);
  return a ? { x: a.half.x, z: a.half.z } : { x: fx, z: fz };
}

function place(b: Builder, id: string, x: number, z: number, yaw: number, fallback: Fallback): void {
  if (!b.building(id, x, z, yaw)) fallback(b, x, z, yaw);
}

/** A kit building, its _damaged variant when `damaged` (same footprint), the procedural stand-in if neither is loaded. */
function placeKit(b: Builder, id: string, damaged: boolean, x: number, z: number, yaw: number, fallback: Fallback): void {
  if (damaged && b.building(`${id}_damaged`, x, z, yaw)) return;
  place(b, id, x, z, yaw, fallback);
}

const fbCottage: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 10, 6.6, 2.8, 0xcfc7b0, PALETTE.roofThatch, 'wood');
const fbBrick: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 11, 7.5, 3, PALETTE.plaster, PALETTE.roofTile, 'brick');
const fbBarn: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 14, 8, 4.2, PALETTE.wood, PALETTE.roofThatch, 'wood');
const fbTown: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 12, 9, 5.5, 0xd8c48e, PALETTE.roofTile, 'brick');
const fbTenement: Fallback = (b, x, z, yaw) => b.tenement(x, z, yaw, 20, 12, 3, 0xc2b394, 0x5a4a40);
const fbStation: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 18, 9, 6.5, PALETTE.brick, PALETTE.roofTile, 'brick');

// ------------------------------------------------------------------------------------------- frames

/** A local frame on a road: origin on the centre line, local z along the road, local x across (+1 side). */
interface Frame { x: number; z: number; yaw: number }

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

/** Yaw that turns a model's local -z (the front of the bunkers) toward a point. */
function yawToward(x: number, z: number, t: Vec2): number {
  return Math.atan2(-(t.x - x), -(t.z - z));
}

function inFootprint(b: Builder, x: number, z: number, m: number): boolean {
  return b.footprints.some(([fx, fz, fw, fd, yaw]) => {
    const dx = x - fx, dz = z - fz, c = Math.cos(yaw), s = Math.sin(yaw);
    return Math.abs(dx * c - dz * s) < fw / 2 + m && Math.abs(dx * s + dz * c) < fd / 2 + m;
  });
}

const pending: [number, number, number][] = [];
function plantPending(b: Builder): void {
  for (const [x, z, h] of pending) if (!inFootprint(b, x, z, 1.2) && roadDist(x, z) > 5) b.tree(x, z, h, 'leaf');
  pending.length = 0;
}

// ------------------------------------------------------------------------------------------- farmsteads

interface FarmOpts {
  burnt?: boolean; damaged?: boolean; barnDamaged?: boolean; brick?: boolean; eaves?: boolean;
  orchard?: boolean; barn?: boolean; town?: boolean;
}

/**
 * One village plot (zagroda) beside a road, in the road's frame: the house set back behind a fence, gable-end
 * or eaves to the road, the yard beside it, the barn across the back, well and woodpile, the orchard behind.
 */
function farm(b: Builder, F: Frame, side: 1 | -1, o: FarmOpts = {}): void {
  const at = framer(F);
  const toRoad = side > 0 ? -Math.PI / 2 : Math.PI / 2;
  const setback = b.rng.range(5, 8.5);
  const id = o.town ? 'pl_townhouse' : o.brick ? 'pl_cottage_brick' : 'pl_cottage_wood';
  const h = o.town ? half(id, 6, 4.5) : half(id, o.brick ? 5.5 : 5, o.brick ? 3.75 : 3.3);
  const eaves = o.town || o.eaves;
  const ext = eaves ? h.z : h.x;
  const [cx, cz] = at(side * (setback + ext), 0);
  const yaw = F.yaw + (eaves ? toRoad : 0) + b.rng.range(-0.05, 0.05);
  if (o.burnt) burntCottage(b, cx, cz, F.yaw, Math.min(h.x * 2, 10.6), Math.min(h.z * 2, 7));
  else placeKit(b, id, !!o.damaged, cx, cz, yaw, o.town ? fbTown : o.brick ? fbBrick : fbCottage);
  const fl = side * 3.6;
  const along = eaves ? h.x : h.z;
  b.fence(...at(fl, -11), ...at(fl, along + 1.5));
  b.fence(...at(fl, along + 5.5), ...at(fl, 12));
  const bh = half('pl_barn', 7, 4);
  const back = setback + 2 * ext + b.rng.range(6, 10);
  if (o.barn !== false) {
    const [bx, bz] = at(side * (back + bh.z), b.rng.range(0, 5));
    placeKit(b, 'pl_barn', !!o.barnDamaged, bx, bz, F.yaw + toRoad, fbBarn);
  }
  if (b.rng.next() < 0.4) {
    const [sx, sz] = at(side * (setback + ext + b.rng.range(-1, 3)), along + 9.5);
    b.house(sx, sz, F.yaw + b.rng.range(-0.05, 0.05), b.rng.range(5, 7), 3.6, 2.1, 0x8a7356, PALETTE.roofThatch, 'wood');
  }
  if (b.rng.next() < 0.55) sweepWell(b, ...at(side * (setback + ext + b.rng.range(-2, 2)), along + 4.5), F.yaw + (side > 0 ? 0 : Math.PI));
  if (!o.burnt) woodpile(b, ...at(side * (setback + ext), -along - 0.7), F.yaw);
  if (b.rng.next() < 0.6) b.fence(...at(fl, -11.5), ...at(side * back, -11.5));
  const ox = back + 2 * bh.z + 5;
  if (o.orchard !== false) {
    for (let i = 0; i < 3; i++) for (let j = -1; j <= 1; j++) {
      if (b.rng.next() < 0.3) continue;
      const [tx, tz] = at(side * (ox + i * 6 + b.rng.range(-1, 1)), j * 7 + b.rng.range(-1, 1));
      if (clearOf(tx, tz, 2) && offBelt(tx, tz)) pending.push([tx, tz, b.rng.range(4.2, 6.2)]);
    }
  } else if (b.rng.next() < 0.7) {
    const [hx, hz] = at(side * (ox + 2), b.rng.range(-6, 6));
    if (clearOf(hx, hz, 3) && offBelt(hx, hz)) haystack(b, hx, hz, b.rng.range(0.85, 1.1));
  }
}

/** A row of plots along a road: [distance along, side, options]; plots that would land on a keep-clear spot are left out. */
function plots(b: Builder, road: Vec2[], list: [number, 1 | -1, FarmOpts][], margin = 8): void {
  for (const [d, side, o] of list) {
    const F = lineFrame(road, d);
    const [px, pz] = framer(F)(side * 16, 0);
    if (clearOf(px, pz, margin) && offBelt(px, pz, 12)) farm(b, F, side, o);
  }
}

// ------------------------------------------------------------------------------------------- the line

/**
 * A reinforced-concrete bunker of the Mława position facing `toward`: walls 1.2 m thick, a 1 m roof slab with
 * earth heaped on it, ckm embrasures in the front wall (openings in the collision: men inside fire through
 * them), the entrance at the back behind a blast wall, earth banked against the sides and the front.
 * kind 'cupola': a gun bunker with a steel observation cupola on the roof; 'cmd': the larger command shelter
 * with its cupola and periscope; 'shelter': a personnel shelter dug into the hill (no embrasures, a vent).
 */
function bunker(b: Builder, x: number, z: number, toward: Vec2, kind: 'gun' | 'cupola' | 'cmd' | 'shelter' = 'gun'): void {
  const big = kind === 'cmd' || kind === 'shelter';
  const w = big ? 9 : 6.4, d = big ? 7.5 : 5.6, t = 1.2, H = 2.3, R = 1.0;
  const yaw = yawToward(x, z, toward);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const wx = (lx: number, lz: number): number => x + lx * c + lz * s;
  const wz = (lx: number, lz: number): number => z - lx * s + lz * c;
  const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, 0]].map(([lx, lz]) => b.ground(wx(lx, lz), wz(lx, lz)));
  const g = Math.max(...corners) + 0.05, gMin = Math.min(...corners) - 0.5;
  const conc = 0x8f8b80, concDark = PALETTE.concreteDark, earth = PALETTE.earth;
  b.footprint(x, z, w + 1, d + 1, yaw);
  b.box(x, gMin, z, w, g - gMin, d, yaw, concDark, 'concrete'); // floor slab
  const wall = (lx: number, lz: number, bw: number, bd: number, y0: number, y1: number): void =>
    b.box(wx(lx, lz), y0, wz(lx, lz), bw, y1 - y0, bd, yaw, conc, 'concrete');
  // front wall with the embrasures (a shelter has none: a solid front)
  const fz = -d / 2 + t / 2, sill = g + 1.15, lintel = g + 1.6, ew = 0.9;
  const ems = kind === 'shelter' ? [] : kind === 'cmd' ? [-w / 3, w / 3] : [-w / 4, w / 4];
  if (ems.length) {
    wall(0, fz, w, t, gMin, sill);
    wall(0, fz, w, t, lintel, g + H);
    let from = -w / 2;
    for (const ex of ems) {
      wall((from + ex - ew / 2) / 2, fz, ex - ew / 2 - from, t, sill, lintel);
      from = ex + ew / 2;
    }
    wall((from + w / 2) / 2, fz, w / 2 - from, t, sill, lintel);
    for (const ex of ems) b.add(new BoxGeometry(ew + 0.6, 0.12, 0.5), mat(0x55534c), wx(ex, -d / 2 - 0.2), lintel + 0.06, wz(ex, -d / 2 - 0.2), yaw);
  } else wall(0, fz, w, t, gMin, g + H);
  // back wall with the entrance, side walls
  const bz = d / 2 - t / 2, door = w / 4, dw = 1.0;
  wall((-w / 2 + door - dw / 2) / 2, bz, door - dw / 2 + w / 2, t, gMin, g + H);
  wall((door + dw / 2 + w / 2) / 2, bz, w / 2 - door - dw / 2, t, gMin, g + H);
  wall(door, bz, dw, t, g + 2.0, g + H);
  for (const sx of [-1, 1]) wall(sx * (w / 2 - t / 2), 0, t, d - 2 * t, gMin, g + H);
  // roof slab, earth over it (a shelter is buried deeper: more earth, banked to the roof all round)
  b.box(x, g + H, z, w + 0.3, R, d + 0.3, yaw, conc, 'concrete');
  b.box(x, g + H + R, z, w + 1.2, kind === 'shelter' ? 0.9 : 0.55, d + 0.6, yaw, earth, 'earth', { params: { roughness: 1 } });
  for (const sx of [-1, 1]) {
    for (const [o, hh] of [[1.0, g + H + 0.6], [2.4, g + H - 0.6], [3.6, g + 0.9]] as const) {
      b.box(wx(sx * (w / 2 + o), 0.3), gMin, wz(sx * (w / 2 + o), 0.3), 1.4, hh - gMin, d + 1.2, yaw, earth, 'earth', { params: { roughness: 1 } });
    }
  }
  b.box(wx(0, -d / 2 - 1.1), gMin, wz(0, -d / 2 - 1.1), w + 4, (ems.length ? sill - 0.15 : g + H + 0.4) - gMin, 1.6, yaw, earth, 'earth', { params: { roughness: 1 } });
  // blast wall behind the entrance
  b.box(wx(door, d / 2 + 2.0), b.ground(wx(door, d / 2 + 2), wz(door, d / 2 + 2)) - 0.3, wz(door, d / 2 + 2.0), 2.6, 2.3, 0.6, yaw, conc, 'concrete');
  b.doorways.push({ x: wx(door, d / 2), z: wz(door, d / 2), nx: s, nz: c });
  // cover inside at each embrasure, facing out (the garrison mans the embrasures first)
  for (const ex of ems) b.cover.push({ x: wx(ex * 0.3, -0.4), y: g, z: wz(ex * 0.3, -0.4), nx: -s, nz: -c, claimedBy: -1, strong: true });
  if (!ems.length) b.cover.push({ x: wx(0, 0.4), y: g, z: wz(0, 0.4), nx: -s, nz: -c, claimedBy: -1, strong: true });
  // camouflage: garnished nets over the roof, young pines and brush round it
  for (const [lx, lz, r] of [[-w / 4, 0, 0.12], [w / 4, 0.4, -0.1]] as const) {
    b.add(new BoxGeometry(w * 0.7, 0.05, d + 1.4), mat(0x4f5634, { roughness: 1 }), wx(lx, lz), g + H + R + 0.62, wz(lx, lz), yaw, 0, r);
  }
  for (const [lx, lz] of [[-w / 2 - 4.5, -1], [w / 2 + 4.8, 1], [-w / 2 - 2, d / 2 + 3]]) {
    b.tree(wx(lx, lz), wz(lx, lz), b.rng.range(2.4, 4), b.rng.next() < 0.6 ? 'pine' : 'leaf');
  }
  const ry = g + H + R + (kind === 'shelter' ? 0.85 : 0.5);
  if (kind === 'cupola' || kind === 'cmd') {
    // the steel observation cupola (a low bell with vision slits) on the roof
    const cx = wx(-w / 4, -d / 4), cz = wz(-w / 4, -d / 4);
    b.cylinder(cx, ry, cz, 0.7, 0.9, 0.85, 0x4a4d48, 'steel', 14);
    b.add(new BoxGeometry(1.3, 0.1, 0.25), mat(0x111111), cx - s * 0.6, ry + 0.55, cz - c * 0.6, yaw);
  }
  if (kind === 'cmd') b.cylinder(wx(w / 4, 0), ry, wz(w / 4, 0), 0.07, 0.07, 1.3, 0x2a2a2a, null, 6); // periscope
  if (kind === 'shelter') b.cylinder(wx(w / 4, d / 6), ry, wz(w / 4, d / 6), 0.18, 0.2, 0.9, 0x55534c, null, 8); // air vent
}

/** An observation post: a sandbagged pit, a periscope on a stake, a field-telephone cable reel. */
function observationPost(b: Builder, x: number, z: number, toward: Vec2): void {
  const dx = toward.x - x, dz = toward.z - z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
  b.sandbags(x + ux * 1.8 - uz * 1.8, z + uz * 1.8 + ux * 1.8, x + ux * 1.8 + uz * 1.8, z + uz * 1.8 - ux * 1.8, toward, 0.7);
  for (const sd of [-1, 1]) b.sandbags(x + ux * 1.6 - sd * uz * 2, z + uz * 1.6 + sd * ux * 2, x - ux * 1.2 - sd * uz * 2, z - uz * 1.2 + sd * ux * 2, null, 0.7);
  const g = b.ground(x, z);
  b.cylinder(x, g, z, 0.04, 0.05, 1.5, 0x2a2a2a, null, 6);
  b.add(new BoxGeometry(0.12, 0.3, 0.12), mat(0x3a3a2e), x, g + 1.6, z);
  b.cylinder(x - ux * 2, g, z - uz * 2, 0.3, 0.3, 0.4, 0x3d3a2a, null, 10);
}

/** A field gun in battery (German le.FH 18 or the Polish 75 mm wz. 97): split trail, shield, barrel raised. */
function fieldGun(b: Builder, x: number, z: number, yaw: number, color: number): void {
  const g = b.ground(x, z), c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  b.box(x, g + 0.5, z, 1.6, 0.35, 1.0, yaw, color, 'steel');
  const [shx, shz] = at(0, -0.6);
  b.box(shx, g + 0.85, shz, 2.2, 1.3, 0.08, yaw, color, 'steel');
  for (const sd of [-1, 1]) {
    const [wx, wz] = at(sd * 0.95, 0);
    b.add(new CylinderGeometry(0.62, 0.62, 0.18, 14), mat(0x2b2b28), wx, g + 0.62, wz, yaw + Math.PI / 2, 0, Math.PI / 2);
    const [tx, tz] = at(sd * 0.7, 2.2);
    b.add(new BoxGeometry(0.22, 0.2, 3.6), mat(color), tx, g + 0.3, tz, yaw + sd * 0.25, -0.12, 0);
  }
  const [bx, bz] = at(0, -1.3);
  b.add(new CylinderGeometry(0.09, 0.12, 3.2, 10), mat(0x3b3f36), bx, g + 1.4, bz, yaw, -Math.PI / 2 + 0.35, 0);
  crates(b, ...at(1.5, 4.5), 3);
}

/**
 * Where a gun beside a bunker can see: walks the position forward (toward `toward`) and a little to either side
 * until the ground no longer masks the arc of fire within 150 m at the height of a man (the military crest),
 * and returns the first such spot or the best one found.
 */
function siteNest(b: Builder, x0: number, z0: number, toward: Vec2): Vec2 {
  const fx = toward.x - x0, fz = toward.z - z0, l = Math.hypot(fx, fz) || 1, ux = fx / l, uz = fz / l;
  const score = (x: number, z: number): number => {
    const y0 = b.ground(x, z) + 0.55;
    let clear = 0, n = 0;
    for (let a = -35; a <= 35; a += 7) {
      const r = (a * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
      const dx = ux * c - uz * s, dz = uz * c + ux * s;
      const ty = b.ground(x + dx * 150, z + dz * 150) + 1.0;
      let d = 150;
      for (let k = 3; k < 150; k += 3) {
        if (b.ground(x + dx * k, z + dz * k) > y0 + ((ty - y0) * k) / 150) { d = k; break; }
      }
      n++;
      clear += d > 80 ? 1 : d / 150;
    }
    return clear / n;
  };
  let best = { x: x0, z: z0 }, bestS = -1;
  for (let k = 0; k <= 40; k += 4) {
    for (const side of [0, -6, 6]) {
      const x = x0 + ux * k - uz * side, z = z0 + uz * k + ux * side;
      if (!freeSpot(x, z, 6, 3) || inFootprint(b, x, z, 3) || z - M.ditchZ(x) < 18) continue;
      const sc = score(x, z);
      if (sc >= 0.8) return { x, z };
      if (sc > bestS) { bestS = sc; best = { x, z }; }
    }
  }
  return best;
}

// ------------------------------------------------------------------------------------------- the obstacle belt

/** The x range [from, to] cut into pieces at most `seg` long, leaving out the gaps (x ranges). */
function pieces(from: number, to: number, gaps: [number, number][], seg: number): [number, number][] {
  const out: [number, number][] = [];
  const list = gaps.filter((g) => g[1] > from && g[0] < to).sort((a, c) => a[0] - c[0]);
  let x = from;
  for (const [g0, g1] of [...list, [to, to] as [number, number]]) {
    const end = Math.min(g0, to);
    if (end - x > 0.3) {
      const n = Math.ceil((end - x) / seg);
      for (let k = 0; k < n; k++) out.push([x + ((end - x) * k) / n, x + ((end - x) * (k + 1)) / n]);
    }
    x = Math.max(x, g1);
  }
  return out;
}

/** x where the road crosses the line `off` metres south of the ditch centre line. */
function roadCrossX(off: number): number {
  let x = rx(M.ditchZ(20) + off);
  for (let i = 0; i < 4; i++) x = rx(M.ditchZ(x) + off);
  return x;
}

/** Endpoints, centre, length and yaw of a straight piece of a line `off` metres off the ditch line. */
function seg(xa: number, xb: number, off: number): { ax: number; az: number; bx: number; bz: number; cx: number; cz: number; len: number; yaw: number } {
  const az = M.ditchZ(xa) + off, bz = M.ditchZ(xb) + off;
  return { ax: xa, az, bx: xb, bz, cx: (xa + xb) / 2, cz: (az + bz) / 2, len: Math.hypot(xb - xa, bz - az), yaw: Math.atan2(-(bz - az), xb - xa) };
}

const RAIL = mat(PALETTE.rail, { metalness: 0.6, roughness: 0.5 });
const railGeom = (): BoxGeometry => new BoxGeometry(0.13, 2.1, 0.11);

/**
 * The rows of rail obstacles: lengths of railway rail driven into the ground 1.15 m apart, 0.6 m deep, leaning
 * toward the enemy, the visible part about 1.4 m high (a tank that drives onto them hangs up on its belly).
 * One collider per 4 m of row (steel, 1.3 m high: no tank climbs it, the men go round), the gaps for the
 * infantry staggered between the two rows.
 */
function railRows(b: Builder): void {
  const G = M.crossingWidth / 2;
  M.railRows.forEach((off, r) => {
    const xr = roadCrossX(off);
    const gaps: [number, number][] = [[xr - M.roadGap, xr + M.roadGap], ...M.railCrossings[r].map((x): [number, number] => [x - G, x + G])];
    for (const [xa, xb] of pieces(M.railRowsX.from, M.railRowsX.to, gaps, 4)) {
      const p = seg(xa, xb, off);
      const g = Math.min(b.ground(p.ax, p.az), b.ground(p.bx, p.bz), b.ground(p.cx, p.cz));
      b.col.addBox(p.cx, g + 0.55, p.cz, p.len / 2, 0.75, 0.3, p.yaw, 'steel', true, false);
      const n = Math.max(1, Math.round(p.len / 1.15));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const x = p.ax + (p.bx - p.ax) * t + b.rng.range(-0.1, 0.1), z = p.az + (p.bz - p.az) * t + b.rng.range(-0.15, 0.15);
        const lean = -0.32 + b.rng.range(-0.08, 0.08); // top toward the north
        b.add(railGeom(), RAIL, x, b.ground(x, z) + 0.45, z, p.yaw + b.rng.range(-0.12, 0.12), lean, b.rng.range(-0.06, 0.06));
      }
    }
  });
}

/**
 * The anti-tank ditch: the cut is in the terrain (MLAWA.ditchZ, 2.7 m deep); here the timber revetment of the
 * steep escarp (south wall) from the bottom of the ditch to half a metre above the south lip, as one collider
 * per 4 m (a tank that drives into the ditch can not climb out on the Polish side), plank steps in the narrow
 * gaps where the infantry crosses, stakes on the lip.
 */
function antiTankDitch(b: Builder): void {
  const G = M.crossingWidth / 2, off = M.escarpOffset;
  const xr = roadCrossX(off);
  const gaps: [number, number][] = [[xr - M.roadGap, xr + M.roadGap], ...M.ditchCrossings.map((x): [number, number] => [x - G, x + G])];
  const plank = mat(0x5b4631), post = mat(PALETTE.woodDark);
  for (const [xa, xb] of pieces(-800, 800, gaps, 4)) {
    const p = seg(xa, xb, off);
    const bottom = Math.min(b.ground(xa, M.ditchZ(xa)), b.ground(xb, M.ditchZ(xb))) - 0.3;
    const lip = Math.max(b.ground(xa, M.ditchZ(xa) + 6), b.ground(xb, M.ditchZ(xb) + 6));
    const top = lip + 0.5;
    b.box(p.cx, bottom, p.cz, p.len + 0.04, top - bottom, 1.0, p.yaw, 0x5e4a33, 'earth', { params: { roughness: 1 } });
    // plank courses and posts on the face (visual)
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    const fx = p.cx + s * -0.52, fz = p.cz + c * -0.52; // the north face
    for (let y = bottom + 0.6; y < top; y += 0.5) b.add(new BoxGeometry(p.len, 0.06, 0.05), plank, fx, y, fz, p.yaw);
    b.add(new BoxGeometry(0.16, top - bottom, 0.16), post, fx, (top + bottom) / 2, fz, p.yaw);
  }
  // the crossings: a few plank steps down the counterscarp and up the escarp, a hand rope
  for (const x of M.ditchCrossings) {
    const z0 = M.ditchZ(x);
    for (const dz of [-5, -3.5, -2, 1, 2.2, 3.4]) {
      const z = z0 + dz;
      b.add(new BoxGeometry(1.6, 0.08, 0.35), plank, x, b.ground(x, z) + 0.05, z);
    }
    b.cylinder(x - 1.0, b.ground(x - 1.0, z0 + 4.6), z0 + 4.6, 0.06, 0.07, 1.1, PALETTE.woodDark, null, 6);
  }
}

/**
 * The roadblock where the road goes through the line: rails set in concrete sockets across the road on the
 * rail rows, and a barrier of timber cribs filled with earth and faced with rails in the gap of the ditch. Its
 * meshes are a group of their own and its colliders are kept, so the battle can blow it open
 * (openMlawaRoadblock): the one way through the line for a tank.
 */
export const mlawaRoadblock: { colliders: Collider[]; group: Group | null; points: Vec2[]; open: boolean } = {
  colliders: [], group: null, points: [], open: false,
};

function roadblock(w: World, b: Builder): void {
  const group = new Group();
  const R = mlawaRoadblock;
  R.colliders = [];
  R.points = [];
  R.open = false;
  const mesh = (geom: BoxGeometry | CylinderGeometry, color: number, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, params: object = {}): void => {
    const m = new Mesh(geom, mat(color, params));
    m.position.set(x, y, z);
    m.rotation.set(pitch, yaw, roll, 'YXZ');
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  };
  // rails in sockets across the road, on both rail rows
  for (const off of M.railRows) {
    const xr = roadCrossX(off);
    const p = seg(xr - M.roadGap - 0.2, xr + M.roadGap + 0.2, off);
    const g = Math.min(b.ground(p.ax, p.az), b.ground(p.bx, p.bz), b.ground(p.cx, p.cz));
    R.colliders.push(w.col.addBox(p.cx, g + 0.55, p.cz, p.len / 2, 0.75, 0.3, p.yaw, 'steel', true, false));
    R.points.push({ x: p.cx, z: p.cz });
    const n = Math.round(p.len / 1.1);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = p.ax + (p.bx - p.ax) * t, z = p.az + (p.bz - p.az) * t, gy = b.ground(x, z);
      mesh(new BoxGeometry(0.13, 1.5, 0.11), PALETTE.rail, x, gy + 0.75, z, p.yaw, -0.08, 0, { metalness: 0.6, roughness: 0.5 });
      mesh(new BoxGeometry(0.5, 0.08, 0.5), 0x7d7a72, x, gy + 0.02, z, p.yaw); // the socket
    }
  }
  // the barrier in the opening of the ditch, in line with the escarp
  {
    const off = M.escarpOffset, xr = roadCrossX(off);
    const p = seg(xr - M.roadGap - 0.6, xr + M.roadGap + 0.6, off);
    const g = Math.min(b.ground(p.ax, p.az), b.ground(p.bx, p.bz), b.ground(p.cx, p.cz)) - 0.2;
    const H = 2.2, T = 1.6; // thicker than a wall: shells crater it, they do not hole it
    R.colliders.push(w.col.addBox(p.cx, g + H / 2, p.cz, p.len / 2, H / 2, T / 2, p.yaw, 'wood', true, true));
    R.points.push({ x: p.cx, z: p.cz });
    mesh(new BoxGeometry(p.len, H * 0.85, T * 0.9), PALETTE.earth, p.cx, g + H * 0.42, p.cz, p.yaw, 0, 0, { roughness: 1 });
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    for (let l = -p.len / 2 + 0.4; l < p.len / 2; l += 0.9) {
      for (const face of [-1, 1]) {
        const fx = p.cx + c * l + s * face * T * 0.47, fz = p.cz - s * l + c * face * T * 0.47;
        mesh(new BoxGeometry(0.22, H, 0.22), PALETTE.woodDark, fx, g + H / 2, fz, p.yaw); // crib posts
      }
    }
    for (let y = 0.35; y < H; y += 0.45) {
      for (const face of [-1, 1]) mesh(new BoxGeometry(p.len, 0.2, 0.12), 0x5b4631, p.cx + s * face * T * 0.5, g + y, p.cz + c * face * T * 0.5, p.yaw);
    }
    // rails laid against the north face, leaning on the cribs
    for (let l = -p.len / 2 + 0.8; l < p.len / 2; l += 1.6) {
      const fx = p.cx + c * l - s * (T * 0.5 + 0.5), fz = p.cz - s * l - c * (T * 0.5 + 0.5);
      mesh(new BoxGeometry(0.13, 2.6, 0.11), PALETTE.rail, fx, g + 1.1, fz, p.yaw, 0.45, 0, { metalness: 0.6, roughness: 0.5 });
    }
  }
  w.scene.add(group);
  R.group = group;
}

/**
 * Blows the roadblock: its colliders are taken out, its meshes removed, the navigation grids rebuilt so the
 * tanks find the road through the line. Returns false if it was already open (or this is not the Mława map).
 */
export function openMlawaRoadblock(w: World): boolean {
  const R = mlawaRoadblock;
  if (R.open || !R.group) return false;
  R.open = true;
  for (const c of R.colliders) w.col.removeBox(c);
  R.group.removeFromParent();
  R.group.traverse((o) => (o as Mesh).geometry?.dispose());
  R.group = null;
  if (w.navVehicle) w.buildVehicleNav(w.navVehicle.cell, 2.2);
  if (w.nav) w.buildNav(w.nav.cell, 0.45);
  return true;
}

// ------------------------------------------------------------------------------------------- the map

export function buildMlawa(w: World): MapLayout {
  const b = new Builder(w.scene, w.col, 1939_09_01);
  pending.length = 0;
  const guns: EmplacementDef[] = [];

  // ======================== The obstacle belt: rails, ditch, roadblock ========================
  railRows(b);
  antiTankDitch(b);
  roadblock(w, b);

  // ======================== The meadows of the brook ========================
  // pollard willows and alders along the brook (not in rows: where they took), reeds in the pools
  for (let x = -790; x < 790; x += 6) {
    if (Math.abs(x - rx(M.streamZ(x))) < 14 || b.rng.next() > 0.5) continue;
    const z = M.streamZ(x) + (b.rng.next() < 0.5 ? -1 : 1) * b.rng.range(6, 14);
    if (freeSpot(x, z, 9, 4)) b.tree(x + b.rng.range(-2, 2), z, b.rng.range(5, 10), 'leaf');
  }
  const reed = mat(0x8c8a52, { roughness: 1 });
  for (let x = -790; x < 790; x += 3) {
    if (M.ford(x) > 0.4 || Math.abs(x - rx(M.streamZ(x))) < 8 || b.rng.next() < 0.4) continue;
    for (let k = 0; k < 5; k++) {
      const px = x + b.rng.range(-1.5, 1.5), pz = M.streamZ(x) + b.rng.range(-2.5, 2.5);
      if (b.ground(px, pz) > 0.4) continue;
      b.add(new BoxGeometry(0.05, b.rng.range(1.2, 2.0), 0.05), reed, px, Math.max(0, b.ground(px, pz)) + 0.75, pz, 0, b.rng.range(-0.2, 0.2), b.rng.range(-0.2, 0.2));
    }
  }
  // the culvert under the road dyke: a concrete pipe mouth on both sides
  {
    const cz = M.streamZ(rx(M.streamZ(25))), cx = rx(cz);
    for (const sd of [-1, 1]) {
      b.add(new CylinderGeometry(0.9, 0.9, 1.2, 12), mat(0x77756d), cx + sd * 5.2, 0.6, cz, 0, 0, Math.PI / 2);
      b.box(cx + sd * 5.6, -0.3, cz, 0.6, 2.0, 3.4, 0, 0x8a877d, 'concrete');
    }
  }
  // haystacks on the drier patches of the meadows
  for (let i = 0; i < 30; i++) {
    const x = b.rng.range(-760, 760), z = M.streamZ(x) + b.rng.range(-80, 70);
    if (!freeSpot(x, z, 14, 6) || Math.abs(z - M.streamZ(x)) < 14) continue;
    haystack(b, x, z, b.rng.range(0.85, 1.15));
    if (b.rng.next() < 0.3) haystack(b, x + b.rng.range(5, 9), z + b.rng.range(-4, 4), b.rng.range(0.8, 1));
  }
  // telegraph poles along the road (cut down by the garrison south of the village: they would mark the range)
  poles(b, rx(-640) + 7, -640, rx(-430) + 7, -430);
  poles(b, rx(-430) + 7, -430, rx(-240) + 7, -240);

  // ======================== Uniszki Zawadzkie: the forward outpost village ========================
  // The plots along the street west of the road and a few on the road itself. The outposts set fire to the farms
  // nearest the line to clear the field of fire; German shells have hit others.
  const street = M.roads[1];
  plots(b, street, [
    [24, 1, { damaged: true, orchard: false }],
    [30, -1, { brick: true, eaves: true }],
    [62, -1, { barnDamaged: true }],
    [70, 1, { burnt: true, orchard: false }],
    [104, 1, { damaged: true }],
    [112, -1, { eaves: true }],
    [146, 1, { burnt: true, barn: false }],
    [150, -1, { brick: true, damaged: true }],
    [188, -1, {}],
    [196, 1, { eaves: true, barnDamaged: true }],
    [232, 1, { orchard: false }],
    [240, -1, { brick: true }],
    [282, -1, { eaves: true }],
    [290, 1, { burnt: true }],
    [336, -1, {}],
    [382, 1, { damaged: true }],
  ]);
  {
    const road = M.roads[0];
    // plots on the main road north and south of the street (distance along the road to z)
    const at = (z: number): number => {
      let d = 0;
      for (let i = 0; i + 1 < road.length; i++) {
        const a = road[i], c = road[i + 1], len = Math.hypot(c.x - a.x, c.z - a.z);
        if (z <= c.z) return d + len * ((z - a.z) / (c.z - a.z));
        d += len;
      }
      return d;
    };
    plots(b, road, [
      [at(-252), -1, { eaves: true, damaged: true }],
      [at(-232), 1, {}],
      [at(-212), -1, { burnt: true, orchard: false }],
      [at(-158), 1, { brick: true, damaged: true, barnDamaged: true }],
    ]);
    shrine(b, rx(-178) + 6, -178, 0.1); // at the corner of the street
  }
  waysideCross(b, street[2].x + 3, street[2].z - 7, 0.2);
  sweepWell(b, ZN.outposts.x - 16, ZN.outposts.z - 12, 0.4);
  cart(b, lineFrame(street, 128).x + 1, lineFrame(street, 128).z + 4.5, 1.6, true, false);
  // the outposts: rifle pits along the north edge of the village above the meadows, a ckm over the road,
  // a cart barricade, sandbags at the farms
  for (const [fx, fz] of [[-200, -236], [-168, -238], [-132, -232], [-96, -238], [-70, -232], [-22, -246], [32, -250], [64, -246], [96, -242]]) {
    if (freeSpot(fx, fz, 5, 2)) foxhole(b, fx, fz, { x: fx, z: fz - 100 });
  }
  guns.push(gunNest(b, 'ckm_wz08', rx(-258) + 16, -258, { x: rx(-400), z: -400 }, 'Uniszki Zawadzkie outpost: over the road dyke and the meadows'));
  guns.push(gunNest(b, 'ckm_wz30', -150, -246, { x: -120, z: -380 }, 'Outpost west: the meadows and the fords of the brook'));
  coverLine(b, rx(-262) - 12, -262, rx(-262) - 4, -263, NORTH);
  b.sandbags(-112, -214, -102, -216, NORTH, 1.0);
  b.sandbags(18, -226, 28, -228, NORTH, 1.0);
  // the German approach: shell holes in the meadows and round the north edge of the village
  for (let i = 0; i < 24; i++) {
    const x = b.rng.range(-260, 200), z = b.rng.range(-300, -230);
    if (freeSpot(x, z, 6, 5) && !inFootprint(b, x, z, 3)) crater(b, x, z, b.rng.range(1.6, 2.8));
  }
  // the outposts' line back to the main position: a communication trench along the road verge
  b.trench([{ x: rx(-150) + 9, z: -150 }, { x: rx(-120) + 10, z: -120 }, { x: rx(-90) + 9, z: -90 }], NORTH);

  // ======================== The field of fire and the line on the hills ========================
  // The gun bunkers (two with cupolas), sited for flanking fire across the rails, the ditch and the road.
  const aim: Vec2[] = [
    { x: -140, z: -120 }, { x: -60, z: -130 }, { x: 10, z: -150 }, { x: 30, z: -110 }, { x: 40, z: -120 },
    { x: 300, z: -110 }, { x: 420, z: -120 },
  ];
  const kinds: ('gun' | 'cupola')[] = ['gun', 'cupola', 'gun', 'cupola', 'gun', 'gun', 'cupola'];
  M.bunkers.forEach((p, i) => bunker(b, p.x, p.z, aim[i], kinds[i]));
  const nest = (i: number, side: 1 | -1, spec: string, toward: Vec2, note: string): void => {
    const p = M.bunkers[i], a = aim[i];
    const yaw = yawToward(p.x, p.z, a), c = Math.cos(yaw), s = Math.sin(yaw);
    const at = siteNest(b, p.x + side * 11 * c, p.z - side * 11 * s, toward);
    guns.push(gunNest(b, spec, at.x, at.z, toward, note));
  };
  nest(0, -1, 'ckm_wz30', { x: -320, z: -60 }, 'Uniszki west bunker: along the ditch to the west');
  nest(1, 1, 'ckm_wz30', { x: -60, z: -40 }, 'Uniszki: across the rails in front of the hill');
  nest(2, 1, 'ckm_wz30', { x: rx(-40), z: -40 }, 'Uniszki road bunker: the roadblock and the road');
  nest(3, -1, 'ckm_wz08', { x: -40, z: -200 }, 'Uniszki east: over the field to the outpost village');
  nest(4, 1, 'ckm_wz30', { x: 120, z: -40 }, 'East of the road: across the rails toward the road');
  nest(5, -1, 'ckm_wz30', { x: 200, z: -30 }, 'Rzęgnowo hill west: flanking fire along the ditch to the road');
  nest(6, 1, 'ckm_wz08', { x: 560, z: -40 }, 'Rzęgnowo hill east: the ditch on the east flank');
  // connecting trenches behind the bunkers (gaps for the road and the lanes, clear of the assembly points)
  const trenchLine = (pts: Vec2[]): void => {
    let run: Vec2[] = [];
    const flush = (): void => {
      if (run.length > 1) b.trench(run, NORTH);
      run = [];
    };
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], c = pts[i + 1], n = Math.max(1, Math.round(Math.hypot(c.x - a.x, c.z - a.z) / 8));
      for (let k = 0; k <= n; k++) {
        if (k === 0 && i > 0) continue;
        const p = { x: a.x + ((c.x - a.x) * k) / n, z: a.z + ((c.z - a.z) * k) / n };
        if (roadDist(p.x, p.z) < 7 || !clearOf(p.x, p.z, 4) || inFootprint(b, p.x, p.z, 1) || guns.some((g) => Math.hypot(g.x - p.x, g.z - p.z) < 12)) flush();
        else run.push(p);
      }
    }
    flush();
  };
  trenchLine([{ x: -300, z: 92 }, { x: -262, z: 88 }, { x: -226, z: 92 }, { x: -190, z: 84 }, { x: -158, z: 82 }, { x: -120, z: 80 }]);
  trenchLine([{ x: -110, z: 82 }, { x: -84, z: 76 }, { x: -60, z: 80 }, { x: -34, z: 86 }, { x: -10, z: 96 }, { x: 14, z: 98 }]);
  trenchLine([{ x: 70, z: 112 }, { x: 96, z: 110 }, { x: 130, z: 112 }, { x: 170, z: 104 }, { x: 210, z: 100 }]);
  trenchLine([{ x: 330, z: 102 }, { x: 362, z: 100 }, { x: 400, z: 104 }, { x: 440, z: 98 }, { x: 490, z: 96 }, { x: 530, z: 102 }]);
  // rifle pits on the forward slope between the bunkers
  for (const [fx, fz] of [[-280, 58], [-196, 50], [-110, 44], [-34, 52], [62, 66], [160, 70], [236, 66], [300, 62], [420, 58], [520, 56]]) {
    if (freeSpot(fx, fz, 6, 2) && !inFootprint(b, fx, fz, 2)) foxhole(b, fx, fz, { x: fx, z: fz - 100 });
  }
  // barbed-wire belts on the slope between the ditch and the bunkers, broken by the lanes for the patrols
  const wire = (ax: number, bx: number, off: number): void => {
    const n = Math.max(1, Math.round((bx - ax) / 6));
    for (let k = 0; k < n; k++) {
      const x0 = ax + ((bx - ax) * k) / n, x1 = ax + ((bx - ax) * (k + 1)) / n;
      const z0 = M.ditchZ(x0) + off, z1 = M.ditchZ(x1) + off;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      if (roadDist(mx, mz) < 9 || !clearOf(mx, mz, 6) || guns.some((g) => Math.hypot(g.x - mx, g.z - mz) < 9) || inFootprint(b, mx, mz, 2)) continue;
      if (k % 7 === 3) continue; // a lane through the wire
      b.barbedWire(x0, z0, x1, z1);
    }
  };
  wire(-520, -10, 18);
  wire(40, 260, 20);
  wire(300, 560, 18);
  // observation posts: on the Uniszki hill crest and the Rzęgnowo hill
  observationPost(b, M.uniszkiHill.x - 30, M.uniszkiHill.z + 30, { x: -60, z: -200 });
  observationPost(b, M.rzegnowoHill.x + 10, M.rzegnowoHill.z + 34, { x: 400, z: -200 });
  // the field-telephone line from the redoubt to the hills
  poles(b, M.redoubt.x - 20, M.redoubt.z - 14, 60, 150);
  poles(b, 60, 150, -60, 140);
  poles(b, 120, 150, 330, 140);
  // shell holes and bomb craters round the bunkers and on the field in front (the attacks of 1 September)
  for (let i = 0; i < 80; i++) {
    const x = b.rng.range(-400, 560), z = b.rng.range(-200, 140);
    if (!freeSpot(x, z, 6, 4) || inFootprint(b, x, z, 4)) continue;
    const near = M.bunkers.some((p) => Math.hypot(p.x - x, p.z - z) < 60);
    if (near || b.rng.next() < 0.4) crater(b, x, z, b.rng.range(1.6, 3.6));
  }
  // a Panzer I knocked out in front of the rails in the first attack: its burnt-out hulk (scenery, a hard box)
  {
    const hx = -128, hz = M.ditchZ(-128) + M.railRows[M.railRows.length - 1] - 7;
    const g = b.ground(hx, hz), yaw = 0.35;
    b.box(hx, g + 0.35, hz, 2.1, 1.0, 4.3, yaw, 0x2d2b27, 'steel', { pitch: 0.06, roll: -0.08 });
    b.box(hx + 0.2, g + 1.35, hz - 0.2, 1.3, 0.55, 1.7, yaw + 0.5, 0x262421, 'steel');
    for (const sd of [-1, 1]) b.add(new BoxGeometry(0.35, 0.7, 4.5), mat(0x23201d), hx + sd * 1.05 * Math.cos(yaw), g + 0.4, hz - sd * 1.05 * Math.sin(yaw), yaw);
    crater(b, hx - 4, hz - 2, 1.8);
  }

  // ======================== Behind the line: the lanes, Rzęgnowo ========================
  plots(b, M.roads[2], [
    [404, -1, { eaves: true }],
    [430, 1, { damaged: true }],
    [462, -1, { brick: true }],
    [490, 1, { orchard: false }],
    [528, -1, { barnDamaged: true }],
    [560, 1, { eaves: true }],
    [598, -1, {}],
    [636, 1, { brick: true }],
    [676, -1, { orchard: false }],
    [712, 1, {}],
  ], 10);
  waysideCross(b, M.rzegnowo.x - 40, M.rzegnowo.z - 12, 0.2);
  shrine(b, M.rzegnowo.x + 30, M.rzegnowo.z + 4, 0.1);
  plots(b, M.roads[4], [
    [300, 1, {}],
    [342, -1, { brick: true }],
    [470, 1, { orchard: false }],
    [520, -1, {}],
  ], 10);
  // the Polish field battery behind the Uniszki hill (75 mm wz. 97), laid on the approach
  for (let i = 0; i < 4; i++) {
    const gx = -260 + i * 22 + b.rng.range(-2, 2), gz = 250 + i * 3;
    if (!freeSpot(gx, gz, 8, 4)) continue;
    fieldGun(b, gx, gz, yawToward(gx, gz, { x: -60, z: -300 }), 0x5d5c3d);
    b.berm(gx - 4, gz - 5, gx + 4, gz - 5, { x: gx, z: gz - 100 });
  }

  // ======================== The redoubt: the command shelters on the rear hill ========================
  {
    const R = M.redoubt;
    bunker(b, R.x + 6, R.z - 22, { x: R.x, z: R.z - 200 }, 'cmd');
    bunker(b, R.x - 40, R.z + 26, { x: R.x - 60, z: R.z - 200 }, 'shelter');
    bunker(b, R.x + 46, R.z - 2, { x: R.x + 100, z: R.z - 200 }, 'shelter');
    // the ckm first, so the trench lines leave them a gap (their crews come up from the rear)
    const at = siteNest(b, R.x - 30, R.z - 40, { x: 40, z: 150 });
    guns.push(gunNest(b, 'ckm_wz30', at.x, at.z, { x: 40, z: 150 }, 'Redoubt: down the road from the line'));
    const at2 = siteNest(b, R.x + 50, R.z - 30, { x: 260, z: 180 });
    guns.push(gunNest(b, 'ckm_wz08', at2.x, at2.z, { x: 260, z: 180 }, 'Redoubt east: the lane to Rzęgnowo'));
    trenchLine([{ x: R.x - 60, z: R.z - 10 }, { x: R.x - 40, z: R.z - 30 }, { x: R.x - 18, z: R.z - 42 }]);
    trenchLine([{ x: R.x + 26, z: R.z - 46 }, { x: R.x + 50, z: R.z - 36 }, { x: R.x + 70, z: R.z - 22 }]);
    trenchLine([{ x: R.x + 60, z: R.z + 28 }, { x: R.x + 30, z: R.z + 44 }, { x: R.x - 6, z: R.z + 50 }]);
    observationPost(b, R.x - 12, R.z - 40, { x: R.x, z: -100 });
    for (const [wa, wb] of [[[R.x - 90, R.z - 50], [R.x - 30, R.z - 72]], [[R.x - 10, R.z - 76], [R.x + 60, R.z - 66]], [[R.x + 76, R.z - 56], [R.x + 110, R.z - 20]]]) {
      b.barbedWire(wa[0], wa[1], wb[0], wb[1]);
    }
    crates(b, R.x - 8, R.z + 30, 6);
  }

  // ======================== The edge of Mława ========================
  // Townhouses and tenements on the street along the north edge of the town, cottages further out; the
  // railway station on the Warsaw-Gdańsk line east of the road; the division's reserve on the road north of it.
  {
    const R5 = M.roads[5];
    const junction = 524.4; // distance of the main road along the street
    let d = 360;
    while (d < 900) {
      for (const side of [-1, 1] as const) {
        if (b.rng.next() < 0.15) continue;
        const F = lineFrame(R5, d + b.rng.range(-2, 2));
        if (Math.abs(d - junction) < 16) continue;
        if (side < 0 && F.x > 196 && F.x < 310) continue; // the station forecourt
        const nearTown = Math.abs(d - junction) < 170;
        const id = nearTown ? (b.rng.next() < 0.35 && side < 0 ? 'pl_kamienica' : 'pl_townhouse') : b.rng.next() < 0.5 ? 'pl_cottage_brick' : 'pl_cottage_wood';
        const h = half(id, id === 'pl_kamienica' ? 10 : 6, id === 'pl_kamienica' ? 6 : 4.5);
        const [cx, cz] = framer(F)(side * (5 + h.z), 0);
        if (!clearOf(cx, cz, 10) || Math.abs(cz - M.railZ(cx)) < h.z + 6) continue;
        const yaw = F.yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
        const fb = id === 'pl_kamienica' ? fbTenement : id === 'pl_townhouse' ? fbTown : id === 'pl_cottage_brick' ? fbBrick : fbCottage;
        if (id === 'pl_kamienica') {
          if (!b.buildingLOD(id, cx, cz, yaw, () => fbTenement(b, cx, cz, yaw))) fbTenement(b, cx, cz, yaw);
        } else placeKit(b, id, b.rng.next() < 0.15, cx, cz, yaw, fb);
      }
      d += b.rng.range(17, 24);
    }
    // the station: on the north side of the line, its front to the street
    const sx = 250, st = half('pl_station', 9, 4.5);
    const sz = M.railZ(sx) - 5 - st.z;
    placeKit(b, 'pl_station', false, sx, sz, Math.PI, fbStation);
    const pz = M.railZ(sx) - 3.2;
    b.box(sx, b.ground(sx, pz) - 0.25, pz, 60, 0.55, 2.2, Math.atan2(-0.015, 1), 0x4e4a44, 'earth'); // the platform
    for (let i = 0; i < 3; i++) cart(b, sx - 30 + i * 4, sz - 14, 0.1 * i, i !== 1);
    poles(b, -400, M.railZ(-400) - 7, 600, M.railZ(600) - 7);
    // the level crossing: barriers raised
    const lz = M.railZ(rx(M.railZ(0)));
    for (const sd of [-1, 1]) {
      const bx = rx(lz) + sd * 4.5, bz = lz - sd * 7;
      b.cylinder(bx, b.ground(bx, bz), bz, 0.1, 0.12, 1.2, 0xd8d4c8, null, 6);
      b.add(new BoxGeometry(0.12, 6, 0.12), mat(0xc8c0b0), bx, b.ground(bx, bz) + 4.1, bz, 0, 0, sd * 0.12);
    }
  }
  // the railway, straight across the south edge
  railway(b, [{ x: -800, z: M.railZ(-800) }, { x: 800, z: M.railZ(800) }]);

  // ======================== The division's reserve at the north edge of the town ========================
  {
    const S = SOUTH, sx = rx(S.z);
    fieldKitchen(b, sx + 30, S.z - 12, 1.2, 0x5a5a3c);
    crates(b, sx - 32, S.z - 24, 8);
    for (let i = 0; i < 4; i++) cart(b, sx + 34 + i * 4, S.z + 22, 0, i % 2 === 0);
    // hitching rails for the horses of the divisional cavalry and the gun teams
    for (const [hx, hz] of [[sx - 56, S.z + 6], [sx - 56, S.z + 18]]) {
      for (let k = 0; k <= 6; k++) b.box(hx + k * 4, b.ground(hx + k * 4, hz), hz, 0.14, 1.3, 0.14, 0, PALETTE.woodDark, null);
      b.add(new BoxGeometry(24, 0.04, 0.04), mat(0x8a7a5a), hx + 12, b.ground(hx + 12, hz) + 1.2, hz);
    }
    // the division's anti-aircraft gun by the road, against the Ju 87s
    guns.push(gunNest(b, 'bofors_wz36', sx + 70, S.z - 60, 0, 'Divisional anti-aircraft battery: over the road and the redoubt'));
  }

  // ======================== German assembly area (north) ========================
  {
    const N = NORTH;
    for (let i = 0; i < 12; i++) tent(b, N.x - 90 + (i % 6) * 7 + b.rng.range(-1, 1), N.z - 44 + Math.floor(i / 6) * 7, b.rng.range(-0.1, 0.1));
    crates(b, N.x + 40, N.z - 30, 9);
    fieldKitchen(b, N.x - 46, N.z + 8, 0.3, 0x4c5246);
    for (let i = 0; i < 8; i++) b.cylinder(N.x + 52 + (i % 4) * 0.7, b.ground(N.x + 52, N.z - 10), N.z - 10 + Math.floor(i / 4) * 0.7, 0.3, 0.3, 0.88, 0x3d4436, 'steel', 10);
    // a battery of light field howitzers west of the road, laid on the Uniszki hill
    for (let i = 0; i < 4; i++) {
      const gx = -120 - i * 24 + b.rng.range(-3, 3), gz = -560 + i * 5;
      fieldGun(b, gx, gz, yawToward(gx, gz, { x: -80, z: 100 }), 0x4f5548);
      b.berm(gx - 4, gz + 6, gx + 4, gz + 6, { x: gx, z: gz + 100 });
    }
    // the pioneers' park: timber, explosives boxes, a pile of rails torn from the obstacles last night
    crates(b, N.x + 60, N.z + 40, 7);
    for (let i = 0; i < 6; i++) b.box(N.x + 76, b.ground(N.x + 76, N.z + 46) + i * 0.25, N.z + 46, 6, 0.25, 0.3, 0.02 * i, PALETTE.wood, i === 0 ? 'wood' : null);
    for (let i = 0; i < 7; i++) b.add(railGeom(), RAIL, N.x + 86 + b.rng.range(-1, 1), b.ground(N.x + 86, N.z + 40) + 0.1 + i * 0.12, N.z + 40 + b.rng.range(-0.6, 0.6), 0.1 * i, Math.PI / 2, 0);
    // MG 34s on the dry ground at the edge of the meadows, laid on the outpost village
    guns.push(gunNest(b, 'mg34_lafette', -110, M.streamZ(-110) - 60, { x: -100, z: -220 }, 'German MG 34 west of the road: the outposts in Uniszki Zawadzkie'));
    guns.push(gunNest(b, 'mg34_lafette', 150, M.streamZ(150) - 58, { x: 40, z: -230 }, 'German MG 34 east of the road: over the road dyke to the village'));
  }

  plantPending(b);
  // hedges and balks on the field boundaries north of the meadows and behind the line
  hedge(b, -520, -470, -300, -456, null);
  hedge(b, 200, -470, 380, -490, null);
  hedge(b, -360, 300, -120, 318, null);
  hedge(b, 300, 330, 520, 360, null);
  for (let i = 0; i < 40; i++) {
    const x = b.rng.range(-760, 760), z = b.rng.range(-720, 620);
    if (w.terrain.farmland(x, z) < 0.5 || !freeSpot(x, z, 20, 20) || inFootprint(b, x, z, 6)) continue;
    haystack(b, x, z, b.rng.range(0.85, 1.15));
  }

  // ======================== Woods ========================
  const t = w.terrain;
  for (let z = -800; z < 800; z += 11) {
    for (let x = -800; x < 800; x += 11) {
      const px = x + b.rng.range(-5, 5), pz = z + b.rng.range(-5, 5);
      const dens = t.forest(px, pz);
      if (dens <= 0.05 || b.rng.next() > dens) continue;
      if (!clearOf(px, pz, 8) || inFootprint(b, px, pz, 2) || roadDist(px, pz) < 5 || !offBelt(px, pz)) continue;
      const r = b.rng.next();
      const pine = pz > 200 ? 0.75 : 0.5; // the pine woods round Mława; mixed woods to the north
      b.tree(px, pz, b.rng.range(12, 24), r < pine ? 0 : r < 0.9 ? 1 : 2);
    }
  }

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
      [Faction.Poland]: [SOUTH, { x: SP.pl_redoubt.x, z: SP.pl_redoubt.z }, { x: SP.pl_line.x, z: SP.pl_line.z }],
      [Faction.Germany]: [NORTH, { x: NORTH.x + 30, z: NORTH.z - 10 }, { x: NORTH.x - 30, z: NORTH.z - 10 }],
    },
  };
}
