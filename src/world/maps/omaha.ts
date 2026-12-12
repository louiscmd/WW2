// Omaha Beach, 6 June 1944: Dog Green and the Vierville draw (D-1). The 116th Infantry Regiment (29th
// Division) and C Company of the 2nd Ranger Battalion against Widerstandsnester 70-73 of the 352nd and 716th
// Infantry Divisions.
//
// A compact version of the ground (not a survey). From the sea: the low-water line where the men wade ashore
// (the landing craft come in part 5), some 300 m of wet tidal flat with its runnel, three belts of obstacles
// (Element C gates furthest out, log ramps and stakes topped with Teller mines, Czech hedgehogs nearer the
// shore), shell holes; the shingle bank of round grey stones; the sea wall (masonry at Vierville, timber east
// of it) with gaps where it was broken or had steps; the promenade and its seaside villas, most of them pulled
// down by the Germans to clear the field of fire, the rest shell-torn; wire; the grassy bluffs, scrub and burnt
// grass on their faces, minefields with their signs between the strongpoints; the D-1 draw shut by its concrete
// anti-tank wall, the 88 mm casemate of WN 72 on its west side firing east along the beach, the 50 mm casemate on
// its east side firing west, Tobruk pits with machine guns and tank turrets, trenches and mortar pits on the bluff
// tops (WN 73 west of the draw, WN 71 and WN 70 east of it, WN 68 above the Les Moulins draw); the Hôtel du
// Casino on the lip of the draw; Vierville-sur-Mer on the plateau, grey stone houses along the coast road, the
// church at the crossroads, walled courtyard farms; the bocage behind, small fields boxed in by earth banks
// grown with hedges and trees, apple orchards; the German assembly area in a farm in the bocage.
//
// Coordinates: x = east, z = south (the sea is at negative z). Layout in src/sim/terrains/omaha.ts (OMAHA).
import { BoxGeometry, CanvasTexture, CylinderGeometry, DoubleSide, IcosahedronGeometry, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3 } from 'three';
import type { Collider } from '../collision';
import { Faction } from '../../sim/ballistics';
import { Vec2 } from '../../sim/terrain';
import {
  bluffFootZ, bluffTopZ, bocageAt, D1_AXIS, hash01, OMAHA, OMAHA_MINEFIELDS, promenadeZ, seaWallZ, shingleZ,
} from '../../sim/terrains/omaha';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { buildingAsset } from '../models';
import { World } from '../world';
import { MapLayout, crates, EmplacementDef, gunNest } from './common';
import { fieldKitchen, haystack, tent } from './kock';
import { cart, coverLine } from './railwayTown';

const O = OMAHA;
const SP = O.spawns, ZN = O.zones;
const SEA: Vec2 = { x: -150, z: -700 };
/** Norman grey stone (granite and limestone rubble walls). */
const STONE = 0x948f84;
// Norman houses: bare grey stone and weathered grey roofs, not the kit's render, red tiles and red tin
const GREY = {
  plaster: 'bld_stone_plinth',
  swap: { bld_plaster_white: 'bld_stone_plinth', bld_roof_tiles: 'bld_roof_shingle', bld_roof_tin: 'bld_roof_shingle', bld_brick_red: 'bld_stone_plinth', bld_brick_dark: 'bld_stone_plinth' },
};

/**
 * Live mines (src/game/battles/omaha.ts sets them off when a man treads on one): those on the bluffs, and the Teller
 * mines on the hedgehogs a man can brush against (r: how close sets it off, default 1 m).
 */
export const omahaMines: { x: number; z: number; live: boolean; r?: number }[] = [];

/**
 * The Shermans knocked out at the waterline before the battle (the battle script puts burning M4A1 wrecks here):
 * x, z, yaw (three.js yaw of the hull's long axis, tank yaw = yaw + PI faces inland) and the turret's traverse.
 */
export const omahaWrecks: { x: number; z: number; yaw: number; turret: number; dd: boolean }[] = [];

/** Wrecked boats and dozers on the flat (the battle script lights them: fire where `fire`, smoke from all). */
export const omahaFires: { x: number; z: number; fire: boolean }[] = [];

/**
 * The middle stretch of the anti-tank wall across the D-1 draw, over the road, that the engineers blow once the
 * draw is taken (battle script): its colliders and its mesh (not merged, so it can be taken away).
 */
export const omahaWallPlug: { colliders: Collider[]; mesh: Mesh | null; x: number; z: number; blown: boolean } = { colliders: [], mesh: null, x: 0, z: 0, blown: false };

const KEEP: { x: number; z: number; r: number }[] = [
  { ...O.germanBase, r: 28 },
  { ...O.usBeach, r: 14 }, { ...O.usBeachWest, r: 14 }, { ...O.usBeachEast, r: 14 },
  ...Object.values(SP).map((p) => ({ ...p, r: 12 })),
  ...Object.values(ZN).map((p) => ({ ...p, r: 9 })),
];
function clearOf(x: number, z: number, margin = 0): boolean {
  return KEEP.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + margin);
}

/** Distance from a point to the nearest road centre line. */
function roadDist(x: number, z: number): number {
  let best = Infinity;
  for (const line of O.roads) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], c = line[i + 1];
      const vx = c.x - a.x, vz = c.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz)));
      best = Math.min(best, Math.hypot(a.x + vx * t - x, a.z + vz * t - z));
    }
  }
  return best;
}

function inFootprint(b: Builder, x: number, z: number, m: number): boolean {
  return b.footprints.some(([fx, fz, fw, fd, yaw]) => {
    const dx = x - fx, dz = z - fz, c = Math.cos(yaw), s = Math.sin(yaw);
    return Math.abs(dx * c - dz * s) < fw / 2 + m && Math.abs(dx * s + dz * c) < fd / 2 + m;
  });
}

function freeSpot(b: Builder, x: number, z: number, road = 6, margin = 3): boolean {
  return roadDist(x, z) > road && clearOf(x, z, margin) && !inFootprint(b, x, z, 1.5);
}

/** Yaw that turns a model's local -z (its front) toward a point. */
function yawToward(x: number, z: number, t: Vec2): number {
  return Math.atan2(-(t.x - x), -(t.z - z));
}

function half(id: string, fx: number, fz: number): { x: number; z: number } {
  const a = buildingAsset(id);
  return a ? { x: a.half.x, z: a.half.z } : { x: fx, z: fz };
}

/** A kit building re-plastered grey (Norman stone), its damaged variant if asked; a grey stone house if not loaded. */
function stoneHouse(b: Builder, id: string, damaged: boolean, x: number, z: number, yaw: number, w = 10, d = 8, h = 5): void {
  if (damaged && b.building(`${id}_damaged`, x, z, yaw, undefined, false, GREY)) return;
  if (b.building(id, x, z, yaw, undefined, false, GREY)) return;
  b.house(x, z, yaw, w, d, h, STONE, 0x4a4c50, 'brick');
}

// ------------------------------------------------------------------------------------------- beach obstacles

const RUST = mat(0x3f322a, { metalness: 0.45, roughness: 0.8 });
const LOG = mat(0x5e4b36, { roughness: 1 });
const MINE = mat(0x3c4236, { metalness: 0.4, roughness: 0.7 });

/** A cover point on the seaward side of an obstacle (the fire comes from the bluffs, to the south). */
function seaCover(b: Builder, x: number, z: number, back: number): void {
  b.cover.push({ x, y: b.ground(x, z - back), z: z - back, nx: 0, nz: 1, claimedBy: -1 });
}

/** A Teller mine strapped to the top of an obstacle. */
function tellerMine(b: Builder, x: number, y: number, z: number): void {
  b.add(new CylinderGeometry(0.16, 0.16, 0.09, 10), MINE, x, y + 0.05, z);
}

