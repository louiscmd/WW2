// =============================================================================================
// STALINGRAD, AUTUMN 1942: 9 JANUARY SQUARE. In the centre of the city, some 250-300 m from the Volga, the
// square named after Bloody Sunday of 9 January 1905 was the front line from late September 1942 to the
// counter-offensive in November. On its east side the four-storey apartment block on Penzenskaya Street was
// taken on 27 September by a group of the 42nd Guards Rifle Regiment (13th Guards Rifle Division) under Sgt
// Yakov Pavlov and held for 58 days: Pavlov's House. Its men mined and wired the approaches, broke through the
// basement walls, dug a trench back to the Volga and held the square under fire from the windows, a Maxim in
// the basement and an anti-tank rifle on the roof. South-east of it the gutted red-brick Gerhardt (Grudinin)
// steam mill was the battalion's strongpoint. Across the square the Germans of the 71st Infantry Division held
// the "Milk House", the shop buildings on the west side, the L-shaped house to the north-west and the
// Railwaymen's House beyond it.
// A compact, simplified version of the ground (not a survey). From the west: the German rear in the ruined
// blocks of the centre, the western street along the square with the Milk House and the military shop; the
// square itself, its lawns and paths ploughed by shells and dug with trenches; Penzenskaya Street on its east
// side, Pavlov's House facing the square, the burnt Zabolotny house north of it; the yard behind with the
// communication trench; the mill; the burnt-out wooden houses of the riverside streets (only stoves and
// chimneys left standing); the high, steep west bank of the Volga with the dugouts in it, a gully cutting down
// to the river at the south, the river and its far, low east bank.
// X = east, Z = south: the Germans attack from the west (negative x), the Volga is to the east.
// =============================================================================================
import { clamp, fbm, lerp, smoothstep } from '../../core/math';
import { pl, rectMask, roadEdgeDistance } from '../terrain';
import type { Road, TerrainDef, Vec2 } from '../terrain';

/** A building plot: centre, size along its local x (length) and z (depth), yaw (radians). */
export interface Plot {
  x: number;
  z: number;
  w: number;
  d: number;
  yaw: number;
}

export const STALINGRAD = {
  /** German rear: the 71st Infantry Division's battalion in the ruined blocks west of the square. */
  germanBase: { x: -330, z: 10 },
  /** The 13th Guards' battalion at the top of the Volga bank (its dugouts below in the bank). */
  sovietBase: { x: 296, z: -36 },
  /** 9 January Square: its open middle (lawns and paths). */
  square: { minX: -60, maxX: 36, minZ: -98, maxZ: 98 },
  /** Pavlov's House: four storeys, four stairwells, the long facade facing the square (west). */
  pavlov: { x: 80, z: -20, w: 58, d: 12.5, yaw: Math.PI / 2 } as Plot,
  /** The burnt Zabolotny house north of it (held by a Soviet platoon before Pavlov's group came). */
  zabolotny: { x: 82, z: -82, w: 32, d: 12, yaw: Math.PI / 2 } as Plot,
  /** The Gerhardt mill: the gutted red-brick main block (four high storeys) and its lower engine house. */
  mill: { x: 152, z: 70, w: 30, d: 20, yaw: 0 } as Plot,
  millAnnex: { x: 178, z: 76, w: 16, d: 12, yaw: 0 } as Plot,
  /** German-held across the square. */
  milkHouse: { x: -100, z: 22, w: 38, d: 14, yaw: Math.PI / 2 } as Plot,
  voentorg: { x: -104, z: -58, w: 30, d: 16, yaw: Math.PI / 2 } as Plot,
  /** The L-shaped house north-west of the square: the long wing along the street, the short wing south from it. */
  lHouseA: { x: 14, z: -140, w: 72, d: 13, yaw: 0 } as Plot,
  lHouseB: { x: -16, z: -178, w: 50, d: 13, yaw: Math.PI / 2 } as Plot,
  railwaymen: { x: -150, z: -196, w: 44, d: 16, yaw: 0.06 } as Plot,
  /** Streets: Penzenskaya (north-south, east of the square), the street west of the square, Solnechnaya (north). */
  penzenskayaX: 52,
  westStreetX: -74,
  northStreetZ: -112,
  southStreetZ: 112,
  /** Top of the Volga bank (x where the steep slope begins at z), the water's edge, the river. */
  bankX: (z: number): number => 338 + 10 * Math.sin(z / 70) + 4 * Math.sin(z / 23),
  shoreX: (z: number): number => 384 + 6 * Math.sin(z / 90),
  /** The gully (balka) down to the river south of the mill: centre line z at x (from x = 210 to the river). */
  gullyZ: (x: number): number => 196 + 0.25 * (x - 210) + 8 * Math.sin(x / 40),
  /** Spawn points and zone centres (src/game/battles/stalingrad.ts): flat, kept clear by the map. */
  spawns: {
    de_fob: { x: 0, z: -86 },
    de_fob2: { x: 104, z: -58 },
    su_square: { x: 20, z: 54 },
    // well back from the house (the zone is 26 m round its centre; men scatter 6 m round a spawn), across the yard
    // south of the communication trench
    su_pavlov: { x: 148, z: 2 },
    su_mill: { x: 196, z: 98 },
  },
  zones: {
    square: { x: -12, z: 0 },
    pavlov: { x: 96, z: -20 },
    mill: { x: 152, z: 96 },
  },
  roads: [] as Vec2[][],
};

