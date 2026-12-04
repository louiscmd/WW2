// Wizna, 7-10 September 1939: "the Polish Thermopylae". Capt. Władysław Raginis' ~720 men in a line of
// concrete bunkers on the low hills south of the Narew against Guderian's XIX Army Corps.
//
// A compact, fictionalised version of the ground (not a survey). From the north: the German assembly area on
// the dry sandy ground (tents, a battery of light field howitzers, the engineers' park), then the wet meadows
// of the Narew cut by drainage ditches, with willows along the ditches, reed beds, haystacks on the drier
// patches and the raised causeway of the Łomża road running to the river. The road bridge at Wizna has been
// blown by the Polish sappers: the two shore spans still stand on their piers, the middle span hangs broken
// into the water. Beside it the German engineers have thrown a pontoon bridge (deck on a line of pontoons,
// ramps at both ends) that carries men and vehicles. On the south bank, Wizna on its low rise west of the
// road: the street of timber and brick cottages, barns and orchards behind, the church on the river side.
// A Polish outpost of rifle pits holds the south bank by the crossing.
//
// South of the bank the ground climbs to the ridge: six reinforced-concrete gun bunkers (heavy boxes with
// 1.2 m walls, embrasures to the north, an entrance at the back behind a blast wall, earth heaped over the
// roof and against the sides, camouflage nets and brush), the larger command bunker with its observation
// cupola on Góra Strękowa, connecting trenches, belts of barbed wire on the forward slope, ckm nests beside
// the bunkers, observation posts on the flank hills. Ju 87s and the German guns have cratered the forward
// slope round the bunkers. Behind the ridge the farms of Góra Strękowa along the lane, and the pine wood with
// the battalion reserve.
//
// Coordinates: x = east, z = south (the Germans are at negative z). Layout in src/sim/terrain.ts (WIZNA).
import { BoxGeometry, CylinderGeometry, Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { Vec2, WIZNA, wiznaRoadX } from '../../sim/terrain';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { buildingAsset } from '../models';
import { World } from '../world';
import { MapLayout, crates, EmplacementDef, gunNest } from './common';
import { burntCottage, crater, fieldKitchen, foxhole, haystack, sweepWell, tent, waysideCross, woodpile } from './kock';
import { cart, coverLine, hedge, poles, shrine } from './railwayTown';

type Fallback = (b: Builder, x: number, z: number, yaw: number) => void;

const W = WIZNA;
const NORTH = W.germanBase;
const SOUTH = W.polishBase;
const GORA = W.goraStrekowa;
/** The contract spawns and capture zones (src/game/campaign.ts): kept open, flat and free of buildings. */
const DE_FOB = { x: 40, z: -60 };
const DE_FOB2 = { x: -60, z: 40 };
const PL_BUNKERS = { x: -60, z: 170 };
const PL_GORA = { x: 150, z: 290 };
const PL_BANK = { x: -10, z: -50 };
const Z_BRIDGEHEAD = { x: 30, z: -105 };
const Z_BUNKERS = { x: -90, z: 110 };
const rx = wiznaRoadX;

const KEEP: { x: number; z: number; r: number }[] = [
  { ...NORTH, r: 28 }, { ...SOUTH, r: 28 }, { ...DE_FOB, r: 16 }, { ...DE_FOB2, r: 16 }, { ...PL_BUNKERS, r: 16 },
  { ...PL_GORA, r: 16 }, { ...PL_BANK, r: 16 }, { ...Z_BRIDGEHEAD, r: 12 }, { ...Z_BUNKERS, r: 12 },
];
function clearOf(x: number, z: number, margin = 0): boolean {
  return KEEP.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + margin);
}

/** Distance from a point to the nearest road (terrain WIZNA.roads centre lines). */
function roadDist(x: number, z: number): number {
  let best = Infinity;
  for (const line of W.roads) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], c = line[i + 1];
      const vx = c.x - a.x, vz = c.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz)));
      best = Math.min(best, Math.hypot(a.x + vx * t - x, a.z + vz * t - z));
    }
  }
  return best;
}

/** Free ground for a prop: off the roads, out of the keep-clear spots, off the river. */
function freeSpot(x: number, z: number, road = 7, margin = 3): boolean {
  return roadDist(x, z) > road && clearOf(x, z, margin) && Math.abs(z - W.riverZ(x)) > W.riverHalfWidth + 3;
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
const fbManor: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 20, 11, 6, PALETTE.plaster, PALETTE.roofTile, 'brick');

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
      if (clearOf(tx, tz, 2)) pending.push([tx, tz, b.rng.range(4.2, 6.2)]);
    }
  } else if (b.rng.next() < 0.7) {
    const [hx, hz] = at(side * (ox + 2), b.rng.range(-6, 6));
    if (clearOf(hx, hz, 3)) haystack(b, hx, hz, b.rng.range(0.85, 1.1));
  }
}

// ------------------------------------------------------------------------------------------- bridges

/**
 * Earth approach ramp at one end of a deck (as on the Bzura bridge): the ground under a 7 m road crest is
 * raised to the deck top at the deck end, sloping down to the bank over `len` metres, the sides falling away
 * over 4.5 m. Only raises the ground. dir = -1 for the north end, +1 for the south end.
 */