/**
 * Element C ("Belgian gate"): a steel gate about 3 m wide and 2.5 m high, its face to the sea, braced back on
 * girders; the outermost belt, awash at half tide.
 */
function elementC(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z) - 0.1, c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  for (const lx of [-1.5, -0.5, 0.5, 1.5]) {
    const [px, pz] = at(lx, 0);
    b.add(new BoxGeometry(0.2, 2.5, 0.2), RUST, px, g + 1.25, pz, yaw);
  }
  for (const y of [0.25, 1.3, 2.45]) b.add(new BoxGeometry(3.1, 0.2, 0.2), RUST, x, g + y, z, yaw);
  for (const sd of [-1, 1]) b.add(new BoxGeometry(0.1, 3.4, 0.1), RUST, ...at(0, 0.04), g + 1.25, yaw, 0, sd * 0.88);
  for (const sd of [-1, 1]) {
    // the girders bracing it back toward the shore, and the base rails
    const [bx, bz] = at(sd * 1.4, 1.3);
    b.add(new BoxGeometry(0.12, 0.12, 3.1), RUST, bx, g + 1.25, bz, yaw, 0.7, 0);
    const [rx, rz] = at(sd * 1.4, 1.6);
    b.add(new BoxGeometry(0.14, 0.14, 3.2), RUST, rx, g + 0.1, rz, yaw);
  }
  b.col.addBox(x, g + 1.25, z, 1.55, 1.25, 0.12, yaw, 'steel', true, true);
  seaCover(b, x, z, 0.9);
}

/** A log ramp: a heavy log sloping up toward the sea on a prop, a Teller mine on its seaward end. */
function logRamp(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z), c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const len = 4.6, pitch = 0.42;
  // centre of the log: its shore end on the sand, its sea end (local -z) raised
  const [cx, cz] = at(0, 0);
  b.add(new CylinderGeometry(0.17, 0.2, len, 8), LOG, cx, g + Math.sin(pitch) * len / 2, cz, yaw, -Math.PI / 2 + pitch, 0);
  const [px, pz] = at(0, -len / 2 * Math.cos(pitch) + 0.4);
  const top = g + Math.sin(pitch) * len - 0.2;
  b.add(new CylinderGeometry(0.13, 0.15, top - g, 7), LOG, px, g + (top - g) / 2, pz, yaw);
  const [mx, mz] = at(0, -len / 2 * Math.cos(pitch));
  tellerMine(b, mx, g + Math.sin(pitch) * len + 0.05, mz);
  b.col.addBox(cx, g + 0.6, cz, 0.25, 0.6, len / 2 * Math.cos(pitch), yaw, 'wood', true, true);
  seaCover(b, mx, mz, 0.6);
}

/** A stake: a log driven in leaning toward the sea, a Teller mine on its top. */
function stake(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z), lean = 0.35, len = 3.2;
  b.add(new CylinderGeometry(0.12, 0.15, len, 7), LOG, x, g + Math.cos(lean) * len / 2 - 0.3, z - Math.sin(lean) * len / 2, 0, -lean, 0);
  tellerMine(b, x, g + Math.cos(lean) * len - 0.35, z - Math.sin(lean) * len);
}

/** A Czech hedgehog: three steel angle girders crossed and riveted, about 1.8 m high; some with a Teller mine wired on. */
function hedgehog(b: Builder, x: number, z: number, yaw: number, mined = false, cover = true): void {
  const g = b.ground(x, z);
  const len = 2.3;
  for (const [p, r] of [[0.95, 0], [-0.95, 0], [0, 0.95]] as const) {
    b.add(new BoxGeometry(0.22, len, 0.22), RUST, x, g + 0.85, z, yaw + (p === 0 ? 0 : Math.PI / 4), p, r);
  }
  b.col.addBox(x, g + 0.7, z, 0.55, 0.7, 0.55, yaw, 'steel', true, true);
  if (mined) {
    tellerMine(b, x, g + 1.55, z);
    omahaMines.push({ x, z, live: true, r: 0.7 });
  }
  if (cover) seaCover(b, x, z, 1.1);
}

/**
 * The belts across the whole front, dense (the Germans had been planting them for months; at Omaha some 3,700
 * obstacles stood on the tidal flat), not in rows: each belt is two or three ragged lines with gaps, stagger, some knocked
 * askew. Element C furthest out, log ramps and stakes with Teller mines, hedgehogs nearest the shingle, a quarter of
 * them mined. Only every other obstacle gives the AI a cover point (they stand close enough to share them).
 */
function obstacles(b: Builder): void {
  const B = O.belts;
  let n = 0;
  for (const dz of [0, -15]) {
    for (let x = -790; x < 790;) {
      x += b.rng.range(7, 14);
      if (b.rng.next() < 0.1) continue; // a gap blown or never filled
      const z = B.elementC + dz + 10 * Math.sin(x / 210 + dz) + b.rng.range(-5, 5);
      if (clearOf(x, z, 6)) elementC(b, x, z, b.rng.range(-0.12, 0.12) + (b.rng.next() < 0.1 ? b.rng.range(-0.6, 0.6) : 0));
    }
  }
  for (const dz of [-18, 0, 16]) {
    for (let x = -790; x < 790;) {
      x += b.rng.range(4, 8.5);
      const z = B.ramps + dz + 8 * Math.sin(x / 170 + 1 + dz) + b.rng.range(-4, 4);
      if (!clearOf(x, z, 5)) continue;
      if (b.rng.next() < 0.45) logRamp(b, x, z, b.rng.range(-0.15, 0.15));
      else stake(b, x, z + b.rng.range(-5, 5));
    }
  }
  for (const dz of [-12, 0, 11]) {
    for (let x = -790; x < 790;) {
      x += b.rng.range(4.5, 9);
      const z = B.hedgehogs + dz + 6 * Math.sin(x / 130 + 2 + dz) + b.rng.range(-4, 4);
      if (clearOf(x, z, 5)) hedgehog(b, x, z, b.rng.range(0, Math.PI), b.rng.next() < 0.25, n++ % 2 === 0);
    }
  }
}

/**
 * A landing craft wrecked on the flat: broached to the surf, holed by a shell or a mine, half full of water; its ramp
 * down or torn off. Steel and plywood as a collider (cover from the bluffs on its landward side).
 */
function wreckedBoat(b: Builder, x: number, z: number, yaw: number, list: number): void {
  const g = b.ground(x, z) - 0.35;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const paint = mat(0x3b4038, { roughness: 0.9 }), burnt = mat(0x1d1b19, { roughness: 1 });
  b.add(new BoxGeometry(3.2, 0.45, 10.6), burnt, x, g + 0.2, z, yaw, 0, list);
  for (const sd of [-1, 1]) {
    const [px, pz] = at(sd * 1.55, 0);
    b.add(new BoxGeometry(0.12, 1.3, 10.4), b.rng.next() < 0.5 ? paint : burnt, px, g + 0.85 + sd * list * 1.5, pz, yaw, 0, list);
  }
  const [sx, sz] = at(0, 3.6);
  b.add(new BoxGeometry(3.2, 1.3, 3.2), paint, sx, g + 0.9, sz, yaw, 0, list);
  if (b.rng.next() < 0.6) {
    // the ramp down on the sand
    const [rx, rz] = at(0, -6.4);
    b.add(new BoxGeometry(3.0, 0.1, 2.1), paint, rx, b.ground(rx, rz) + 0.08, rz, yaw, 0.08, 0);
  }
  b.col.addBox(x, g + 0.8, z, 1.65, 0.8, 5.3, yaw, 'steel', true, true);
  b.cover.push({ x: x, y: b.ground(x, z + 2.4), z: z + 2.4, nx: 0, nz: 1, claimedBy: -1 });
  omahaFires.push({ x, z, fire: b.rng.next() < 0.4 });
}

