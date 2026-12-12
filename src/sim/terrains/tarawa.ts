// =============================================================================================
// TARAWA (BETIO), 20-23 NOVEMBER 1943. The 2nd Marine Division assaulted Betio, the largest islet of Tarawa
// Atoll in the Gilberts, held by some 4,800 men under Rear Admiral Keiji Shibasaki: the 3rd Special Base
// Force, the Sasebo 7th Special Naval Landing Force (Rikusentai), pioneers and labourers. Betio is a flat
// coral island about 3.5 km long and at most 800 m wide, nowhere more than 3 m above the sea, shaped like a
// bird lying on its back with its beak to the north-west. The Marines landed on the lagoon (north) shore:
// Red Beach 1 in the cove inside the beak, Red Beach 2 west of the long Central Pier, Red Beach 3 east of it to
// the Burns-Philp wharf. A fringing coral reef runs 500-700 m out from the shore. On D-Day a low neap tide left
// barely a metre of water on it: the LVT amtracs of the first waves crawled over it, the LCVPs behind them
// grounded on its edge and the Marines waded in through the machine-gun fire. Ashore: a sea wall of coconut logs a
// metre or so high, pillboxes of logs and sand, concrete blockhouses, sand-covered bombproof shelters, the
// airstrip down the middle of the island and Shibasaki's two-storey concrete command bunker behind Red Beach 3.
//
// A compact version of the ground (not a survey): the beaches are shortened to about 60 % and the reef flat to
// about 300 m, the airstrip runs straight along the island's axis.
// X = east, Z = south: the lagoon is to the north (negative z), the Marines come from it.
// =============================================================================================
import { clamp, fbm, lerp, smoothstep } from '../../core/math';
import type { TerrainDef, Vec2 } from '../terrain';

/** The Central Pier (the "long pier"): x of its centre line. */
const PIER_X = 20;
/** Water edge in front of the sea wall (m seaward of it) at the D-Day tide. */
export const BEACH_W = 12;

/** The coconut-log sea wall along the lagoon shore (z at x): the cove of Red Beach 1, the beak to the north-west. */
export const seawallZ = (x: number): number => {
  const base = 6 * Math.sin(x / 170) + 3 * Math.sin(x / 57 + 1);
  // the cove of Red Beach 1 inside the beak
  const cove = 44 * smoothstep(-660, -560, x) * (1 - smoothstep(-410, -320, x));
  // the beak: the north-west point juts out into the lagoon
  const beak = -70 * smoothstep(-640, -760, x);
  // east of the Burns-Philp wharf the shore bends a little south (the island narrows toward its tail)
  const tail = 30 * smoothstep(450, 900, x);
  return base + cove + beak + tail;
};

/** The edge of the fringing reef on the lagoon side (z at x): about 300 m out, the cove left inside it. */
export const reefZ = (x: number): number => {
  const base = 6 * Math.sin(x / 170) - 70 * smoothstep(-640, -760, x) + 30 * smoothstep(450, 900, x);
  return base - BEACH_W - 300 - 22 * Math.sin(x / 230 + 0.7) - 9 * Math.sin(x / 71);
};

/** The ocean (south) shore of the island, narrowing to the east. */
export const southShoreZ = (x: number): number => 455 + 14 * Math.sin(x / 210 + 2) - 150 * smoothstep(150, 950, x) - 40 * smoothstep(-600, -820, x);
/** The west shore (Green Beach) at z. */
export const westShoreX = (z: number): number => -830 + 25 * Math.sin(z / 120) + 40 * smoothstep(0, -80, z);
/** The east end of the island (Takarongo Point), off the map. */
const EAST_X = 1250;

/** The airstrip: centre line z, west and east ends, half width. Crushed coral, down the middle of the island. */
export const RUNWAY = { z: 238, x0: -690, x1: 560, half: 24 };
/** The taxiway loop north of the runway ("the triangle" behind Red Beaches 1 and 2), as a polyline. */
export const TAXIWAY: Vec2[] = [
  { x: -560, z: 214 }, { x: -470, z: 150 }, { x: -330, z: 104 }, { x: -170, z: 98 }, { x: -20, z: 110 }, { x: 110, z: 170 }, { x: 160, z: 214 },
];

