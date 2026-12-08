// =============================================================================================
// MŁAWA, 1-3 SEPTEMBER 1939. The Polish 20th Infantry Division (Col. Wilhelm Liszka-Lawicz) held the
// fortified Mława position north of the town: concrete bunkers and shelters on the low Uniszki and
// Rzęgnowo hills, an anti-tank ditch at the foot of the hills, rows of railway rails driven into the ground
// in front of it, wire and trenches, with the marshy meadows of a brook in front of the whole line. The
// Panzer Division Kempf and the 11th and 61st Infantry Divisions attacked from East Prussia and were thrown
// back at Uniszki with heavy tank losses on 1-2 September.
// A compact, fictionalised version of the ground (not a survey). From the north: the German assembly area on
// the higher ground by the Nidzica road, woods on both flanks; gently rolling fields down to the brook and its
// wet meadows; the forward outpost village of Uniszki Zawadzkie on the dry rise just south of the meadows;
// the open, cleared field of fire; the rail obstacles; the anti-tank ditch at the foot of the hills; the
// bunkers and trenches on the Uniszki hill (west of the road) and the Rzęgnowo hill (east, Rzęgnowo village
// behind it); behind the line the rear hill with the command shelters (the redoubt); the edge of Mława with
// its railway station at the south edge of the map.
// X = east, Z = south: the Germans come from the north (negative z).
// =============================================================================================
import { clamp, fbm, lerp, smoothstep } from '../../core/math';
import { pl, rectMask, roadEdgeDistance } from '../terrain';
import type { Road, TerrainDef, Vec2 } from '../terrain';

/** Half width of the opening the road keeps through the ditch and the rail rows (closed by the roadblock). */
const ROAD_GAP = 10;

export const MLAWA = {
  /** German assembly area on the Nidzica road (Panzer Division Kempf, 11th Infantry Division). */
  germanBase: { x: 70, z: -660 },
  /** The division's reserve at the north edge of Mława, on the road. */
  polishBase: { x: -45, z: 640 },
  /** Uniszki Zawadzkie: the forward outpost village on the dry rise south of the meadows. */
  outpost: { x: -40, z: -190 },
  /** The Uniszki hill: the bunker line west of the road. */
  uniszkiHill: { x: -90, z: 105 },
  /** The Rzęgnowo hill east of the road, Rzęgnowo village behind it. */
  rzegnowoHill: { x: 430, z: 95 },
  rzegnowo: { x: 530, z: 205 },
  /** The rear hill with the command shelters (the redoubt). */
  redoubt: { x: 160, z: 370 },
  /** Spawn points and zone centres (src/game/battles/mlawa.ts): flat pads, kept clear by the map. */
  spawns: {
    de_fob: { x: -60, z: -245 },
    de_fob2: { x: -110, z: 30 },
    pl_outposts: { x: 40, z: -110 },
    pl_line: { x: -40, z: 170 },
    pl_redoubt: { x: 200, z: 430 },
  },
  zones: {
    outposts: { x: -40, z: -190 },
    uniszki: { x: -70, z: 95 },
    redoubt: { x: 160, z: 370 },
  },
  /** The brook in front of the line (centre of its channel, z at x). */
  streamZ: (x: number): number => -330 + 20 * Math.sin(x / 170) + 8 * Math.sin(x / 53),
  /** 0 = a pool of the brook (water), 1 = a dry ford: men cross the brook where it is shallow. */
  ford: (x: number): number => smoothstep(0.15, 0.55, 0.5 + 0.5 * Math.sin(x / 45 + 0.7 * Math.sin(x / 130))),
  /** Centre line of the anti-tank ditch at the foot of the hills (z at x); it runs the whole width. */
  ditchZ: (x: number): number => -10 + 16 * Math.sin(x / 230 + 0.4) + 6 * Math.sin(x / 97),
  ditchDepth: 2.7,
  /** The escarp (the steep south wall, timber revetted) lies this far south of the ditch centre line. */
  escarpOffset: 3.4,
  /** Rows of rail obstacles north of the ditch: offsets from the ditch line (m) and their x extent. */
  railRows: [-15, -21] as number[],
  railRowsX: { from: -480, to: 440 },
  roadGap: ROAD_GAP,
  /**
   * Where the infantry crosses: gaps in the ditch revetment (x of their centres, 2.3 m wide), sited on the
   * 2 m navigation grid (cell centres at odd metres) so the path finder sees them. Too narrow for a tank.
   */
  ditchCrossings: [-761, -699, -637, -573, -511, -447, -385, -323, -263, -205, -151, -95, -49, 81, 133, 189, 249, 311, 371, 433, 497, 559, 621, 683, 745] as number[],
  /** Gaps in the two rail rows (staggered: a man zig-zags through, a tank can not). */
  railCrossings: [
    [-463, -421, -379, -335, -291, -247, -205, -163, -119, -75, -33, 61, 103, 147, 189, 233, 277, 319, 363, 405],
    [-441, -399, -357, -313, -269, -225, -183, -141, -97, -53, 39, 83, 125, 167, 211, 255, 297, 341, 385, 425],
  ] as number[][],
  crossingWidth: 2.3,
  /** Concrete bunkers (schrony bojowe) of the line, facing north. */
  bunkers: [
    { x: -235, z: 72 }, { x: -150, z: 62 }, { x: -62, z: 58 }, { x: -8, z: 76 }, { x: 112, z: 92 },
    { x: 378, z: 82 }, { x: 470, z: 76 },
  ] as Vec2[],
  /** The Warsaw-Gdańsk railway along the edge of Mława (z at x). */
  railZ: (x: number): number => 738 + 0.015 * x,
  roads: [] as Vec2[][],
};