/** A D7 bulldozer of the engineers (the gap-clearing teams lost most of theirs): blade and tracks, burnt out. */
function wreckedDozer(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const burnt = mat(0x2a2622, { roughness: 1, metalness: 0.3 }), rust = mat(0x4a3424, { roughness: 1 });
  for (const sd of [-1, 1]) b.add(new BoxGeometry(0.6, 0.9, 3.9), burnt, ...at(sd * 1.1, 0), g + 0.45, yaw);
  b.add(new BoxGeometry(1.7, 1.2, 2.6), rust, x, g + 1.4, z, yaw);
  b.add(new BoxGeometry(1.6, 1.3, 1.2), burnt, ...at(0, 1.2), g + 2.4, yaw);
  b.add(new BoxGeometry(3.6, 1.2, 0.2), rust, ...at(0, -2.4), g + 0.6, yaw, 0.15, 0);
  b.col.addBox(x, g + 1.1, z, 1.4, 1.1, 2.2, yaw, 'steel', true, true);
  b.cover.push({ x, y: b.ground(x, z - 2.8), z: z - 2.8, nx: 0, nz: 1, claimedBy: -1 });
  omahaFires.push({ x, z, fire: true });
}

/**
 * A shell hole in the sand from the bombing and the rockets before H-Hour: a bowl dug in the ground itself, the sand
 * thrown up into a rim (cover for a man lying in it), the same as the craters the shells dig during the battle.
 */
function beachCrater(b: Builder, x: number, z: number, r: number): void {
  b.col.crater(x, z, Math.max(4.2, r * 1.8), 0.7 + 0.15 * r);
  b.cover.push({ x, y: b.ground(x, z), z: z - 0.1, nx: 0, nz: 1, claimedBy: -1 });
}

/**
 * A Sherman knocked out as it came ashore (the battle script places the burning M4A1 itself, see omahaWrecks): here
 * its armour as a collider (bullets and men stop against it, tanks can not drive through) and the cover behind it.
 */
function wreck(b: Builder, x: number, z: number, yaw: number, turret: number, dd = false): void {
  const g = b.ground(x, z), c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  b.col.addBox(x, g + 1.0, z, 1.28, 0.95, 2.85, yaw, 'steel');
  omahaWrecks.push({ x, z, yaw, turret, dd });
  coverLine(b, ...at(-2.0, -2.4), ...at(-2.0, 2.4), { x, z: z + 100 });
}

/** Round shingle stones scattered on the bank (merged, visual only). */
function shingleStones(b: Builder): void {
  const tones = [mat(0x8a8478, { roughness: 0.9 }), mat(0x6f6a62, { roughness: 0.9 }), mat(0xa39d90, { roughness: 0.9 })];
  const geo = new IcosahedronGeometry(1, 0);
  for (let i = 0; i < 2200; i++) {
    const x = b.rng.range(-790, 790), sz = shingleZ(x);
    const z = sz + b.rng.range(-14, 8);
    const r = b.rng.range(0.07, 0.2);
    const g = geo.clone().scale(r, r * 0.7, r);
    b.add(g, tones[i % 3], x, b.ground(x, z) + r * 0.3, z, b.rng.range(0, 6));
  }
}

// ------------------------------------------------------------------------------------------- the sea wall and promenade

/** Gaps in the sea wall: steps and slipways down to the beach, and stretches broken by the shelling. */
const WALL_GAPS = [-512, -470, -428, -386, -300, -252, -214, -176, -132, -92, -48, -6, 38, 82, 124];

function seaWall(b: Builder): void {
  for (let x = O.wallFrom; x < O.wallTo; x += 5) {
    const xm = x + 2.5;
    if (WALL_GAPS.some((gx) => Math.abs(xm - gx) < 4.5)) continue;
    if (Math.abs(xm - O.casemate88.x) < 6) continue; // the casemate is built into the wall
    const z = seaWallZ(xm) + 0.45;
    const zA = seaWallZ(x), zB = seaWallZ(x + 5);
    const yaw = Math.atan2(-(zB - zA), 5);
    const g = b.ground(xm, z - 1.2) - 0.4;
    const timber = xm > -110;
    if (timber) {
      // the timber wall: planks behind piles
      b.box(xm, g, z, 5.05, 4.85 - g, 0.5, yaw, 0x5b4a36, 'wood');
      for (const o of [-2, 0, 2]) b.add(new CylinderGeometry(0.14, 0.16, 4.9 - g + 0.2, 7), LOG, xm + o, (g + 4.9) / 2 + 0.1, z - 0.35);
    } else {
      b.box(xm, g, z, 5.05, 4.95 - g, 0.85, yaw, 0x605c54, 'concrete');
      b.add(new BoxGeometry(5.05, 0.18, 1.0), mat(0x54514a), xm, 4.95, z, yaw); // coping
    }
    // men huddled under the wall: cover at its foot on the beach side
    const cz = seaWallZ(xm) - 0.9;
    b.cover.push({ x: xm, y: b.ground(xm, cz), z: cz, nx: 0, nz: 1, claimedBy: -1 });
  }
}

/** Concertina and double-apron wire, broken where the gaps are. */
function wireLine(b: Builder, x0: number, x1: number, zAt: (x: number) => number, gapEvery: number, gapW = 6): void {
  let x = x0;
  while (x < x1) {
    const len = Math.min(x1 - x, gapEvery - gapW + b.rng.range(-6, 6));
    if (len > 4) b.barbedWire(x, zAt(x), x + len, zAt(x + len));
    x += len + gapW;
  }
}

/** The seaside villas along the promenade: most pulled down by the Germans, the rest shell-torn. */
function villas(b: Builder): void {
  const plots: [number, 'ruin' | 'house' | 'cottage'][] = [
    [-522, 'ruin'], [-486, 'house'], [-448, 'ruin'], [-404, 'cottage'],
    [-236, 'ruin'], [-198, 'ruin'], [-154, 'house'], [-110, 'ruin'], [-72, 'cottage'], [-2, 'ruin'], [30, 'house'], [70, 'ruin'], [108, 'cottage'],
  ];
  for (const [x, kind] of plots) {
    const z = promenadeZ(x) + 17 + b.rng.range(-2, 3);
    if (!clearOf(x, z, 10)) continue;
    const yaw = Math.PI + b.rng.range(-0.05, 0.05); // facing the sea
    if (kind === 'ruin') {
      b.ruin(x, z, yaw, b.rng.range(9, 12), b.rng.range(7, 9), b.rng.range(3.5, 5.5), STONE);
    } else {
      const id = kind === 'house' ? 'pl_townhouse' : 'pl_cottage_brick';
      stoneHouse(b, id, true, x, z, yaw);
    }
    // the garden wall on the promenade, broken
    const wz = promenadeZ(x) + 6;
    b.wall(x - 6, wz, x - 1.5, wz, 1.1, 0.45, STONE, 'brick');
    coverLine(b, x - 5.5, wz - 0.6, x - 2, wz - 0.6, { x, z: wz + 100 });
    if (b.rng.next() < 0.6) {
      b.wall(x + 1.5, wz, x + 5, wz, 0.8, 0.45, STONE, 'brick');
      coverLine(b, x + 2, wz - 0.6, x + 4.5, wz - 0.6, { x, z: wz + 100 });
    }
  }
}

// ------------------------------------------------------------------------------------------- German works

// weathered, salt-stained concrete (fresh grey reads blue-white under the overcast)
const CONC = 0x57544c;

/**
 * A gun casemate of WN 72 facing `toward`: reinforced concrete 2 m thick, the embrasure in the front wall
 * (men inside fire out of it beside the gun), the entrance at the back. kind '88': the H677-type casemate for
 * the 8.8 cm Pak 43/41, firing in enfilade along the beach, its seaward flank shielded by a wing wall so the
 * ships could not see the embrasure; '50': the smaller casemate for a 5 cm KwK.
 */