function ramp(w: World, x: number, zc: number, halfLen: number, dir: -1 | 1, len: number, top: number, under = 3): void {
  const c = w.col, t = c.terrain;
  const bank = c.heightAt(x, zc + dir * (halfLen + len));
  for (let j = 0; j < c.rows; j++) {
    const z = t.minZ + j * c.cell;
    const k = (z - zc) * dir - halfLen;
    if (k < -under || k > len + 4) continue;
    const crest = top - (top - bank) * Math.min(1, Math.max(0, k) / len);
    for (let i = 0; i < c.cols; i++) {
      const dx = Math.abs(t.minX + i * c.cell - x);
      if (dx > 8) continue;
      const idx = j * c.cols + i;
      const old = c.heights[idx];
      let h = dx <= 3.5 ? crest : crest - (crest - old) * Math.min(1, (dx - 3.5) / 4.5);
      if (k > len) h = h - (h - old) * ((k - len) / 4);
      if (h > old) c.heights[idx] = h;
    }
  }
}

/**
 * The blown road bridge at Wizna: concrete abutments on both banks (the causeway runs up to them), two river
 * piers, the shore spans still standing on steel girders, the middle span blown, its two halves hanging from
 * the piers into the water in a broken V. Men can walk out on the stubs; nothing crosses.
 */
function blownBridge(b: Builder, w: World): void {
  const x = W.bridge.x, zc = W.riverZ(x);
  const HALF = W.riverHalfWidth + 1.5, TOP = 2.75;
  // (filled under the abutments too, so there is no hollow between the causeway and the shore span)
  ramp(w, x, zc, HALF, -1, 10, TOP, 9);
  ramp(w, x, zc, HALF, 1, 10, TOP, 9);
  const conc = 0x8d8a80, steel = 0x3e4244;
  for (const dir of [-1, 1]) {
    const az = zc + dir * (HALF - 1.5);
    b.box(x, -3.4, az, 8.5, TOP - 0.45 + 3.4, 3, 0, conc, 'concrete'); // abutment
    for (const s of [-1, 1]) b.box(x + s * 5.2, -1.5, az + dir * 2.5, 2, TOP + 1, 6, 0, conc, 'concrete'); // wing walls
  }
  const pierZ = [zc - 10, zc + 10];
  for (const pz of pierZ) {
    b.box(x, -3.6, pz, 7.2, TOP - 0.45 + 3.6, 2.2, 0, conc, 'concrete');
    b.add(new CylinderGeometry(0.01, 1.1, 1.6, 4), mat(conc), x, -0.2, pz - Math.sign(pz - zc) * 0.2, Math.PI / 4); // cutwater
  }
  // the standing shore spans: deck, kerbs, girders, railings
  for (const dir of [-1, 1] as const) {
    const z0 = zc + dir * (HALF - 3), z1 = zc + dir * 10;
    const mz = (z0 + z1) / 2, L = Math.abs(z1 - z0) + 1.2;
    b.box(x, TOP - 0.45, mz, 6.4, 0.45, L, 0, 0x6e6b63, 'concrete');
    for (const s of [-1, 1]) {
      b.box(x + s * 2.6, TOP - 1.4, mz, 0.4, 0.95, L, 0, steel, 'steel');
      b.box(x + s * 3.05, TOP, mz, 0.12, 1.0, L, 0, steel, 'steel', { opaque: false });
      b.box(x + s * 3.05, TOP, mz, 0.3, 0.25, L, 0, 0x7a776f, 'concrete');
    }
    // the torn edge of the deck, curled up with the reinforcing bars: nothing drives off the end into the river
    b.box(x, TOP - 0.2, z1 - dir * 0.4, 6.2, 1.1, 0.7, 0, 0x5e5b53, 'concrete');
  }
  // the blown middle span: two halves torn at the centre, hinged on the piers, ends in the water
  const gap = 10, drop = TOP + 1.4, len = Math.hypot(gap, drop);
  const pitch = Math.atan2(drop, gap);
  for (const dir of [-1, 1]) {
    const mz = zc + dir * gap / 2, my = TOP - drop / 2 - 0.3;
    b.add(new BoxGeometry(6.2, 0.45, len), mat(0x66635b), x + dir * 0.4, my, mz, dir * 0.05, -dir * pitch, dir * 0.08);
    for (const s of [-1, 1]) b.add(new BoxGeometry(0.4, 0.9, len), mat(steel), x + s * 2.6 + dir * 0.4, my - 0.6, mz, dir * 0.05, -dir * pitch, dir * 0.08);
    // a twisted railing hanging off the broken edge
    b.add(new BoxGeometry(0.1, 0.1, 6), mat(steel), x + 3.3, TOP - 2.4, zc + dir * 3.5, 0.4 * dir, 1.0 * dir, 0.3);
    // the part of the wreck that breaks the surface: cover for a swimmer, nothing more
    b.col.addBox(x, -0.4, zc + dir * 2, 3, 0.9, 1.8, 0, 'steel', true, true);
  }
  // rubble from the demolition on the bank by the south abutment
  for (let i = 0; i < 6; i++) {
    const px = x + b.rng.range(-7, 7) + (i % 2 ? 9 : -9), pz = zc + HALF + b.rng.range(2, 10);
    b.box(px, b.ground(px, pz) - 0.2, pz, b.rng.range(0.8, 1.8), b.rng.range(0.5, 1.0), b.rng.range(0.8, 1.6), b.rng.range(0, 3), conc, 'concrete');
  }
}

/**
 * The German pontoon bridge: a timber deck on balks over a line of steel pontoons across the channel, earth
 * ramps at both ends onto the sappers' track. Walkable and drivable: the deck is a solid box over deep water.
 */
