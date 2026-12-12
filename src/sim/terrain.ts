// Deterministic terrain for each map: height functions, continuous surface blending, roads, rails,
// lakes and key layout points. Shared by the renderer, collision, AI, the tactical map and tests.
// Height functions are defined everywhere (not only inside the playable area) so the visible world
// continues naturally to the horizon instead of ending in a square island.
import { clamp, fbm, lerp, smoothstep, valueNoise } from '../core/math';
import { jordanowTerrain } from './terrains/jordanow';
import { mlawaTerrain } from './terrains/mlawa';
import { tomaszowTerrain } from './terrains/tomaszow';
import { omahaTerrain } from './terrains/omaha';
import { stalingradTerrain } from './terrains/stalingrad';
import { tarawaTerrain } from './terrains/tarawa';
import { alameinTerrain } from './terrains/alamein';

export type Surface = 'sand' | 'grass' | 'forest' | 'dirt' | 'road' | 'fieldA' | 'fieldB' | 'fieldC' | 'mud' | 'concrete';

export interface Vec2 {
  x: number;
  z: number;
}

export type RoadKind = 'asphalt' | 'cobble' | 'dirt';

export interface Road {
  kind: RoadKind;
  width: number;
  points: Vec2[];
  /** Surface colour in place of the kind's (e.g. churned sand in the desert): drawn with plain noise, no ruts or grass crown. */
  color?: number;
}

export interface Lake {
  x: number;
  z: number;
  r: number;
}

export interface TerrainDef {
  id: string;
  name: string;
  /** Playable area. */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Grid spacing used for collision and the finest render LOD (m). */
  cell: number;
  waterLevel: number;
  /** Visual terrain continues this far beyond the playable area. */
  margin: number;
  /** Radius of the low-detail horizon ring around the map centre. */
  horizon: number;
  /** Sea/beach shores use sand; river and lake shores use mud. */
  sandyShore: boolean;
  height(x: number, z: number): number;
  surface(x: number, z: number, h: number): Surface;
  /**
   * Going for tracked vehicles (optional): the fraction of its road speed a tank can make here, for ground that holds
   * it back more than ordinary country (loose shingle, soft sand). Default 1 (the off-road rule still applies).
   */
  tankGoing?(x: number, z: number, h: number): number;
  /** 0..1 tree density. */
  forest(x: number, z: number): number;
  /** 0..1 cultivated strip fields. */
  farmland(x: number, z: number): number;
  /** 0..1 paved/urban ground (squares, quays, airfield aprons). */
  urban(x: number, z: number): number;
  roads: Vec2[][];
  typedRoads: Road[];
  rails: Vec2[][];
  lakes: Lake[];
  // ---- Optional (sea beaches) ----
  /**
   * Water shallower than this (m) is ground the AI walks and spawns may use: a beach at low tide, where men
   * wade ashore. Unset: the waterline is the edge of the walkable ground.
   */
  wadeDepth?: number;
  /** Colour of the water plane (default a dark green-grey). */
  waterColor?: number;
  /**
   * Colour of the water over shallow ground (a coral reef's turquoise): the water plane blends to it where the
   * bottom is within a few metres of the surface. Unset: one colour everywhere.
   */
  shallowColor?: number;
  /** Ground colours in place of the defaults (linear-ish sRGB 0..1): a white coral sand, a pale coral pavement. */
  palette?: { sand?: [number, number, number]; sandDark?: [number, number, number]; urban?: [number, number, number] };
  /** Speed factor for men on foot here (1 = firm ground; water, shingle and soft sand are slower). */
  footing?(x: number, z: number, h: number): number;
  /** Extra render weights taken before the usual ones: [channel, weight] (channels as in surfaceWeights). */
  paint?(x: number, z: number, h: number): [number, number][];
  /**
   * True on the open beach men are crossing under fire (the water, the sand, the shingle, the foot of the sea
   * wall): the AI does not halt or stay behind as covering fire there. Unset on a wading beach: below the
   * waterline + 1.8 m.
   */
  openBeach?(x: number, z: number): boolean;
}

/**
 * The lowest ground the AI walks on and spawns may use: the waterline plus `margin`, or below the waterline
 * on a beach men wade ashore on (TerrainDef.wadeDepth).
 */
export function walkFloor(t: TerrainDef, margin: number): number {
  return t.wadeDepth !== undefined ? t.waterLevel - t.wadeDepth : t.waterLevel + margin;
}

// ---------------------------------------------------------------------------------------------
// Fast nearest-road queries (segments bucketed in a grid)
// ---------------------------------------------------------------------------------------------
interface Seg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
  kind: RoadKind;
}

const BUCKET = 200;
const roadIndexCache = new WeakMap<Road[], Map<number, Seg[]>>();

function roadIndex(roads: Road[]): Map<number, Seg[]> {
  let idx = roadIndexCache.get(roads);
  if (idx) return idx;
  idx = new Map();
  for (const r of roads) {
    for (let i = 0; i + 1 < r.points.length; i++) {
      const a = r.points[i], b = r.points[i + 1];
      const seg: Seg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, half: r.width / 2, kind: r.kind };
      const i0 = Math.floor((Math.min(a.x, b.x) - 20) / BUCKET), i1 = Math.floor((Math.max(a.x, b.x) + 20) / BUCKET);
      const j0 = Math.floor((Math.min(a.z, b.z) - 20) / BUCKET), j1 = Math.floor((Math.max(a.z, b.z) + 20) / BUCKET);
      for (let j = j0; j <= j1; j++) for (let i2 = i0; i2 <= i1; i2++) {
        const k = i2 * 100003 + j;
        let l = idx.get(k);
        if (!l) idx.set(k, (l = []));
        l.push(seg);
      }
    }
  }
  roadIndexCache.set(roads, idx);
  return idx;
}

/** Distance from a point to the edge of the nearest road (negative = on the road). */
export function roadEdgeDistance(roads: Road[], x: number, z: number): { d: number; kind: RoadKind | null } {
  const idx = roadIndex(roads);
  const l = idx.get(Math.floor(x / BUCKET) * 100003 + Math.floor(z / BUCKET));
  let best = Infinity;
  let kind: RoadKind | null = null;
  if (!l) return { d: best, kind };
  for (const s of l) {
    const abx = s.bx - s.ax, abz = s.bz - s.az;
    const len2 = abx * abx + abz * abz || 1;
    const t = clamp(((x - s.ax) * abx + (z - s.az) * abz) / len2, 0, 1);
    const dx = s.ax + abx * t - x, dz = s.az + abz * t - z;
    const d = Math.sqrt(dx * dx + dz * dz) - s.half;
    if (d < best) {
      best = d;
      kind = s.kind;
    }
  }
  return { d: best, kind };
}

/** Continuous render weights: [grass, farmland, forest floor, sand, dirt, mud, urban, scorched]. */
export function surfaceWeights(t: TerrainDef, x: number, z: number, h: number, out: Float32Array): void {
  out.fill(0);
  let rest = 1;
  const take = (ch: number, w: number): void => {
    const v = Math.min(rest, Math.max(0, w));
    out[ch] += v;
    rest -= v;
  };
  if (t.paint) for (const [ch, w] of t.paint(x, z, h)) take(ch, w);
  const wl = t.waterLevel;
  const shoreNoise = 0.6 * valueNoise(x / 13, z / 13, 3);
  const shore = 1 - smoothstep(wl + 0.5 + shoreNoise, wl + (t.sandyShore ? 2.4 : 1.6) + shoreNoise, h);
  const rd = roadEdgeDistance(t.typedRoads, x, z);
  const roadside = 1 - smoothstep(0, 3.5, rd.d + valueNoise(x / 4, z / 4, 8) * 1.2);
  take(4, roadside * (rd.kind === 'dirt' ? 1 : 0.6));
  take(t.sandyShore ? 3 : 5, shore);
  take(6, t.urban(x, z));
  take(2, smoothstep(0.22, 0.5, t.forest(x, z)));
  take(1, t.farmland(x, z));
  out[0] += rest;
}

