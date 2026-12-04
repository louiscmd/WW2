// Mokra, 1 September 1939: the Wołyńska Cavalry Brigade against the 4th Panzer Division north of Kłobuck.
//
// A compact, fictionalised version of the ground (not a survey). From the north: the German assembly area
// on the plain, the brook in its meadow valley with the ford on the village road and a plank footbridge,
// then Mokra III, farms strung irregularly along the road (some set gable-end to it, some eaves-on, the
// yards fenced, barns at the back, orchards and haystacks behind), with a little green and a sweep well in
// the middle. South of it the open fields run up to the railway embankment of the Kłobuck-Częstochowa line:
// sleepers and rails on the crest, telegraph poles along it, a level crossing with barriers and a crossing
// keeper's hut where the road climbs over, a small halt (station building below the embankment, a low
// platform on the crest), culverts under it. Beyond the railway lies Mokra II: the village street with
// cottages and a few brick houses at the crossroads, the brick church on its rise east of the street in a
// walled churchyard with old limes, the presbytery behind; the lane west along the embankment to the hamlet
// of Wilkowiecko. South of the village the wood where the brigade kept its horses and reserve.
//
// The defence (dismounted cavalry): an outpost line of rifle pits and a cart barricade at the north end of
// Mokra III with a Maxim covering the ford; the main line on the embankment (rifle pits on the crest, ckm
// wz. 30 nests sited for flanking fire over the fields, a fire trench at the south foot); a Maxim at the
// churchyard wall. The German MG 34s stand on the near (north) side of the brook supporting the attack.
// German shells have burnt and holed some of the farms of Mokra III and pitted the fields before the
// embankment; Mokra II has had a few hits.
//
// Coordinates: x = east, z = south (the Germans are at negative z). Layout in src/sim/terrain.ts (MOKRA).
import { BoxGeometry, CylinderGeometry, Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { MOKRA, mokraRoadX, Vec2 } from '../../sim/terrain';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { buildingAsset } from '../models';
import { World } from '../world';
import { MapLayout, crates, EmplacementDef, gunNest } from './common';
import { burntCottage, cartBarricade, crater, fieldKitchen, foxhole, graves, haystack, sweepWell, tent, waysideCross, woodpile } from './kock';
import { cart, coverLine, hedge, poles, shrine } from './railwayTown';

type Fallback = (b: Builder, x: number, z: number, yaw: number) => void;

const M = MOKRA;
const NORTH = M.germanBase;
const SOUTH = M.polishBase;
/** The contract spawns and objectives (src/game/campaign.ts): kept open, flat and free of buildings. */
const DE_FOB = { x: -40, z: -330 };
const PL_MOKRA2 = { x: 20, z: 360 };
const PL_EMBANKMENT = { x: 60, z: 75 };
/** Added after play-testing: a Polish position behind Mokra III, a German one north of the embankment. */
const PL_MOKRA3 = { x: 40, z: -140 };
const DE_CROSSING = { x: -45, z: -30 };
const CROSSING = { x: mokraRoadX(M.railZ(10)), z: M.railZ(10) + 6 };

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
const fbStation: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 18, 9, 6.5, PALETTE.brick, PALETTE.roofTile, 'brick');

/** Distance from a point to the nearest keep-clear spot (spawns, objectives), less its radius. */
const KEEP: { x: number; z: number; r: number }[] = [
  { ...NORTH, r: 26 }, { ...SOUTH, r: 26 }, { ...DE_FOB, r: 18 }, { ...PL_MOKRA2, r: 18 }, { ...PL_EMBANKMENT, r: 18 },
  { ...PL_MOKRA3, r: 18 }, { ...DE_CROSSING, r: 18 },
  { ...M.mokra3, r: 12 }, { ...CROSSING, r: 10 },
];
function clearOf(x: number, z: number, margin = 0): boolean {
  return KEEP.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + margin);
}

/** A local frame on a road: origin on the centre line, local z along the road (direction of travel), local x across (+1 side). */
interface Frame { x: number; z: number; yaw: number }

function roadFrame(z: number): Frame {
  const dx = (mokraRoadX(z + 2) - mokraRoadX(z - 2)) / 4;
  return { x: mokraRoadX(z), z, yaw: Math.atan2(dx, 1) };
}

