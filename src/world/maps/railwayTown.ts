// The railway town of the Invasion of Poland battle (First Day / The Railway Town), on the countryside map.
// A small market town of 1939: a cobbled market square with the church, a main street running west to the
// edge of town, a street north to the railway station and the goods yard, side lanes, gardens behind
// the houses, farms on the western outskirts. The German assembly area is a farmstead about 200 m west of
// the first houses (not an open field 500 m out); between them are hedgerows, a sunken lane, a roadside
// shrine and an abandoned refugee cart, so the attacker has covered routes as well as the exposed road.
// The defenders hold the west end from a trench, a street barricade and the houses.
//
// Buildings come from the Blender kit (Builder.building) where loaded, with procedural fallbacks. The town is
// shown as it was after the fighting of 1 September: battle-damaged kit variants where the bombs and shells fell
// (the goods yard, the station end of the street, the west end; a few round the square), see
// townDamageChance. The station stands parallel to the main line (the terrain's railway) with its platform;
// the bombs aimed at it fell on the tracks and the goods yard, so the building itself is the intact kit one.
// Coordinates are relative to the town centre T (COUNTRYSIDE.town); x = east, z = toward the railway.
import { BoxGeometry, CylinderGeometry } from 'three';
import { COUNTRYSIDE, countrysideTerrain } from '../../sim/terrain';
import { mat, PALETTE } from '../assets';
import { Builder, BuildingVariant } from '../builder';
import { buildingAsset } from '../models';
import { EmplacementDef, gunNest, railway } from './common';

export const TOWN = {
  /** Main street (east-west) and the cross street to the station (north-south), relative to T. */
  mainZ: 21,
  stationX: 20,
  square: { x: 0, z: 34, hx: 46, hz: 34 },
  westEnd: -216,
  /** German assembly area: a farmstead west of the town. */
  farm: { x: -430, z: 40 },
  /** Polish main base: the goods yard by the station. */
  yard: { x: 150, z: 360 },
  station: { x: 40, z: 382 },
};

type Fallback = (b: Builder, x: number, z: number, yaw: number) => void;

/** Half size of a kit building, or the fallback's. */
function half(id: string, fx: number, fz: number): { x: number; z: number } {
  const a = buildingAsset(id);
  return a ? { x: a.half.x, z: a.half.z } : { x: fx, z: fz };
}

/**
 * Battle damage of 1 September 1939, as a chance (0..1) that the building at a town-relative point is a
 * damaged one. The Luftwaffe bombed the railway junction that morning: the goods yard and the houses at the
 * station end of the street took the bombs (heavy); the station building, the aiming point, was missed (the
 * bombs fell short on the street and long on the tracks and the yard), as often in level bombing of 1939. The fighting at the west end brought
 * German artillery and mortar fire down on the first houses (heavy there, thinning toward the square).
 * The square took a later dive-bomber raid (light); the east end and the German-held farmstead are
 * untouched. Most of the town is still standing, as small towns were after the first days.
 */
export function townDamageChance(lx: number, lz: number): number {
  if (lx < TOWN.westEnd - 60) return 0; // the farmstead and fields west of the town (German assembly area)
  const dYard = Math.hypot(lx - TOWN.yard.x, lz - TOWN.yard.z);
  if (dYard < 45) return 0.7;
  if (lz > 280) return 0.6; // the station end of the street: bombs short of the tracks
  if (lz > 200) return 0.35;
  if (lz > TOWN.square.z + TOWN.square.hz + 10) return 0.1; // the rest of the station street
  if (lx < -170) return 0.6; // the west end, where the attack came in
  if (lx < -120) return 0.35;
  if (lx < -TOWN.square.hx - 4) return 0.15;
  if (lx <= TOWN.square.hx + 4) return 0.22; // the market square: the dive-bomber raid
  return 0.05; // east of the square
}