export function pl(...pts: [number, number][]): Vec2[] {
  return pts.map(([x, z]) => ({ x, z }));
}

/** Smooth rectangle mask (1 inside), rotated by angle. */
export function rectMask(x: number, z: number, cx: number, cz: number, hx: number, hz: number, feather: number, angle = 0): number {
  const c = Math.cos(angle), s = Math.sin(angle);
  const dx = x - cx, dz = z - cz;
  const lx = Math.abs(dx * c - dz * s), lz = Math.abs(dx * s + dz * c);
  return (1 - smoothstep(hx, hx + feather, lx)) * (1 - smoothstep(hz, hz + feather, lz));
}

function lakeDepth(lakes: Lake[], x: number, z: number): number {
  let m = 0;
  for (const l of lakes) {
    const d = Math.hypot(x - l.x, z - l.z);
    if (d > l.r * 1.6) continue;
    const a = Math.atan2(z - l.z, x - l.x);
    const r = l.r * (1 + 0.22 * Math.sin(a * 3 + l.x) + 0.12 * Math.sin(a * 7 + l.z));
    m = Math.max(m, 1 - smoothstep(r * 0.75, r, d));
  }
  return m;
}

// =============================================================================================
// WESTERPLATTE (inspired by the Polish Military Transit Depot, Gdansk, 1-7 September 1939)
// X = east, Z = south. The peninsula has the Gulf of Gdansk to the north and east, the port canal
// (with the far quay of Nowy Port) to the west, and the land approach from the south-east.
// =============================================================================================
export const WESTERPLATTE = {
  polishBase: { x: -110, z: -215 },
  germanBase: { x: 300, z: 650 },
  gate: { x: 360, z: 405 },
  guardhouse1: { x: 175, z: 232 },
  guardhouse2: { x: -420, z: 285 },
  guardhouse5: { x: -70, z: 250 },
  barracks: { x: -50, z: 30 },
  fort: { x: 40, z: -205 },
  powerPlant: { x: -300, z: -40 },
  ferryPost: { x: -505, z: 370 },
  guardhouse3: { x: -455, z: 85 },
  guardhouse4: { x: 330, z: 120 },
  /** Outposts: "Wał" by the wall, "Kolejowa" on the railway, "Łazienki" by the beach. */
  outpostWall: { x: 110, z: 392 },
  outpostRail: { x: 235, z: 318 },
  outpostBeach: { x: 300, z: -150 },
  ncoHouse: { x: 35, z: 70 },
  wallZ: 432,
  wallFromX: -545,
  wallToX: 500,
  gateHalfWidth: 9,
  battleship: { x: -640, z: -60 },
  railway: [{ x: 360, z: 760 }, { x: 360, z: 432 }, { x: 250, z: 300 }, { x: 80, z: 150 }, { x: -30, z: 75 }] as Vec2[],
  roads: [
    [{ x: 360, z: 760 }, { x: 360, z: 405 }, { x: 175, z: 232 }, { x: -50, z: 30 }, { x: -110, z: -215 }, { x: 40, z: -205 }],
    [{ x: -50, z: 30 }, { x: -300, z: -40 }],
    [{ x: 175, z: 232 }, { x: -70, z: 250 }, { x: -420, z: 285 }, { x: -505, z: 370 }],
    [{ x: 100, z: 650 }, { x: 360, z: 650 }],
  ] as Vec2[][],
};

function westerplatteShore(x: number, z: number): number {
  const n = 9 * fbm(x / 70, z / 70, 4, 3);
  const north = z - (-300 + 30 * Math.sin(x / 170) + 14 * Math.sin(x / 53 + 1)) + n;
  const east = 760 - 0.35 * (z + 300) - x + n;
  const canal = x - (-560 + 3 * Math.sin(z / 90)); // the canal is man-made: straight quay
  return Math.min(north, east, canal);
}

const W_ROADS: Road[] = [
  { kind: 'cobble', width: 5, points: WESTERPLATTE.roads[0] },
  { kind: 'dirt', width: 3.5, points: WESTERPLATTE.roads[1] },
  { kind: 'dirt', width: 3.5, points: WESTERPLATTE.roads[2] },
  { kind: 'cobble', width: 6, points: pl([-200, 650], [100, 650], [360, 650], [620, 640]) },
  { kind: 'asphalt', width: 7, points: pl([-1600, 900], [-900, 820], [-200, 650]) },
];

export const westerplatteTerrain: TerrainDef = {
  id: 'westerplatte',
  name: 'Westerplatte',
  minX: -900, maxX: 900, minZ: -560, maxZ: 800,
  cell: 4,
  waterLevel: 0,
  margin: 1400,
  horizon: 9000,
  sandyShore: true,
  height(x, z) {
    if (x < -720) return 2.6 + 0.15 * valueNoise(x / 40, z / 40, 7); // Nowy Port quays
    const shore = westerplatteShore(x, z);
    if (shore < 0) return Math.max(-9, shore * 0.12);
    let h = Math.min(1.6, 0.25 + shore * 0.05);
    h += smoothstep(12, 90, shore) * (1.0 + 1.8 * fbm(x / 110, z / 110, 11, 4));
    // gentle dunes behind the beach
    h += smoothstep(4, 30, shore) * (1 - smoothstep(30, 90, shore)) * 1.4 * Math.max(0, fbm(x / 35, z / 35, 17, 2));
    return h;
  },
  surface(x, z, h) {
    if (x < -715) return 'concrete';
    if (h < 1.2) return 'sand';
    if (roadEdgeDistance(W_ROADS, x, z).d < 0) return 'road';
    return this.forest(x, z) > 0.35 ? 'forest' : 'grass';
  },
  forest(x, z) {
    if (z > WESTERPLATTE.wallZ - 25 && z < WESTERPLATTE.wallZ + 120) return 0;
    if (x < -540 && x > -740) return 0;
    const shore = westerplatteShore(x, z);
    if (shore < 30) return 0;
    const clear = [WESTERPLATTE.barracks, WESTERPLATTE.guardhouse1, WESTERPLATTE.polishBase, WESTERPLATTE.gate, WESTERPLATTE.fort,
      WESTERPLATTE.powerPlant, WESTERPLATTE.guardhouse2, WESTERPLATTE.guardhouse5, WESTERPLATTE.ferryPost, WESTERPLATTE.guardhouse3,
      WESTERPLATTE.guardhouse4, WESTERPLATTE.outpostWall, WESTERPLATTE.outpostRail, WESTERPLATTE.outpostBeach, WESTERPLATTE.ncoHouse];
    let d = 1;
    for (const c of clear) d = Math.min(d, smoothstep(30, 70, Math.hypot(x - c.x, z - c.z)));
    if (z > WESTERPLATTE.wallZ) d *= 0.35; // town gardens south of the wall
    return clamp(smoothstep(-0.25, 0.35, fbm(x / 150, z / 150, 21, 3)) * d, 0, 1);
  },
  farmland(x, z) {
    return z > 900 ? 0.8 * smoothstep(-0.2, 0.2, valueNoise(x / 300, z / 300, 5)) : 0;
  },
  urban(x, z) {
    if (x < -715) return 0.95;
    return 0.6 * rectMask(x, z, WESTERPLATTE.barracks.x, WESTERPLATTE.barracks.z, 22, 12, 6);
  },
  roads: WESTERPLATTE.roads,
  typedRoads: W_ROADS,
  rails: [WESTERPLATTE.railway],
  lakes: [],
};