function pontoonBridge(b: Builder, w: World): void {
  const x = W.pontoon.x, zc = W.riverZ(x);
  const HALF = W.riverHalfWidth + 3, TOP = 1.15, WIDTH = 7;
  // (the ramps filled in under the deck ends too: no wedge of shallows under the deck for men to wander into)
  ramp(w, x, zc, HALF, -1, 9, TOP, 9);
  ramp(w, x, zc, HALF, 1, 9, TOP, 9);
  b.box(x, TOP - 0.35, zc, WIDTH, 0.35, 2 * HALF, 0, 0x6a5640, 'wood');
  // the planks across, the wheel guards (Rödelbalken) along the edges
  for (let dz = -HALF + 0.6; dz < HALF; dz += 1.2) b.add(new BoxGeometry(WIDTH - 0.1, 0.04, 1.1), mat(0x75604a), x, TOP + 0.01, zc + dz);
  for (const s of [-1, 1]) b.box(x + s * (WIDTH / 2 - 0.15), TOP, zc, 0.25, 0.22, 2 * HALF, 0, PALETTE.woodDark, null);
  // pontoons under the deck, across the stream, every 6.5 m; a guard rope on stanchions
  for (let dz = -HALF + 6; dz <= HALF - 6; dz += 6.5) {
    b.add(new BoxGeometry(7.4, 1.1, 1.9), mat(0x4b5047, { roughness: 0.6 }), x, 0.15, zc + dz);
    b.add(new BoxGeometry(7.6, 0.12, 2.0), mat(0x3a3e37), x, 0.75, zc + dz);
    for (const s of [-1, 1]) b.add(new BoxGeometry(0.08, 1.0, 0.08), mat(0x3a3e37), x + s * (WIDTH / 2 + 0.2), TOP + 0.5, zc + dz);
  }
  for (const s of [-1, 1]) b.add(new BoxGeometry(0.03, 0.03, 2 * HALF - 10), mat(0x8a7a5a), x + s * (WIDTH / 2 + 0.2), TOP + 0.95, zc);
  // anchor cables upstream (east: the Narew flows west here)
  for (let dz = -HALF + 9; dz <= HALF - 9; dz += 13) b.add(new BoxGeometry(14, 0.03, 0.03), mat(0x2a2a2a), x + 7.5, 0.3, zc + dz, 0, 0, -0.05);
  // sappers' boats beached on the north bank, and spare pontoons and balks
  const nb = zc - HALF - 12;
  for (let i = 0; i < 3; i++) b.box(x + 14 + i * 2.6, b.ground(x + 14, nb - i * 3) - 0.1, nb - i * 3, 1.8, 0.8, 6.5, 0.15 * i, 0x4b5047, 'steel');
  crates(b, x - 14, nb - 6, 5);
}

// ------------------------------------------------------------------------------------------- the line

/**
 * A reinforced-concrete gun bunker (schron bojowy) of the Wizna line, facing `toward`: walls 1.2 m thick,
 * a 1 m roof slab with earth heaped on it, the embrasures in the front wall (openings in the collision, so
 * men inside fire through them and nothing else does), the entrance at the back behind a blast wall, earth
 * banked against the sides and the front up to the sills, camouflage nets and brush. `cmd` = the larger
 * command bunker with an observation cupola on the roof.
 */