/**
 * Sand-covered shelters: a concrete or log core under a mound of coral sand (the bombproofs). Each mound is part of
 * the ground, so men climb onto it as the Marines did; the map adds the entrances and the vents.
 * hx/hz: half extents of the flat top, r: the slope's run, h: height above the ground.
 */
export const MOUNDS: { id: string; x: number; z: number; hx: number; hz: number; r: number; h: number; yaw: number }[] = [
  // the great bombproof near the Burns-Philp wharf (1st Lt. Bonnyman's assault on D+2)
  { id: 'bombproof', x: 392, z: 98, hx: 13, hz: 6, r: 10, h: 6.2, yaw: 0.12 },
  { id: 'shelter_w', x: -232, z: 150, hx: 7, hz: 4, r: 7, h: 3.8, yaw: -0.2 },
  { id: 'shelter_rw', x: -455, z: 298, hx: 8, hz: 4, r: 7, h: 3.6, yaw: 0.35 },
  { id: 'shelter_s', x: 58, z: 336, hx: 10, hz: 5, r: 8, h: 4.4, yaw: 0.05 },
  { id: 'shelter_e', x: 540, z: 214, hx: 6, hz: 4, r: 7, h: 3.4, yaw: -0.4 },
  { id: 'shelter_c', x: -40, z: 176, hx: 6, hz: 3.5, r: 6, h: 3.2, yaw: 0.15 },
];

export const TARAWA = {
  pierX: PIER_X,
  /** Ground behind the sea wall and inland (m above the sea). */
  land: 2.3,
  /** Shibasaki's command bunker: two storeys of reinforced concrete behind Red Beach 3. */
  command: { x: 206, z: 132, yaw: 0.08 },
  /** The 8-inch "Singapore" guns (British Vickers guns bought by Japan) at the south-west point. */
  gun8: [{ x: -716, z: 392, aim: 3.6 }, { x: -770, z: 318, aim: 4.2 }],
  /** The Burns-Philp wharf at the east end of Red Beach 3. */
  wharfX: 404,
  /** The hulk of a sunk freighter on the reef off Red Beach 2 (Japanese snipers swam out to it). */
  hulk: { x: -270, z: reefZ(-270) + 70, yaw: 0.5 },
  /** Japanese assembly area: the barracks by the ocean shore south of the airstrip. */
  japanBase: { x: 96, z: 398 },
  /** Where the US waves start (the edge of the reef, where the LCVPs grounded): Red 1, Red 2, Red 3. */
  usRed1: { x: -470, z: reefZ(-470) + 9 },
  usRed2: { x: -170, z: reefZ(-170) + 9 },
  usRed3: { x: 170, z: reefZ(170) + 9 },
  spawns: {
    us_seawall: { x: -112, z: seawallZ(-112) - 5 },
    us_airfield: { x: -170, z: RUNWAY.z - 52 },
    // inland of the sea-wall zone (38 m round its centre) by more than the 6 m men scatter round a spawn
    jp_seawall: { x: -36, z: seawallZ(-36) + 64 },
    jp_pocket: { x: -330, z: seawallZ(-330) + 40 },
    jp_airfield: { x: -120, z: RUNWAY.z + 52 },
    jp_bunker: { x: 270, z: 176 },
    jp_east: { x: 470, z: 150 },
  },
  zones: {
    seawall: { x: -60, z: seawallZ(-60) + 17 },
    airfield: { x: -140, z: RUNWAY.z },
    bunker: { x: 206, z: 98 },
  },
};

const T = TARAWA;

/** Coral roads (painted, not built): the perimeter road behind the sea wall, the cross roads, the south road. */
export const CORAL_ROADS: Vec2[][] = (() => {
  const north: Vec2[] = [];
  for (let x = -640; x <= 880; x += 40) north.push({ x, z: seawallZ(x) + 26 });
  const south: Vec2[] = [];
  for (let x = -700; x <= 880; x += 40) south.push({ x, z: southShoreZ(x) - 34 });
  return [
    north, south,
    [{ x: PIER_X, z: seawallZ(PIER_X) + 2 }, { x: PIER_X + 6, z: 120 }, { x: 40, z: RUNWAY.z - RUNWAY.half }],
    [{ x: 330, z: seawallZ(330) + 26 }, { x: 300, z: 180 }, { x: 290, z: RUNWAY.z - RUNWAY.half }],
    [{ x: -400, z: RUNWAY.z + RUNWAY.half }, { x: -380, z: southShoreZ(-380) - 34 }],
    [{ x: 200, z: RUNWAY.z + RUNWAY.half }, { x: 230, z: southShoreZ(230) - 34 }],
  ];
})();