// =============================================================================================
// BZURA (inspired by the Polish counter-offensive across the Bzura, September 1939)
// Poles attack from the north across the river; Germans hold the village to the south.
// =============================================================================================
export const BZURA = {
  /** Polish staging area: a farm (folwark) 340 m north of the bridge (was 950 m out in the fields). */
  polishBase: { x: -40, z: -300 },
  /** German headquarters in the farmyards behind the village. */
  germanBase: { x: 70, z: 400 },
  bridge: { x: 0, z: 0 },
  village: { x: 40, z: 260 },
  manor: { x: -380, z: 330 },
  roads: [
    [{ x: -60, z: -1150 }, { x: -40, z: -600 }, { x: 0, z: -60 }, { x: 0, z: 60 }, { x: 40, z: 260 }, { x: 80, z: 1150 }],
    [{ x: 40, z: 260 }, { x: -380, z: 330 }],
    [{ x: 40, z: 260 }, { x: 600, z: 380 }, { x: 1150, z: 420 }],
  ] as Vec2[][],
};

export const bzuraRiverZ = (x: number): number => 0 + 95 * Math.sin(x / 330) * smoothstep(0, 120, Math.abs(x)) + 35 * Math.sin(x / 97);

const B_ROADS: Road[] = [
  { kind: 'dirt', width: 4.5, points: pl([-60, -2400], ...BZURA.roads[0].map((p) => [p.x, p.z] as [number, number]), [120, 2400]) },
  { kind: 'dirt', width: 3.5, points: BZURA.roads[1] },
  { kind: 'dirt', width: 4, points: pl([40, 260], [600, 380], [1150, 420], [2400, 520]) },
  { kind: 'cobble', width: 5, points: pl([-20, 180], [40, 260], [90, 340]) },
];

export const bzuraTerrain: TerrainDef = {
  id: 'bzura',
  name: 'Bzura valley',
  minX: -1200, maxX: 1200, minZ: -1200, maxZ: 1200,
  cell: 8,
  waterLevel: 0,
  margin: 2400,
  horizon: 12000,
  sandyShore: false,
  height(x, z) {
    const d = Math.abs(z - bzuraRiverZ(x));
    let h = 5 + 9 * fbm(x / 520, z / 520, 31, 4) + 2.5 * fbm(x / 130, z / 130, 37, 3);
    h += 25 * smoothstep(1500, 5000, Math.abs(z)) * fbm(x / 2000, z / 2000, 39, 3); // rolling plateau beyond
    h = lerp(1.2, h, smoothstep(25, 260, d));
    if (d < 18) h = lerp(-2.5, 1.2, smoothstep(9, 18, d));
    const vd = Math.hypot(x - BZURA.village.x, z - BZURA.village.z);
    h = lerp(6, h, smoothstep(150, 260, vd));
    return h;
  },
  surface(x, z, h) {
    if (h < 0.9) return 'mud';
    if (roadEdgeDistance(B_ROADS, x, z).d < 0) return 'road';
    if (this.forest(x, z) > 0.35) return 'forest';
    return this.farmland(x, z) > 0.5 ? 'fieldA' : 'grass';
  },
  forest(x, z) {
    const d = Math.abs(z - bzuraRiverZ(x));
    if (d < 40) return 0;
    if (Math.hypot(x - BZURA.village.x, z - BZURA.village.z) < 230) return 0;
    if (Math.abs(x) < 60) return 0;
    return smoothstep(0.15, 0.45, fbm(x / 260, z / 260, 53, 3));
  },
  farmland(x, z) {
    const d = Math.abs(z - bzuraRiverZ(x));
    if (d < 70) return 0;
    const v = Math.hypot(x - BZURA.village.x, z - BZURA.village.z);
    return 0.9 * smoothstep(60, 140, v) * (1 - smoothstep(0.1, 0.4, fbm(x / 260, z / 260, 53, 3))) * smoothstep(70, 140, d);
  },
  urban(x, z) {
    return 0.35 * rectMask(x, z, BZURA.village.x, BZURA.village.z, 40, 120, 20);
  },
  roads: BZURA.roads,
  typedRoads: B_ROADS,
  rails: [],
  lakes: [],
};

// =============================================================================================
// SOUTHERN POLAND AIR THEATRE (40 x 40 km): upland to the north, the Vistula valley with fish
// ponds, Carpathian foothills rising in the south. Polish field and main airfields in the east,
// a German airfield in the west. Layout is fictionalised; it is not a survey of a real area.
// =============================================================================================
export const countryRiverZ = (x: number): number => 4200 + 1800 * Math.sin(x / 7000) + 500 * Math.sin(x / 1900 + 1);

export const COUNTRYSIDE = {
  /** Polish forward field airfield (player's base). Runway runs east-west. */
  airfield: { x: 6000, z: 1500 },
  runwayHeadingDeg: 270,
  runwayLength: 1200,
  /** Polish main air base. */
  airbase: { x: 15500, z: -2500 },
  germanAirfield: { x: -15500, z: -2500 },
  /** Bomber target: railway junction and bridge at the city. */
  town: { x: 12500, z: 3200 },
  bridge: { x: 12500, z: countryRiverZ(12500) },
  villages: pl([-9000, 1200], [-3000, -4500], [2000, 6800], [-6500, 9000], [9000, -6500], [3500, -1500], [-12000, 7000], [16000, 9000], [-1000, 2500]),
  bomberEntry: { x: -19500, z: -1500 },
  aaSites: pl([5600, 1950], [6550, 1080], [12400, 2700], [12650, countryRiverZ(12650) + 260], [-15200, -2050], [-15900, -2950], [15000, -2000]),
  germanColumn: pl([-20000, 2400], [-14000, 1700], [-9000, 1200], [-5000, 600], [-1000, 2500]),
  lakes: [
    { x: -2600, z: 5400, r: 420 }, { x: -1700, z: 6100, r: 300 }, { x: -3300, z: 6300, r: 260 },
    { x: 7800, z: 7600, r: 380 }, { x: -11000, z: -9000, r: 500 },
  ] as Lake[],
  roads: [] as Vec2[][],
};