const ML_ROADS: Road[] = [
  // the Nidzica-Mława road: from East Prussia over the meadows on a low dyke, past Uniszki Zawadzkie,
  // through the line between the two hills, past the redoubt and into the town
  { kind: 'cobble', width: 6, points: pl([80, -1300], [70, -660], [45, -470], [25, -330], [5, -220], [-5, -150], [10, -60], [22, -10], [38, 90], [62, 210], [78, 300], [60, 450], [10, 640], [0, 760], [-10, 1300]) },
  // Uniszki Zawadzkie: the village street west from the road, on along the edge of the meadows
  { kind: 'dirt', width: 4.5, points: pl([-4, -180], [-90, -200], [-180, -196], [-300, -216], [-480, -232], [-820, -250]) },
  // lane behind the line east to Rzęgnowo
  { kind: 'dirt', width: 4, points: pl([52, 162], [180, 150], [330, 165], [470, 190], [560, 206], [820, 232]) },
  // track up to the command shelters
  { kind: 'dirt', width: 3.5, points: pl([76, 292], [120, 336], [160, 362]) },
  // lane behind the Uniszki hill to the west
  { kind: 'dirt', width: 3.5, points: pl([44, 118], [-60, 182], [-200, 172], [-400, 192], [-820, 212]) },
  // the street along the north edge of Mława
  { kind: 'cobble', width: 5, points: pl([-520, 702], [-220, 690], [4, 700], [300, 690], [820, 702]) },
];
MLAWA.roads = ML_ROADS.map((r) => r.points);
export const MLAWA_ROADS = ML_ROADS;

/** x of the Nidzica-Mława road at z. */
export function mlawaRoadX(z: number): number {
  const pts = ML_ROADS[0].points;
  if (z <= pts[0].z) return pts[0].x;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    if (z >= a.z && z <= c.z) return a.x + ((c.x - a.x) * (z - a.z)) / (c.z - a.z);
  }
  return pts[pts.length - 1].x;
}

/** Signed distance south of the ditch centre line (negative = north, the German side). */
export function mlawaDitchOffset(x: number, z: number): number {
  return z - MLAWA.ditchZ(x);
}

/** True where the road runs through the line (the opening the roadblock closes). */
export function inMlawaRoadGap(x: number, z: number, margin = 0): boolean {
  return Math.abs(x - mlawaRoadX(z)) < ROAD_GAP + margin;
}