const S = STALINGRAD;

const ST_ROADS: Road[] = [
  // Penzenskaya Street, between the square and Pavlov's House
  { kind: 'cobble', width: 12, points: pl([S.penzenskayaX, -360], [S.penzenskayaX, -112], [S.penzenskayaX + 1, 112], [S.penzenskayaX - 2, 360]) },
  // the street along the west side of the square
  { kind: 'cobble', width: 12, points: pl([S.westStreetX + 3, -360], [S.westStreetX, -112], [S.westStreetX, 112], [S.westStreetX - 4, 360]) },
  // Solnechnaya Street north of the square, on east past the Zabolotny house towards the river
  { kind: 'asphalt', width: 14, points: pl([-440, S.northStreetZ - 6], [-200, S.northStreetZ - 2], [S.westStreetX, S.northStreetZ], [S.penzenskayaX, S.northStreetZ], [210, S.northStreetZ + 4], [300, S.northStreetZ + 10]) },
  // the street south of the square, east past the mill
  { kind: 'cobble', width: 11, points: pl([-440, S.southStreetZ + 8], [S.westStreetX, S.southStreetZ], [S.penzenskayaX, S.southStreetZ], [230, S.southStreetZ + 6]) },
  // a lane west through the German rear
  { kind: 'dirt', width: 6, points: pl([S.westStreetX, -20], [-200, -26], [-300, -4], [-440, 6]) },
  // riverside lane behind Pavlov's House and the mill
  { kind: 'dirt', width: 5, points: pl([214, -300], [222, -112], [228, 0], [222, 116], [226, 170]) },
  // the riverside streets of wooden houses: a crooked lane along the top of the bank and two lanes across to it
  { kind: 'dirt', width: 5, points: pl([302, -300], [292, -236], [299, -168], [291, -104], [301, -40], [295, 22], [302, 88], [290, 150], [281, 176]) },
  { kind: 'dirt', width: 4, points: pl([217, -190], [246, -199], [271, -194], [296, -184]) },
  { kind: 'dirt', width: 4, points: pl([227, 52], [252, 61], [276, 57], [297, 66]) },
  // the track down the gully to the landing stage
  { kind: 'dirt', width: 4, points: pl([226, 170], [270, 206], [330, 222], [378, 232]) },
];
S.roads = ST_ROADS.map((r) => r.points);
export const STALINGRAD_ROADS = ST_ROADS;

/** Flat pads (spawns, zone centres, bases): [x, z, flat radius]. */
const ST_PADS: [number, number, number][] = [
  [S.germanBase.x, S.germanBase.z, 24], [S.sovietBase.x, S.sovietBase.z, 18],
  ...Object.values(S.spawns).map((p): [number, number, number] => [p.x, p.z, 10]),
  ...Object.values(S.zones).map((p): [number, number, number] => [p.x, p.z, 10]),
];

/** True inside a building plot (with a margin, m). */
export function inPlot(p: Plot, x: number, z: number, margin = 0): boolean {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  const dx = x - p.x, dz = z - p.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.abs(lx) < p.w / 2 + margin && Math.abs(lz) < p.d / 2 + margin;
}

export const inSquare = (x: number, z: number, m = 0): boolean =>
  x > S.square.minX - m && x < S.square.maxX + m && z > S.square.minZ - m && z < S.square.maxZ + m;

