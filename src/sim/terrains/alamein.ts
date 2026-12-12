// =============================================================================================
// SECOND BATTLE OF EL ALAMEIN: OPERATION LIGHTFOOT, 23-24 OCTOBER 1942. At 21:40 on 23 October the guns of
// the British Eighth Army opened the barrage; under a full moon the infantry of XXX Corps (the 51st Highland,
// 2nd New Zealand, 9th Australian and 1st South African Divisions) walked west behind it through the Axis
// minefields, the "Devil's Gardens", while the sappers swept lanes for the armour, taped them and marked
// them with hurricane lamps in petrol tins (the lanes of the 10th Armoured Division to Miteirya Ridge were
// named Boat, Bottle and Hat). By first light the infantry were on or near Miteirya Ridge, the armour still
// jammed in the lanes behind them.
//
// A compact, fictionalised version of the ground (not a survey): from the east, the British start line
// marked with white tape; the forward Axis minefield belt and the outpost line behind it (rock sangars, slit
// trenches, machine guns); open gravel desert with a shallow depression (deir) and a dry wadi; the main
// minefield belt in front of a dug-in strongpoint (trenches, an 88 in its pit, wire, dugouts); a thin belt at
// the foot of the ridge; Miteirya Ridge itself, a long low swell of rock and gravel rising some 15 m, and the
// Axis reserve on its reverse slope. The Alexandria-Mersa Matruh railway, the coast road and the telegraph
// line run along the north edge (in reality some 8-10 km north of the ridge).
// X = east, Z = south: the British come from the east (+x), the Axis hold the west.
// =============================================================================================
import { clamp, fbm, lerp, smoothstep } from '../../core/math';
import { pl, roadEdgeDistance } from '../terrain';
import type { Road, TerrainDef, Vec2 } from '../terrain';

/** Half width of a swept lane (the lanes were 8 yards wide, taped on both edges). */
export const LANE_HALF = 4;

/** A minefield belt: its centre line (x at z) and half depth (m). */
export interface Belt { id: string; name: string; x: (z: number) => number; half: number }

export const BELTS: Belt[] = [
  { id: 'forward', name: 'forward minefield', x: (z) => 345 + 22 * Math.sin(z / 170) + 10 * Math.sin(z / 61), half: 40 },
  { id: 'main', name: 'main minefield (the Devil\'s Gardens)', x: (z) => 52 + 18 * Math.sin(z / 140 + 1.2) + 8 * Math.sin(z / 53), half: 46 },
  { id: 'ridge', name: 'minefield at the foot of the ridge', x: (z) => -238 + 14 * Math.sin(z / 120 + 0.4), half: 16 },
];

/** The swept lanes, east to west: Boat (north), Bottle (centre), Hat (south); Star and Moon, two short gaps to the strongpoint. */
export const LANES: { id: string; name: string; points: Vec2[] }[] = [
  { id: 'boat', name: 'Boat', points: pl([600, -214], [470, -205], [380, -190], [300, -214], [190, -196], [95, -170], [0, -152], [-120, -134], [-210, -112], [-300, -96]) },
  { id: 'bottle', name: 'Bottle', points: pl([600, 22], [480, 30], [395, 14], [300, 40], [200, 16], [100, 34], [10, 20], [-90, 8], [-190, 26], [-300, 30]) },
  { id: 'hat', name: 'Hat', points: pl([600, 262], [490, 250], [390, 236], [300, 262], [195, 232], [105, 254], [0, 236], [-100, 224], [-200, 246], [-300, 250]) },
  // the sappers' extra gaps for the assault on the strongpoint, cut off the Bottle track east of the Devil's Gardens
  { id: 'star', name: 'Star', points: pl([232, 20], [168, -14], [104, -44], [42, -50], [-14, -30], [-52, 0]) },
  { id: 'moon', name: 'Moon', points: pl([232, 26], [170, 66], [104, 94], [38, 104], [-16, 86], [-50, 62]) },
];

/**
 * The Axis' own gaps through each belt (their patrols' way out, not marked): one per belt at a different z, so a
 * man who finds them zig-zags through the gardens. Centre z and half width.
 */
export const AXIS_GAPS: { belt: string; z: number; half: number }[] = [
  { belt: 'forward', z: -452, half: 3 },
  { belt: 'main', z: 478, half: 3 },
  { belt: 'ridge', z: -352, half: 3 },
];