const C = COUNTRYSIDE;
const C_ROADS: Road[] = [
  { kind: 'asphalt', width: 7, points: pl([-26000, 1800], [-15500, -1600], [-9000, 1200], [-1000, 2500], [6000, 2400], [12500, 3000], [16000, 2500], [26000, 3500]) },
  { kind: 'dirt', width: 5, points: pl([-20000, 2400], [-14000, 1700], [-9000, 1200]) },
  { kind: 'dirt', width: 4.5, points: pl([-3000, -4500], [-1000, 2500], [2000, 6800], [-6500, 9000]) },
  { kind: 'dirt', width: 4.5, points: pl([9000, -6500], [12500, 3000], [16000, 9000]) },
  { kind: 'dirt', width: 4, points: pl([3500, -1500], [6000, 1500], [6000, 2400]) },
  { kind: 'asphalt', width: 6, points: pl([12500, 3000], [15500, -2500], [17000, -9000]) },
  { kind: 'dirt', width: 4, points: pl([-12000, 7000], [-9000, 1200], [-11000, -9000]) },
  // The railway town (src/world/maps/railwayTown.ts): dirt road from the west past the farmstead, the
  // cobbled main street and market square, the street north to the station, the goods-yard track and the
  // link south to the highway.
  { kind: 'dirt', width: 4.5, points: pl([C.town.x - 1400, C.town.z + 70], [C.town.x - 430, C.town.z + 30], [C.town.x - 232, C.town.z + 21]) },
  { kind: 'cobble', width: 8, points: pl([C.town.x - 232, C.town.z + 21], [C.town.x + 200, C.town.z + 21]) },
  { kind: 'cobble', width: 60, points: pl([C.town.x - 38, C.town.z + 34], [C.town.x + 38, C.town.z + 34]) },
  { kind: 'cobble', width: 7, points: pl([C.town.x + 20, C.town.z + 68], [C.town.x + 20, C.town.z + 372]) },
  { kind: 'dirt', width: 6, points: pl([C.town.x + 20, C.town.z + 340], [C.town.x + 160, C.town.z + 345]) },
  { kind: 'cobble', width: 6, points: pl([C.town.x + 200, C.town.z + 21], [C.town.x + 215, C.town.z - 190]) },
];
C.roads = C_ROADS.map((r) => r.points);
const C_RAILS: Vec2[][] = [pl([-26000, -800], [-15500, -600], [-8000, 400], [0, 1000], [6500, 800], [12500, 3600], [20000, 5200], [26000, 6000])];

function airfieldMask(x: number, z: number): number {
  return Math.max(
    rectMask(x, z, C.airfield.x, C.airfield.z, 700, 160, 260),
    rectMask(x, z, C.airbase.x, C.airbase.z, 800, 300, 300),
    rectMask(x, z, C.germanAirfield.x, C.germanAirfield.z, 800, 300, 300),
  );
}

function countryBase(x: number, z: number): number {
  let h = 230 + 55 * fbm(x / 9000, z / 9000, 61, 4) + 18 * fbm(x / 2200, z / 2200, 67, 3) + 3 * valueNoise(x / 300, z / 300, 69);
  h += 70 * smoothstep(-6000, -16000, z) * (0.6 + 0.4 * fbm(x / 3000, z / 3000, 71, 3)); // northern upland
  const ridge = 1 - Math.abs(fbm(x / 6000, z / 6000, 73, 4));
  h += 900 * smoothstep(9000, 26000, z) * (0.45 + 0.55 * ridge); // Carpathian foothills to the south
  return h;
}

export const countrysideTerrain: TerrainDef = {
  id: 'countryside',
  name: 'Southern Poland',
  minX: -20000, maxX: 20000, minZ: -20000, maxZ: 20000,
  cell: 40,
  waterLevel: 204,
  margin: 14000,
  horizon: 90000,
  sandyShore: false,
  height(x, z) {
    let h = countryBase(x, z);
    const d = Math.abs(z - countryRiverZ(x));
    h = lerp(212, h, smoothstep(140, 1700, d));
    if (d < 120) h = lerp(195, 212, smoothstep(60, 120, d));
    const lk = lakeDepth(C.lakes, x, z);
    if (lk > 0) h = lerp(h, 196, lk);
    const af = airfieldMask(x, z);
    if (af > 0) {
      const ref = (cx: number, cz: number): number => countryBase(cx, cz);
      const target = Math.hypot(x - C.airfield.x, z - C.airfield.z) < 2000 ? ref(C.airfield.x, C.airfield.z)
        : Math.hypot(x - C.airbase.x, z - C.airbase.z) < 2500 ? ref(C.airbase.x, C.airbase.z) : ref(C.germanAirfield.x, C.germanAirfield.z);
      h = lerp(h, Math.max(target, 212), af);
    }
    return h;
  },
  surface(x, z, h) {
    if (h < this.waterLevel + 1) return 'mud';
    if (airfieldMask(x, z) > 0.5) return 'grass';
    if (this.forest(x, z) > 0.35) return 'forest';
    return this.farmland(x, z) > 0.5 ? 'fieldA' : 'grass';
  },
  forest(x, z) {
    if (airfieldMask(x, z) > 0.05) return 0;
    const d = Math.abs(z - countryRiverZ(x));
    if (d < 200) return 0;
    for (const v of C.villages) if (Math.hypot(x - v.x, z - v.z) < 500) return 0;
    if (Math.hypot(x - C.town.x, z - C.town.z) < 1400) return 0;
    const mountains = smoothstep(8000, 14000, z) * 0.5;
    const upland = smoothstep(-5000, -12000, z) * 0.15;
    return clamp(smoothstep(-0.02, 0.22, fbm(x / 2600, z / 2600, 79, 4) + upland) + mountains, 0, 1);
  },
  farmland(x, z) {
    if (airfieldMask(x, z) > 0.05) return 0;
    const d = Math.abs(z - countryRiverZ(x));
    return 0.9 * smoothstep(150, 400, d) * (1 - smoothstep(9000, 15000, z)) * (1 - lakeDepth(C.lakes, x, z));
  },
  urban(x, z) {
    // The railway town's built-up area: main street (east-west) and the street north to the station;
    // gardens and fields begin right behind the houses (src/world/maps/railwayTown.ts).
    const tx = x - C.town.x, tz = z - C.town.z;
    const dMain = Math.hypot(Math.max(0, Math.abs(tx - -15) - 215), tz - 21);
    const dNorth = Math.hypot(tx - 20, Math.max(0, Math.abs(tz - 210) - 190));
    let u = 0.8 * (1 - smoothstep(30, 70, Math.min(dMain, dNorth)));
    u = Math.max(u, 0.22 * airfieldMask(x, z)); // mown airfield grass
    for (const v of C.villages) u = Math.max(u, 0.3 * (1 - smoothstep(120, 300, Math.hypot(x - v.x, z - v.z))));
    return u;
  },
  roads: C.roads,
  typedRoads: C_ROADS,
  rails: C_RAILS,
  lakes: C.lakes,
};

// =============================================================================================
// WARSAW, WESTERN DISTRICT (inspired by the defence of the city's western districts in September
// 1939; street plan and buildings are invented). X = east (city centre), Z = south.
// The attackers form up in the allotment gardens on the western edge.
// =============================================================================================
export const WARSAW = {
  /** North-south streets (x) and east-west side streets (z). */
  streetsX: [-520, -400, -270, -140, 0, 130, 260, 390, 520],
  streetsZ: [-330, -190, 230, 360],
  avenue: pl([-700, 120], [-460, 104], [-330, 92], [-140, 58], [100, 10], [300, -26], [520, -50], [700, -60]),
  square: { x: 100, z: 10, r: 52 },
  park: { minX: -392, maxX: -278, minZ: -322, maxZ: -198 },
  barricade: { x: -330, z: 92 },
  depot: { x: 430, z: -150 },
  church: { x: 190, z: -95 },
  railZ: 470,
  edgeX: -575,
  polishBase: { x: 620, z: -60 },
  germanBase: { x: -650, z: 150 },
};