function bunker(b: Builder, x: number, z: number, toward: Vec2, cmd = false): void {
  const w = cmd ? 9 : 6.2, d = cmd ? 7.5 : 5.4, t = 1.2, H = 2.3, R = 1.0;
  const yaw = yawToward(x, z, toward);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const wx = (lx: number, lz: number): number => x + lx * c + lz * s;
  const wz = (lx: number, lz: number): number => z - lx * s + lz * c;
  const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, 0]].map(([lx, lz]) => b.ground(wx(lx, lz), wz(lx, lz)));
  const g = Math.max(...corners) + 0.05, gMin = Math.min(...corners) - 0.5;
  const conc = 0x8f8b80, concDark = PALETTE.concreteDark;
  b.footprint(x, z, w + 1, d + 1, yaw);
  // floor slab (fills the slope under the bunker)
  b.box(x, gMin, z, w, g - gMin, d, yaw, concDark, 'concrete');
  const wall = (lx: number, lz: number, bw: number, bd: number, y0: number, y1: number): void =>
    b.box(wx(lx, lz), y0, wz(lx, lz), bw, y1 - y0, bd, yaw, conc, 'concrete');
  // front wall with the embrasures
  const fz = -d / 2 + t / 2, sill = g + 1.15, lintel = g + 1.6, ew = 0.9;
  const ems = cmd ? [-w / 3, 0, w / 3] : [-w / 4, w / 4];
  wall(0, fz, w, t, gMin, sill);
  wall(0, fz, w, t, lintel, g + H);
  let from = -w / 2;
  for (const ex of ems) {
    wall((from + ex - ew / 2) / 2, fz, ex - ew / 2 - from, t, sill, lintel);
    from = ex + ew / 2;
  }
  wall((from + w / 2) / 2, fz, w / 2 - from, t, sill, lintel);
  // stepped splay over each embrasure (shadow line), visual only
  for (const ex of ems) b.add(new BoxGeometry(ew + 0.6, 0.12, 0.5), mat(0x55534c), wx(ex, -d / 2 - 0.2), lintel + 0.06, wz(ex, -d / 2 - 0.2), yaw);
  // back wall with the entrance (1 m, off-centre), side walls
  const bz = d / 2 - t / 2, door = w / 4, dw = 1.0;
  wall((-w / 2 + door - dw / 2) / 2, bz, door - dw / 2 + w / 2, t, gMin, g + H);
  wall((door + dw / 2 + w / 2) / 2, bz, w / 2 - door - dw / 2, t, gMin, g + H);
  wall(door, bz, dw, t, g + 2.0, g + H);
  for (const sx of [-1, 1]) wall(sx * (w / 2 - t / 2), 0, t, d - 2 * t, gMin, g + H);
  // roof slab, earth over it
  b.box(x, g + H, z, w + 0.3, R, d + 0.3, yaw, conc, 'concrete');
  b.box(x, g + H + R, z, w + 1.2, 0.55, d + 0.6, yaw, PALETTE.earth, 'earth', { params: { roughness: 1 } });
  // earth banked against the sides (to the roof) and the front (to the sills)
  for (const sx of [-1, 1]) {
    for (const [o, hh] of [[1.0, g + H + 0.6], [2.4, g + H - 0.6], [3.6, g + 0.9]] as const) {
      b.box(wx(sx * (w / 2 + o), 0.3), gMin, wz(sx * (w / 2 + o), 0.3), 1.4, hh - gMin, d + 1.2, yaw, PALETTE.earth, 'earth', { params: { roughness: 1 } });
    }
  }
  b.box(wx(0, -d / 2 - 1.1), gMin, wz(0, -d / 2 - 1.1), w + 4, sill - 0.15 - gMin, 1.6, yaw, PALETTE.earth, 'earth', { params: { roughness: 1 } });
  // blast wall behind the entrance
  b.box(wx(door, d / 2 + 2.0), b.ground(wx(door, d / 2 + 2), wz(door, d / 2 + 2)) - 0.3, wz(door, d / 2 + 2.0), 2.6, 2.3, 0.6, yaw, conc, 'concrete');
  b.doorways.push({ x: wx(door, d / 2), z: wz(door, d / 2), nx: s, nz: c });
  // cover inside, at each embrasure, facing out
  // (in the middle of the room, where a man can get to it, still looking out through the slit; hardened: the
  // garrison man the embrasures before the trenches)
  for (const ex of ems) b.cover.push({ x: wx(ex * 0.3, -0.4), y: g, z: wz(ex * 0.3, -0.4), nx: -s, nz: -c, claimedBy: -1, strong: true });
  // camouflage: nets of garnished netting over the roof, brush and young pines round the bunker
  for (const [lx, lz, r] of [[-w / 4, 0, 0.12], [w / 4, 0.4, -0.1]] as const) {
    b.add(new BoxGeometry(w * 0.7, 0.05, d + 1.4), mat(0x4f5634, { roughness: 1 }), wx(lx, lz), g + H + R + 0.62, wz(lx, lz), yaw, 0, r);
  }
  for (const [lx, lz] of [[-w / 2 - 4.5, -1], [w / 2 + 4.8, 1], [-w / 2 - 2, d / 2 + 3], [w / 2 + 2.5, -d / 2 - 3]]) {
    b.tree(wx(lx, lz), wz(lx, lz), b.rng.range(2.4, 4), b.rng.next() < 0.5 ? 'leaf' : 'pine');
  }
  if (cmd) {
    // the observation cupola (steel bell) and a periscope on the roof
    const cx = wx(-w / 4, -d / 4), cz = wz(-w / 4, -d / 4), ry = g + H + R + 0.5;
    b.cylinder(cx, ry, cz, 0.75, 0.9, 0.9, 0x4a4d48, 'steel', 14);
    b.add(new BoxGeometry(1.3, 0.12, 0.25), mat(0x111111), cx - s * 0.6, ry + 0.6, cz - c * 0.6, yaw);
    b.cylinder(wx(w / 4, 0), ry, wz(w / 4, 0), 0.07, 0.07, 1.3, 0x2a2a2a, null, 6);
  }
}

/** An observation post: a sandbagged pit on a rise, a periscope on a stake, a field-telephone cable reel. */
function observationPost(b: Builder, x: number, z: number, toward: Vec2): void {
  const dx = toward.x - x, dz = toward.z - z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
  b.sandbags(x + ux * 1.8 - uz * 1.8, z + uz * 1.8 + ux * 1.8, x + ux * 1.8 + uz * 1.8, z + uz * 1.8 - ux * 1.8, toward, 0.7);
  for (const sd of [-1, 1]) b.sandbags(x + ux * 1.6 - sd * uz * 2, z + uz * 1.6 + sd * ux * 2, x - ux * 1.2 - sd * uz * 2, z - uz * 1.2 + sd * ux * 2, null, 0.7);
  const g = b.ground(x, z);
  b.cylinder(x, g, z, 0.04, 0.05, 1.5, 0x2a2a2a, null, 6);
  b.add(new BoxGeometry(0.12, 0.3, 0.12), mat(0x3a3a2e), x, g + 1.6, z);
  b.cylinder(x - ux * 2, g, z - uz * 2, 0.3, 0.3, 0.4, 0x3d3a2a, null, 10);
}

/** A German light field howitzer (le.FH 18) in battery: split trail, shield, barrel raised; ammunition behind. */
function fieldGun(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z), c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const grey = 0x4f5548;
  b.box(x, g + 0.5, z, 1.6, 0.35, 1.0, yaw, grey, 'steel');
  const [shx, shz] = at(0, -0.6);
  b.box(shx, g + 0.85, shz, 2.2, 1.3, 0.08, yaw, grey, 'steel'); // the gun shield
  for (const sd of [-1, 1]) {
    const [wx, wz] = at(sd * 0.95, 0);
    b.add(new CylinderGeometry(0.62, 0.62, 0.18, 14), mat(0x2b2b28), wx, g + 0.62, wz, yaw + Math.PI / 2, 0, Math.PI / 2);
    const [tx, tz] = at(sd * 0.7, 2.2);
    b.add(new BoxGeometry(0.22, 0.2, 3.6), mat(grey), tx, g + 0.3, tz, yaw + sd * 0.25, -0.12, 0);
  }
  const [bx, bz] = at(0, -1.3);
  b.add(new CylinderGeometry(0.09, 0.12, 3.2, 10), mat(0x3b3f36), bx, g + 1.4, bz, yaw, -Math.PI / 2 + 0.35, 0);
  crates(b, ...at(1.5, 4.5), 3);
}