const bump = (x: number, z: number, c: Vec2, sx: number, sz: number, r0: number, r1: number): number =>
  1 - smoothstep(r0, r1, Math.hypot((x - c.x) * sx, (z - c.z) * sz));

/** Flat pads (spawns, zone centres): [x, z, flat radius]. */
const ML_PADS: [number, number, number][] = [
  [MLAWA.germanBase.x, MLAWA.germanBase.z, 26], [MLAWA.polishBase.x, MLAWA.polishBase.z, 26],
  ...Object.values(MLAWA.spawns).map((p): [number, number, number] => [p.x, p.z, 14]),
  [MLAWA.zones.outposts.x, MLAWA.zones.outposts.z, 12], [MLAWA.zones.uniszki.x, MLAWA.zones.uniszki.z, 12],
  [MLAWA.zones.redoubt.x, MLAWA.zones.redoubt.z, 16],
];

/** The natural ground plus the brook, the road dyke and the anti-tank ditch (before the pads). */
function mlawaRaw(x: number, z: number): number {
  const M = MLAWA;
  let h = 12 + 3 * fbm(x / 520, z / 520, 401, 4) + 1.0 * fbm(x / 140, z / 140, 403, 3);
  // the ground falls gently from the north (the East Prussian side) to the meadows
  h += 3.5 * smoothstep(-280, -700, z);
  // the line of low hills along the south side of the meadows, the Uniszki and Rzęgnowo hills on it
  const ridge = smoothstep(-30, 90, z) * (1 - smoothstep(180, 320, z));
  h += 4.5 * ridge * (0.8 + 0.4 * fbm(x / 300, z / 300, 405, 2));
  h += 7 * bump(x, z, M.uniszkiHill, 0.6, 1.4, 30, 230);
  h += 5.5 * bump(x, z, M.rzegnowoHill, 0.8, 1.3, 30, 200);
  h += 6.5 * bump(x, z, M.redoubt, 1, 1.1, 30, 180);
  // behind the line the ground sinks gently to the town
  h -= 2.5 * smoothstep(460, 760, z);
  // the meadows: flat wet ground along the brook
  const sd = Math.abs(z - M.streamZ(x));
  h = lerp(1.3 + 0.3 * fbm(x / 90, z / 90, 407, 2), h, smoothstep(45, 170, sd));
  // the brook: pools (water) and dry fords along it
  if (sd < 4.5) h = lerp(lerp(-0.45, 0.35, M.ford(x)), h, smoothstep(1.5, 4.5, sd));
  // the road on a low dyke over the meadows (a culvert takes the brook under it)
  const along = Math.abs(x - mlawaRoadX(z));
  if (along < 10 && sd < 150) h = Math.max(h, 1.9 * (1 - smoothstep(4.5, 10, along)));
  // the anti-tank ditch: a gentle counterscarp from the north, a steep escarp on the south side (the
  // revetment is built by the map); the road crosses on undisturbed ground
  const dz = z - M.ditchZ(x);
  if (dz > -8 && dz < 5) {
    const w = dz > 0 ? 1 - smoothstep(1.4, 4.2, dz) : 1 - smoothstep(1.6, 7.5, -dz);
    h -= M.ditchDepth * w * smoothstep(ROAD_GAP - 1, ROAD_GAP + 3, along);
  }
  return h;
}