export const ALAMEIN = {
  /** The British start line (x): white tape from north to south, the lanes begin here. */
  startLineX: 560,
  /** British assembly area behind the start line (centre lane), and the north and south lane heads. */
  britishBase: { x: 680, z: 30 },
  britishNorth: { x: 665, z: -236 },
  britishSouth: { x: 665, z: 280 },
  /** Axis reserve on the reverse slope of the ridge. */
  axisBase: { x: -690, z: 40 },
  /** The outpost line behind the forward belt, the strongpoint behind the main belt, the ridge crest. */
  outposts: { x: 238, z: 6 },
  strongpoint: { x: -78, z: 34 },
  /** The 8.8 cm Flak 36 in its pit in the strongpoint, firing east down the lanes. */
  gun88: { x: -122, z: 62 },
  /** Survey cairn on the crest (the trig point of the ridge). */
  cairn: { x: -398, z: -28 },
  /** Spawn points and zone centres (src/game/battles/alamein.ts): flat pads, kept clear by the map. */
  spawns: {
    uk_outposts: { x: 192, z: 100 },
    // west of the strongpoint, beside the Bottle lane short of the ridge belt: some 220 m from the ridge
    uk_strongpoint: { x: -172, z: 44 },
    ax_outposts: { x: 190, z: -40 },
    ax_strongpoint: { x: -132, z: -24 },
    ax_ridge: { x: -452, z: 86 },
    ax_station: { x: -260, z: -690 },
  },
  zones: {
    outposts: { x: 238, z: 6 },
    strongpoint: { x: -78, z: 34 },
    ridge: { x: -392, z: 32 },
  },
  /** Crest line of Miteirya Ridge (x at z). */
  ridgeX: (z: number): number => -392 + 22 * Math.sin(z / 260 + 0.3) + 7 * Math.sin(z / 90),
  /** Dry wadi along the south flank: its bed (polyline). */
  wadi: pl([-800, 430], [-560, 392], [-420, 352], [-300, 372], [-160, 336], [-20, 362], [120, 330], [260, 360], [420, 334], [560, 372], [800, 352]),
  /** The deir: a shallow sandy depression north of the centre. */
  deir: { x: 96, z: -372, r: 95 },
  /** The Alexandria-Mersa Matruh railway (z at x) and the coast road north of it. */
  railZ: (x: number): number => -728 + 0.012 * x,
  coastRoadZ: (x: number): number => -772 + 0.01 * x + 3 * Math.sin(x / 200),
  /** The desert track with the telegraph line beside it (z at x). */
  trackZ: (x: number): number => -560 + 12 * Math.sin(x / 230),
  /** Tel el Eisa railway halt (stands in for the halts along the line). */
  station: { x: -230, z: -742 },
  roads: [] as Vec2[][],
};