/** A stable pseudo-random number in [0, 1) for a world point (independent of the map's random sequence). */
function hash01(x: number, z: number): number {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/** Kit buildings placed on the town map, intact and damaged (read by the map check in the browser). */
export const townBuildingStats = { intact: 0, damaged: 0, fallback: 0 };

/**
 * Places a kit building or, if it is not loaded, the procedural stand-in. Where the town was hit
 * (townDamageChance), the battle-damaged variant of the same kit building is used: it has the same
 * footprint and doors, so streets, spawns and routes stay as they are.
 */
function place(b: Builder, id: string, x: number, z: number, yaw: number, fallback: Fallback, damage = true, variant: BuildingVariant = {}): void {
  const T = COUNTRYSIDE.town;
  const hit = damage && hash01(x, z) < townDamageChance(x - T.x, z - T.z);
  const dmg = `${id}_damaged`;
  if (hit && buildingAsset(dmg) && b.building(dmg, x, z, yaw, undefined, false, variant)) {
    townBuildingStats.damaged++;
    return;
  }
  if (b.building(id, x, z, yaw, undefined, false, variant)) townBuildingStats.intact++;
  else {
    townBuildingStats.fallback++;
    fallback(b, x, z, yaw);
  }
}

const fbTown = (h: number, color: number): Fallback => (b, x, z, yaw) => b.house(x, z, yaw, 11, 10, h, color, PALETTE.roofTile, 'brick');
const fbCottage: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 10, 7, 3, 0xcbc2a8, PALETTE.roofThatch, 'wood');
const fbBarn: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 14, 8, 4.5, PALETTE.wood, PALETTE.roofThatch, 'wood');
const fbStation: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 18, 9, 7, PALETTE.brick, 0x3f3b36, 'brick');

const PLASTERS = ['bld_plaster_ochre', 'bld_plaster_cream', 'bld_plaster_grey'];

/**
 * Picks the next house of a street so that no house is the copy of its neighbour: a different kit building
 * where the street has a choice, otherwise the same one mirrored and re-plastered in another colour.
 */
export class StreetVariety {
  private prev: { id: string; mirror: boolean; plaster: number } | null = null;
  constructor(private readonly rng: () => number) {}

  next(ids: string[]): { id: string; variant: BuildingVariant } {
    let id = ids[Math.floor(this.rng() * ids.length) % ids.length];
    const p = this.prev;
    if (p && id === p.id) {
      const other = ids.filter((i) => i !== p.id);
      if (other.length) id = other[Math.floor(this.rng() * other.length) % other.length];
    }
    let mirror = this.rng() < 0.5, plaster = Math.floor(this.rng() * PLASTERS.length) % PLASTERS.length;
    if (p && id === p.id) {
      mirror = !p.mirror;
      if (plaster === p.plaster) plaster = (plaster + 1 + Math.floor(this.rng() * (PLASTERS.length - 1))) % PLASTERS.length;
    }
    this.prev = { id, mirror, plaster };
    return { id, variant: { mirror, plaster: PLASTERS[plaster] } };
  }

  /** A gap in the street (a lane or gateway): the next house is not a neighbour. */
  gap(): void {
    this.prev = null;
  }
}

/**
 * A row of buildings along a street from x0 to x1 at street line z (relative), fronts facing the street.
 * side = -1: the row stands on the low-z side of the street (fronts face +z); +1: on the high-z side.
 */
function row(b: Builder, T: { x: number; z: number }, ids: string[], x0: number, x1: number, zStreet: number, side: 1 | -1,
  setback: number, gapEvery: number, fb: Fallback, rngPick: () => number): void {
  let x = x0;
  let n = 0;
  const street = new StreetVariety(rngPick);
  while (x < x1) {
    const { id, variant } = street.next(ids);
    const h = half(id, 5.5, 5);
    if (x + h.x * 2 > x1) break;
    // front (+Z of the building) toward the street
    const yaw = side < 0 ? 0 : Math.PI;
    const cz = zStreet + side * (setback + h.z);
    place(b, id, T.x + x + h.x, T.z + cz, yaw, fb, true, variant);
    x += h.x * 2 + 0.6;
    n++;
    if (gapEvery && n % gapEvery === 0) {
      x += 7; // a gateway or lane between houses
      street.gap();
    }
  }
}

