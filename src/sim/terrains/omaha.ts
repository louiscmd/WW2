// =============================================================================================
// OMAHA BEACH, 6 JUNE 1944: DOG GREEN AND THE VIERVILLE DRAW. The 116th Infantry Regiment (29th Division),
// with C Company of the 2nd Ranger Battalion on its right at Charlie, landed at H-Hour (06:30) on a rising
// tide, a little after low water. In front of them: some 300 m of wet tidal flat with three belts of
// obstacles (Element C "Belgian gates" furthest out, log ramps and stakes with Teller mines, Czech hedgehogs
// nearer the shore), then a bank of round shingle, the sea wall with the beach road (the promenade) and its
// villas behind it, and the grassy bluffs, 30-50 m high, cut by the draws. The D-1 draw at Vierville carried
// the only paved road off this end of the beach, and the Germans had shut it with a concrete anti-tank wall.
// Widerstandsnester (WN) 70-73 of the 352nd and 716th Infantry Divisions covered the beach: WN 72 at the
// mouth of the draw (an 88 mm casemate on the west side firing east along the beach, a 50 mm casemate on the
// east side), WN 71 and WN 70 on the bluff tops to the east, WN 73 on the heights to the west, with Tobruk
// pits, trenches, mortar pits, wire and minefields. Vierville-sur-Mer and its church stand on the plateau at
// the head of the draw, the hedgerow country (bocage) behind.
//
// A compact version of the ground (not a survey): the sector from the cliffs toward Pointe de la Percée
// (west) to the Les Moulins draw (D-3, east) is shortened to 1.6 km, so the D-3 draw stands about 850 m east
// of D-1 instead of 2 km. A minor gully between them stands for the paths the 116th and the Rangers climbed
// between the strongpoints.
// X = east, Z = south: the sea is to the north (negative z), the Americans come from it.
// =============================================================================================
import { clamp, fbm, lerp, smoothstep } from '../../core/math';
import { pl, rectMask, roadEdgeDistance } from '../terrain';
import type { Road, TerrainDef, Vec2 } from '../terrain';

/** The low-water line at H-Hour (z): the boats grounded on the sandbars here and the men waded in. */
const LOW = -470;
/** The sea wall and the promenade run from here to here (the Vierville and Hamel-au-Prêtre stretch). */
const WALL_FROM = -545;
const WALL_TO = 150;

/** Crest of the shingle bank (z at x). */
export const shingleZ = (x: number): number => -178 + 8 * Math.sin(x / 260 + 0.5) + 3 * Math.sin(x / 83);
/** The seaward face of the sea wall (z at x), where there is one. */
export const seaWallZ = (x: number): number => shingleZ(x) + 9;
/** Centre line of the promenade (the beach road behind the wall). */
export const promenadeZ = (x: number): number => seaWallZ(x) + 5;
/** 1 where the sea wall stands, 0 where the shingle backs onto the marsh. */
const wallMask = (x: number): number => smoothstep(WALL_FROM - 10, WALL_FROM + 10, x) * (1 - smoothstep(WALL_TO - 10, WALL_TO + 10, x));
/** The foot of the bluffs (z at x): close under the cliffs in the west, the villas between at Vierville, the marsh in the east. */
export const bluffFootZ = (x: number): number =>
  shingleZ(x) + lerp(lerp(22, 50, smoothstep(-700, -560, x)), 120, smoothstep(140, 330, x)) + 8 * fbm(x / 120, 3.3, 611, 2);
/** Horizontal run of the bluff face (m): steeper toward the cliffs in the west. */
const rise = (x: number): number => lerp(70, 100, smoothstep(-700, -500, x));
/** The crest of the bluffs (z at x). */
export const bluffTopZ = (x: number): number => bluffFootZ(x) + rise(x);

/** The plateau above the bluffs: open fields rising gently inland, higher toward Pointe de la Percée. */
function plateau(x: number, z: number): number {
  return 40 + 3 * fbm(x / 420, z / 420, 601, 3) + 1.0 * fbm(x / 130, z / 130, 603, 2) + 5 * smoothstep(150, 800, z) + 7 * smoothstep(-450, -800, x);
}

/** A draw: a valley through the bluffs from the beach to the plateau (axis runs south, z increasing). */
interface Draw { pts: Vec2[]; half: number; side: number }