const WA_ROADS: Road[] = [
  { kind: 'asphalt', width: 18, points: WARSAW.avenue },
  ...WARSAW.streetsX.map((x) => ({ kind: 'cobble' as RoadKind, width: 11, points: pl([x, -560], [x, 440]) })),
  ...WARSAW.streetsZ.map((z) => ({ kind: 'cobble' as RoadKind, width: 10, points: pl([WARSAW.edgeX, z], [690, z]) })),
  { kind: 'dirt', width: 4, points: pl([-700, 260], [WARSAW.edgeX, 230]) },
  { kind: 'dirt', width: 4, points: pl([-690, -140], [WARSAW.edgeX, -190]) },
];

export const warsawTerrain: TerrainDef = {
  id: 'warsaw',
  name: 'Warsaw, western district',
  minX: -700, maxX: 700, minZ: -580, maxZ: 580,
  cell: 4,
  waterLevel: -30,
  margin: 2200,
  horizon: 9000,
  sandyShore: false,
  height(x, z) {
    let h = 32 + 1.2 * fbm(x / 400, z / 400, 61, 3);
    // Railway embankment along the south
    h += 3.2 * (1 - smoothstep(8, 22, Math.abs(z - WARSAW.railZ)));
    return h;
  },
  surface(x, z, h) {
    void h;
    if (roadEdgeDistance(WA_ROADS, x, z).d < 0) return 'road';
    if (x > WARSAW.edgeX && this.forest(x, z) < 0.3) return 'concrete';
    if (this.forest(x, z) > 0.35) return 'forest';
    return x < WARSAW.edgeX ? 'fieldA' : 'grass';
  },
  forest(x, z) {
    const P = WARSAW.park;
    if (x > P.minX && x < P.maxX && z > P.minZ && z < P.maxZ) return 0.65;
    if (x < WARSAW.edgeX - 60) return 0.25 * smoothstep(0.2, 0.5, fbm(x / 90, z / 90, 67, 2));
    return 0;
  },
  farmland(x, z) {
    // Allotment gardens west of the built-up area
    return x < WARSAW.edgeX - 20 ? 0.85 * (1 - smoothstep(0.3, 0.55, fbm(x / 90, z / 90, 67, 2))) * smoothstep(-700, -650, x) : 0;
  },
  urban(x, z) {
    const P = WARSAW.park;
    if (x > P.minX && x < P.maxX && z > P.minZ && z < P.maxZ) return 0.1;
    return x > WARSAW.edgeX ? 0.85 : 0.1 * smoothstep(WARSAW.edgeX - 40, WARSAW.edgeX, x) + (Math.abs(z - WARSAW.railZ) < 10 ? 0.4 : 0);
  },
  roads: WA_ROADS.map((r) => r.points),
  typedRoads: WA_ROADS,
  rails: [pl([-720, WARSAW.railZ], [720, WARSAW.railZ])],
  lakes: [],
};

// =============================================================================================
// KOCK, 2-5 OCTOBER 1939 (the last battle of the campaign). Invented village on the edge of the
// Lublin Upland, inspired by Wola Gulowska where much of the fighting was: rolling loess hills cut by
// deep sunken lanes (wawozy), a linear street village with a brick church and its walled cemetery on a
// rise, strip fields, a stream with willows to the south and forest to the north. X = east, Z = south.
// =============================================================================================
export const KOCK = {
  village: { x: 40, z: 180 },
  church: { x: 112, z: 58 },
  /** German assembly area at the forest edge north of the village. */
  germanBase: { x: -40, z: -430 },
  /** Polish group headquarters in a farm south of the village. */
  polishBase: { x: 50, z: 470 },
  northFarms: { x: 22, z: -150 },
  streamZ: (x: number): number => 620 + 40 * Math.sin(x / 210) + 12 * Math.sin(x / 63),
  /** Loess gullies (sunken lanes): the village road north of the farms and a lane west of the village. */
  gullies: [
    pl([-38, -400], [-20, -300], [6, -210]),
    pl([-260, -260], [-200, -120], [-150, 20], [-120, 140]),
  ] as Vec2[][],
  roads: [] as Vec2[][],
};

const K_ROADS: Road[] = [
  { kind: 'dirt', width: 4.5, points: pl([-70, -1300], [-40, -430], [6, -210], [22, -150], [40, 120], [55, 400], [80, 1300]) },
  { kind: 'cobble', width: 5, points: pl([40, 58], [112, 58]) },
  { kind: 'dirt', width: 4, points: pl([40, 230], [600, 300], [1300, 330]) },
  { kind: 'dirt', width: 3.5, points: pl([-260, -260], [-200, -120], [-150, 20], [-120, 140], [40, 160]) },
];
KOCK.roads = K_ROADS.map((r) => r.points);

/** x of the Kock village street (the main road) at z. */
export function kockRoadX(z: number): number {
  const pts = K_ROADS[0].points;
  if (z <= pts[0].z) return pts[0].x;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    if (z >= a.z && z <= c.z) return a.x + ((c.x - a.x) * (z - a.z)) / (c.z - a.z);
  }
  return pts[pts.length - 1].x;
}

/** Distance from a point to the nearest gully centre line. */
function gullyDistance(x: number, z: number): number {
  let best = Infinity;
  for (const line of KOCK.gullies) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1];
      const vx = b.x - a.x, vz = b.z - a.z;
      const t = clamp(((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz), 0, 1);
      best = Math.min(best, Math.hypot(a.x + vx * t - x, a.z + vz * t - z));
    }
  }
  return best;
}

export const kockTerrain: TerrainDef = {
  id: 'kock',
  name: 'Lublin Upland near Kock',
  minX: -1200, maxX: 1200, minZ: -1200, maxZ: 1200,
  cell: 8,
  waterLevel: 0,
  margin: 2400,
  horizon: 12000,
  sandyShore: false,
  height(x, z) {
    let h = 26 + 16 * fbm(x / 640, z / 640, 141, 4) + 4.5 * fbm(x / 150, z / 150, 143, 3);
    // the church stands on a low rise; the village street runs along a gentle slope
    h += 7 * (1 - smoothstep(30, 140, Math.hypot(x - KOCK.church.x, z - KOCK.church.z)));
    const vd = Math.hypot((x - KOCK.village.x) * 2.2, z - KOCK.village.z);
    h = lerp(h * 0.4 + 18, h, smoothstep(160, 320, vd));
    // the stream valley to the south
    const sd = Math.abs(z - KOCK.streamZ(x));
    h = lerp(3, h, smoothstep(30, 220, sd));
    if (sd < 9) h = lerp(-1.5, 3, smoothstep(4, 9, sd));
    // loess gullies: steep-sided sunken lanes about 5 m deep (as steep as the 8 m terrain grid allows)
    const gd = gullyDistance(x, z);
    h -= 5.6 * (1 - smoothstep(4, 13, gd));
    return h;
  },
  surface(x, z, h) {
    if (h < 0.9) return 'mud';
    if (roadEdgeDistance(K_ROADS, x, z).d < 0) return 'road';
    if (gullyDistance(x, z) < 6) return 'grass';
    if (this.forest(x, z) > 0.35) return 'forest';
    return this.farmland(x, z) > 0.5 ? 'fieldA' : 'grass';
  },
  forest(x, z) {
    // the big forest north of the village, a wood to the west, scattered copses
    const north = smoothstep(-470, -560, z) * (0.85 + 0.15 * fbm(x / 300, z / 300, 151, 3));
    const west = smoothstep(-520, -640, x) * smoothstep(-100, 0, -Math.abs(z - 100) + 380);
    const copse = smoothstep(0.32, 0.5, fbm(x / 180, z / 180, 157, 3)) * (1 - smoothstep(100, 300, Math.hypot(x - KOCK.village.x, z - KOCK.village.z) * -1 + 400));
    if (Math.abs(z - KOCK.streamZ(x)) < 40 || gullyDistance(x, z) < 10) return 0;
    if (Math.hypot((x - KOCK.village.x) * 2, z - KOCK.village.z) < 330) return 0;
    return clamp(Math.max(north, west, copse * 0.8), 0, 1);
  },
  farmland(x, z) {
    if (Math.abs(z - KOCK.streamZ(x)) < 80) return 0;
    if (Math.hypot((x - KOCK.village.x) * 2, z - KOCK.village.z) < 200) return 0;
    return 0.9 * (1 - this.forest(x, z));
  },
  urban(x, z) {
    return 0.3 * rectMask(x, z, KOCK.village.x, KOCK.village.z - 30, 28, 220, 20);
  },
  roads: KOCK.roads,
  typedRoads: K_ROADS,
  rails: [],
  lakes: [],
};