/** Cover points every 2 m along a line, protecting against `threat`. */
export function coverLine(b: Builder, ax: number, az: number, bx: number, bz: number, threat: { x: number; z: number }): void {
  const len = Math.hypot(bx - ax, bz - az);
  for (let d = 1; d < len; d += 2) {
    const x = ax + ((bx - ax) * d) / len, z = az + ((bz - az) * d) / len;
    const nx = threat.x - x, nz = threat.z - z, l = Math.hypot(nx, nz) || 1;
    b.cover.push({ x: x - (nx / l) * 0.7, y: b.ground(x, z), z: z - (nz / l) * 0.7, nx: nx / l, nz: nz / l, claimedBy: -1 });
  }
}

/** A hedgerow: dense low trees and shrubs along a line (stops sight, not bullets), with cover behind it. */
export function hedge(b: Builder, ax: number, az: number, bx: number, bz: number, threat: { x: number; z: number } | null): void {
  const len = Math.hypot(bx - ax, bz - az);
  for (let d = 0; d < len; d += 2.2) {
    const x = ax + ((bx - ax) * d) / len + b.rng.range(-0.6, 0.6), z = az + ((bz - az) * d) / len + b.rng.range(-0.6, 0.6);
    b.tree(x, z, b.rng.range(2.2, 4.5), b.rng.next() < 0.7 ? 'leaf' : 'birch');
  }
  if (threat) coverLine(b, ax, az, bx, bz, threat);
}

/** Telegraph poles with cross-arms along a line, wires between them. */
export function poles(b: Builder, ax: number, az: number, bx: number, bz: number): void {
  const len = Math.hypot(bx - ax, bz - az);
  const yaw = Math.atan2(-(bz - az), bx - ax);
  const wire = mat(0x1e1e1e);
  let prev: [number, number, number] | null = null;
  for (let d = 0; d <= len; d += 45) {
    const x = ax + ((bx - ax) * d) / len, z = az + ((bz - az) * d) / len;
    const g = b.ground(x, z);
    b.cylinder(x, g, z, 0.11, 0.14, 7.5, 0x4a3b2a, 'wood', 6);
    b.add(new BoxGeometry(1.4, 0.1, 0.1), mat(0x4a3b2a), x, g + 7.1, z, yaw + Math.PI / 2);
    if (prev) {
      const [px, pz, pg] = prev;
      const mx = (px + x) / 2, mz = (pz + z) / 2, span = Math.hypot(x - px, z - pz);
      for (const o of [-0.55, 0.55]) {
        const ox = Math.sin(yaw) * o, oz = Math.cos(yaw) * o;
        b.add(new BoxGeometry(span, 0.015, 0.015), wire, mx + ox, (pg + g) / 2 + 6.9, mz + oz, yaw);
      }
    }
    prev = [x, z, g];
  }
}

/** A Polish roadside shrine (kapliczka): a small brick pillar with a niche and a cross. */
export function shrine(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  b.box(x, g, z, 1.2, 2.4, 1.2, yaw, 0xd9d2c0, 'brick');
  b.box(x, g + 2.4, z, 1.4, 0.2, 1.4, yaw, PALETTE.roofTile, null);
  b.box(x, g + 2.6, z, 0.08, 0.9, 0.08, yaw, 0x2a2a2a, null);
  b.box(x, g + 3.15, z, 0.5, 0.08, 0.08, yaw, 0x2a2a2a, null);
}