export const D1_AXIS: Vec2[] = pl([-300, -150], [-302, -80], [-312, 0], [-322, 90], [-328, 170], [-326, 236]);
const GULLY_AXIS: Vec2[] = pl([48, -110], [52, -40], [60, 30], [66, 100]);
export const D3_AXIS: Vec2[] = pl([565, -70], [572, -20], [590, 60], [602, 170], [612, 300]);
const DRAWS: Draw[] = [
  { pts: D1_AXIS, half: 13, side: 42 },
  { pts: GULLY_AXIS, half: 4, side: 24 },
  { pts: D3_AXIS, half: 15, side: 48 },
];

/** Distance from a point to a polyline and the z of the nearest point on it. */
function axisDist(pts: Vec2[], x: number, z: number): { d: number; az: number } {
  let best = Infinity, az = z;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    const vx = c.x - a.x, vz = c.z - a.z;
    const t = clamp(((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz), 0, 1);
    const px = a.x + vx * t, pz = a.z + vz * t;
    const d = Math.hypot(px - x, pz - z);
    if (d < best) {
      best = d;
      az = pz;
    }
  }
  return { d: best, az };
}

/** Deterministic hash in [0, 1). */
export function hash01(i: number, j: number, seed: number): number {
  let h = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ------------------------------------------------------------------------------------------- the bocage

const FX = 125, FZ = 95;
/** Field centre of the bocage cell (i, j): a jittered grid, the fields are its Voronoi cells. */
function fieldCentre(i: number, j: number): Vec2 {
  return { x: (i + 0.5) * FX + (hash01(i, j, 71) - 0.5) * 0.85 * FX, z: (j + 0.5) * FZ + (hash01(i, j, 73) - 0.5) * 0.85 * FZ };
}

/**
 * The bocage at a point: the nearest and second-nearest field centres. A hedgerow runs where the two are
 * equally far (|d1 - d2| small); each field is cultivated or pasture by its own hash.
 */
export function bocageAt(x: number, z: number): { d1: number; d2: number; a: Vec2; b: Vec2; ia: number; ja: number; ib: number; jb: number } {
  const ci = Math.floor(x / FX), cj = Math.floor(z / FZ);
  let d1 = Infinity, d2 = Infinity;
  let a = { x: 0, z: 0 }, b = { x: 0, z: 0 }, ia = 0, ja = 0, ib = 0, jb = 0;
  for (let j = cj - 1; j <= cj + 1; j++) {
    for (let i = ci - 1; i <= ci + 1; i++) {
      const c = fieldCentre(i, j);
      const d = Math.hypot(c.x - x, c.z - z);
      if (d < d1) {
        d2 = d1; b = a; ib = ia; jb = ja;
        d1 = d; a = c; ia = i; ja = j;
      } else if (d < d2) {
        d2 = d; b = c; ib = i; jb = j;
      }
    }
  }
  return { d1, d2, a, b, ia, ja, ib, jb };
}

export const OMAHA = {
  lowWaterZ: LOW,
  wallFrom: WALL_FROM,
  wallTo: WALL_TO,
  /** Obstacle belts (z offsets from the low-water line): Element C, log ramps and stakes, hedgehogs. */
  belts: { elementC: LOW + 85, ramps: LOW + 150, hedgehogs: LOW + 205 },
  /** German assembly area in the bocage south of Vierville (the reserve of the 352nd Division). */
  germanBase: { x: -170, z: 650 },
  /** Where the boats put the men down at H-Hour: the main wave at Dog Green, the Rangers at Charlie, Dog White. */
  usBeach: { x: -170, z: LOW + 6 },
  usBeachWest: { x: -470, z: LOW + 6 },
  usBeachEast: { x: 60, z: LOW + 6 },
  /** Vierville-sur-Mer: the church at the crossroads at the head of the draw. */
  church: { x: -300, z: 262 },
  vierville: { x: -360, z: 236 },
  /** The Hôtel du Casino on the bluff above the draw (a German headquarters). */
  casino: { x: -238, z: bluffTopZ(-238) + 22 },
  /** WN 72 at the mouth of the D-1 draw: the 88 mm casemate (west side, firing east), the 50 mm (east side). */
  casemate88: { x: -342, z: seaWallZ(-342) + 3 },
  casemate50: { x: -262, z: seaWallZ(-262) + 12 },
  /** The concrete anti-tank wall across the D-1 draw (z of its centre line). */
  antiTankWallZ: seaWallZ(-300) + 75,
  /** Strongpoints on the bluff tops. */
  wn73: { x: -470, z: bluffTopZ(-470) + 4 },
  wn71: { x: -215, z: bluffTopZ(-215) + 2 },
  wn70: { x: -90, z: bluffTopZ(-90) + 4 },
  wn68: { x: 640, z: bluffTopZ(640) + 2 },
  /** Spawn points and zone centres (src/game/battles/omaha.ts): kept clear by the map. */
  spawns: {
    us_seawall: { x: -120, z: shingleZ(-120) - 8 },
    us_draw: { x: -185, z: bluffFootZ(-185) - 4 },
    de_villas: { x: -40, z: promenadeZ(-40) + 26 },
    de_wn72: { x: -306, z: seaWallZ(-306) + 100 },
    de_wn70: { x: -70, z: bluffTopZ(-70) + 75 },
    de_vierville: { x: -240, z: 320 },
  },
  zones: {
    // on the promenade behind the wall: the Germans hold it from the villas, not from the open shingle
    seawall: { x: -170, z: promenadeZ(-170) + 3 },
    draw: { x: -298, z: promenadeZ(-298) + 8 },
    bluff: { x: -95, z: bluffTopZ(-95) + 14 },
  },
  roads: [] as Vec2[][],
};

const O = OMAHA;

/** Flat pads (spawns, zone centres): [x, z, flat radius]. The beach spawns are flat already. */
const OM_PADS: [number, number, number][] = [
  [O.germanBase.x, O.germanBase.z, 26],
  ...Object.values(O.spawns).map((p): [number, number, number] => [p.x, p.z, 10]),
  [O.zones.bluff.x, O.zones.bluff.z, 12],
  [O.church.x, O.church.z, 16],
];

const promLine = (): [number, number][] => {
  const out: [number, number][] = [];
  for (let x = -330; x <= WALL_TO; x += 35) out.push([x, promenadeZ(x)]);
  return out;
};

const OM_ROADS: Road[] = [
  // the beach road behind the sea wall (the promenade), on as a sand track behind the shingle to Les Moulins
  { kind: 'asphalt', width: 6, points: pl(...promLine(), [WALL_TO + 10, promenadeZ(WALL_TO + 10)]) },
  { kind: 'dirt', width: 4, points: pl([WALL_TO + 10, promenadeZ(WALL_TO + 10)], [240, shingleZ(240) + 22], [340, shingleZ(340) + 26], [460, shingleZ(460) + 28], [565, -70]) },
  // west of the draw a lane behind the 88 mm casemate to the villas toward the cliffs
  { kind: 'dirt', width: 3.5, points: pl([WALL_FROM, promenadeZ(WALL_FROM) + 3], [-440, promenadeZ(-440) + 5], [-372, promenadeZ(-372) + 9], [-330, promenadeZ(-330)]) },
  // the D-1 draw road from the promenade up to Vierville (shut by the anti-tank wall)
  { kind: 'asphalt', width: 5.5, points: pl([-300, promenadeZ(-300)], [-300, -150], ...D1_AXIS.slice(1).map((p): [number, number] => [p.x, p.z])) },
  // the coast road through Vierville toward Saint-Laurent
  { kind: 'asphalt', width: 6, points: pl([-800, 214], [-620, 220], [-470, 228], [-326, 238], [-200, 248], [-40, 262], [150, 276], [330, 282], [470, 288], [612, 302], [800, 318]) },
  // the D-3 road up the Les Moulins draw
  { kind: 'asphalt', width: 5, points: pl(...D3_AXIS.map((p): [number, number] => [p.x, p.z])) },
  // the lane south from Vierville through the bocage to the German assembly area
  { kind: 'dirt', width: 4, points: pl([-326, 238], [-300, 330], [-250, 450], [-195, 560], [-170, 650], [-160, 800]) },
  // farm tracks out to the strongpoints on the bluff tops
  { kind: 'dirt', width: 3.5, points: pl([-60, 262], [-68, 160], [-80, bluffTopZ(-80) + 40]) },
  { kind: 'dirt', width: 3.5, points: pl([-470, 228], [-462, 120], [-455, bluffTopZ(-455) + 30]) },
];
O.roads = OM_ROADS.map((r) => r.points);
export const OMAHA_ROADS = OM_ROADS;

/** The minefields on the bluff faces between the strongpoints (x range; z from the foot up the slope). */
export const OMAHA_MINEFIELDS: { x0: number; x1: number; up0: number; up1: number }[] = [
  { x0: -255, x1: -175, up0: 14, up1: 60 },
  { x0: -60, x1: 20, up0: 12, up1: 55 },
  { x0: -530, x1: -430, up0: 8, up1: 40 },
  { x0: 90, x1: 170, up0: 14, up1: 58 },
];

/** Behind the beach: the promenade and villas (wall stretch) or the marsh (east). */
function backHeight(x: number, z: number, sz: number): number {
  const wz = sz + 9;
  const wallH = z < wz ? 3.55 : lerp(4.3, 5.6, smoothstep(wz + 12, bluffFootZ(x), z));
  const marsh = lerp(3.7, 2.7 + 0.25 * fbm(x / 60, z / 60, 613, 2), smoothstep(sz, sz + 12, z));
  return lerp(marsh, wallH, wallMask(x));
}

/** Natural ground plus the draws (before the pads). */
function omahaRaw(x: number, z: number): number {
  const sz = shingleZ(x);
  let h: number;
  if (z < LOW) {
    h = Math.max(-7, -0.45 - (LOW - z) * 0.014);
  } else if (z < sz - 14) {
    // the tidal flat: wet sand rising gently, a runnel (a trough the tide fills first) behind the outer sandbar
    const t = (z - LOW) / (sz - 14 - LOW);
    h = -0.45 + 2.35 * Math.pow(t, 1.25) + 0.06 * fbm(x / 20, z / 20, 615, 2);
    const rz = LOW + 70 + 10 * Math.sin(x / 150);
    h -= 0.55 * Math.exp(-(((z - rz) / 8) ** 2));
  } else if (z < sz) {
    h = lerp(1.9, 3.7, smoothstep(sz - 14, sz, z)); // the shingle bank
  } else {
    h = backHeight(x, z, sz);
  }
  const f = bluffFootZ(x);
  if (z > f) {
    const k = smoothstep(f, f + rise(x), z);
    h = lerp(h, plateau(x, z), k) + 2.2 * fbm(x / 35, z / 35, 607, 3) * k * (1 - k) * 4;
  }
  // the draws: a floor rising from the beach to the plateau, the bluffs falling to it on both sides
  for (const dr of DRAWS) {
    const { d, az } = axisDist(dr.pts, x, z);
    if (d > dr.half + dr.side) continue;
    const a = dr.pts[0], e = dr.pts[dr.pts.length - 1];
    const ax = a.x + (e.x - a.x) * clamp((az - a.z) / (e.z - a.z), 0, 1);
    const mouth = backHeight(ax, bluffFootZ(ax), shingleZ(ax));
    const floor = lerp(mouth, plateau(ax, e.z), Math.pow(smoothstep(bluffFootZ(ax) - 10, e.z, az), 1.15));
    if (h > floor) h = lerp(floor, h, smoothstep(dr.half, dr.half + dr.side, d));
  }
  return h;
}

export const omahaTerrain: TerrainDef = {
  id: 'omaha',
  name: 'Omaha Beach, Dog Green',
  minX: -800, maxX: 800, minZ: -800, maxZ: 800,
  // 4 m: the shingle bank and the draws are real shapes, not smudges
  cell: 4,
  waterLevel: 0,
  margin: 2400,
  horizon: 12000,
  sandyShore: true,
  // knee to thigh deep at the low-water line: the men waded ashore from the boats
  wadeDepth: 0.8,
  waterColor: 0x3b4a4a,
  height(x, z) {
    let h = omahaRaw(x, z);
    for (const [px, pz, r] of OM_PADS) {
      const pd = Math.hypot(x - px, z - pz);
      if (pd < r * 2) h = lerp(omahaRaw(px, pz), h, smoothstep(r, r * 2, pd));
    }
    return h;
  },
  openBeach(x, z) {
    // the water, the tidal flat, the shingle and the foot of the wall (or the wire on the shingle in the east)
    return z < seaWallZ(x) + 1;
  },
  footing(x, z, h) {
    if (h < 0) return 1 - 0.55 * smoothstep(0, 0.9, -h); // wading
    const sz = shingleZ(x);
    if (z > sz - 14 && z < sz + 9) return 0.72; // round shingle stones roll underfoot
    return 1;
  },
  paint(x, z, h) {
    const sz = shingleZ(x) + 2 * fbm(x / 9, z / 9, 617, 2);
    // the tidal flat: wet sand, darkest where the tide has just left it, drying toward the shingle
    if (z < sz - 14) return [[5, 0.06 + 0.3 * (1 - smoothstep(0.1, 1.6, h))], [3, 1]];
    if (z < sz + 7 * wallMask(x) + 6) return [[4, 0.5], [6, 0.5]]; // shingle: grey-brown round stones
    const f = bluffFootZ(x);
    if (wallMask(x) < 0.5 && z < f + 8) return [[5, 0.6 + 0.2 * fbm(x / 40, z / 40, 619, 2)]]; // the marsh
    if (z > f && z < f + rise(x) + 15) {
      // the bluff face: the grass set on fire by the naval shells, bare earth where the slope is scarred
      const k = smoothstep(f, f + rise(x), z), face = k * (1 - k) * 4;
      return [[7, Math.min(1, 0.95 * face) * smoothstep(-0.25, 0.25, fbm(x / 55, z / 55, 621, 3))], [4, 0.4 * face * smoothstep(0.2, 0.55, fbm(x / 23, z / 23, 623, 2))]];
    }
    return [];
  },
  surface(x, z, h) {
    if (h < 0.05) return 'sand';
    if (roadEdgeDistance(OM_ROADS, x, z).d < 0) return 'road';
    const sz = shingleZ(x);
    if (z < sz - 14) return 'sand';
    if (z < sz + 9) return 'dirt'; // shingle
    if (wallMask(x) < 0.5 && z < bluffFootZ(x)) return 'mud';
    if (this.farmland(x, z) > 0.5) {
      const v = fbm(x / 80, z / 80, 625, 2);
      return v > 0.15 ? 'fieldA' : v > -0.15 ? 'fieldB' : 'fieldC';
    }
    return 'grass';
  },
  tankGoing(x, z, h) {
    // The bank of round shingle stones: tracks dig in and slip, the tanks of 6 June crawled over it or bogged and
    // waited for the dozers. The wet tidal flat is firm; the soft dry sand at the foot of the shingle less so.
    const sz = shingleZ(x);
    if (z > sz - 14 && z < sz + 9) return 0.28;
    if (h >= 0.4 && z > sz - 30 && z <= sz - 14) return 0.6;
    // The bluff faces: steep, loose sand and grass, wire and mines. No tank went up them on 6 June; they left the
    // beach by the draws. Here a tank only crawls on the face (the floor of a draw is free going).
    const f = bluffFootZ(x);
    if (z > f + 6 && z < f + rise(x) - 6) {
      const inDraw = DRAWS.some((dr) => dr.half > 6 && axisDist(dr.pts, x, z).d < dr.half + 6);
      if (!inDraw) return 0.1;
    }
    return 1;
  },
  forest() {
    // the trees of the bocage stand in the hedgerows (placed by the map)
    return 0;
  },
  farmland(x, z) {
    if (z < bluffTopZ(x) + 60) return 0;
    if (Math.hypot((x - O.vierville.x) * 0.6, z - O.vierville.z) < 90) return 0;
    const bc = bocageAt(x, z);
    if (bc.d2 - bc.d1 < 6) return 0; // the headlands along the hedges
    return hash01(bc.ia, bc.ja, 77) < 0.35 ? 0.85 : 0;
  },
  urban(x, z) {
    return 0.22 * rectMask(x, z, O.vierville.x + 20, O.vierville.z + 6, 150, 26, 18, -0.07);
  },
  roads: O.roads,
  typedRoads: OM_ROADS,
  rails: [],
  lakes: [],
};