function casemate(b: Builder, x: number, z: number, toward: Vec2, kind: '88' | '50'): void {
  const big = kind === '88';
  const w = big ? 9.5 : 7, d = big ? 8 : 6.4, t = big ? 1.9 : 1.5, H = 2.6, R = big ? 1.9 : 1.5;
  const yaw = yawToward(x, z, toward);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const wx = (lx: number, lz: number): number => x + lx * c + lz * s;
  const wz = (lx: number, lz: number): number => z - lx * s + lz * c;
  const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, 0]].map(([lx, lz]) => b.ground(wx(lx, lz), wz(lx, lz)));
  const g = Math.max(...corners) + 0.05, gMin = Math.min(...corners) - 0.5;
  b.footprint(x, z, w + 1, d + 1, yaw);
  b.box(x, gMin, z, w, g - gMin, d, yaw, PALETTE.concreteDark, 'concrete');
  const wall = (lx: number, lz: number, bw: number, bd: number, y0: number, y1: number): void =>
    b.box(wx(lx, lz), y0, wz(lx, lz), bw, y1 - y0, bd, yaw, CONC, 'concrete');
  // front wall with the embrasure (stepped, wider outside)
  const fz = -d / 2 + t / 2, ew = big ? 2.4 : 1.6, sill = g + 0.95, lintel = g + 1.85;
  wall(0, fz, w, t, gMin, sill);
  wall(0, fz, w, t, lintel, g + H);
  wall((-w / 2 - ew / 2) / 2, fz, w / 2 - ew / 2, t, sill, lintel);
  wall((w / 2 + ew / 2) / 2, fz, w / 2 - ew / 2, t, sill, lintel);
  b.add(new BoxGeometry(ew + 1.2, 0.2, 0.6), mat(0x5d5a52), wx(0, -d / 2 - 0.25), lintel + 0.1, wz(0, -d / 2 - 0.25), yaw);
  // back wall with the entrance, side walls, roof slab
  const bz = d / 2 - t / 2, door = w / 4, dw = 1.1;
  wall((-w / 2 + door - dw / 2) / 2, bz, door - dw / 2 + w / 2, t, gMin, g + H);
  wall((door + dw / 2 + w / 2) / 2, bz, w / 2 - door - dw / 2, t, gMin, g + H);
  wall(door, bz, dw, t, g + 2.05, g + H);
  for (const sx of [-1, 1]) wall(sx * (w / 2 - t / 2), 0, t, d - 2 * t, gMin, g + H);
  b.box(x, g + H, z, w + 0.4, R, d + 0.4, yaw, CONC, 'concrete');
  // the wing wall on the seaward flank, reaching past the embrasure
  // local +x points north (to the sea) when sin(yaw) > 0
  const seaSide = s > 0 ? 1 : -1;
  const wingX = seaSide * (w / 2 - t / 2);
  wall(wingX, -d / 2 - 2.2, t, 4.4, gMin, g + H + R);
  // the gun: barrel out through the embrasure, the cradle and shield inside
  const barrel = big ? 6.4 : 3.4, r = big ? 0.11 : 0.07;
  b.add(new CylinderGeometry(r * 0.8, r, barrel, 10), mat(0x3d4038, { metalness: 0.5 }), wx(0, -d / 2 + 0.6 - barrel / 2 + 1.6), g + 1.35, wz(0, -d / 2 + 0.6 - barrel / 2 + 1.6), yaw, -Math.PI / 2, 0);
  b.box(wx(0, -d / 2 + t + 0.9), g + 0.6, wz(0, -d / 2 + t + 0.9), 1.9, 1.2, 1.6, yaw, 0x4b4e45, 'steel');
  b.doorways.push({ x: wx(door, d / 2), z: wz(door, d / 2), nx: s, nz: c });
  for (const ex of [-ew / 2 - 0.2, ew / 2 + 0.2]) b.cover.push({ x: wx(ex, -d / 2 + t + 0.35), y: g, z: wz(ex, -d / 2 + t + 0.35), nx: -s, nz: -c, claimedBy: -1, strong: true });
  // ammunition niche and the blast wall at the entrance
  b.box(wx(door, d / 2 + 2.2), b.ground(wx(door, d / 2 + 2.2), wz(door, d / 2 + 2.2)) - 0.3, wz(door, d / 2 + 2.2), 2.8, 2.4, 0.7, yaw, CONC, 'concrete');
}

/** A Tobruk (Ringstand): a concrete pit with a round opening; the gun on its collar (the crew stands inside). */
function tobruk(b: Builder, x: number, z: number, turret = false, toward?: Vec2): void {
  const g = b.ground(x, z);
  b.box(x, g - 0.6, z, 3.4, 0.68, 3.4, 0, CONC, null);
  b.add(new CylinderGeometry(0.75, 0.75, 0.04, 14), mat(0x1a1a18), x, g + 0.1, z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.add(new BoxGeometry(0.7, 0.3, 0.35), mat(CONC), x + Math.cos(a) * 1.1, g + 0.2, z + Math.sin(a) * 1.1, -a + Math.PI / 2);
  }
  if (turret) {
    // a captured tank turret on the collar (a Renault FT or Somua turret, as on many Tobruks of the Atlantic Wall)
    const yaw = toward ? yawToward(x, z, toward) : 0;
    b.cylinder(x, g + 0.25, z, 0.7, 0.82, 0.85, 0x5a5e4c, 'steel', 8);
    b.add(new CylinderGeometry(0.05, 0.06, 1.4, 8), mat(0x34362f), x - Math.sin(yaw) * 0.95, g + 0.8, z - Math.cos(yaw) * 0.95, yaw, -Math.PI / 2, 0);
  }
}

/**
 * Where a machine gun on the bluff can see the beach: from a spot on the crest, walks forward down the slope
 * (the military crest) and a little to either side until the ground no longer masks the arc of fire within
 * 150 m at the height of a man.
 */