export const mlawaTerrain: TerrainDef = {
  id: 'mlawa',
  name: 'Mława position',
  minX: -800, maxX: 800, minZ: -800, maxZ: 800,
  // 4 m: the anti-tank ditch is a real cut in the ground, not a smudge
  cell: 4,
  waterLevel: 0,
  margin: 2400,
  horizon: 12000,
  sandyShore: false,
  height(x, z) {
    let h = mlawaRaw(x, z);
    for (const [px, pz, r] of ML_PADS) {
      const pd = Math.hypot(x - px, z - pz);
      if (pd < r * 2) h = lerp(mlawaRaw(px, pz), h, smoothstep(r, r * 2, pd));
    }
    return h;
  },
  surface(x, z, h) {
    const M = MLAWA;
    if (h < 0.9) return 'mud';
    if (roadEdgeDistance(ML_ROADS, x, z).d < 0) return 'road';
    if (Math.abs(z - M.railZ(x)) < 3) return 'dirt'; // ballast
    const dz = z - M.ditchZ(x);
    if (dz > -8 && dz < 5 && !inMlawaRoadGap(x, z)) return 'dirt'; // the fresh cut of the ditch and its spoil
    if (Math.abs(z - M.streamZ(x)) < 75) return fbm(x / 60, z / 60, 411, 2) > 0.05 ? 'mud' : 'grass'; // wet meadows
    if (this.forest(x, z) > 0.35) return 'forest';
    if (this.farmland(x, z) > 0.5) {
      const v = fbm(x / 80, z / 80, 413, 2);
      return v > 0.15 ? 'fieldA' : v > -0.15 ? 'fieldB' : 'fieldC';
    }
    return 'grass';
  },
  forest(x, z) {
    const M = MLAWA;
    const sd = Math.abs(z - M.streamZ(x));
    if (sd < 55) return 0.75 * smoothstep(0.45, 0.58, fbm(x / 80, z / 80, 421, 2)) * smoothstep(12, 30, sd); // alder clumps
    if (roadEdgeDistance(ML_ROADS, x, z).d < 6) return 0;
    if (Math.abs(z - M.railZ(x)) < 20) return 0;
    // the field of fire in front of the line was cleared, the hills behind it kept open for the bunkers
    const dz = z - M.ditchZ(x);
    if (dz > -260 && dz < 200 && x > -560 && x < 560) return 0;
    for (const [px, pz, r] of ML_PADS) if (Math.hypot(x - px, z - pz) < r + 40) return 0;
    for (const v of [M.outpost, M.rzegnowo, M.redoubt]) if (Math.hypot((x - v.x) * 0.8, z - v.z) < 170) return 0;
    const n = 0.85 + 0.15 * fbm(x / 200, z / 200, 423, 3);
    const edge = 40 * fbm(x / 150, z / 150, 425, 2);
    // the woods flanking the German assembly area, the pine wood south-west behind the line, a wood east of
    // Rzęgnowo, copses on the far flanks
    const nw = smoothstep(-260, -330, x + edge) * smoothstep(-470, -530, z + edge);
    const ne = smoothstep(260, 330, x + edge) * smoothstep(-480, -540, z + edge);
    const sw = smoothstep(-430, -500, x + edge) * smoothstep(240, 300, z + edge) * (1 - smoothstep(600, 660, z));
    const east = smoothstep(640, 700, x + edge) * smoothstep(-60, 0, z) * (1 - smoothstep(380, 440, z));
    const copse = smoothstep(0.38, 0.52, fbm(x / 160, z / 160, 427, 3)) * smoothstep(250, 300, Math.abs(dz));
    return clamp(Math.max(nw, ne, sw, east, copse * 0.85) * n, 0, 1);
  },
  farmland(x, z) {
    const M = MLAWA;
    if (Math.abs(z - M.streamZ(x)) < 85) return 0;
    const dz = z - M.ditchZ(x);
    if (dz > -70 && dz < 150 && x > -600 && x < 600) return 0; // the glacis and the hills of the line: meadow
    if (Math.hypot((x - M.outpost.x) * 0.5, z - M.outpost.z) < 60) return 0;
    if (Math.hypot(x - M.redoubt.x, z - M.redoubt.z) < 110) return 0;
    if (z > 660) return 0; // the town
    return 0.9 * (1 - this.forest(x, z));
  },
  urban(x, z) {
    const M = MLAWA;
    return Math.max(
      0.3 * rectMask(x, z, 0, 712, 300, 30, 20, 0.02),
      0.18 * rectMask(x, z, M.outpost.x - 60, M.outpost.z - 8, 90, 14, 12, 0.05),
    );
  },
  roads: MLAWA.roads,
  typedRoads: ML_ROADS,
  rails: [pl([-900, MLAWA.railZ(-900)], [900, MLAWA.railZ(900)])],
  lakes: [],
};