/** The lane from Mokra II west along the embankment to Wilkowiecko (terrain MK_ROADS[2]), heading west: +1 side is south. */
const LANE: Vec2[] = [{ x: 22, z: 140 }, { x: -120, z: 150 }, { x: -300, z: 190 }, { x: -520, z: 240 }];
function laneFrame(x: number): Frame {
  for (let i = 0; i + 1 < LANE.length; i++) {
    const a = LANE[i], c = LANE[i + 1];
    if (x <= a.x && x >= c.x) {
      const t = (a.x - x) / (a.x - c.x);
      return { x, z: a.z + (c.z - a.z) * t, yaw: Math.atan2(c.x - a.x, c.z - a.z) };
    }
  }
  return { x, z: LANE[LANE.length - 1].z, yaw: Math.atan2(-1, 0.2) };
}

function framer(F: Frame): (lx: number, lz: number) => [number, number] {
  const c = Math.cos(F.yaw), s = Math.sin(F.yaw);
  return (lx, lz) => [F.x + lx * c + lz * s, F.z - lx * s + lz * c];
}

/** Inside (or within m of) a building footprint placed so far? */
function inFootprint(b: Builder, x: number, z: number, m: number): boolean {
  return b.footprints.some(([fx, fz, fw, fd, yaw]) => {
    const dx = x - fx, dz = z - fz, c = Math.cos(yaw), s = Math.sin(yaw);
    return Math.abs(dx * c - dz * s) < fw / 2 + m && Math.abs(dx * s + dz * c) < fd / 2 + m;
  });
}

/** Orchard and yard trees wait until every building stands, so none grows through a neighbour's barn. */
const pending: [number, number, number][] = [];
function plantPending(b: Builder): void {
  for (const [x, z, h] of pending) if (!inFootprint(b, x, z, 1.2)) b.tree(x, z, h, 'leaf');
  pending.length = 0;
}

// ------------------------------------------------------------------------------------------- farmsteads

interface FarmOpts {
  burnt?: boolean; damaged?: boolean; barnDamaged?: boolean; brick?: boolean;
  /** Eaves to the road, door to the road (the newer cottages), instead of gable-end to it. */
  eaves?: boolean;
  orchard?: boolean; barn?: boolean; shed?: boolean;
  /** pl_townhouse instead of a cottage: a shop or inn at the crossroads. */
  town?: boolean;
}

/**
 * One village plot (zagroda) beside a road, in the road's frame: the house set back from the fence (gable-end
 * or eaves to the road), the yard on its south side behind a fence with a gate, the barn closing the back of
 * the yard, sometimes a small shed (chlew, komora), a well, a woodpile, the orchard behind. Setbacks, the barn
 * and the outbuildings vary plot by plot, as they did.
 */
function farm(b: Builder, F: Frame, side: 1 | -1, o: FarmOpts = {}): void {
  const at = framer(F);
  const toRoad = side > 0 ? -Math.PI / 2 : Math.PI / 2; // yaw offset that turns a front (local +z) toward the road
  const setback = b.rng.range(5, 8.5);
  const id = o.town ? 'pl_townhouse' : o.brick ? 'pl_cottage_brick' : 'pl_cottage_wood';
  const h = o.town ? half(id, 6, 4.5) : half(id, o.brick ? 5.5 : 5, o.brick ? 3.75 : 3.3);
  const eaves = o.town || o.eaves;
  const ext = eaves ? h.z : h.x; // half the depth of the house across the plot
  const [cx, cz] = at(side * (setback + ext), 0);
  const yaw = F.yaw + (eaves ? toRoad : 0) + b.rng.range(-0.04, 0.04);
  if (o.burnt) burntCottage(b, cx, cz, F.yaw, Math.min(h.x * 2, 10.6), Math.min(h.z * 2, 7));
  else placeKit(b, id, !!o.damaged, cx, cz, yaw, o.town ? fbTown : o.brick ? fbBrick : fbCottage);
  // fence along the road, a gate into the yard on the south side of the house
  const fl = side * 3.4;
  const along = eaves ? h.x : h.z;
  b.fence(...at(fl, -12), ...at(fl, along + 1.5));
  b.fence(...at(fl, along + 5.5), ...at(fl, 12.5));
  // the barn across the back of the yard, its doors toward the yard
  const bh = half('pl_barn', 7, 4);
  const back = setback + 2 * ext + b.rng.range(6, 10);
  if (o.barn !== false) {
    const [bx, bz] = at(side * (back + bh.z), b.rng.range(1, 5));
    placeKit(b, 'pl_barn', !!o.barnDamaged, bx, bz, F.yaw + toRoad, fbBarn);
  }
  // a small shed on the yard's far side
  if (o.shed ?? b.rng.next() < 0.45) {
    const [sx, sz] = at(side * (setback + ext + b.rng.range(-1, 3)), along + 9.5);
    b.house(sx, sz, F.yaw + b.rng.range(-0.05, 0.05), b.rng.range(5, 7), 3.6, 2.1, 0x8a7356, PALETTE.roofThatch, 'wood');
  }
  // well and woodpile in the yard
  if (b.rng.next() < 0.55) sweepWell(b, ...at(side * (setback + ext + b.rng.range(-2, 2)), along + 4.5), F.yaw + (side > 0 ? 0 : Math.PI));
  if (!o.burnt) woodpile(b, ...at(side * (setback + ext), -along - 0.7), F.yaw);
  // the boundary fence to the next plot (north side), road to barn
  if (b.rng.next() < 0.6) b.fence(...at(fl, -12.5), ...at(side * back, -12.5));
  // orchard behind the barn: plums, apples, pears; a haystack in the corner
  const ox = back + 2 * bh.z + 5;
  if (o.orchard !== false) {
    for (let i = 0; i < 3; i++) for (let j = -1; j <= 1; j++) {
      if (b.rng.next() < 0.25) continue;
      const [tx, tz] = at(side * (ox + i * 6 + b.rng.range(-1, 1)), j * 7 + b.rng.range(-1, 1));
      if (clearOf(tx, tz, 2)) pending.push([tx, tz, b.rng.range(4.2, 6.2)]);
    }
  } else if (b.rng.next() < 0.7) {
    const [hx, hz] = at(side * (ox + 2), b.rng.range(-6, 6));
    if (clearOf(hx, hz, 3)) haystack(b, hx, hz, b.rng.range(0.85, 1.1));
  }
}