function siteMg(b: Builder, x0: number, z0: number, toward: Vec2): Vec2 {
  const fx = toward.x - x0, fz = toward.z - z0, l = Math.hypot(fx, fz) || 1, ux = fx / l, uz = fz / l;
  const score = (x: number, z: number): number => {
    const y0 = b.ground(x, z) + 0.45;
    let clear = 0, n = 0;
    for (let a = -30; a <= 30; a += 6) {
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
  for (let k = 0; k <= 36; k += 3) {
    for (const side of [0, -5, 5]) {
      const x = x0 + ux * k - uz * side, z = z0 + uz * k + ux * side;
      if (!freeSpot(b, x, z, 4, 2)) continue;
      const sc = score(x, z);
      if (sc >= 0.8) return { x, z };
      if (sc > bestS) { bestS = sc; best = { x, z }; }
    }
  }
  return best;
}

/** A mortar pit: a ring of sandbags, the 8 cm Granatwerfer 34 on its baseplate, bombs in their cases. */
function mortarPit(b: Builder, x: number, z: number): void {
  for (let i = 0; i < 7; i++) {
    const a0 = (i / 8) * Math.PI * 2 + 0.4, a1 = ((i + 1) / 8) * Math.PI * 2 + 0.4;
    b.sandbags(x + Math.cos(a0) * 2, z + Math.sin(a0) * 2, x + Math.cos(a1) * 2, z + Math.sin(a1) * 2, null, 0.75);
  }
  const g = b.ground(x, z);
  b.add(new BoxGeometry(0.5, 0.06, 0.5), mat(0x3a3d36), x, g + 0.05, z);
  b.add(new CylinderGeometry(0.045, 0.045, 1.15, 8), mat(0x3a3d36), x, g + 0.5, z - 0.25, 0, -0.8, 0);
  for (let i = 0; i < 4; i++) b.box(x + 0.9, g, z + 0.6 - i * 0.35, 0.5, 0.25, 0.3, 0, 0x4a4e3c, null);
  b.cover.push({ x, y: g, z, nx: 0, nz: -1, claimedBy: -1 });
}

let signMat: MeshStandardMaterial | null = null;
/** "Achtung Minen" with a skull: the signs the Germans put along their minefields. */
function mineSignMaterial(): MeshStandardMaterial {
  if (signMat) return signMat;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 48;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#d6cfa4';
    g.fillRect(0, 0, 64, 48);
    g.fillStyle = '#121212';
    g.beginPath();
    g.arc(32, 15, 9, 0, Math.PI * 2);
    g.fill();
    g.fillRect(27, 19, 10, 7);
    g.save();
    g.translate(32, 31);
    for (const r of [0.6, -0.6]) {
      g.rotate(r);
      g.fillRect(-12, -1.5, 24, 3);
      g.rotate(-r);
    }
    g.restore();
    g.fillStyle = '#d6cfa4';
    g.beginPath();
    g.arc(28.5, 14, 2.6, 0, Math.PI * 2);
    g.arc(35.5, 14, 2.6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#121212';
    g.font = 'bold 8px sans-serif';
    g.textAlign = 'center';
    g.fillText('ACHTUNG MINEN', 32, 45);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  signMat = new MeshStandardMaterial({ map: t, side: DoubleSide, roughness: 0.9 });
  return signMat;
}

function mineSign(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  b.add(new BoxGeometry(0.07, 1.3, 0.07), mat(PALETTE.woodDark), x, g + 0.6, z + 0.05);
  b.add(new PlaneGeometry(0.62, 0.46), mineSignMaterial(), x, g + 1.05, z, Math.PI + b.rng.range(-0.15, 0.15));
}

/** The minefields on the bluff faces: signs along the downhill edge, Teller and S-mines laid in the grass. */
function minefields(b: Builder): void {
  omahaMines.length = 0;
  for (const f of OMAHA_MINEFIELDS) {
    for (let x = f.x0; x <= f.x1; x += b.rng.range(14, 22)) {
      const z = bluffFootZ(x) + f.up0 - 2;
      if (freeSpot(b, x, z, 3, 2)) mineSign(b, x, z);
    }
    const n = Math.round(((f.x1 - f.x0) * (f.up1 - f.up0)) / 260);
    for (let i = 0; i < n; i++) {
      const x = b.rng.range(f.x0, f.x1), z = bluffFootZ(x) + b.rng.range(f.up0, f.up1);
      if (!clearOf(x, z, 4) || roadDist(x, z) < 4) continue;
      omahaMines.push({ x, z, live: true });
    }
  }
}

/** A trench along the crest, zig-zagging, facing the sea, from x0 to x1 (a rifleman's post every other bay). */
function crestTrench(b: Builder, x0: number, x1: number, back = 7, posts?: NonNullable<MapLayout['posts']>): void {
  const pts: Vec2[] = [];
  let k = 0;
  for (let x = x0; x <= x1; x += 9) pts.push({ x, z: bluffTopZ(x) + back + (k++ % 2 ? 3 : 0) });
  // keep it off the roads and the spawn/zone spots: split into runs
  let run: Vec2[] = [];
  const flush = (): void => {
    if (run.length > 1) b.trench(run, SEA);
    run = [];
  };
  let n = 0;
  for (const p of pts) {
    if (roadDist(p.x, p.z) < 6 || !clearOf(p.x, p.z, 4)) flush();
    else {
      run.push(p);
      if (posts && n++ % 2 === 0) posts.push({ x: p.x, z: p.z, kind: 'rifle' });
    }
  }
  flush();
}

// ------------------------------------------------------------------------------------------- Vierville and the bocage

/** A walled Norman courtyard farm: house, barn and byre round a yard, a stone wall with the gate. */
function courtyardFarm(b: Builder, x: number, z: number, yaw: number, damaged: boolean): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const hh = half('pl_manor', 10, 7);
  stoneHouse(b, 'pl_manor', damaged, ...at(0, 18 + hh.z * 0.4), yaw + Math.PI, 18, 10, 7);
  const bh = half('pl_barn', 8, 5);
  // the barn and the byre: stone buildings with slate roofs (stand-ins when the kit barn is wood)
  b.house(...at(-17, -2), yaw + Math.PI / 2, bh.x * 2.2, 8, 5, STONE, 0x4a4c50, 'brick');
  b.house(...at(17, 2), yaw - Math.PI / 2, 14, 7, 4.2, STONE, 0x4a4c50, 'brick');
  // the courtyard wall in front, the gate in the middle
  const [ax, az] = at(-20, -16), [bx, bz] = at(20, -16);
  b.wall(ax, az, bx, bz, 2.2, 0.6, STONE, 'brick', [[17.5, 22.5]]);
  for (const sd of [-1, 1]) b.wall(...at(sd * 20, -16), ...at(sd * 20, -10), 2.2, 0.6, STONE, 'brick');
  cart(b, ...at(4, 2), yaw + 0.4, true);
  crates(b, ...at(-6, 6), 2);
}

/**
 * The hedgerows: earth banks a metre high grown with hazel, hawthorn and trees, along the boundaries of the
 * irregular little fields (the Voronoi cells of src/sim/terrains/omaha.ts bocageAt), gaps for the gates.
 */
function bocage(b: Builder, skip: (x: number, z: number) => boolean): void {
  const step = 4;
  for (let z = -100; z < 800; z += step) {
    for (let x = -800; x < 800; x += step) {
      if (z < bluffTopZ(x) + 70) continue;
      const bc = bocageAt(x, z);
      if (bc.d2 - bc.d1 > 3.6) continue;
      // a gate in each boundary: where a hash of the pair of fields says, a gap of a few metres
      const lo = Math.min(bc.ia * 1000 + bc.ja, bc.ib * 1000 + bc.jb), hi = Math.max(bc.ia * 1000 + bc.ja, bc.ib * 1000 + bc.jb);
      const ex = (bc.a.x + bc.b.x) / 2, ez = (bc.a.z + bc.b.z) / 2;
      const gate = hash01(lo, hi, 91);
      const along = (x - ex) * -(bc.b.z - bc.a.z) / bc.d2 + (z - ez) * (bc.b.x - bc.a.x) / bc.d2;
      if (Math.abs(along - (gate - 0.5) * 40) < 4.5) continue;
      if (hash01(lo, hi, 93) < 0.06) continue; // a boundary grubbed out: two fields made one
      if (skip(x, z) || roadDist(x, z) < 6 || !clearOf(x, z, 6) || inFootprint(b, x, z, 3)) continue;
      const dx = -(bc.b.z - bc.a.z), dz = bc.b.x - bc.a.x;
      const yaw = Math.atan2(-dz, dx);
      const g = b.ground(x, z);
      b.box(x, g - 0.4, z, 4.8, 1.45, 1.9, yaw, 0x5e5238, 'earth', { params: { roughness: 1 } });
      if (b.rng.next() < 0.85) b.tree(x + b.rng.range(-1, 1), z + b.rng.range(-1, 1), b.rng.range(3, 5.5), 'leaf');
      if (b.rng.next() < 0.2) b.tree(x, z, b.rng.range(10, 17), b.rng.next() < 0.85 ? 'leaf' : 'birch');
    }
  }
}

/** Apple orchards in some of the pastures near the farms. */
function orchards(b: Builder, skip: (x: number, z: number) => boolean): void {
  for (let z = 0; z < 800; z += 9) {
    for (let x = -800; x < 800; x += 9) {
      const px = x + b.rng.range(-2, 2), pz = z + b.rng.range(-2, 2);
      if (pz < bluffTopZ(px) + 90) continue;
      const bc = bocageAt(px, pz);
      const k = hash01(bc.ia, bc.ja, 77);
      if (k < 0.35 || k > 0.5 || bc.d2 - bc.d1 < 10) continue;
      if (skip(px, pz) || roadDist(px, pz) < 8 || !clearOf(px, pz, 6) || inFootprint(b, px, pz, 3)) continue;
      b.tree(px, pz, b.rng.range(4, 6.5), 'leaf');
    }
  }
}

// ------------------------------------------------------------------------------------------- the MG line

/**
 * Share of a gun's field of fire (its 35 degrees either side of `aim`, out to 150 m, at the bore) clear of the
 * colliders already built; ground rising beyond 80 m counts as clear (the measure of the map checks, acceptance.ts).
 */
function fieldClear(b: Builder, x: number, z: number, aim: Vec2): number {
  const from = new Vector3(x, b.ground(x, z) + 0.9, z);
  const base = Math.atan2(aim.x - x, aim.z - z);
  const dir = new Vector3();
  let clear = 0, n = 0;
  for (let i = 0; i <= 10; i++) {
    const a = base + ((i - 5) / 5) * (35 * Math.PI / 180);
    const tx = x + Math.sin(a) * 150, tz = z + Math.cos(a) * 150;
    dir.set(tx - x, b.ground(tx, tz) + 1.0 - from.y, tz - z);
    const len = dir.length();
    dir.normalize();
    const start = from.clone().addScaledVector(dir, 2.6);
    const hit = b.col.raycast(start, dir, len - 2.6);
    const d = hit ? hit.distance + 2.6 : 150;
    clear += hit && hit.terrain && d > 80 ? 1 : Math.min(d, 150) / 150;
    n++;
  }
  return clear / n;
}

/** Least distance between two gun nests of the bluffs (m): closer, their Tobruks, crews and rifle pits overlap. */
export const NEST_SPACING = 10;

/**
 * The machine guns of WN 70-73 sweeping the beach (MG 42s on the Lafette 42): along the lower slopes and the military
 * crest of the bluffs, in Tobruks, trench bays and sandbagged nests, and in the villas' ruins on the promenade, each
 * laid to fire obliquely across the flat and the shingle (grazing fire, interlocking with its neighbours). Returns the
 * emplacements; `posts` gets the riflemen's pits beside them. `taken`: guns and Tobruks already built (WN 70-73's own
 * MG 34s, the turret Tobruks): no nest goes within NEST_SPACING of one of them or of another nest of the line.
 */
function mgLine(b: Builder, posts: NonNullable<MapLayout['posts']>, taken: readonly Vec2[]): EmplacementDef[] {
  const out: EmplacementDef[] = [];
  const crowded = (x: number, z: number): boolean =>
    [...taken, ...out].some((g) => Math.hypot(g.x - x, g.z - z) < NEST_SPACING);
  let k = 0;
  for (let x = -560; x <= 300; x += b.rng.range(28, 42)) {
    // alternate: low on the slope (grazing over the shingle), high on the crest (plunging onto the flat)
    const low = k++ % 2 === 0;
    const z0 = low ? bluffFootZ(x) + b.rng.range(14, 26) : bluffTopZ(x) - b.rng.range(2, 8);
    // oblique: across the front toward the next stretch of beach (east or west), short of the shingle
    const sd = k % 4 < 2 ? 1 : -1;
    const aim = { x: x + sd * b.rng.range(90, 180), z: shingleZ(x) - b.rng.range(25, 90) };
    let p = siteMg(b, x, z0, aim);
    // the terrain alone said it was clear; the villas, the wall and the trenches already built may not agree
    if (fieldClear(b, p.x, p.z, aim) < 0.65) {
      const up = siteMg(b, x, z0 + (low ? 10 : -6), aim);
      if (fieldClear(b, up.x, up.z, aim) < 0.65) continue;
      p = up;
    }
    if (!freeSpot(b, p.x, p.z, 4, 3) || crowded(p.x, p.z)) continue;
    if (b.rng.next() < 0.5) {
      tobruk(b, p.x, p.z);
      out.push(gunNest(b, 'mg42_lafette', p.x, p.z, aim, `MG 42 in a Tobruk on the ${low ? 'lower slope' : 'crest'}, grazing fire across the beach`, 'none'));
    } else out.push(gunNest(b, 'mg42_lafette', p.x, p.z, aim, `MG 42 in a sandbagged nest on the ${low ? 'lower slope' : 'crest'}, across the beach`));
    // a rifle pit either side of the gun
    for (const o of [-9, 9]) {
      const px = p.x + o, pz = p.z + b.rng.range(-2, 3);
      if (freeSpot(b, px, pz, 3, 2)) {
        b.sandbags(px - 1.2, pz - 1.1, px + 1.2, pz - 1.1, SEA, 0.8);
        b.cover.push({ x: px, y: b.ground(px, pz), z: pz, nx: 0, nz: -1, claimedBy: -1 });
        posts.push({ x: px, z: pz, kind: 'rifle' });
      }
    }
  }
  // in the ruins of the villas on the promenade at Vierville and Hamel-au-Prêtre, firing along the sea wall
  for (const x of [-505, -420, -215, -125, -35, 90]) {
    const z = promenadeZ(x) + 9;
    if (!freeSpot(b, x, z, 4, 3) || crowded(x, z)) continue;
    // obliquely across the shingle and out over the flat (along the wall itself the next villa is in the way)
    const aim = { x: x + (x < -300 ? 110 : -110), z: shingleZ(x) - 90 };
    if (fieldClear(b, x, z, aim) < 0.55) continue;
    out.push(gunNest(b, 'mg42_lafette', x, z, aim, 'MG 42 among the villas behind the sea wall, along the shingle'));
  }
  return out;
}

/**
 * `n` rifle posts in the landward half of a zone (`r` m round it), each behind a short sandbag wall facing the sea,
 * spread out, not on a grid (a few tries each; posts that find no free ground are left out).
 */
function garrison(b: Builder, c: Vec2, r: number, n: number, posts: NonNullable<MapLayout['posts']>): void {
  let made = 0;
  for (let i = 0; i < n * 6 && made < n; i++) {
    const a = b.rng.range(-Math.PI * 0.45, Math.PI * 0.45);
    const d = b.rng.range(6, r);
    const x = c.x + Math.sin(a) * d, z = c.z + Math.cos(a) * d * 0.7 + b.rng.range(-4, 4);
    if (!freeSpot(b, x, z, 3, 1.5) || posts.some((p) => Math.hypot(p.x - x, p.z - z) < 5)) continue;
    if (b.rng.next() < 0.6) b.sandbags(x - 1.1, z - 1.0, x + 1.1, z - 1.0, SEA, 0.8);
    b.cover.push({ x, y: b.ground(x, z), z, nx: 0, nz: -1, claimedBy: -1 });
    // (first in the list: they are manned before the trenches when the garrison is short)
    posts.unshift({ x, z, kind: 'rifle' });
    made++;
  }
}

// ------------------------------------------------------------------------------------------- the map

export function buildOmaha(w: World): MapLayout {
  const b = new Builder(w.scene, w.col, 1944_06_06);
  const guns: EmplacementDef[] = [];
  const posts: NonNullable<MapLayout['posts']> = [];

  // ======================== The tidal flat, the obstacles and the shingle ========================
  obstacles(b);
  // shell holes: a few on the flat (the bombers missed; the rockets fell short), more on the shingle and the promenade
  for (let i = 0; i < 120; i++) {
    const x = b.rng.range(-760, 760);
    const z = b.rng.next() < 0.55 ? b.rng.range(O.lowWaterZ + 40, shingleZ(x) - 18) : b.rng.range(shingleZ(x) - 30, shingleZ(x) - 16);
    if (clearOf(x, z, 4) && !inFootprint(b, x, z, 2)) beachCrater(b, x, z, b.rng.range(1.5, 2.6));
  }
  shingleStones(b);
  // Shermans of the 743rd knocked out as they came ashore (the 88 of WN 72 and the 50 mm at the draw fired along the
  // beach), burning (the battle script places and lights them)
  omahaWrecks.length = 0;
  wreck(b, -128, shingleZ(-128) - 34, 0.3, 0.6);
  wreck(b, -212, shingleZ(-212) - 52, -0.5, -0.4, true);
  wreck(b, 18, shingleZ(18) - 26, 0.15, 1.2);
  wreck(b, -330, shingleZ(-330) - 70, 0.6, -1.0, true);
  wreck(b, -455, shingleZ(-455) - 40, -0.2, 0.3);
  wreck(b, 95, shingleZ(95) - 58, -0.35, 2.0, true);
  wreck(b, -60, shingleZ(-60) - 95, 0.1, -0.6);
  // landing craft wrecked on the flat (mined obstacles, the 88, mortars) and the engineers' burnt-out dozers
  omahaFires.length = 0;
  for (let i = 0; i < 12; i++) {
    const x = b.rng.range(-560, 160), z = O.lowWaterZ + b.rng.range(15, 170);
    if (clearOf(x, z, 8)) wreckedBoat(b, x, z, Math.PI + b.rng.range(-0.9, 0.9), b.rng.range(-0.25, 0.25));
  }
  for (const x of [-410, -190, -20]) {
    const z = shingleZ(x) - b.rng.range(30, 60);
    if (clearOf(x, z, 6)) wreckedDozer(b, x, z, b.rng.range(-0.6, 0.6));
  }

  // ======================== The sea wall, the promenade, the villas ========================
  seaWall(b);
  villas(b);
  // wire: on the far side of the promenade at Vierville, at the foot of the bluffs, on the shingle in the east
  wireLine(b, O.wallFrom + 10, O.wallTo - 10, (x) => promenadeZ(x) + 6.5, 34, 7);
  wireLine(b, -700, 760, (x) => bluffFootZ(x) + 4, 46, 8);
  wireLine(b, O.wallTo + 20, 780, (x) => shingleZ(x) + 6, 40, 7);

  // ======================== WN 72: the mouth of the Vierville draw ========================
  casemate(b, O.casemate88.x, O.casemate88.z, { x: O.casemate88.x + 100, z: O.casemate88.z - 6 }, '88');
  casemate(b, O.casemate50.x, O.casemate50.z, { x: O.casemate50.x - 100, z: O.casemate50.z - 18 }, '50');
  // the anti-tank wall across the draw: concrete, 3.4 m high, from slope to slope
  {
    const zW = O.antiTankWallZ, ax = D1_AXIS[1].x;
    // the stretch over the road (8 m) is built apart: the engineers blow it once the draw is taken
    b.wall(ax - 40, zW, ax + 40, zW + 1, 3.4, 2.4, CONC, 'concrete', [[36, 44]], 4);
    {
      const px = ax, pz = zW + 0.5, yaw = Math.atan2(-1, 80);
      const g = Math.min(b.ground(px - 3, pz), b.ground(px + 3, pz), b.ground(px, pz)) - 0.3;
      const mesh = new Mesh(new BoxGeometry(8.04, 3.7, 2.4), mat(CONC));
      mesh.position.set(px, g + 1.85, pz);
      mesh.rotation.y = yaw;
      mesh.castShadow = mesh.receiveShadow = true;
      b.scene.add(mesh);
      omahaWallPlug.mesh = mesh;
      omahaWallPlug.colliders = [b.col.addBox(px, g + 1.85, pz, 4.02, 1.85, 1.2, yaw, 'concrete')];
      omahaWallPlug.x = px;
      omahaWallPlug.z = pz;
      omahaWallPlug.blown = false;
    }
    coverLine(b, ax - 36, zW - 2.2, ax + 36, zW - 1.2, { x: ax, z: zW + 100 });
  }
  // Tobruks with machine guns either side of the draw mouth (MG 42s; the MG 34 on the Lafette tripod stands in)
  {
    // on the lower slope west of the draw mouth, above the villas and the sea wall that would mask it
    const p1 = siteMg(b, -372, bluffFootZ(-372) + 22, { x: -250, z: -330 });
    tobruk(b, p1.x, p1.z);
    guns.push(gunNest(b, 'mg34_lafette', p1.x, p1.z, { x: -250, z: -330 }, 'WN 72 west: MG 42 (stand-in MG 34) in a Tobruk on the slope, over Dog Green and the draw mouth', 'none'));
    const s2 = siteMg(b, -236, bluffFootZ(-236) + 24, { x: -140, z: -300 });
    tobruk(b, s2.x, s2.z);
    guns.push(gunNest(b, 'mg34_lafette', s2.x, s2.z, { x: -140, z: -300 }, 'WN 72 east: MG 42 (stand-in MG 34) on the lower slope, along Dog Green', 'none'));
  }
  // rifle pits and sandbags along the promenade at the draw
  b.sandbags(-322, promenadeZ(-322) + 12, -314, promenadeZ(-314) + 12, SEA, 1.0);
  b.sandbags(-284, promenadeZ(-284) + 12, -276, promenadeZ(-276) + 12, SEA, 1.0);

  // ======================== The bluff tops: WN 73, WN 71, WN 70, WN 68 ========================
  const mgs: [Vec2, Vec2, string][] = [
    [O.wn73, { x: -330, z: -300 }, 'WN 73: MG 42 (stand-in MG 34) on the heights west of the draw, over Charlie and Dog Green'],
    [O.wn71, { x: -200, z: -330 }, 'WN 71: MG 42 (stand-in MG 34) east of the draw, down onto the beach'],
    [O.wn70, { x: -120, z: -330 }, 'WN 70: MG 42 (stand-in MG 34) above Hamel-au-Prêtre, over Dog Green'],
    [{ x: O.wn70.x + 55, z: bluffTopZ(O.wn70.x + 55) + 4 }, { x: 60, z: -300 }, 'WN 70 east: MG 42 (stand-in MG 34) over Dog White'],
    [O.wn68, { x: 480, z: -300 }, 'WN 68: MG 42 (stand-in MG 34) above the Les Moulins draw, over Dog Red'],
  ];
  for (const [p, aim, note] of mgs) {
    const s = siteMg(b, p.x, p.z - 6, aim);
    tobruk(b, s.x, s.z);
    guns.push(gunNest(b, 'mg34_lafette', s.x, s.z, aim, note, 'none'));
  }
  // Tobruks with tank turrets
  const turrets: [Vec2, Vec2][] = [
    [{ x: -250, z: bluffTopZ(-250) + 3 }, { x: -260, z: -300 }],
    [{ x: -140, z: bluffTopZ(-140) + 3 }, { x: -160, z: -300 }],
    [{ x: -425, z: bluffTopZ(-425) + 4 }, { x: -330, z: -260 }],
  ];
  for (const [p, aim] of turrets) tobruk(b, p.x, p.z, true, aim);
  // trenches along the crests, rifle pits, mortar pits behind
  crestTrench(b, -515, -430, 7, posts);
  crestTrench(b, -262, -180, 7, posts);
  crestTrench(b, -135, -20, 7, posts);
  crestTrench(b, 60, 200, 7, posts);
  crestTrench(b, 600, 690, 7, posts);
  // the MG 42s all along the bluffs and the villas
  guns.push(...mgLine(b, posts, [...guns, ...turrets.map(([p]) => p)]));
  // the garrisons of the objectives: riflemen in the ruins on the promenade behind the wall, in the trenches and
  // casemate entrances of WN 72 at the draw, and round WN 70 (they hold there: the Americans must clear them out)
  garrison(b, O.zones.seawall, 34, 10, posts);
  garrison(b, O.zones.draw, 32, 10, posts);
  garrison(b, O.zones.bluff, 30, 6, posts);
  // mortar pits behind the crest (8 cm Granatwerfer 34 teams), each registered on the beach
  for (const [mx, back] of [[-520, 38], [-410, 42], [-300, 60], [-205, 40], [-118, 46], [-60, 52], [20, 45], [110, 40], [240, 50], [630, 40]] as const) {
    const z = bluffTopZ(mx) + back;
    if (freeSpot(b, mx, z, 5, 3)) {
      mortarPit(b, mx, z);
      posts.unshift({ x: mx + 1.2, z: z + 0.8, kind: 'mortar' });
    }
  }
  // wire round the strongpoints on the plateau side (the Germans expected attack from inland too)
  for (const [x0, x1] of [[-265, -170], [-140, -15]] as const) wireLine(b, x0, x1, (x) => bluffTopZ(x) + 30, 30, 6);
  minefields(b);
  // shell holes on the lower bluff faces and at their foot (the naval fire of the morning): the only cover on
  // the climb besides the scrub and the folds of the slope
  for (let i = 0; i < 110; i++) {
    const x = b.rng.range(-560, 300), z = bluffFootZ(x) + b.rng.range(-12, 70);
    if (clearOf(x, z, 4) && roadDist(x, z) > 5 && !inFootprint(b, x, z, 2)) beachCrater(b, x, z, b.rng.range(1.6, 2.6));
  }
  // scrub on the bluff faces
  for (let i = 0; i < 420; i++) {
    const x = b.rng.range(-780, 780), z = bluffFootZ(x) + b.rng.range(8, 90);
    if (!freeSpot(b, x, z, 4, 4)) continue;
    b.tree(x, z, b.rng.range(1.4, 3.2), 'leaf');
  }
  // the Hôtel du Casino on the east lip of the draw, shelled
  stoneHouse(b, 'pl_manor', true, O.casino.x, O.casino.z, Math.PI * 0.9, 18, 10, 7);

  // ======================== Vierville-sur-Mer ========================
  const village = (x: number, z: number): boolean => x > -520 && x < -160 && z > 190 && z < 300;
  {
    // the church at the crossroads at the head of the draw, its churchyard walled
    const ch = O.church;
    if (!b.building('pl_church', ch.x, ch.z, Math.PI, undefined, false, GREY)) b.church(ch.x, ch.z, Math.PI);
    const chh = half('pl_church', 8, 15);
    b.wall(ch.x - chh.x - 6, ch.z - chh.z - 6, ch.x + chh.x + 6, ch.z - chh.z - 6, 1.2, 0.5, STONE, 'brick', [[chh.x + 3, chh.x + 9]]);
    // houses along the coast road: grey stone, two storeys, gables to the street, gardens behind walls
    const road = O.roads[4];
    const roadZ = (x: number): number => {
      for (let i = 0; i + 1 < road.length; i++) {
        const a = road[i], c = road[i + 1];
        if (x >= a.x && x <= c.x) return a.z + ((c.z - a.z) * (x - a.x)) / (c.x - a.x);
      }
      return road[0].z;
    };
    const lots: [number, 1 | -1, string, boolean][] = [
      [-500, 1, 'pl_cottage_brick', false], [-478, -1, 'pl_townhouse', false], [-452, 1, 'pl_townhouse', true],
      [-430, -1, 'pl_cottage_brick', false], [-404, 1, 'pl_townhouse', false], [-388, -1, 'pl_townhouse', true],
      [-366, 1, 'pl_cottage_brick', false], [-350, -1, 'pl_kamienica', false], [-270, -1, 'pl_townhouse', true],
      [-252, 1, 'pl_cottage_brick', false], [-230, -1, 'pl_cottage_brick', false], [-206, 1, 'pl_townhouse', false],
    ];
    for (const [x, sd, id, dmg] of lots) {
      const hh = half(id, 6, 5);
      const z = roadZ(x) + sd * (6 + hh.z);
      if (!clearOf(x, z, hh.x + 2) || inFootprint(b, x, z, 2)) continue;
      stoneHouse(b, id, dmg, x, z, sd > 0 ? Math.PI : 0);
      const gz = z + sd * (hh.z + 8);
      b.wall(x - hh.x, gz, x + hh.x, gz, 1.6, 0.5, STONE, 'brick');
    }
    courtyardFarm(b, -440, 312, 0.15, false);
    courtyardFarm(b, -130, 330, -0.1, true);
    courtyardFarm(b, 330, 340, 0.05, false);
    // Les Moulins: houses down the D-3 draw
    for (const [x, z, yaw] of [[548, -20, Math.PI / 2], [598, 0, -Math.PI / 2], [604, 70, -Math.PI / 2], [570, 110, Math.PI / 2]] as const) {
      if (freeSpot(b, x, z, 7, 4)) stoneHouse(b, 'pl_cottage_brick', b.rng.next() < 0.5, x, z, yaw);
    }
  }

  // ======================== The German assembly area in the bocage ========================
  {
    const G = O.germanBase;
    courtyardFarm(b, G.x + 40, G.z + 50, 0, false);
    for (let i = 0; i < 6; i++) tent(b, G.x - 50 + i * 7, G.z - 30 + b.rng.range(-1, 1), b.rng.range(-0.1, 0.1));
    crates(b, G.x + 26, G.z - 26, 8);
    fieldKitchen(b, G.x - 30, G.z + 14, 0.3, 0x4c5246);
    // the 352nd was a horse-drawn division: its wagons
    for (let i = 0; i < 4; i++) cart(b, G.x - 60 + i * 5, G.z + 30, 0.1, i % 2 === 0);
    for (let i = 0; i < 4; i++) haystack(b, G.x + 90 + i * 9, G.z - 40 + b.rng.range(-3, 3), b.rng.range(0.85, 1.05));
  }

  // ======================== The bocage ========================
  const farms = (x: number, z: number): boolean =>
    [[-440, 312], [-130, 330], [330, 340], [O.germanBase.x + 40, O.germanBase.z + 50]].some(([fx, fz]) => Math.hypot(x - fx, z - fz) < 42);
  const skip = (x: number, z: number): boolean => village(x, z) || farms(x, z) || Math.hypot(x - O.casino.x, z - O.casino.z) < 30;
  bocage(b, skip);
  orchards(b, skip);

  b.pruneCover();
  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  w.finalize(b.trees, new Vector3(-170, 20, -300));
  w.buildNav(2, 0.45);
  w.buildVehicleNav(4, 2.2);
  // an MG of the line whose crew could not get in behind it (the nest backed against a bank or a wall) is left out
  // (the crew comes up from behind: seatBack + 0.4 m behind the pivot, against the bearing)
  for (let i = guns.length - 1; i >= 0; i--) {
    const gd = guns[i];
    if (gd.spec !== 'mg42_lafette' || !w.nav) continue;
    const r = (gd.bearing * Math.PI) / 180;
    const ax = gd.x - Math.sin(r) * 1.65, az = gd.z + Math.cos(r) * 1.65;
    if (!w.nav.isFree(ax, az) && !w.nav.nearestFree(ax, az, 1.5)) guns.splice(i, 1);
  }
  return {
    emplacements: guns,
    posts,
    spawns: {
      [Faction.Poland]: [O.usBeach, O.usBeachWest, O.usBeachEast],
      [Faction.Germany]: [O.germanBase, { x: SP.de_wn70.x, z: SP.de_wn70.z }, { x: SP.de_vierville.x, z: SP.de_vierville.z }],
    },
  };
}