function segDist(pts: Vec2[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    const vx = c.x - a.x, vz = c.z - a.z;
    const t = clamp(((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz), 0, 1);
    best = Math.min(best, Math.hypot(a.x + vx * t - x, a.z + vz * t - z));
  }
  return best;
}

/** Distance to the nearest coral road centre line. */
export const coralRoadDist = (x: number, z: number): number => Math.min(...CORAL_ROADS.map((r) => segDist(r, x, z)));

/** On the airstrip or the taxiway (paved with rolled crushed coral). */
export function onAirfield(x: number, z: number, margin = 0): boolean {
  if (x > RUNWAY.x0 - margin && x < RUNWAY.x1 + margin && Math.abs(z - RUNWAY.z) < RUNWAY.half + margin) return true;
  return segDist(TAXIWAY, x, z) < 10 + margin;
}

/**
 * The lagoon shore in profile, by the distance d from the sea wall (positive inland): the ground behind the wall,
 * the sand banked against its face, the narrow beach, the reef flat with barely a metre of water on it (deepest in
 * a moat just inside its edge), the edge of the reef where the boats grounded, the lagoon beyond. `w` is the reef's
 * width there.
 */
function lagoonProfile(d: number, w: number, x: number, z: number): number {
  if (d >= 1.5) return T.land;
  if (d >= -2.5) return lerp(1.0, T.land, smoothstep(-2.5, 1.5, d)); // the sand drifted against the wall
  const u = -d - 2.5; // seaward of the drift
  if (u < BEACH_W - 2.5) return lerp(1.0, 0, u / (BEACH_W - 2.5)); // the beach
  const r = u - (BEACH_W - 2.5); // out on the reef
  const coral = 0.12 * fbm(x / 7, z / 7, 911, 2) + 0.1 * smoothstep(0.2, 0.4, fbm(x / 23, z / 23, 913, 3));
  if (r < w) {
    const inner = lerp(0, -0.72, smoothstep(0, 40, r));
    const moat = -0.12 * Math.exp(-(((r - (w - 70)) / 30) ** 2));
    // the reef crest: the last 30 m come up to a hand's breadth under the LCVPs' bows
    const crest = lerp(0, 0.42, smoothstep(w - 34, w - 6, r));
    return inner + moat + crest + coral;
  }
  const o = r - w;
  if (o < 14) return lerp(-0.3, -3, smoothstep(0, 14, o));
  return Math.max(-14, -3 - (o - 14) * 0.08);
}

/** An ocean or west shore in profile (no wall): a coral beach and a narrow reef flat, then deep water. */
function oceanProfile(d: number, x: number, z: number): number {
  if (d >= 0) return Math.min(T.land, 0.4 + d * 0.16);
  const r = -d;
  if (r < 120) return lerp(0.4, -0.6, smoothstep(0, 30, r)) + 0.1 * fbm(x / 9, z / 9, 917, 2) + lerp(0, 0.25, smoothstep(90, 115, r));
  return Math.max(-16, -0.4 - (r - 120) * 0.1);
}

function mound(m: (typeof MOUNDS)[number], x: number, z: number): number {
  const c = Math.cos(m.yaw), s = Math.sin(m.yaw);
  const dx = x - m.x, dz = z - m.z;
  const lx = Math.abs(dx * c - dz * s) - m.hx, lz = Math.abs(dx * s + dz * c) - m.hz;
  const out = Math.hypot(Math.max(0, lx), Math.max(0, lz));
  if (out >= m.r) return -Infinity;
  const k = 1 - smoothstep(0, m.r, out);
  return T.land + m.h * k + 0.25 * fbm(x / 5, z / 5, 919, 2) * k;
}

/** Ground height before the mounds. */
function betio(x: number, z: number): number {
  const dn = z - seawallZ(x);
  const w = seawallZ(x) - reefZ(x) - BEACH_W;
  const north = lagoonProfile(dn, w, x, z);
  const south = oceanProfile(southShoreZ(x) - z, x, z);
  const west = oceanProfile(x - westShoreX(z), x, z);
  const east = oceanProfile(EAST_X - x, x, z);
  let h = Math.min(north, south, west, east);
  if (h >= T.land - 0.01) {
    // the island itself: low swells of coral sand, the airstrip rolled flat
    const swell = 0.5 * fbm(x / 90, z / 90, 921, 3) + 0.15 * fbm(x / 18, z / 18, 923, 2);
    const flat = onAirfield(x, z, 6) ? 0.15 : 1;
    h = T.land + swell * flat;
  }
  return h;
}

export const tarawaTerrain: TerrainDef = {
  id: 'tarawa',
  name: 'Betio, Tarawa Atoll',
  minX: -900, maxX: 900, minZ: -820, maxZ: 640,
  cell: 4,
  waterLevel: 0,
  margin: 2400,
  horizon: 12000,
  sandyShore: true,
  // the reef flat: knee to chest deep (the AI wades it; spawns may stand on it)
  wadeDepth: 1.05,
  waterColor: 0x1d5468,
  shallowColor: 0x3c9c97,
  // warm cream coral sand: the greyer first palette read as snow under the bright tropical sky
  palette: { sand: [0.72, 0.64, 0.48], sandDark: [0.60, 0.52, 0.38], urban: [0.58, 0.55, 0.48] },
  height(x, z) {
    let h = betio(x, z);
    for (const m of MOUNDS) h = Math.max(h, mound(m, x, z));
    return h;
  },
  openBeach(x, z) {
    // the reef, the beach and the foot of the sea wall
    return z < seawallZ(x) - 0.5;
  },
  footing(x, z, h) {
    if (h < 0) return 1 - 0.5 * smoothstep(0, 1, -h); // wading on the reef
    if (z < seawallZ(x) && h < 1.2) return 0.85; // loose coral sand
    return 1;
  },
  paint(x, z, h) {
    if (h < 0.6) return []; // the beach and the reef: the shore's sand
    if (onAirfield(x, z)) return [[6, 0.9]];
    if (coralRoadDist(x, z) < 3.5) return [[6, 0.75]];
    // the island: bare coral sand churned by the shelling, scorched where it burnt, sparse scrub and grass
    const scorch = smoothstep(0.12, 0.32, fbm(x / 40, z / 40, 931, 3));
    const scrub = smoothstep(-0.05, 0.2, fbm(x / 60, z / 60, 933, 3)) * (1 - smoothstep(seawallZ(x) + 20, seawallZ(x) + 60, z) * 0.4);
    // the dark litter and humus under the groves, and pale rubble-strewn sand churned up round the shell holes
    // (the weights are taken in order out of a budget of 1: the patches first, the sand takes what is left)
    const litter = smoothstep(0.02, 0.3, fbm(x / 26, z / 26, 937, 3));
    const churn = smoothstep(0.15, 0.45, fbm(x / 8, z / 8, 939, 2));
    return [[7, scorch * 0.7], [5, litter * 0.45], [4, churn * 0.5 + 0.2 * Math.max(0, fbm(x / 14, z / 14, 935, 2))], [0, scrub * 0.55], [3, 1]];
  },
  surface(x, z, h) {
    if (h < 0.05) return 'sand';
    if (onAirfield(x, z)) return 'road';
    return 'sand';
  },
  tankGoing(x, z, h) {
    // loose sand on the beach and up the drift against the wall; the reef flat is hard coral
    if (h > 0 && h < 1.6 && z < seawallZ(x) + 2) return 0.55;
    return 1;
  },
  forest() {
    // the coconut palms are placed by the map
    return 0;
  },
  farmland() {
    return 0;
  },
  urban(x, z) {
    return onAirfield(x, z) ? 0.6 : 0;
  },
  roads: [],
  typedRoads: [],
  rails: [],
  lakes: [],
};