/** Farm cart: two axles, plank bed, shafts; optionally loaded with a refugee family's belongings. */
export function cart(b: Builder, x: number, z: number, yaw: number, loaded: boolean, tipped = false): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const roll = tipped ? 0.5 : 0;
  b.box(x, g + 0.75, z, 1.3, 0.12, 3.2, yaw, PALETTE.wood, 'wood', { roll });
  for (const side of [-1, 1]) {
    const [rx, rz] = at(side * 0.62, 0);
    b.box(rx, g + 0.81, rz, 0.06, 0.45, 3.2, yaw, PALETTE.wood, null, { roll }); // side boards
  }
  for (const [lx, lz] of [[-0.75, -1.1], [0.75, -1.1], [-0.75, 1.1], [0.75, 1.1]]) {
    const [wx, wz] = at(lx, lz);
    b.add(new CylinderGeometry(0.45, 0.45, 0.08, 12), mat(0x3b2e22), wx, g + 0.45, wz, yaw + Math.PI / 2, 0, Math.PI / 2);
  }
  const [sx, sz] = at(0, -2.6);
  b.add(new BoxGeometry(0.9, 0.08, 2.2), mat(0x4a3b2a), sx, g + 0.6, sz, yaw, 0.25, 0);
  if (loaded) {
    for (let i = 0; i < 5; i++) {
      const [bx, bz] = at(b.rng.range(-0.4, 0.4), b.rng.range(-1.2, 1.2));
      b.box(bx, g + 0.81, bz, b.rng.range(0.4, 0.7), b.rng.range(0.3, 0.6), b.rng.range(0.3, 0.5), yaw + b.rng.range(-0.4, 0.4),
        [0x6b4a2e, 0x4a4a52, 0x7a6a4a, 0x5a3a2a][i % 4], 'wood');
    }
  }
}

/**
 * The main line through the town (the terrain's railway, countrysideTerrain.rails): its z and unit direction
 * at a town-relative x, so the station, platform, siding and yard line up with the rails that are drawn.
 */
function mainLine(lx: number): { z: number; dx: number; dz: number } {
  const T = COUNTRYSIDE.town, line = countrysideTerrain.rails[0], x = T.x + lx;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], c = line[i + 1];
    if (x < a.x || x > c.x) continue;
    const len = Math.hypot(c.x - a.x, c.z - a.z);
    return { z: a.z + ((c.z - a.z) * (x - a.x)) / (c.x - a.x) - T.z, dx: (c.x - a.x) / len, dz: (c.z - a.z) / len };
  }
  return { z: 400, dx: 1, dz: 0 };
}

/**
 * PKP covered goods wagon (type Kdn of the 1930s) standing on the track: plank body with a curved roof
 * line, sliding door, steel underframe, two axles with spoked wheels on the rails, buffers at both ends.
 * yaw turns its long side along the track (as the box helpers: local z = length).
 */
function wagon(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z) + 0.27; // rail top (sleepers 0.14, rails 0.14 on the ballast)
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const steel = 0x262624, wheel = mat(0x2a2826, { metalness: 0.6, roughness: 0.5 });
  b.box(x, g + 1.15, z, 2.7, 2.35, 8.0, yaw, 0x5a3a2a, 'wood'); // body
  b.box(x, g + 3.5, z, 2.9, 0.12, 8.2, yaw, 0x3a3a38, null); // roof
  b.box(x, g + 3.62, z, 2.2, 0.1, 8.2, yaw, 0x3a3a38, null); // roof crown
  b.box(x, g + 0.85, z, 2.5, 0.3, 8.6, yaw, steel, 'steel'); // underframe
  for (const side of [-1, 1]) {
    const [dx, dz] = at(side * 1.37, 0);
    b.box(dx, g + 1.2, dz, 0.06, 2.1, 1.8, yaw, 0x4e3324, null); // sliding door
    const [rx, rz] = at(side * 1.37, 0);
    b.box(rx, g + 3.25, rz, 0.08, 0.06, 2.0, yaw, steel, null); // door rail
  }
  for (const lz of [-2.25, 2.25]) {
    for (const side of [-0.72, 0.72]) {
      const [wx, wz] = at(side, lz);
      b.add(new CylinderGeometry(0.47, 0.47, 0.12, 14), wheel, wx, g + 0.47, wz, yaw, 0, Math.PI / 2);
    }
    const [ax, az] = at(0, lz);
    b.box(ax, g + 0.42, az, 1.6, 0.1, 0.1, yaw, steel, null); // axle
  }
  for (const end of [-1, 1]) {
    for (const side of [-0.85, 0.85]) {
      const [bx, bz] = at(side, end * 4.45);
      b.add(new CylinderGeometry(0.17, 0.17, 0.5, 10), mat(steel), bx, g + 1.05, bz, yaw, Math.PI / 2, 0);
    }
  }
}