// =============================================================================================
// MOKRA, 1 SEPTEMBER 1939. The Wołyńska Cavalry Brigade's line north of Kłobuck: the farm villages
// Mokra III, II and Wilkowiecko on a gentle plain of fields and small woods, cut across by the embankment
// of the Kłobuck-Częstochowa railway. The layout is a compact, fictionalised version of the ground (not a
// survey). X = east, Z = south: the Germans (4th Panzer Division) come from the north (negative z),
// across the brook and through Mokra III, to the embankment and Mokra II with its church.
// =============================================================================================
export const MOKRA = {
  germanBase: { x: -130, z: -640 },
  /** Brigade reserve at the edge of the wood south of Mokra II. */
  polishBase: { x: 80, z: 600 },
  /** Mokra III: farms strung along the road north of the railway. */
  mokra3: { x: -18, z: -250 },
  /** Mokra II: the village south of the railway, its church on a low rise east of the street. */
  mokra2: { x: 40, z: 290 },
  church: { x: 128, z: 300 },
  /** Wilkowiecko: a hamlet west of Mokra II, on the lane along the embankment. */
  wilkowiecko: { x: -300, z: 190 },
  /** Centre line of the railway embankment (z at x). */
  railZ: (x: number): number => 30 + 0.12 * x,
  /** The brook between the German assembly area and Mokra III. */
  streamZ: (x: number): number => -440 + 22 * Math.sin(x / 140) + 8 * Math.sin(x / 47),
  embankmentH: 3.6,
  roads: [] as Vec2[][],
};

const MK_ROADS: Road[] = [
  // the village road: from the German side over the ford, through Mokra III, over the level crossing,
  // down the street of Mokra II and on to the wood
  { kind: 'dirt', width: 4.5, points: pl([-170, -1300], [-130, -640], [-62, -440], [-20, -300], [0, -170], [10, 31], [24, 150], [40, 300], [56, 450], [80, 600], [110, 1300]) },
  { kind: 'cobble', width: 4.5, points: pl([39, 292], [128, 300]) }, // church lane
  { kind: 'dirt', width: 3.5, points: pl([22, 140], [-120, 150], [-300, 190], [-520, 240]) }, // lane to Wilkowiecko
  { kind: 'dirt', width: 3.5, points: pl([12, 48], [90, 58]) }, // track to the halt
];
MOKRA.roads = MK_ROADS.map((r) => r.points);

/** x of the Mokra village road at z. */
export function mokraRoadX(z: number): number {
  const pts = MK_ROADS[0].points;
  if (z <= pts[0].z) return pts[0].x;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    if (z >= a.z && z <= c.z) return a.x + ((c.x - a.x) * (z - a.z)) / (c.z - a.z);
  }
  return pts[pts.length - 1].x;
}

function mokraBase(x: number, z: number): number {
  return 22 + 9 * fbm(x / 600, z / 600, 171, 4) + 2.5 * fbm(x / 140, z / 140, 173, 3);
}

export const mokraTerrain: TerrainDef = {
  id: 'mokra',
  name: 'Plain north of Kłobuck',
  minX: -800, maxX: 800, minZ: -800, maxZ: 800,
  cell: 8,
  waterLevel: 0,
  margin: 2400,
  horizon: 12000,
  sandyShore: false,
  height(x, z) {
    const M = MOKRA;
    let h = mokraBase(x, z);
    // the church on its low rise; the villages on level ground
    h += 4.5 * (1 - smoothstep(25, 120, Math.hypot(x - M.church.x, z - M.church.z)));
    for (const v of [M.mokra2, M.mokra3]) {
      const vd = Math.hypot((x - v.x) * 2, z - v.z);
      h = lerp(h * 0.5 + 11, h, smoothstep(140, 300, vd));
    }
    // the brook: a shallow meadow valley, a ford where the road crosses
    const sd = Math.abs(z - M.streamZ(x));
    h = lerp(2.2, h, smoothstep(25, 170, sd));
    if (sd < 8) h = lerp(-1.2, 2.2, smoothstep(3.5, 8, sd));
    if (Math.abs(x - mokraRoadX(z)) < 7 && sd < 25) h = Math.max(h, lerp(0.35, 2.2, smoothstep(4, 25, sd)));
    // the railway embankment, with ramps up to the level crossing along the road
    const rd = Math.abs(z - M.railZ(x));
    let lift = M.embankmentH * (1 - smoothstep(4, 12, rd));
    const along = Math.abs(x - mokraRoadX(z));
    if (along < 9) lift = Math.max(lift, M.embankmentH * (1 - smoothstep(5, 55, rd)) * (1 - smoothstep(5, 9, along)));
    return h + lift;
  },
  surface(x, z, h) {
    if (h < 0.9) return 'mud';
    if (roadEdgeDistance(MK_ROADS, x, z).d < 0) return 'road';
    if (Math.abs(z - MOKRA.railZ(x)) < 3) return 'dirt'; // ballast
    if (this.forest(x, z) > 0.35) return 'forest';
    return this.farmland(x, z) > 0.5 ? (fbm(x / 70, z / 70, 177, 2) > 0 ? 'fieldA' : 'fieldB') : 'grass';
  },
  forest(x, z) {
    const M = MOKRA;
    if (Math.abs(z - M.railZ(x)) < 30 || Math.abs(z - M.streamZ(x)) < 30) return 0;
    if (roadEdgeDistance(MK_ROADS, x, z).d < 6) return 0;
    for (const v of [M.mokra2, M.mokra3, M.wilkowiecko, M.church]) if (Math.hypot((x - v.x) * 2.2, z - v.z) < 240) return 0;
    const n = 0.85 + 0.15 * fbm(x / 200, z / 200, 181, 3);
    // the big wood south and south-east of Mokra II (the brigade's reserve), a wood west of the Germans,
    // and a copse by the embankment east of the halt
    const south = smoothstep(470, 540, z + 0.25 * (x - 80)) * smoothstep(-260, -180, x);
    const southWest = smoothstep(-380, -460, x) * smoothstep(380, 460, z);
    const west = smoothstep(-420, -500, x) * smoothstep(-460, -540, z) * 0.9;
    const copse = 1 - smoothstep(40, 75, Math.hypot((x - 330) * 0.6, z - 150));
    return clamp(Math.max(south, southWest, west, copse) * n, 0, 1);
  },
  farmland(x, z) {
    const M = MOKRA;
    if (Math.abs(z - M.streamZ(x)) < 60) return 0;
    if (Math.abs(z - M.railZ(x)) < 14) return 0;
    for (const v of [M.mokra2, M.mokra3]) if (Math.hypot((x - v.x) * 2.4, z - v.z) < 170) return 0;
    return 0.9 * (1 - this.forest(x, z));
  },
  urban(x, z) {
    const M = MOKRA;
    return 0.25 * Math.max(rectMask(x, z, mokraRoadX(z), M.mokra3.z, 14, 90, 16), rectMask(x, z, mokraRoadX(z), M.mokra2.z, 14, 120, 16));
  },
  roads: MOKRA.roads,
  typedRoads: MK_ROADS,
  rails: [pl([-900, MOKRA.railZ(-900)], [900, MOKRA.railZ(900)])],
  lakes: [],
};