/**
 * Where a gun beside a bunker can see: the ridge is rounded, so a gun dug in at the crest sees only the
 * slope in front of it. Walks the position forward (down the slope toward `toward`), and a little to either
 * side, until the ground no longer masks the arc of fire within 150 m at the height of a man (the way the
 * nests were sited, on the military crest), and returns the first such spot or the best one found.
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
  for (let k = 0; k <= 48; k += 4) {
    for (const side of [0, -6, 6]) {
      const x = x0 + ux * k - uz * side, z = z0 + uz * k + ux * side;
      if (!freeSpot(x, z, 6, 3) || inFootprint(b, x, z, 3)) continue;
      const sc = score(x, z);
      if (sc >= 0.8) return { x, z };
      if (sc > bestS) { bestS = sc; best = { x, z }; }
    }
  }
  return best;
}

// ------------------------------------------------------------------------------------------- the map

export function buildWizna(w: World): MapLayout {
  const b = new Builder(w.scene, w.col, 1939_09_07);
  pending.length = 0;
  const guns: EmplacementDef[] = [];

  // ======================== The crossing: the blown bridge, the pontoon bridge ========================
  // (first: the ramps change the ground everything else stands on)
  blownBridge(b, w);
  pontoonBridge(b, w);

  // ======================== The meadows north of the Narew ========================
  // drainage ditches: dark wet bottoms, willows and alders along them (not in rows: where they took)
  for (const line of W.ditches) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], c = line[i + 1];
      const len = Math.hypot(c.x - a.x, c.z - a.z), yaw = Math.atan2(c.x - a.x, c.z - a.z);
      for (let dd = 0; dd < len; dd += 6) {
        const x = a.x + ((c.x - a.x) * dd) / len, z = a.z + ((c.z - a.z) * dd) / len;
        if (Math.abs(x - rx(z)) < 9) continue;
        b.add(new BoxGeometry(1.4, 0.04, 6.2), mat(0x34403a, { roughness: 0.15 }), x, b.ground(x, z) + 0.05, z, yaw);
        if (b.rng.next() < 0.16) {
          const o = (b.rng.next() < 0.5 ? -1 : 1) * b.rng.range(3.5, 5.5);
          const tx = x + Math.cos(yaw) * o, tz = z - Math.sin(yaw) * o;
          if (freeSpot(tx, tz, 8)) b.tree(tx, tz, b.rng.range(5, 9), 'leaf'); // pollard willows
        }
      }
    }
  }
  // willows and alders along the river banks
  for (let x = -790; x < 790; x += 6) {
    if (Math.abs(x - W.bridge.x) < 16 || Math.abs(x - W.pontoon.x) < 16 || b.rng.next() > 0.45) continue;
    for (const sd of [-1, 1]) {
      if (b.rng.next() < 0.5) continue;
      const z = W.riverZ(x) + sd * b.rng.range(W.riverHalfWidth + 5, W.riverHalfWidth + 14);
      if (freeSpot(x, z, 8, 4)) b.tree(x + b.rng.range(-2, 2), z, b.rng.range(5, 10), 'leaf');
    }
  }
  // reed beds in the shallows at the water's edge (visual: they hide nothing from a bullet)
  const reed = mat(0x8c8a52, { roughness: 1 });
  for (let x = -790; x < 790; x += 3.5) {
    if (Math.abs(x - W.bridge.x) < 10 || Math.abs(x - W.pontoon.x) < 9 || b.rng.next() < 0.45) continue;
    for (const sd of [-1, 1]) {
      const z = W.riverZ(x) + sd * b.rng.range(W.riverHalfWidth - 9, W.riverHalfWidth - 4);
      for (let k = 0; k < 5; k++) {
        const px = x + b.rng.range(-1.5, 1.5), pz = z + b.rng.range(-1.2, 1.2);
        if (b.ground(px, pz) > 0.1) continue; // only where it is under water
        b.add(new BoxGeometry(0.05, b.rng.range(1.3, 2.1), 0.05), reed, px, Math.max(0, b.ground(px, pz)) + 0.8, pz, 0, b.rng.range(-0.2, 0.2), b.rng.range(-0.2, 0.2));
      }
    }
  }
  // haystacks on the drier patches, a few on the causeway verge
  for (let i = 0; i < 34; i++) {
    const x = b.rng.range(-760, 760), z = b.rng.range(W.marshNorth.fromZ + 10, W.marshNorth.toZ - 10);
    if (!freeSpot(x, z, 14, 6) || z > W.riverZ(x) - W.riverHalfWidth - 12) continue;
    haystack(b, x, z, b.rng.range(0.85, 1.15));
    if (b.rng.next() < 0.3) haystack(b, x + b.rng.range(5, 9), z + b.rng.range(-4, 4), b.rng.range(0.8, 1));
  }
  // telegraph poles along the causeway, broken off near the river
  poles(b, rx(-600) + 6, -600, rx(-330) + 6, -330);
  poles(b, rx(-330) + 6, -330, rx(-215) + 6, -215);
  // shell and bomb holes across the meadows (the Polish guns and mortars on the causeway and the pontoon site)
  for (let i = 0; i < 40; i++) {
    const x = b.rng.range(-320, 360), z = b.rng.range(-430, W.riverZ(x) - W.riverHalfWidth - 8);
    if (freeSpot(x, z, 7, 5)) crater(b, x, z, b.rng.range(1.5, 3));
  }
  // German MG 34s on the north bank, covering the crossing and the Polish outpost on the far bank
  guns.push(gunNest(b, 'mg34_lafette', -60, W.riverZ(-60) - W.riverHalfWidth - 14, { x: 0, z: -70 }, 'North bank west of the bridge: the south bank, the outpost by the crossing'));
  guns.push(gunNest(b, 'mg34_lafette', 135, W.riverZ(135) - W.riverHalfWidth - 13, { x: 50, z: -90 }, 'North bank east of the pontoon: over the bridgehead'));
  b.sandbags(-20, W.riverZ(-20) - W.riverHalfWidth - 16, -8, W.riverZ(-8) - W.riverHalfWidth - 16, { x: 0, z: 0 }, 0.9);
  b.sandbags(30, W.riverZ(30) - W.riverHalfWidth - 18, 44, W.riverZ(44) - W.riverHalfWidth - 18, { x: 0, z: 0 }, 0.9);

  // ======================== The south bank: the Polish outpost at the crossing ========================
  // rifle pits along the bank on both sides of the road and the track, a sandbag wall at the abutment
  for (const x of [-120, -96, -74, -48, -30, 18, 44, 98, 122, 150]) {
    const z = W.riverZ(x) + W.riverHalfWidth + b.rng.range(10, 16);
    if (freeSpot(x, z, 5, 2)) foxhole(b, x, z, { x, z: z - 100 });
  }
  {
    const az = W.riverZ(W.bridge.x) + W.riverHalfWidth + 14;
    b.sandbags(W.bridge.x - 9, az, W.bridge.x - 5, az + 1, { x: 0, z: -300 });
    b.sandbags(W.bridge.x + 5, az + 1, W.bridge.x + 10, az, { x: 0, z: -300 });
    coverLine(b, -40, -70, -24, -66, { x: 0, z: -300 });
  }
  waysideCross(b, rx(-60) - 7, -60, 0.1);

  // ======================== Wizna: the village street west of the road ========================
  // Plots at uneven intervals on both sides (north side runs back toward the river), the inn and a shop
  // nearer the road, the church on the river side; German shells have hit the end nearest the crossing.
  const street = W.roads[2];
  const plots: [number, 1 | -1, FarmOpts][] = [
    [62, 1, { burnt: true, orchard: false }],
    [96, -1, { damaged: true, barnDamaged: true }],
    [104, 1, { brick: true, damaged: true }],
    [142, -1, { town: true, barn: false, orchard: false }],
    [150, 1, { town: true, barn: false, orchard: false, damaged: true }],
    [181, 1, { eaves: true }],
    [214, -1, { brick: true }],
    [222, 1, {}],
    [258, 1, { barnDamaged: true }],
    [296, 1, { eaves: true, brick: true }],
    [344, -1, { eaves: true }],
    [338, 1, {}],
    [378, -1, { orchard: false }],
    [376, 1, { damaged: true }],
    [414, -1, {}],
    [420, 1, { brick: true }],
    [462, 1, { orchard: false }],
    [470, -1, {}],
  ];
  for (const [d, side, o] of plots) {
    const F = lineFrame(street, d);
    const [px, pz] = framer(F)(side * 16, 0);
    if (clearOf(px, pz, 6)) farm(b, F, side, o);
  }
  // the church on the river side of the street, tower to the street, the churchyard round it
  {
    const F = lineFrame(street, 262);
    const ch = half('pl_church', 8, 15);
    const [cx, cz] = framer(F)(-(9 + ch.z), 0);
    placeKit(b, 'pl_church', true, cx, cz, F.yaw + Math.PI / 2, (bb, x, z) => bb.church(x, z, F.yaw - Math.PI / 2));
    const r = Math.max(ch.x, ch.z) + 7;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3, tx = cx + Math.cos(a) * r, tz = cz + Math.sin(a) * r * 0.8;
      if (roadDist(tx, tz) > 5 && Math.abs(tz - W.riverZ(tx)) > W.riverHalfWidth + 4) b.tree(tx, tz, b.rng.range(14, 19), 'leaf');
    }
  }
  // the manor (dwór) west of the village in its park
  {
    const F = lineFrame(street, 560);
    const [mx, mz] = framer(F)(34, 0);
    placeKit(b, 'pl_manor', false, mx, mz, F.yaw - Math.PI / 2, fbManor);
    for (let i = 0; i < 9; i++) {
      const tx = mx + b.rng.range(-35, 35), tz = mz + b.rng.range(18, 40);
      if (!inFootprint(b, tx, tz, 3)) b.tree(tx, tz, b.rng.range(14, 22), 'leaf');
    }
  }
  shrine(b, street[1].x + 2, street[1].z + 7, 0.2);
  sweepWell(b, W.wiznaVillage.x + 6, W.wiznaVillage.z + 9, 0.4);
  for (let i = 0; i + 1 < 4; i++) poles(b, street[i].x - (i ? 0 : 12), street[i].z + 8, street[i + 1].x, street[i + 1].z + 8);
  cart(b, lineFrame(street, 120).x, lineFrame(street, 120).z + 4.8, 1.5, true);

  // ======================== The ridge: the bunker line ========================
  // The six gun bunkers, each sited to cover the crossing, the causeway and the meadows with flanking fire;
  // ckm nests beside them, a connecting trench behind, wire on the forward slope, craters from the
  // Ju 87s and the guns. The command bunker on Góra Strękowa.
  const aim: Vec2[] = [
    { x: -90, z: -170 }, { x: -20, z: -170 }, { x: 10, z: -200 }, { x: 60, z: -180 }, { x: 60, z: -140 }, { x: 110, z: -170 },
  ];
  W.bunkers.forEach((p, i) => bunker(b, p.x, p.z, aim[i], p.x === GORA.x && p.z === GORA.z));
  // the machine guns beside the bunkers, sited for flanking fire across the front
  const nest = (i: number, side: 1 | -1, spec: string, toward: Vec2, note: string): void => {
    const p = W.bunkers[i], a = aim[i];
    const yaw = yawToward(p.x, p.z, a), c = Math.cos(yaw), s = Math.sin(yaw);
    const o = side * (p.x === GORA.x && p.z === GORA.z ? 13 : 11);
    const at = siteNest(b, p.x + o * c, p.z - o * s, toward);
    guns.push(gunNest(b, spec, at.x, at.z, toward, note));
  };
  nest(0, 1, 'ckm_wz30', { x: 20, z: -120 }, 'West bunker: obliquely over the crossing and the south bank');
  nest(1, -1, 'ckm_wz08', { x: -330, z: -110 }, 'Bunker 2: over Wizna and the river road west');
  nest(2, 1, 'ckm_wz30', { x: rx(-240), z: -240 }, 'Road bunker: straight up the causeway');
  nest(3, -1, 'ckm_wz30', { x: 0, z: -110 }, 'Bunker 4: the bridge abutment and the outpost');
  nest(4, -1, 'ckm_wz30', { x: 70, z: -120 }, 'Góra Strękowa: down onto the pontoon bridge');
  nest(5, 1, 'ckm_wz08', { x: 300, z: -120 }, 'East bunker: the meadows east of the crossing');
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
  trenchLine([{ x: -228, z: 92 }, { x: -196, z: 92 }, { x: -158, z: 104 }, { x: -130, z: 112 }, { x: -112, z: 113 }]);
  trenchLine([{ x: -100, z: 128 }, { x: -70, z: 136 }, { x: -44, z: 128 }, { x: -20, z: 128 }, { x: 6, z: 133 }]);
  trenchLine([{ x: 52, z: 163 }, { x: 70, z: 168 }, { x: 98, z: 186 }, { x: 118, z: 206 }, { x: 134, z: 215 }]);
  trenchLine([{ x: 166, z: 214 }, { x: 190, z: 196 }, { x: 214, z: 180 }, { x: 240, z: 178 }, { x: 266, z: 168 }]);
  // rifle pits on the forward slope between the bunkers
  for (const [fx, fz] of [[-245, 62], [-160, 82], [-140, 78], [-60, 92], [-48, 100], [12, 108], [50, 128], [104, 160], [196, 168], [212, 150], [282, 150]]) {
    if (freeSpot(fx, fz, 6, 2)) foxhole(b, fx, fz, { x: fx, z: fz - 100 });
  }
  // barbed-wire belts on the forward slope, broken where the road and the tracks go through
  // the wire is sited for the guns to sweep it from the flank, not to stand in their line of fire: a stretch
  // that would sit in a gun's arc, close under its line of sight, is left out
  const masksGun = (x: number, z: number): boolean => guns.some((g) => {
    const dx = x - g.x, dz = z - g.z, d = Math.hypot(dx, dz);
    if (d > 150 || d < 3) return false;
    const brg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
    const off = Math.abs(((brg - g.bearing + 540) % 360) - 180);
    if (off > 46) return false;
    const f = (g.bearing * Math.PI) / 180, tx = g.x + Math.sin(f) * 150, tz = g.z - Math.cos(f) * 150;
    const y0 = b.ground(g.x, g.z) + 0.55, y1 = b.ground(tx, tz) + 1.0;
    return y0 + ((y1 - y0) * d) / 150 - b.ground(x, z) < 2.0;
  });
  const wire = (ax: number, az: number, bx: number, bz: number): void => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 6));
    for (let k = 0; k < n; k++) {
      const x0 = ax + ((bx - ax) * k) / n, z0 = az + ((bz - az) * k) / n;
      const x1 = ax + ((bx - ax) * (k + 1)) / n, z1 = az + ((bz - az) * (k + 1)) / n;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      if (roadDist(mx, mz) < 8 || !clearOf(mx, mz, 6) || guns.some((g) => Math.hypot(g.x - mx, g.z - mz) < 9) || masksGun(mx, mz)) continue;
      b.barbedWire(x0, z0, x1, z1);
    }
  };
  wire(-275, 30, -215, 26);
  wire(-205, 28, -150, 44);
  wire(-120, 58, -95, 62);
  wire(-40, 70, 15, 76);
  wire(48, 100, 115, 120);
  wire(128, 150, 180, 140);
  wire(195, 118, 290, 112);
  wire(-60, 82, -30, 86); // the inner belt before the road bunker
  // observation posts on the flank hills, and on Góra Strękowa above the command bunker
  observationPost(b, -168, 160, { x: -100, z: -200 });
  observationPost(b, 330, 196, { x: 150, z: -200 });
  observationPost(b, GORA.x + 18, GORA.z + 30, { x: 70, z: -150 });
  {
    const at = siteNest(b, GORA.x - 26, GORA.z + 10, { x: 10, z: 40 });
    guns.push(gunNest(b, 'ckm_wz08', at.x, at.z, { x: 10, z: 40 }, 'Góra Strękowa, west shoulder: the road through the line'));
  }
  // the Polish field telephone line from the command bunker along the bunkers (low posts)
  poles(b, -20, 140, GORA.x - 4, GORA.z + 14);
  // shell and bomb holes on the forward slope and round the bunkers (the Ju 87s and the guns)
  for (let i = 0; i < 70; i++) {
    const x = b.rng.range(-300, 330), z = b.rng.range(-30, 260);
    if (!freeSpot(x, z, 6, 4) || inFootprint(b, x, z, 4)) continue;
    const near = W.bunkers.some((p) => Math.hypot(p.x - x, p.z - z) < 60);
    if (near || b.rng.next() < 0.35) crater(b, x, z, b.rng.range(1.6, 3.6));
  }

  // ======================== Behind the ridge: Góra Strękowa and the farms ========================
  const lane = W.roads[5];
  const hamlet: [number, 1 | -1, FarmOpts][] = [
    [70, 1, { brick: true }],
    [108, -1, { eaves: true, barnDamaged: true }],
    [140, 1, {}],
    [178, -1, {}],
    [214, 1, { eaves: true }],
    [258, -1, { damaged: true, orchard: false }],
    [300, 1, {}],
    [372, -1, { brick: true }],
  ];
  for (const [d, side, o] of hamlet) {
    const F = lineFrame(lane, d);
    const [px, pz] = framer(F)(side * 16, 0);
    if (clearOf(px, pz, 10)) farm(b, F, side, o);
  }
  waysideCross(b, lane[0].x + 8, lane[0].z - 6, 0.3);
  shrine(b, lane[1].x + 4, lane[1].z + 7, 0);
  // two farms on the lane west behind the ridge
  const west = W.roads[4];
  for (const [d, side, o] of [[400, 1, {}], [455, -1, { brick: true }], [560, 1, { orchard: false }]] as [number, 1 | -1, FarmOpts][]) {
    const F = lineFrame(west, d);
    const [px, pz] = framer(F)(side * 16, 0);
    if (clearOf(px, pz, 10)) farm(b, F, side, o);
  }
  plantPending(b);
  // hedges and balks on the field boundaries behind the ridge
  hedge(b, -320, 230, -120, 250, null);
  hedge(b, 260, 250, 420, 300, null);
  hedge(b, -80, 330, -10, 440, null);
  for (let i = 0; i < 30; i++) {
    const x = b.rng.range(-760, 760), z = b.rng.range(240, 560);
    if (w.terrain.farmland(x, z) < 0.5 || !freeSpot(x, z, 20, 20) || inFootprint(b, x, z, 6)) continue;
    haystack(b, x, z, b.rng.range(0.85, 1.15));
  }

  // ======================== German assembly area (north) ========================
  {
    const N = NORTH;
    for (let i = 0; i < 10; i++) tent(b, N.x - 78 + (i % 5) * 7 + b.rng.range(-1, 1), N.z - 40 + Math.floor(i / 5) * 7, b.rng.range(-0.1, 0.1));
    crates(b, N.x + 36, N.z - 30, 9);
    fieldKitchen(b, N.x - 44, N.z + 6, 0.3, 0x4c5246);
    for (let i = 0; i < 8; i++) b.cylinder(N.x + 48 + (i % 4) * 0.7, b.ground(N.x + 48, N.z - 10), N.z - 10 + Math.floor(i / 4) * 0.7, 0.3, 0.3, 0.88, 0x3d4436, 'steel', 10);
    b.box(N.x + 6, b.ground(N.x + 6, N.z - 34), N.z - 34, 1.8, 0.8, 0.9, 0, PALETTE.wood, 'wood');
    // a battery of light field howitzers on the rise east of the road, laid on the bunker line
    for (let i = 0; i < 4; i++) {
      const gx = 80 + i * 24 + b.rng.range(-3, 3), gz = -560 + i * 4;
      fieldGun(b, gx, gz, yawToward(gx, gz, { x: 0, z: 140 }));
      b.berm(gx - 4, gz + 6, gx + 4, gz + 6, { x: gx, z: gz + 100 });
    }
    // the engineers' park by the causeway: spare pontoons, balks, crates
    for (let i = 0; i < 4; i++) b.box(-60 - i * 9, b.ground(-60 - i * 9, -470), -470, 1.9, 0.9, 7.4, 0.05 * i, 0x4b5047, 'steel');
    crates(b, -90, -455, 6);
    for (let i = 0; i < 6; i++) b.box(-50, b.ground(-50, -440) + i * 0.25, -440, 6, 0.25, 0.3, 0.02 * i, PALETTE.wood, i === 0 ? 'wood' : null);
  }

  // ======================== Battalion reserve in the pine wood (south) ========================
  {
    const S = SOUTH, sx = rx(S.z);
    for (const [hx, hz] of [[sx - 50, S.z - 8], [sx + 30, S.z + 18]]) {
      for (let k = 0; k <= 6; k++) b.box(hx + k * 4, b.ground(hx + k * 4, hz), hz, 0.14, 1.3, 0.14, 0, PALETTE.woodDark, null);
      b.add(new BoxGeometry(24, 0.04, 0.04), mat(0x8a7a5a), hx + 12, b.ground(hx + 12, hz) + 1.2, hz);
    }
    fieldKitchen(b, sx + 28, S.z - 10, 1.2, 0x5a5a3c);
    crates(b, sx - 28, S.z - 26, 8);
    for (let i = 0; i < 4; i++) cart(b, sx + 36 + i * 4, S.z - 24, 0, i % 2 === 0);
  }

  // ======================== Woods ========================
  const t = w.terrain;
  for (let z = -800; z < 800; z += 11) {
    for (let x = -800; x < 800; x += 11) {
      const px = x + b.rng.range(-5, 5), pz = z + b.rng.range(-5, 5);
      const dens = t.forest(px, pz);
      if (dens <= 0.05 || b.rng.next() > dens) continue;
      if (!clearOf(px, pz, 8) || inFootprint(b, px, pz, 2) || roadDist(px, pz) < 5) continue;
      const r = b.rng.next();
      const pine = pz > 300 ? 0.8 : 0.4;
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
      [Faction.Poland]: [SOUTH, PL_GORA, PL_BUNKERS],
      [Faction.Germany]: [NORTH, { x: NORTH.x + 30, z: NORTH.z - 10 }, { x: NORTH.x - 30, z: NORTH.z - 10 }],
    },
  };
}