/** The ground before the pads: the city on its terrace, the steep bank, the river, the gully. */
function stalingradRaw(x: number, z: number): number {
  // the terrace of the city, a little higher to the west
  let h = 26 + 0.8 * fbm(x / 260, z / 260, 701, 3) + 0.25 * fbm(x / 40, z / 40, 703, 2) + 1.5 * smoothstep(100, -400, x);
  // the steep west bank of the Volga, some 25 m high, then the narrow strip of shore and the river
  const bx = S.bankX(z), sx = S.shoreX(z);
  const t = smoothstep(bx - 4, sx - 6, x);
  h = lerp(h, 1.2, Math.pow(t, 0.8));
  if (x > sx - 6) h = lerp(1.2, -5, smoothstep(sx - 2, sx + 22, x));
  // the gully cutting down from the riverside streets to the shore, its floor falling with the bank
  if (x > 200) {
    const gd = Math.abs(z - S.gullyZ(x));
    const floor = lerp(22, 1.5, smoothstep(220, sx - 4, x));
    const width = 8 + 0.05 * (x - 200);
    if (gd < width * 2.6) h = Math.min(h, lerp(floor, h, smoothstep(width * 0.5, width * 2.6, gd)));
  }
  return h;
}

export const stalingradTerrain: TerrainDef = {
  id: 'stalingrad',
  name: 'Stalingrad, 9 January Square',
  minX: -440, maxX: 460, minZ: -360, maxZ: 360,
  cell: 4,
  waterLevel: 0,
  margin: 1800,
  horizon: 9000,
  sandyShore: true,
  height(x, z) {
    let h = stalingradRaw(x, z);
    for (const [px, pz, r] of ST_PADS) {
      const pd = Math.hypot(x - px, z - pz);
      if (pd < r * 2) h = lerp(stalingradRaw(px, pz), h, smoothstep(r, r * 2, pd));
    }
    // the far east bank of the river: low and flat, woods (seen across the water)
    if (x > 1500) h = lerp(h, 2.5, smoothstep(1500, 1700, x));
    return h;
  },
  surface(x, z, h) {
    if (h < 2.2 && x > S.bankX(z)) return 'sand';
    if (roadEdgeDistance(ST_ROADS, x, z).d < 0) return 'road';
    if (x > S.bankX(z) - 2) return h > 6 ? 'dirt' : 'mud';
    if (inSquare(x, z)) {
      // the lawns of the square, churned by shells and trench spoil
      const v = fbm(x / 18, z / 18, 711, 2);
      return v > 0.2 ? 'mud' : v > -0.15 ? 'dirt' : 'grass';
    }
    if (x > 200 && Math.abs(z - S.gullyZ(x)) < 14) return 'mud';
    // yards and plots: rubble, ash and trodden earth
    return fbm(x / 30, z / 30, 713, 2) > 0.25 ? 'dirt' : 'concrete';
  },
  forest(x, z) {
    // the far bank of the Volga is wooded
    return x > 1550 ? 0.6 : 0 * z;
  },
  farmland() {
    return 0;
  },
  // render weights (channels of surfaceWeights: 0 grass, 3 sand, 4 dirt, 5 mud, 6 urban): no green city. The square
  // a churn of mud and spoil with a few scraps of lawn, the plots brick dust, ash and trodden earth, the bank clay.
  paint(x, z, h) {
    if (h < 2.4 && x > S.bankX(z)) return [];
    if (x > S.bankX(z) - 3) return [[4, 0.55], [5, 0.3]];
    if (inSquare(x, z)) {
      const v = fbm(x / 16, z / 16, 721, 2);
      return [[5, 0.45 + 0.25 * v], [4, 0.4 - 0.2 * v]];
    }
    const v = fbm(x / 26, z / 26, 723, 2);
    return [[6, 0.62 + 0.2 * v], [4, 0.33 - 0.15 * v]];
  },
  urban(x, z) {
    if (x > S.bankX(z) - 4) return 0;
    if (inSquare(x, z)) return 0.12;
    return clamp(0.55 + 0.25 * fbm(x / 50, z / 50, 717, 2), 0, 1) * (1 - 0.4 * rectMask(x, z, 280, 0, 60, 400, 20));
  },
  roads: STALINGRAD.roads,
  typedRoads: ST_ROADS,
  rails: [],
  lakes: [],
};