// =============================================================================================
// WIZNA, 7-10 SEPTEMBER 1939 ("the Polish Thermopylae"). Capt. Raginis' ~720 men held a line of
// concrete bunkers on the low hills south of the Narew against Guderian's XIX Corps. The Narew winds
// east-west through the map; north of it lie broad wet meadows cut by drainage ditches, crossed by the
// raised road causeway to the (blown) Wizna bridge and the German pontoon beside it. South of the river
// the ground climbs to a ridge of low hills with Góra Strękowa (the command bunker) as the top. Wizna
// village sits on a low rise by the river to the west. A compact, fictionalised layout, not a survey.
// X = east, Z = south: the Germans come from the north (negative z).
// =============================================================================================
export const WIZNA = {
  germanBase: { x: 0, z: -650 },
  /** Battalion reserve in the pine wood behind the ridge. */
  polishBase: { x: 0, z: 620 },
  wiznaVillage: { x: -330, z: -60 },
  /** The blown road bridge (deck runs north-south). */
  bridge: { x: 0, z: -150 },
  /** The German pontoon bridge, usable. */
  pontoon: { x: 70, z: -150 },
  riverZ: (x: number): number => -150 + 18 * Math.sin(x / 160),
  riverHalfWidth: 28,
  /** Wet meadows north of the river (z range). */
  marshNorth: { fromZ: -420, toZ: -190 },
  ridgeTop: 18,
  /** The hill with Raginis' command bunker. */
  goraStrekowa: { x: 150, z: 220 },
  /** Gun bunkers facing north. */
  bunkers: [{ x: -200, z: 70 }, { x: -110, z: 95 }, { x: -20, z: 110 }, { x: 70, z: 150 }, { x: 150, z: 220 }, { x: 240, z: 160 }] as Vec2[],
  /** Drainage ditches across the meadows. */
  ditches: [
    pl([-820, -262], [-520, -255], [-260, -268], [-40, -258], [180, -270], [460, -262], [820, -275]),
    pl([-820, -352], [-480, -340], [-200, -356], [60, -347], [330, -360], [820, -350]),
    pl([-230, -420], [-236, -330], [-228, -215]),
    pl([150, -420], [158, -330], [146, -205]),
    pl([420, -415], [412, -300], [426, -200]),
  ] as Vec2[][],
  roads: [] as Vec2[][],
};

const WZ_ROADS: Road[] = [
  // the main road: from the German side over the causeway, across the bridge, through the bunker line
  // between the forward bunkers, over the ridge and south to the wood
  { kind: 'dirt', width: 5, points: pl([10, -1300], [0, -650], [-12, -500], [0, -330], [0, -190], [0, -110], [14, -40], [30, 60], [28, 135], [34, 250], [14, 420], [0, 620], [-20, 1300]) },
  // sappers' track from the causeway to the pontoon and up the south bank
  { kind: 'dirt', width: 3.5, points: pl([0, -300], [40, -250], [70, -195], [70, -110], [40, -60]) },
  // Wizna village street and the road west along the river
  { kind: 'cobble', width: 5, points: pl([14, -40], [-130, -45], [-260, -55], [-400, -66], [-820, -100]) },
  // track up Góra Strękowa
  { kind: 'dirt', width: 3.5, points: pl([33, 230], [100, 262], [150, 290]) },
  // lane behind the ridge linking the western bunkers
  { kind: 'dirt', width: 3.5, points: pl([30, 150], [-60, 170], [-190, 130], [-330, 150], [-820, 190]) },
  // farm lane east behind the ridge
  { kind: 'dirt', width: 3.5, points: pl([20, 380], [240, 360], [820, 400]) },
];
WIZNA.roads = WZ_ROADS.map((r) => r.points);

/** x of the Wizna main road at z. */
export function wiznaRoadX(z: number): number {
  const pts = WZ_ROADS[0].points;
  if (z <= pts[0].z) return pts[0].x;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    if (z >= a.z && z <= c.z) return a.x + ((c.x - a.x) * (z - a.z)) / (c.z - a.z);
  }
  return pts[pts.length - 1].x;
}

function lineDistance(lines: Vec2[][], x: number, z: number): number {
  let best = Infinity;
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1];
      const vx = b.x - a.x, vz = b.z - a.z;
      const t = clamp(((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz), 0, 1);
      best = Math.min(best, Math.hypot(a.x + vx * t - x, a.z + vz * t - z));
    }
  }
  return best;
}

/** Flat pads (spawns, zone centres): [x, z, flat radius]. */
const WZ_PADS: [number, number, number][] = [
  [0, -650, 26], [40, -60, 14], [-60, 40, 14], [0, 620, 26], [-60, 170, 14], [150, 290, 14], [-10, -50, 14],
  [30, -105, 12], [-90, 110, 12],
];

/**
 * The ground with each bunker's field of fire cleared: in a fan from the bunker toward the crossing the forward
 * slope is shaped into a concave glacis from the bunker down to the river bank, so the embrasures look down
 * over the bank, the bridgehead and the meadows (a rounded crest in front would hide all of it).
 */
function wiznaRaw(x: number, z: number): number {
  const nat = wiznaBase(x, z);
  const W = WIZNA;
  if (z < W.riverZ(x) + W.riverHalfWidth + 4) return nat;
  const tx = 35, tz = -150; // the crossing
  let h = Infinity;
  for (const b of W.bunkers) {
    const ax = tx - b.x, az = tz - b.z, L = Math.hypot(ax, az);
    const px = x - b.x, pz = z - b.z;
    const along = (px * ax + pz * az) / L;
    if (along < 3 || along > L - 30) continue;
    const across = Math.abs(px * az - pz * ax) / L;
    const fan = 14 + along * 0.42;
    if (across > fan + 22) continue;
    // a concave glacis from the bunker down to the bank: every point of it in sight of the embrasures
    const hb = wiznaBase(b.x, b.z), bank = 1.4, t = along / (L - 30);
    const cap = bank + (hb - 0.4 - bank) * Math.pow(1 - t, 1.5);
    const k = smoothstep(3, 10, along) * (1 - smoothstep(fan, fan + 22, across)) * (1 - smoothstep(0.85, 1, t));
    h = Math.min(h, lerp(nat, cap, k));
  }
  return h === Infinity ? nat : h;
}