// ------------------------------------------------------------------------------------------- railway props

/** Sleepers along the embankment (the terrain draws the ballast and the rails), planks over the level crossing. */
function sleepers(b: Builder, x0: number, x1: number): void {
  const L = Math.hypot(1, 0.12), ux = 1 / L, uz = 0.12 / L;
  const yaw = Math.atan2(-0.12, 1);
  const rx = CROSSING.x;
  for (let d = 0; d < (x1 - x0) * L; d += 1.6) {
    const x = x0 + ux * d, z = M.railZ(x0) + uz * d;
    if (Math.abs(x - rx) < 4) continue;
    b.add(new BoxGeometry(0.22, 0.14, 2.5), mat(PALETTE.woodDark), x, b.ground(x, z) + 0.07, z, yaw);
  }
  // the crossing: planks between and beside the rails, flush with the rail heads
  const cz = M.railZ(rx);
  for (const o of [-1.25, 0, 1.25]) {
    b.add(new BoxGeometry(6, 0.2, 0.9), mat(0x5a4a38), rx - uz * o, b.ground(rx, cz) + 0.2, cz + ux * o, yaw);
  }
}

/** Level-crossing barrier (rogatka): a post, the counterweighted pole raised, a St Andrew's cross on the approach. */
function barrier(b: Builder, x: number, z: number, side: 1 | -1, raised: boolean): void {
  const g = b.ground(x, z);
  b.box(x, g, z, 0.3, 1.2, 0.3, 0, 0x2e2e2c, 'steel');
  const len = 6.5;
  // the pole: white and red bands, pivot on the post, across the road (x) when lowered
  const ang = raised ? 1.35 : 0.02;
  for (let i = 0; i < 6; i++) {
    const r = (i + 0.5) * (len / 6);
    b.add(new BoxGeometry(len / 6, 0.12, 0.12), mat(i % 2 ? 0xb0322a : 0xe8e4da),
      x - side * Math.cos(ang) * r, g + 1.15 + Math.sin(ang) * r, z, 0, 0, side * ang);
  }
  b.add(new BoxGeometry(0.4, 0.4, 0.4), mat(0x3a3a3a), x + side * 0.6, g + 1.15, z); // counterweight
}

function crossSign(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  b.box(x, g, z, 0.12, 2.4, 0.12, 0, 0x3a3a3a, null);
  for (const r of [0.7, -0.7]) b.add(new BoxGeometry(1.3, 0.2, 0.04), mat(0xe8e4da), x, g + 2.25, z, 0, 0, r);
}

/** Culvert under the embankment: a concrete pipe mouth in a headwall on each side, a wet ditch running off. */
function culvert(b: Builder, x: number): void {
  const rz = M.railZ(x);
  for (const s of [-1, 1]) {
    const z = rz + s * 11.5, g = b.ground(x, z);
    b.box(x, g - 0.4, z, 3.2, 1.7, 0.4, 0, 0x8a877e, 'concrete');
    b.add(new CylinderGeometry(0.62, 0.62, 0.5, 14), mat(0x6f6c64), x, g + 0.35, z + s * 0.25, 0, Math.PI / 2, 0);
    b.add(new CylinderGeometry(0.5, 0.5, 0.52, 14), mat(0x15130f), x, g + 0.35, z + s * 0.26, 0, Math.PI / 2, 0);
    b.add(new BoxGeometry(1.2, 0.04, 9), mat(0x3a4a44, { roughness: 0.2 }), x, b.ground(x, z + s * 5) + 0.04, z + s * 5.5);
  }
}