export function buildRailwayTown(b: Builder): EmplacementDef[] {
  townBuildingStats.intact = townBuildingStats.damaged = townBuildingStats.fallback = 0;
  const T = COUNTRYSIDE.town;
  const A = (x: number, z: number): [number, number] => [T.x + x, T.z + z];
  const west = { x: T.x - 900, z: T.z + 40 }; // where the attack comes from
  const pick = (): number => b.rng.next();
  const mz = TOWN.mainZ;

  // ---- Market square (rynek): town houses round it fronting onto it, the parish church on its south side
  // with the tower facing the square, a well, lamps ----
  const sq = TOWN.square;
  const ochre = 0xc9b48a, cream = 0xd8cdb2, grey = 0xb5ad9c;
  {
    // the church stands just off the square, its tower front on the square's south edge
    const [cx, cz] = A(0, sq.z - sq.hz - half('pl_church', 6, 12).z);
    place(b, 'pl_church', cx, cz, 0, (bb, x, z) => bb.church(x, z + 10, Math.PI), false); // the church survived
  }
  const gap = half('pl_church', 6, 12).x + 4;
  // north side: houses north of the edge line, fronts facing south onto the square
  row(b, T, ['pl_townhouse'], -sq.hx, sq.hx, sq.z + sq.hz, 1 as const, 0.5, 3, fbTown(8, ochre), pick);
  // south side: houses south of the edge line, fronts facing north onto the square, a gap for the church
  row(b, T, ['pl_townhouse'], -sq.hx, -gap, sq.z - sq.hz, -1 as const, 0.5, 3, fbTown(8, cream), pick);
  row(b, T, ['pl_townhouse'], gap, sq.hx, sq.z - sq.hz, -1 as const, 0.5, 3, fbTown(8, cream), pick);
  for (const [lx, lz] of [[-30, 10], [30, 10], [-30, 58], [30, 58]]) {
    const [x, z] = A(lx, lz);
    b.cylinder(x, b.ground(x, z), z, 0.07, 0.1, 4.2, 0x2c2c2c, 'steel', 6);
    b.box(x, b.ground(x, z) + 4.2, z, 0.35, 0.4, 0.35, 0, 0x2c2c2c, null);
  }
  {
    const [x, z] = A(-18, 34);
    b.cylinder(x, b.ground(x, z), z, 1.1, 1.2, 0.9, 0x8a8478, 'brick', 12); // well
    b.box(x, b.ground(x, z) + 0.9, z, 0.12, 1.4, 0.12, 0, 0x4a3b2a, null);
  }
  // Polish MG nest at the west side of the square, laid down the main street (the street is the one approach
  // the attackers cannot leave once they are in the town: the gun fires straight along it)
  const guns: EmplacementDef[] = [];
  guns.push(gunNest(b, 'ckm_wz30', ...A(-26, mz + 5), { x: T.x - 232, z: T.z + mz }, 'Market square: straight down the main street'));

  // ---- Main street west to the edge of town: houses both sides, lanes and gateways between ----
  row(b, T, ['pl_townhouse', 'pl_cottage_brick', 'pl_townhouse'], -232, -sq.hx - 4, mz - 7, -1 as const, 0.8, 2, fbTown(7, grey), pick);
  row(b, T, ['pl_cottage_brick', 'pl_townhouse'], -232, -sq.hx - 4, mz + 7, 1 as const, 0.8, 2, fbTown(7, ochre), pick);
  // gardens behind the houses: fences and fruit trees
  for (const side of [-1, 1]) {
    const gz = mz + side * 32;
    b.fence(...A(-230, gz), ...A(-50, gz));
    for (let x = -225; x < -55; x += 9) {
      const [tx, tz] = A(x + b.rng.range(-2, 2), mz + side * b.rng.range(22, 30));
      b.tree(tx, tz, b.rng.range(4, 6.5), 'leaf');
    }
  }
  // East of the square: the main street continues toward the highway junction
  row(b, T, ['pl_townhouse', 'pl_cottage_brick'], sq.hx + 4, 200, mz - 7, -1 as const, 0.8, 3, fbTown(7, cream), pick);
  row(b, T, ['pl_townhouse', 'pl_cottage_brick'], sq.hx + 4, 200, mz + 7, 1 as const, 0.8, 3, fbTown(7, grey), pick);

  // ---- Street north to the station: houses, then the goods yard and the station ----
  for (const side of [-1, 1] as const) {
    let z = sq.z + sq.hz + 16;
    const street = new StreetVariety(pick);
    while (z < 330) {
      const { id, variant } = street.next(pick() < 0.6 ? ['pl_cottage_brick'] : ['pl_townhouse']);
      const h = half(id, 5.5, 5);
      const x = TOWN.stationX + side * (7 + h.z);
      place(b, id, T.x + x, T.z + z + h.x, side < 0 ? Math.PI / 2 : -Math.PI / 2, fbTown(6.5, side < 0 ? ochre : cream), true, variant);
      const lane = pick() < 0.3;
      z += h.x * 2 + 1 + (lane ? 8 : 0);
      if (lane) street.gap();
    }
  }
  // Station on the town side of the tracks, parallel to them, its platform side toward the rails. A low
  // paved platform (0.35 m, as on country stations of the 1930s) runs from the building to the track edge
  // with a stone kerb; the station square in front of the building ends the street from the town.
  {
    const st = TOWN.station, ml = mainLine(st.x);
    const nx = ml.dz, nz = -ml.dx; // unit normal from the rails toward the town
    const yaw = Math.PI + Math.atan2(-ml.dz, ml.dx);
    const dist = half('pl_station', 9, 4.5).z + 11.8; // building centre to the track centre
    const sx = st.x + nx * dist, sz = ml.z + nz * dist;
    place(b, 'pl_station', ...A(sx, sz), yaw, fbStation, false); // intact: the bombs missed it
    const pYaw = Math.atan2(-ml.dz, ml.dx);
    const edge = 1.75, width = dist - half('pl_station', 9, 4.5).z - 0.3 - edge; // to 0.3 m off the back wall
    const pc = edge + width / 2;
    const [px, pz] = A(st.x + nx * pc, ml.z + nz * pc);
    const pg = b.ground(px, pz);
    b.box(px, pg - 0.2, pz, 76, 0.55, width, pYaw, 0x7d786e, 'concrete'); // paving (setts on sand)
    const [kx, kz] = A(st.x + nx * (edge + 0.2), ml.z + nz * (edge + 0.2));
    b.box(kx, pg - 0.2, kz, 76, 0.57, 0.4, pYaw, 0xa29c8e, 'concrete'); // granite kerb at the track edge
  }
  // Goods yard: warehouses, a siding beside the main line with goods wagons, a loading ramp along the siding,
  // water tower, stacked crates
  place(b, 'pl_barn', ...A(TOWN.yard.x - 20, TOWN.yard.z - 22), 0, fbBarn);
  place(b, 'pl_barn', ...A(TOWN.yard.x + 16, TOWN.yard.z - 22), 0, fbBarn);
  {
    // the siding runs 4.5 m off the main line on the town side, joined to it by points at both ends
    const off = (lx: number, d: number): { x: number; z: number } => {
      const ml = mainLine(lx);
      return { x: T.x + lx + ml.dz * d, z: T.z + ml.z - ml.dx * d };
    };
    railway(b, [off(60, 0.9), off(85, 3.6), off(100, 4.5), off(200, 4.5), off(215, 3.6), off(240, 0.9)]);
    const ml = mainLine(TOWN.yard.x), wYaw = Math.atan2(ml.dx, ml.dz); // local z (the wagon's length) along the rails
    for (let i = 0; i < 4; i++) {
      const p = off(TOWN.yard.x - 22 + i * 9.2, 4.5);
      wagon(b, p.x, p.z, wYaw);
    }
    // loading ramp: stone-faced, wagon-floor high, its edge 0.2 m off the wagons' sides
    const r = off(TOWN.yard.x - 8, 4.5 + 1.35 + 0.2 + 3);
    b.box(r.x, b.ground(r.x, r.z), r.z, 6, 1.1, 30, wYaw, 0x8d8779, 'concrete');
    // behind the wagons (their track side, away from the town): the cover points lie 0.7 m beyond this line
    const c0 = off(TOWN.yard.x - 25, 4.5 - 1.35 - 0.1), c1 = off(TOWN.yard.x + 9, 4.5 - 1.35 - 0.1);
    coverLine(b, c0.x, c0.z, c1.x, c1.z, { x: T.x, z: T.z });
  }
  {
    const [x, z] = A(TOWN.yard.x + 45, TOWN.yard.z);
    const g = b.ground(x, z);
    b.cylinder(x, g, z, 2.2, 2.4, 9, PALETTE.brick, 'brick', 16);
    b.cylinder(x, g + 9, z, 3.2, 3.0, 3.5, 0x4a4a48, 'steel', 16);
  }
  for (let i = 0; i < 10; i++) {
    const [x, z] = A(TOWN.yard.x - 8 + (i % 5) * 1.3, TOWN.yard.z + 4 + Math.floor(i / 5) * 0.8);
    b.box(x, b.ground(x, z), z, 1.1, 0.8, 0.7, 0, PALETTE.wood, 'wood');
  }

  // ---- West end defences (Polish): trench across the fields, barricade in the street, wire ----
  const we = TOWN.westEnd;
  b.trench([{ x: T.x + we - 28, z: T.z + mz - 90 }, { x: T.x + we - 34, z: T.z + mz - 40 }, { x: T.x + we - 30, z: T.z + mz - 12 }], west);
  b.trench([{ x: T.x + we - 30, z: T.z + mz + 12 }, { x: T.x + we - 36, z: T.z + mz + 50 }, { x: T.x + we - 28, z: T.z + mz + 95 }], west);
  // street barricade: carts, furniture and sandbags across the road, a gap at one side
  b.sandbags(...A(we - 24, mz - 6), ...A(we - 24, mz + 2), west, 1.2);
  cart(b, ...A(we - 22, mz + 5), 0.2, false, true);
  b.barbedWire(...A(we - 70, mz - 110), ...A(we - 75, mz - 15));
  b.barbedWire(...A(we - 75, mz + 15), ...A(we - 70, mz + 110));
  // the Maxim on the right flank, beyond the end of the trench: oblique fire across the whole front of the
  // west end, the fields, the sunken lane and the road (a machine gun's best fire is across the front, not at it)
  guns.push(gunNest(b, 'ckm_wz08', ...A(we - 54, mz + 134), { x: T.x - 330, z: T.z + mz - 20 }, 'West end, right flank: across the front of the trench'));
  // foxholes for riflemen in the gardens
  for (const lz of [-60, -35, 40, 70]) b.sandbags(...A(we - 10, mz + lz - 2), ...A(we - 10, mz + lz + 2), west, 0.8);

  // ---- No man's land: hedgerows and a sunken lane give covered routes; the road is exposed ----
  hedge(b, ...A(-380, mz - 60), ...A(-262, mz - 80), { x: T.x, z: T.z });
  hedge(b, ...A(-380, mz + 70), ...A(-262, mz + 95), { x: T.x, z: T.z });
  hedge(b, ...A(-330, mz - 140), ...A(-330, mz - 70), null);
  hedge(b, ...A(-300, mz + 120), ...A(-300, mz + 180), null);
  // sunken lane north of the road: a ditch line with cover on both sides
  coverLine(b, ...A(-400, mz + 40), ...A(-270, mz + 46), { x: T.x, z: T.z });
  coverLine(b, ...A(-400, mz + 46), ...A(-270, mz + 52), { x: T.x - 1000, z: T.z });
  shrine(b, ...A(-300, mz + 9), 0.3);
  cart(b, ...A(-340, mz - 4), 1.2, true);
  cart(b, ...A(-268, mz + 30), 2.6, true, true);
  for (let i = 0; i < 9; i++) {
    // suitcases and bundles dropped along the road by refugees
    const [x, z] = A(-345 + b.rng.range(-6, 6), mz + b.rng.range(-8, 8));
    b.box(x, b.ground(x, z), z, 0.5, 0.35, 0.4, b.rng.range(0, 3), [0x5a4a3a, 0x3e3a36, 0x6b5a44][i % 3], null);
  }
  poles(b, ...A(-900, mz + 4), ...A(-50, mz + 4));

  // ---- German assembly area: the farmstead west of the town ----
  const F = TOWN.farm;
  place(b, 'pl_cottage_wood', ...A(F.x, F.z - 18), 0, fbCottage);
  place(b, 'pl_barn', ...A(F.x - 24, F.z + 12), Math.PI / 2, fbBarn);
  place(b, 'pl_barn', ...A(F.x + 18, F.z + 26), Math.PI, fbBarn);
  b.fence(...A(F.x - 40, F.z - 40), ...A(F.x + 40, F.z - 40));
  b.fence(...A(F.x - 40, F.z + 45), ...A(F.x + 40, F.z + 45));
  for (let i = 0; i < 14; i++) b.tree(...A(F.x + 45 + b.rng.range(0, 30), F.z + b.rng.range(-35, 35)), b.rng.range(4, 6), 'leaf'); // orchard
  for (let i = 0; i < 4; i++) {
    const [x, z] = A(F.x - 50 + i * 7, F.z + 55);
    b.cylinder(x, b.ground(x, z), z, 1.6, 2.2, 3.2, 0xb8a46a, null, 10); // haystacks
  }
  // supply point and field kitchen, a sandbagged MG covering the approach from the town
  for (let i = 0; i < 12; i++) {
    const [x, z] = A(F.x + 6 + (i % 4) * 1.2, F.z - 2 + Math.floor(i / 4) * 0.8);
    b.box(x, b.ground(x, z), z, 1.0, 0.6, 0.5, 0, 0x4d5145, 'wood');
  }
  {
    const [x, z] = A(F.x - 6, F.z + 2);
    b.cylinder(x, b.ground(x, z) + 0.6, z, 0.6, 0.6, 1.1, 0x40463a, 'steel', 12);
    b.box(x, b.ground(x, z), z, 1.6, 0.6, 1.0, 0, 0x40463a, 'steel');
  }
  guns.push(gunNest(b, 'mg34_lafette', ...A(F.x + 14, F.z - 14), { x: T.x - 232, z: T.z + mz }, 'German assembly area: the road into the west end'));
  // a second MG 34 at the head of the sunken lane, firing along it onto the trench (the lane is the attack's
  // covered route; the gun keeps the defenders' heads down while the sections come up it)
  guns.push(gunNest(b, 'mg34_lafette', ...A(-424, mz + 68), { x: T.x + we - 32, z: T.z + mz + 30 }, 'Head of the sunken lane: onto the west-end trench'));
  // 2 cm Flak 30 covering the assembly area against Polish aircraft (army flak went forward with the divisions)
  guns.push(gunNest(b, 'flak30', ...A(F.x - 22, F.z - 24), 90, 'German assembly area: air defence (and the road at need)'));
  coverLine(b, ...A(F.x + 30, F.z - 40), ...A(F.x + 30, F.z + 45), { x: T.x, z: T.z });

  // ---- The Polish side's approach from the goods yard: the station street is lined with houses ----
  poles(b, ...A(TOWN.stationX + 4, sq.z + sq.hz + 10), ...A(TOWN.stationX + 4, 350));
  // 40 mm Bofors defending the junction: a half-battery of them stood by the important stations from the
  // first morning; this one in the field between the station street and the goods yard
  guns.push(gunNest(b, 'bofors_wz36', ...A(92, 300), 270, 'Railway junction: air defence of the station and the goods yard'));
  return guns;
}