function wiznaBase(x: number, z: number): number {
  const W = WIZNA;
  const rz = W.riverZ(x);
  const d = Math.abs(z - rz);
  let h: number;
  if (z < rz) {
    // north: wet meadows, rising gently to the dry sandy ground where the Germans assemble
    const n = 0.25 * fbm(x / 120, z / 120, 211, 3);
    h = 1.2 + n + 6 * smoothstep(-400, -640, z) * (0.8 + 0.4 * fbm(x / 400, z / 400, 213, 3));
    h += 1.5 * smoothstep(-460, -700, z) * fbm(x / 160, z / 160, 215, 2);
    // drainage ditches, only in the meadows
    const marsh = smoothstep(-470, -400, z);
    h -= 0.8 * marsh * (1 - smoothstep(2, 6, lineDistance(W.ditches, x, z)));
  } else {
    // south: the bank rises to a ridge of low hills (front edge wanders), then falls away to the wood
    const front = 50 + 30 * Math.sin(x / 210 + 0.6) + 12 * Math.sin(x / 70);
    let s = 2.2 + 13.5 * smoothstep(front - 180, front + 30, z);
    s -= 6.5 * smoothstep(340, 580, z);
    s += 2.2 * fbm(x / 260, z / 260, 221, 3) + 0.8 * fbm(x / 70, z / 70, 223, 2);
    // individual hills along the ridge, Góra Strękowa the highest
    s += 7.5 * (1 - smoothstep(25, 190, Math.hypot(x - W.goraStrekowa.x, (z - W.goraStrekowa.z) * 1.2)));
    s += 3 * (1 - smoothstep(30, 150, Math.hypot(x + 160, z - 150)));
    s += 2.5 * (1 - smoothstep(30, 140, Math.hypot(x - 330, z - 190)));
    h = lerp(1.4, s, smoothstep(30, 110, d));
    // Wizna on its low rise by the river
    const vd = Math.hypot(x - W.wiznaVillage.x, (z - W.wiznaVillage.z) * 1.6);
    h = lerp(Math.max(h, 4.2), h, smoothstep(80, 170, vd));
  }
  // banks and the deep channel of the Narew
  if (d < 40) h = Math.min(h, lerp(0.35, 1.4, smoothstep(W.riverHalfWidth, 40, d)));
  if (d < W.riverHalfWidth) h = lerp(-3.2, 0.35, smoothstep(14, W.riverHalfWidth, d));
  // the raised road causeway over the meadows, abutments on both banks (the deck is built by the map)
  if (d > W.riverHalfWidth + 1 && z > -470 && z < -60) {
    const along = Math.abs(x - wiznaRoadX(z));
    if (along < 11) {
      const lift = 2.6 * (1 - smoothstep(4, 11, along)) * (z < rz ? 1 : 1 - smoothstep(40, 90, d)) * smoothstep(-470, -430, z);
      h = Math.max(h, lift);
    }
  }
  return h;
}

export const wiznaTerrain: TerrainDef = {
  id: 'wizna',
  name: 'Narew at Wizna',
  minX: -800, maxX: 800, minZ: -800, maxZ: 800,
  cell: 8,
  waterLevel: 0,
  margin: 2400,
  horizon: 12000,
  sandyShore: false,
  height(x, z) {
    let h = wiznaRaw(x, z);
    for (const [px, pz, r] of WZ_PADS) {
      const pd = Math.hypot(x - px, z - pz);
      if (pd < r * 2) h = lerp(wiznaRaw(px, pz), h, smoothstep(r, r * 2, pd));
    }
    return h;
  },
  surface(x, z, h) {
    if (h < 0.9) return 'mud';
    if (roadEdgeDistance(WZ_ROADS, x, z).d < 0) return 'road';
    const W = WIZNA;
    if (z < W.riverZ(x) && z > -440) return fbm(x / 60, z / 60, 231, 2) > 0.12 ? 'mud' : 'grass'; // wet meadows
    if (this.forest(x, z) > 0.35) return 'forest';
    const f = this.farmland(x, z);
    if (f > 0.5) {
      const v = fbm(x / 80, z / 80, 233, 2);
      return v > 0.15 ? 'fieldA' : v > -0.15 ? 'fieldB' : 'fieldC';
    }
    return 'grass';
  },
  forest(x, z) {
    const W = WIZNA;
    if (Math.abs(z - W.riverZ(x)) < 45) return 0;
    if (roadEdgeDistance(WZ_ROADS, x, z).d < 6) return 0;
    if (z < W.riverZ(x) && z > -440) {
      // only a few alder clumps in the meadows
      return 0.8 * smoothstep(0.42, 0.55, fbm(x / 90, z / 90, 241, 2)) * (1 - smoothstep(-200, -100, -Math.abs(x)));
    }
    for (const b of W.bunkers) if (Math.hypot(x - b.x, z - b.z) < 70) return 0;
    for (const [px, pz, r] of WZ_PADS) if (Math.hypot(x - px, z - pz) < r + 40) return 0;
    if (Math.hypot(x - W.wiznaVillage.x, (z - W.wiznaVillage.z) * 1.6) < 200) return 0;
    if (Math.hypot(x - W.goraStrekowa.x, z - W.goraStrekowa.z) < 110) return 0;
    const n = 0.85 + 0.15 * fbm(x / 200, z / 200, 243, 3);
    // the pine wood around the Polish reserve (open clearing at its centre)
    const pd = Math.hypot(x - W.polishBase.x, (z - W.polishBase.z) * 1.3);
    const pine = smoothstep(55, 90, pd) * (1 - smoothstep(330, 420, pd + 60 * fbm(x / 150, z / 150, 245, 2)));
    const behind = smoothstep(560, 640, z);
    // copses on the ridge and behind it, and woods flanking the German assembly area
    const copse = z > 120 ? smoothstep(0.3, 0.48, fbm(x / 170, z / 170, 247, 3)) : 0;
    const north = z < -480 ? smoothstep(140, 260, Math.abs(x)) * smoothstep(-480, -540, z) : 0;
    return clamp(Math.max(pine, behind, copse * 0.85, north) * n, 0, 1);
  },
  farmland(x, z) {
    const W = WIZNA;
    if (z < W.riverZ(x)) return z < -470 ? 0.85 * (1 - this.forest(x, z)) : 0;
    if (Math.abs(z - W.riverZ(x)) < 70) return 0;
    if (Math.hypot(x - W.wiznaVillage.x, (z - W.wiznaVillage.z) * 1.6) < 120) return 0;
    for (const b of W.bunkers) if (Math.hypot(x - b.x, z - b.z) < 45) return 0;
    return 0.9 * (1 - this.forest(x, z));
  },
  urban(x, z) {
    const W = WIZNA;
    return 0.3 * rectMask(x, z, W.wiznaVillage.x, W.wiznaVillage.z, 110, 22, 16, 0.08);
  },
  roads: WIZNA.roads,
  typedRoads: WZ_ROADS,
  rails: [],
  lakes: [],
};

export const TERRAINS: Record<string, TerrainDef> = {
  warsaw: warsawTerrain,
  westerplatte: westerplatteTerrain,
  bzura: bzuraTerrain,
  countryside: countrysideTerrain,
  kock: kockTerrain,
  mokra: mokraTerrain,
  wizna: wiznaTerrain,
  // the maps in ./terrains import helpers from this file: getters, so whichever module loads first, no
  // terrain is read before both modules have finished evaluating
  get jordanow() { return jordanowTerrain; },
  get mlawa() { return mlawaTerrain; },
  get tomaszow() { return tomaszowTerrain; },
  get omaha() { return omahaTerrain; },
  get stalingrad() { return stalingradTerrain; },
  get tarawa() { return tarawaTerrain; },
  get alamein() { return alameinTerrain; },
};