// ------------------------------------------------------------------------------------------- the map

export function buildMokra(w: World): MapLayout {
  const b = new Builder(w.scene, w.col, 1939_09_01);
  pending.length = 0;
  const guns: EmplacementDef[] = [];
  const rx = mokraRoadX;

  // ======================== Mokra III: farms strung along the road north of the railway ========================
  // Irregular plots (the road bends, the plots follow it at uneven intervals). The German guns and the first
  // fighting burnt two farms and holed others; the green in the middle and the German forward spawn (the
  // field west of the road at the north end) are left open.
  const m3: [number, 1 | -1, FarmOpts][] = [
    [-398, -1, { damaged: true, barnDamaged: true }],
    [-384, 1, { orchard: false }],
    [-354, 1, { damaged: true }],
    [-321, 1, { damaged: true, eaves: true }],
    [-292, -1, { burnt: true, barnDamaged: true, orchard: false }],
    [-287, 1, { brick: true }],
    [-252, 1, { damaged: true, shed: true }],
    [-216, -1, { brick: true, eaves: true, barnDamaged: true }],
    [-219, 1, { barnDamaged: true, orchard: false }],
    [-184, -1, { burnt: true }],
    [-176, 1, { eaves: true }],
  ];
  for (const [z, side, o] of m3) farm(b, roadFrame(z), side, o);
  // the green: a big lime, a sweep well, a wayside cross; a cart left in the road
  {
    const G = M.mokra3;
    b.tree(G.x - 8, G.z - 9, 17, 'leaf');
    sweepWell(b, G.x - 2, G.z + 6, 0.4);
    waysideCross(b, G.x - 12, G.z - 13, 0.3); // under the lime, out of the way of the carts (and the tanks)
    cart(b, rx(-236) + 1.5, -236, 0.2, true, false);
  }
  waysideCross(b, rx(-150) + 6, -150, 0);
  // the Polish outpost line at the north end: rifle pits along the field edge above the meadow, a cart
  // barricade pushed to the west half of the road (the patrols' carts went through on the east side), a Maxim
  // covering the ford
  for (const [fx, fz] of [[-150, -424], [-122, -418], [-98, -422], [-78, -414], [-30, -410], [-6, -414], [22, -412], [52, -406], [80, -402]]) {
    foxhole(b, fx, fz, NORTH);
  }
  cartBarricade(b, rx(-414) - 7.5, -414, NORTH);
  guns.push(gunNest(b, 'ckm_wz08', rx(-412) + 16, -412, { x: rx(-450), z: -460 }, 'Mokra III outpost: over the ford'));
  // the German approach: shell holes in the meadow and the fields round the north end of the village
  for (let i = 0; i < 12; i++) {
    const x = b.rng.range(-170, 120), z = b.rng.range(-430, -370);
    if (clearOf(x, z, 6) && Math.abs(x - rx(z)) > 6) crater(b, x, z, b.rng.range(1.6, 2.8));
  }

  // ======================== The brook: meadow, willows, the ford, a footbridge ========================
  const ford = { x: rx(M.streamZ(-60)), z: M.streamZ(-60) };
  for (let x = -790; x < 790; x += 7) {
    if (Math.abs(x - ford.x) < 12 || Math.abs(x - 150) < 6 || b.rng.next() > 0.55) continue;
    const z = M.streamZ(x) + (b.rng.next() < 0.5 ? -1 : 1) * b.rng.range(6, 13);
    b.tree(x + b.rng.range(-2, 2), z, b.rng.range(5, 9), 'leaf'); // pollarded willows
  }
  // stepping stones beside the ford, for the walkers
  for (let k = -3; k <= 3; k++) {
    const sx = ford.x + 5, sz = ford.z + k * 1.3;
    b.add(new CylinderGeometry(0.45, 0.55, 0.5, 7), mat(0x77756d), sx, b.ground(sx, sz) + 0.15, sz);
  }
  // the plank footbridge (kładka) east of the village: deck on trestles, a handrail
  {
    const fx = 150, fz = M.streamZ(150);
    const deckY = Math.max(b.ground(fx, fz - 8), b.ground(fx, fz + 8)) + 0.15;
    b.box(fx, deckY - 0.12, fz, 1.4, 0.12, 17, 0, 0x6a5640, 'wood');
    for (const dz of [-5, 0, 5]) for (const dx of [-0.6, 0.6]) b.box(fx + dx, b.ground(fx + dx, fz + dz) - 0.5, fz + dz, 0.16, deckY - b.ground(fx + dx, fz + dz) + 0.4, 0.16, 0, 0x4a3b2a, null);
    b.add(new BoxGeometry(0.06, 0.06, 17), mat(0x4a3b2a), fx + 0.7, deckY + 0.9, fz);
    for (let dz = -8; dz <= 8; dz += 4) b.add(new BoxGeometry(0.08, 0.95, 0.08), mat(0x4a3b2a), fx + 0.7, deckY + 0.45, fz + dz);
  }
  // German MG 34s on the near side of the brook, covering the attack on Mokra III
  guns.push(gunNest(b, 'mg34_lafette', -175, M.streamZ(-175) - 42, { x: rx(-330) - 10, z: -330 }, 'North bank, west of the ford: over the farms of Mokra III'));
  guns.push(gunNest(b, 'mg34_lafette', 95, M.streamZ(95) - 40, { x: rx(-300) + 15, z: -300 }, 'North bank, east: across the east plots of Mokra III'));

  // ======================== Fields between Mokra III and the railway ========================
  // hedgerows and balks along the field boundaries (gaps where the cart tracks went through), a row of
  // willows along the road, wayside poles
  hedge(b, -330, -120, -150, -112, null);
  hedge(b, -120, -108, -30, -96, NORTH);
  hedge(b, 60, -92, 210, -70, NORTH);
  hedge(b, 250, -60, 360, -40, null);
  hedge(b, -220, -190, -230, -40, null);
  hedge(b, 160, -200, 175, -110, null);
  for (let z = -150; z < -10; z += b.rng.range(9, 14)) b.tree(rx(z) - 4.5, z, b.rng.range(5, 8), 'leaf');
  poles(b, rx(-430) + 4.2, -430, rx(-160) + 4.2, -160);
  poles(b, rx(-150) + 4.2, -150, rx(10) + 4.2, 10);
  // shell holes before the embankment, where the German guns ranged on the Polish line
  for (let i = 0; i < 22; i++) {
    const x = b.rng.range(-260, 280), z = M.railZ(x) - b.rng.range(18, 110);
    const r = b.rng.range(1.4, 2.6);
    if (Math.abs(x - rx(z)) > 6 && clearOf(x, z, 4)) crater(b, x, z, r);
  }

  // ======================== The railway on its embankment ========================
  sleepers(b, -790, 790);
  // telegraph line along the north foot of the embankment
  poles(b, -780, M.railZ(-780) - 13, 780, M.railZ(780) - 13);
  culvert(b, -175);
  culvert(b, 245);
  // the level crossing: barriers on both approaches (both left raised for the brigade's traffic),
  // warning crosses, the crossing keeper's hut (budka dróżnika) with its bench and lamp
  {
    const cz = M.railZ(CROSSING.x);
    barrier(b, rx(cz - 7) + 3.4, cz - 7, 1, true);
    barrier(b, rx(cz + 7) - 3.4, cz + 7, -1, true);
    crossSign(b, rx(cz - 28) + 4, cz - 28);
    crossSign(b, rx(cz + 30) - 4, cz + 30);
    const hx = rx(cz + 13) - 8, hz = cz + 14;
    b.house(hx, hz, 0.1, 4.2, 3.4, 2.5, 0xb9a47e, PALETTE.roofTile, 'brick');
    b.box(hx + 2.6, b.ground(hx + 2.6, hz), hz + 1, 0.4, 0.45, 1.6, 0.1, PALETTE.wood, null);
    b.cylinder(hx - 2.8, b.ground(hx - 2.8, hz + 2), hz + 2, 0.06, 0.08, 3.2, 0x2a2a2a, null, 6);
  }
  shrine(b, 4, 58, 0.2); // at the turn of the track to the halt
  // the halt (przystanek): the station building below the embankment east of the road, a low platform of
  // packed cinders edged with planks on the crest, boarded steps down the bank
  {
    const sx = 100, st = half('pl_station', 9, 4.5);
    const L = Math.hypot(1, 0.12), nx = -0.12 / L, nz = 1 / L; // unit normal from the rails to the south
    const pYaw = Math.atan2(-0.12, 1);
    const d = st.z + 12.5;
    const bx = sx + nx * d, bz = M.railZ(sx) + nz * d;
    placeKit(b, 'pl_station', false, bx, bz, pYaw, fbStation);
    const pc = 2.9;
    const px = sx + nx * pc, pz = M.railZ(sx) + nz * pc, pg = b.ground(px, pz);
    b.box(px, pg - 0.25, pz, 44, 0.55, 2.0, pYaw, 0x4e4a44, 'earth');
    b.box(sx + nx * 1.95, pg - 0.25, M.railZ(sx) + nz * 1.95, 44, 0.57, 0.12, pYaw, 0x5a4632, null);
    // name board on two posts
    const [nbx, nbz] = [sx - 10 + nx * 3.6, M.railZ(sx - 10) + nz * 3.6];
    const ng = b.ground(nbx, nbz);
    for (const o of [-0.9, 0.9]) b.box(nbx + o, ng, nbz, 0.1, 2.2, 0.1, pYaw, 0x2a2a2a, null);
    b.add(new BoxGeometry(2.2, 0.5, 0.05), mat(0xeeeae0), nbx, ng + 2.3, nbz, pYaw);
    // the boarded path down the bank to the station
    const s0 = 4.5, s1 = 11.5;
    const ax = sx + 14 + nx * s0, az = M.railZ(sx + 14) + nz * s0, cx = sx + 14 + nx * s1, cz = M.railZ(sx + 14) + nz * s1;
    const ga = b.ground(ax, az), gc = b.ground(cx, cz);
    b.add(new BoxGeometry(1.4, 0.08, Math.hypot(s1 - s0, ga - gc)), mat(0x5a4632), (ax + cx) / 2, (ga + gc) / 2 + 0.06, (az + cz) / 2,
      pYaw, -Math.atan2(ga - gc, s1 - s0), 0);
    crates(b, bx - 12, bz + 2, 3); // goods for the next train
  }
  // the Polish main line on the embankment: rifle pits on the crest (the bank is the parapet), the ckm
  // wz. 30s sited for flanking fire over the fields, a fire trench at the south foot as the second line
  for (let x = -250 + b.rng.range(12, 22); x <= 280; x += b.rng.range(12, 22)) {
    if (Math.abs(x - CROSSING.x) < 16 || (x > 78 && x < 124)) continue;
    const z = M.railZ(x) - 4.2;
    foxhole(b, x, z, { x: x - 20, z: z - 100 });
  }
  coverLine(b, -250, M.railZ(-250) - 3.5, CROSSING.x - 16, M.railZ(CROSSING.x - 16) - 3.5, NORTH);
  coverLine(b, CROSSING.x + 16, M.railZ(CROSSING.x + 16) - 3.5, 280, M.railZ(280) - 3.5, NORTH);
  guns.push(gunNest(b, 'ckm_wz30', -95, M.railZ(-95) - 3.6, { x: rx(-260) - 20, z: -260 }, 'Embankment, west of the crossing: obliquely over the fields to Mokra III'));
  guns.push(gunNest(b, 'ckm_wz30', 42, M.railZ(42) - 3.6, { x: rx(-140), z: -140 }, 'Embankment by the crossing: straight up the road'));
  guns.push(gunNest(b, 'ckm_wz30', 205, M.railZ(205) - 3.6, { x: 40, z: -230 }, 'Embankment, east: flanking fire across the east fields'));
  const tr = (x: number, o: number): { x: number; z: number } => ({ x, z: M.railZ(x) + o });
  b.trench([tr(-230, 14), tr(-190, 12), tr(-150, 14.5), tr(-110, 12.5), tr(-70, 14), tr(-30, 12.5), tr(-12, 13)], NORTH);
  b.trench([tr(24, 11), tr(46, 11.5), tr(72, 11)], NORTH);
  b.trench([tr(135, 14), tr(170, 12.5), tr(205, 14.5), tr(240, 12.5)], NORTH);
  // barbed wire across the fields before the crest, clear of the road and the crossing
  b.barbedWire(-160, M.railZ(-160) - 22, -60, M.railZ(-60) - 24);
  b.barbedWire(70, M.railZ(70) - 24, 170, M.railZ(170) - 22);

  // ======================== Mokra II: the village street south of the railway ========================
  // Cottages both sides, brick houses at the crossroads by the church lane (a shop, the inn), the lane to
  // Wilkowiecko branching west at the north end. A few hits from the German guns.
  const m2: [number, 1 | -1, FarmOpts][] = [
    [104, -1, { damaged: true }],
    [96, 1, { orchard: false }],
    [128, 1, {}],
    [176, -1, {}],
    [163, 1, { brick: true }],
    [205, -1, { brick: true, eaves: true }],
    [196, 1, { barnDamaged: true }],
    [237, -1, {}],
    [229, 1, { eaves: true }],
    [267, -1, { burnt: true }],
    [261, 1, { town: true, barn: false, orchard: false }],
    [300, -1, { town: true, orchard: false }],
    [326, -1, { eaves: true }],
    [339, 1, { town: true, damaged: true, barn: false, orchard: false }],
    [367, 1, {}],
    [396, -1, {}],
    [399, 1, { damaged: true }],
    [430, -1, { brick: true }],
    [432, 1, {}],
  ];
  for (const [z, side, o] of m2) farm(b, roadFrame(z), side, o);
  waysideCross(b, 31, 131, 0.1); // at the fork of the Wilkowiecko lane
  waysideCross(b, rx(455) + 6, 455, 0);
  poles(b, rx(60) + 4.2, 60, rx(450) + 4.2, 450);
  for (let i = 0; i < 6; i++) {
    const z = b.rng.range(120, 420), x = rx(z) + (b.rng.next() < 0.5 ? -1 : 1) * b.rng.range(7, 30);
    if (clearOf(x, z, 4) && !inFootprint(b, x, z, 2)) crater(b, x, z, b.rng.range(1.3, 2));
  }

  // ---- The church on its rise, the walled churchyard, the presbytery ----
  const C = M.church;
  // tower front to the west, toward the lane and the churchyard gate
  placeKit(b, 'pl_church', false, C.x - 1, C.z, -Math.PI / 2, (bb) => bb.church(C.x, C.z, Math.PI / 2));
  const cy0 = C.z - 26, cy1 = C.z + 26, cx0 = C.x - 29, cx1 = C.x + 27;
  const wallC = 0x8c857a; // fieldstone and lime
  b.wall(cx0, cy0, cx1, cy0, 1.5, 0.6, wallC, 'concrete', [[42, 46]]);
  b.wall(cx0, cy1, cx1, cy1, 1.5, 0.6, wallC, 'concrete', [[8, 12]]); // the gate to the presbytery
  b.wall(cx0, cy0, cx0, cy1, 1.5, 0.6, wallC, 'concrete', [[22, 30]]); // the main gate on the lane
  b.wall(cx1, cy0, cx1, cy1, 1.5, 0.6, wallC, 'concrete');
  for (const dz of [-4.2, 4.2]) {
    const pz = C.z + dz, pg = b.ground(cx0, pz);
    b.box(cx0, pg - 0.3, pz, 1.0, 2.9, 1.0, 0, 0xc8c0b0, 'brick');
    b.add(new CylinderGeometry(0.02, 0.72, 0.6, 4), mat(0x6e6a62), cx0, pg + 2.9, pz, Math.PI / 4);
  }
  coverLine(b, cx0 + 2, cy0 + 1, cx1 - 2, cy0 + 1, NORTH);
  coverLine(b, cx0 + 1, cy0 + 2, cx0 + 1, C.z - 5, { x: -100, z: C.z - 60 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.2;
    const tx = C.x - 1 + Math.cos(a) * 24, tz = C.z + Math.sin(a) * 21;
    if (Math.abs(tz - C.z) < 6 && tx < C.x) continue;
    b.tree(tx, tz, b.rng.range(15, 21), 'leaf'); // old limes
  }
  graves(b, C.x + 8, C.z - 22, C.x + 23, C.z - 12, () => false);
  graves(b, C.x + 8, C.z + 13, C.x + 23, C.z + 22, () => false);
  guns.push(gunNest(b, 'ckm_wz08', cx0 + 6, cy0 + 2.2, CROSSING, 'Churchyard wall, north-west corner: down onto the crossing', 'none'));
  place(b, 'pl_cottage_brick', C.x - 6, C.z + 46, 0, fbBrick); // the presbytery
  hedge(b, C.x - 26, C.z + 36, C.x + 22, C.z + 36, null);
  sweepWell(b, C.x + 12, C.z + 44, 0);

  // ======================== Wilkowiecko: a hamlet on the lane west of Mokra II ========================
  const wk: [number, 1 | -1, FarmOpts][] = [
    [-228, 1, {}],
    [-262, -1, { brick: true }],
    [-292, 1, { eaves: true, barnDamaged: true }],
    [-322, -1, {}],
    [-356, 1, {}],
    [-392, -1, { damaged: true, orchard: false }],
  ];
  for (const [x, side, o] of wk) farm(b, laneFrame(x), side, o);
  shrine(b, -120, 143, 0.1); // at the bend of the lane
  waysideCross(b, -425, 214, 0.2);

  plantPending(b);

  // ======================== Fields: haystacks, balks, a few lone pear trees ========================
  for (let i = 0; i < 46; i++) {
    const x = b.rng.range(-760, 760), z = b.rng.range(-620, 560);
    if (w.terrain.forest(x, z) > 0.1 || w.terrain.farmland(x, z) < 0.4) continue;
    if (Math.abs(x - rx(z)) < 25 || Math.abs(z - M.railZ(x)) < 30 || !clearOf(x, z, 25)) continue;
    if (Math.hypot(x - M.wilkowiecko.x, z - M.wilkowiecko.z) < 110 || Math.hypot(x - C.x, z - C.z) < 60 || inFootprint(b, x, z, 4)) continue;
    if (b.rng.next() < 0.7) haystack(b, x, z, b.rng.range(0.85, 1.15));
    else b.tree(x, z, b.rng.range(7, 11), 'leaf');
  }
  hedge(b, -520, 60, -300, 80, null);
  hedge(b, 140, 120, 300, 110, null);
  hedge(b, 180, 380, 330, 420, null);

  // ======================== German assembly area (north) ========================
  {
    const N = NORTH;
    for (let i = 0; i < 8; i++) tent(b, N.x - 70 + (i % 4) * 7, N.z - 34 + Math.floor(i / 4) * 6, 0);
    crates(b, N.x + 34, N.z - 26, 8);
    fieldKitchen(b, N.x - 40, N.z + 4, 0.3, 0x4c5246);
    for (let i = 0; i < 6; i++) b.cylinder(N.x + 46 + (i % 3) * 0.7, b.ground(N.x + 46, N.z - 8), N.z - 8 + Math.floor(i / 3) * 0.7, 0.3, 0.3, 0.88, 0x3d4436, 'steel', 10);
    b.box(N.x + 4, b.ground(N.x + 4, N.z - 30), N.z - 30, 1.8, 0.8, 0.9, 0, PALETTE.wood, 'wood'); // the command post's map table
    for (const [mx, mz] of [[N.x + 60, N.z + 40], [N.x + 72, N.z + 37]]) {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        b.box(mx + Math.cos(a) * 1.6, b.ground(mx, mz) - 0.1, mz + Math.sin(a) * 1.6, 1.0, 0.6, 0.6, -a, PALETTE.sandbag, 'sandbag');
      }
    }
  }

  // ======================== Brigade reserve in the wood (south) ========================
  {
    const S = SOUTH, sx = rx(S.z);
    // horse lines: picket ropes between posts where the squadrons' horses stood under the trees
    for (const [hx, hz] of [[sx - 48, S.z - 6], [sx - 48, S.z + 10], [sx + 30, S.z + 20]]) {
      for (let k = 0; k <= 6; k++) b.box(hx + k * 4, b.ground(hx + k * 4, hz), hz, 0.14, 1.3, 0.14, 0, PALETTE.woodDark, null);
      b.add(new BoxGeometry(24, 0.04, 0.04), mat(0x8a7a5a), hx + 12, b.ground(hx + 12, hz) + 1.2, hz);
    }
    fieldKitchen(b, sx + 26, S.z - 8, 1.2, 0x5a5a3c);
    crates(b, sx - 26, S.z - 24, 7);
    for (let i = 0; i < 4; i++) cart(b, sx + 34 + i * 4, S.z - 22, 0, i % 2 === 0);
    for (let i = 0; i < 4; i++) tent(b, sx - 30 + i * 6, S.z + 30, 0);
  }

  // ======================== Woods, with clearings at the bases ========================
  const t = w.terrain;
  for (let z = -800; z < 800; z += 11) {
    for (let x = -800; x < 800; x += 11) {
      const px = x + b.rng.range(-5, 5), pz = z + b.rng.range(-5, 5);
      const dens = t.forest(px, pz);
      if (dens <= 0.05 || b.rng.next() > dens) continue;
      if (Math.hypot(px - SOUTH.x, pz - SOUTH.z) < 55 || !clearOf(px, pz, 8) || inFootprint(b, px, pz, 2)) continue;
      const r = b.rng.next();
      b.tree(px, pz, b.rng.range(12, 24), r < 0.55 ? 0 : r < 0.85 ? 1 : 2);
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
      [Faction.Poland]: [SOUTH, PL_MOKRA2, PL_EMBANKMENT],
      [Faction.Germany]: [NORTH, { x: NORTH.x + 30, z: NORTH.z - 10 }, { x: NORTH.x - 30, z: NORTH.z - 10 }],
    },
  };
}