/** Distance from a point to a polyline. */
export function polyDist(pts: Vec2[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    const vx = c.x - a.x, vz = c.z - a.z;
    const t = clamp(((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz), 0, 1);
    best = Math.min(best, Math.hypot(a.x + vx * t - x, a.z + vz * t - z));
  }
  return best;
}

/** Distance to the centre line of the nearest swept lane, and its id. */
export function laneDist(x: number, z: number): { d: number; lane: string } {
  let d = Infinity, lane = '';
  for (const l of LANES) {
    const v = polyDist(l.points, x, z);
    if (v < d) { d = v; lane = l.id; }
  }
  return { d, lane };
}

/** The belt a point lies in (or null), with its signed offset from the belt centre (negative = east, British side). */
export function beltAt(x: number, z: number, margin = 0): { belt: Belt; off: number } | null {
  for (const b of BELTS) {
    const off = b.x(z) - x;
    if (Math.abs(off) < b.half + margin) return { belt: b, off };
  }
  return null;
}

/** Kept clear of mines and props: the spawn pads and the objectives' centres. */
const CLEAR: [number, number, number][] = [
  [ALAMEIN.britishBase.x, ALAMEIN.britishBase.z, 40], [ALAMEIN.britishNorth.x, ALAMEIN.britishNorth.z, 30], [ALAMEIN.britishSouth.x, ALAMEIN.britishSouth.z, 30],
  [ALAMEIN.axisBase.x, ALAMEIN.axisBase.z, 40],
  ...Object.values(ALAMEIN.spawns).map((p): [number, number, number] => [p.x, p.z, 16]),
  ...Object.values(ALAMEIN.zones).map((p): [number, number, number] => [p.x, p.z, 14]),
];

/** True where the ground is mined: in a belt, off the swept lanes and the Axis gaps. */
export function mined(x: number, z: number): boolean {
  const bt = beltAt(x, z);
  if (!bt) return false;
  if (laneDist(x, z).d < LANE_HALF + 0.5) return false;
  for (const g of AXIS_GAPS) if (g.belt === bt.belt.id && Math.abs(z - g.z) < g.half + 0.5) return false;
  if (x < -800 || x > 800 || z < -800 || z > 800) return false;
  for (const [px, pz, r] of CLEAR) if (Math.hypot(x - px, z - pz) < r) return false;
  return true;
}

/** Deterministic 0..1 hash of integer cell coordinates. */
export function hashCell(i: number, j: number, seed: number): number {
  let h = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Cell size of the mine grid (m): at most one mine per cell. */
export const MINE_CELL = 3;
/** Share of the mine-grid cells in a belt with an anti-personnel mine (S-mine or Italian B2) in them. */
export const MINE_DENSITY = 0.16;

/** The anti-personnel mine of a mine-grid cell, if there is one: its position (fixed inside the cell). */
export function mineInCell(i: number, j: number): Vec2 | null {
  if (hashCell(i, j, 4201) >= MINE_DENSITY) return null;
  const x = (i + 0.2 + 0.6 * hashCell(i, j, 4203)) * MINE_CELL, z = (j + 0.2 + 0.6 * hashCell(i, j, 4205)) * MINE_CELL;
  return mined(x, z) ? { x, z } : null;
}

/** Churned sand and gravel of the desert tracks. */
const SAND_TRACK = 0x9a784a;

const AL_ROADS: Road[] = [
  // the swept lanes: tracks churned by the carriers and the first tanks
  // (sand-coloured: the plain dirt colour with its grass crown read as tarmac on the desert)
  ...LANES.map((l): Road => ({ kind: 'dirt', width: 6, points: l.points, color: SAND_TRACK })),
  // the desert track along the telegraph line
  { kind: 'dirt', width: 5, color: SAND_TRACK, points: Array.from({ length: 17 }, (_, i) => ({ x: -900 + i * 112.5, z: ALAMEIN.trackZ(-900 + i * 112.5) })) },
  // the coast road (the Via Balbia), tarred
  { kind: 'asphalt', width: 7, points: Array.from({ length: 17 }, (_, i) => ({ x: -900 + i * 112.5, z: ALAMEIN.coastRoadZ(-900 + i * 112.5) })) },
  // Axis supply track from the station up to the reverse slope of the ridge
  { kind: 'dirt', width: 4.5, color: SAND_TRACK, points: pl([-250, -712], [-330, -560], [-470, -380], [-560, -180], [-640, -40], [-690, 40], [-700, 220], [-660, 420]) },
  // British supply track behind the start line, north to south
  { kind: 'dirt', width: 4.5, color: SAND_TRACK, points: pl([720, -560], [690, -236], [700, 30], [690, 280], [720, 600]) },
];
ALAMEIN.roads = AL_ROADS.map((r) => r.points);
export const ALAMEIN_ROADS = AL_ROADS;

/** Flat pads (spawns, zone centres): [x, z, flat radius]. */
const AL_PADS: [number, number, number][] = [
  [ALAMEIN.britishBase.x, ALAMEIN.britishBase.z, 28], [ALAMEIN.britishNorth.x, ALAMEIN.britishNorth.z, 18], [ALAMEIN.britishSouth.x, ALAMEIN.britishSouth.z, 18],
  [ALAMEIN.axisBase.x, ALAMEIN.axisBase.z, 28],
  ...Object.values(ALAMEIN.spawns).map((p): [number, number, number] => [p.x, p.z, 12]),
  [ALAMEIN.zones.outposts.x, ALAMEIN.zones.outposts.z, 10], [ALAMEIN.zones.strongpoint.x, ALAMEIN.zones.strongpoint.z, 10],
  [ALAMEIN.zones.ridge.x, ALAMEIN.zones.ridge.z, 9],
];

/**
 * Low rises on the plain, hand-placed between the lanes and on the flanks: long swells of gravel a man can lie behind,
 * each with a steeper rocky face on one side (centre x, z, half length, half width, heading, height, the steep side
 * +1/-1). Rock bands crop out along their crests (src/world/maps/alamein.ts).
 */
export const RISES: { x: number; z: number; len: number; wid: number; yaw: number; h: number; steep: number }[] = [
  { x: 300, z: -330, len: 70, wid: 20, yaw: 0.3, h: 2.2, steep: -1 },
  { x: 128, z: 158, len: 52, wid: 16, yaw: -0.15, h: 1.7, steep: 1 },
  { x: -160, z: -230, len: 64, wid: 20, yaw: 0.5, h: 2.0, steep: 1 },
  { x: -128, z: 168, len: 46, wid: 15, yaw: -0.4, h: 1.6, steep: 1 },
  { x: 470, z: -430, len: 80, wid: 24, yaw: 0.2, h: 2.4, steep: -1 },
  { x: 480, z: 470, len: 80, wid: 22, yaw: -0.3, h: 2.0, steep: 1 },
  { x: -650, z: -300, len: 90, wid: 26, yaw: 0.6, h: 2.6, steep: 1 },
  { x: -20, z: -520, len: 95, wid: 24, yaw: 0.1, h: 2.0, steep: -1 },
  { x: 330, z: 560, len: 70, wid: 20, yaw: 0.25, h: 1.8, steep: -1 },
];

/** Local frame of a rise: distance along its length and across it (m). */
export function riseFrame(r: (typeof RISES)[number], x: number, z: number): { u: number; v: number } {
  const c = Math.cos(r.yaw), s = Math.sin(r.yaw), dx = x - r.x, dz = z - r.z;
  return { u: dx * c - dz * s, v: dx * s + dz * c };
}

function riseHeight(x: number, z: number): number {
  let h = 0;
  for (const r of RISES) {
    const { u, v } = riseFrame(r, x, z);
    if (Math.abs(u) > r.len + 10 || Math.abs(v) > r.wid * 1.6) continue;
    // the steep side falls over a third of the distance of the gentle one
    const k = v * r.steep > 0 ? Math.abs(v) / (r.wid * 0.45) : Math.abs(v) / r.wid;
    const across = 1 - smoothstep(0, 1, k);
    const along = 1 - smoothstep(r.len * 0.55, r.len + 10, Math.abs(u));
    h = Math.max(h, r.h * across * along * (0.85 + 0.3 * fbm(u / 40, r.x / 97, 717, 2)));
  }
  return h;
}

/** The ridge's rise above the plain (0 on the plain, 1 on the crest) and its height along the crest. */
function ridgeShape(x: number, z: number): number {
  const c = ALAMEIN.ridgeX(z);
  const dx = x - c;
  // a long gentle forward slope on the east (230 m), a shorter reverse slope on the west down into the hollow
  const k = dx >= 0 ? 1 - smoothstep(0, 230, dx) : 1 - smoothstep(0, 120, -dx) * 0.7;
  const crest = 15 * (0.8 + 0.25 * fbm(z / 320, 1.7, 731, 2)) * (1 - 0.25 * smoothstep(500, 800, Math.abs(z)));
  return crest * k * k * (3 - 2 * k);
}

/** The natural ground: gravel desert, the ridge, the wadi, the deir, the coastal slope (before the pads). */
function alameinRaw(x: number, z: number): number {
  const A = ALAMEIN;
  let h = 30 + 2.2 * fbm(x / 480, z / 480, 701, 4) + 0.6 * fbm(x / 110, z / 110, 703, 3) + 0.15 * fbm(x / 23, z / 23, 705, 2);
  // the plain rises gently west toward the ridge
  h += 3 * smoothstep(500, -300, x);
  h += ridgeShape(x, z);
  // low hummocks and rock swells scattered over the plain (cover for a man lying down)
  h += 1.1 * smoothstep(0.35, 0.7, fbm(x / 70, z / 70, 707, 3));
  h += riseHeight(x, z);
  // the hollow behind the ridge where the Axis reserve lay
  h -= 4 * (1 - smoothstep(60, 260, Math.hypot((x - A.axisBase.x) * 0.8, z - A.axisBase.z)));
  // the ground falls toward the coast in the north
  h -= 9 * smoothstep(-430, -800, z);
  // the deir: a shallow bowl of soft sand
  const dd = Math.hypot(x - A.deir.x, (z - A.deir.z) * 1.3);
  h -= 4.2 * (1 - smoothstep(A.deir.r * 0.35, A.deir.r, dd));
  // the wadi: a dry bed 2-3 m deep, a flat floor and crumbling banks
  const wd = polyDist(A.wadi, x, z);
  if (wd < 30) h -= 2.6 * (1 - smoothstep(6, 26, wd)) * (0.85 + 0.3 * fbm(x / 90, 7.1, 709, 2));
  // the railway on a low embankment
  const rz = Math.abs(z - A.railZ(x));
  if (rz < 9) h = Math.max(h, lerp(h + 1.3, h, smoothstep(2.6, 9, rz)));
  return h;
}

export const alameinTerrain: TerrainDef = {
  id: 'alamein',
  name: 'Miteirya Ridge, El Alamein',
  minX: -800, maxX: 800, minZ: -800, maxZ: 800,
  cell: 4,
  waterLevel: 0,
  margin: 2400,
  horizon: 14000,
  sandyShore: false,
  height(x, z) {
    let h = alameinRaw(x, z);
    for (const [px, pz, r] of AL_PADS) {
      const pd = Math.hypot(x - px, z - pz);
      if (pd < r * 2) h = lerp(alameinRaw(px, pz), h, smoothstep(r, r * 2, pd));
    }
    return h;
  },
  paint(x, z) {
    const A = ALAMEIN;
    // the desert floor: pale gravel and grit (sand, dirt and a little grey) with drifts of soft sand
    const drift = smoothstep(0.1, 0.45, fbm(x / 60, z / 60, 711, 3));
    const grit = 0.5 + 0.5 * fbm(x / 17, z / 17, 713, 2);
    // the minefields: ground disturbed by the laying (a darker, churned tone); shell-torn ground round the strongpoints
    const bt = beltAt(x, z, 4);
    const laid = bt ? 0.22 * (1 - smoothstep(bt.belt.half - 4, bt.belt.half + 4, Math.abs(bt.off))) : 0;
    let scorch = 0;
    for (const p of [A.outposts, A.strongpoint, A.zones.ridge]) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < 140) scorch = Math.max(scorch, 0.22 * (1 - smoothstep(30, 140, d)) * smoothstep(0.2, 0.6, fbm(x / 14, z / 14, 715, 2)));
    }
    const wadi = polyDist(A.wadi, x, z) < 10 ? 0.4 : 0;
    const deir = Math.hypot(x - A.deir.x, (z - A.deir.z) * 1.3) < A.deir.r * 0.6 ? 0.5 : 0;
    const sand = clamp(0.48 + 0.4 * drift + wadi + deir - laid, 0, 1);
    // (the last take soaks up the rest: no grass channel anywhere in the desert)
    return [[7, scorch], [3, sand], [4, 0.6 * (1 - drift) * grit + laid], [6, 0.22], [3, 1]];
  },
  surface(x, z) {
    const A = ALAMEIN;
    if (roadEdgeDistance(AL_ROADS, x, z).d < 0) return 'road';
    if (Math.abs(z - A.railZ(x)) < 3) return 'dirt';
    if (Math.hypot(x - A.deir.x, (z - A.deir.z) * 1.3) < A.deir.r * 0.6 || polyDist(A.wadi, x, z) < 10) return 'sand';
    return fbm(x / 60, z / 60, 711, 3) > 0.2 ? 'sand' : 'dirt';
  },
  footing(x, z) {
    // soft sand in the deir, the wadi bed and the deepest drifts slows a man down
    const A = ALAMEIN;
    if (Math.hypot(x - A.deir.x, (z - A.deir.z) * 1.3) < A.deir.r * 0.6) return 0.82;
    if (polyDist(A.wadi, x, z) < 8) return 0.88;
    return fbm(x / 60, z / 60, 711, 3) > 0.45 ? 0.9 : 1;
  },
  openBeach(x, z) {
    // a minefield gap is no place to stop: in the belts and on the taped lanes (where the Axis mortars and machine
    // guns were laid) an attacking man keeps moving, as the infantry did behind the barrage, instead of lying in
    // the open as covering fire
    return !!beltAt(x, z, 14) || laneDist(x, z).d < LANE_HALF + 5;
  },
  tankGoing(x, z) {
    const A = ALAMEIN;
    if (Math.hypot(x - A.deir.x, (z - A.deir.z) * 1.3) < A.deir.r * 0.6) return 0.55;
    return 1;
  },
  forest() {
    return 0;
  },
  farmland() {
    return 0;
  },
  urban() {
    return 0;
  },
  roads: ALAMEIN.roads,
  typedRoads: AL_ROADS,
  rails: [pl([-1000, ALAMEIN.railZ(-1000)], [1000, ALAMEIN.railZ(1000)])],
  lakes: [],
};
