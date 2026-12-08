// =============================================================================================
// TOMASZÓW LUBELSKI, 17-20 SEPTEMBER 1939. The largest Polish tank battle of the campaign: the Warsaw
// Armoured-Motorised Brigade (Col. Stefan Rowecki) with its 7TP tanks, and the infantry of the Kraków and
// Lublin Armies, attacked the German-held town to break through to the south. The ground is the edge of
// Roztocze: rolling sandy hills under Scots pine, the forest coming down to within a few hundred metres of
// the town, open strip fields between, a bare sandy hill north of the town that the Germans held with their
// guns, a wet meadow dip below it, and the town on its own rise with the market square, the church and its
// wooden houses. A compact, fictionalised layout (not a survey).
// X = east, Z = south. Here the POLES attack from the north (the forest, negative z); the Germans hold the
// town in the south.
// =============================================================================================
import { clamp, fbm, lerp, smoothstep } from '../../core/math';
import { pl, rectMask, Road, roadEdgeDistance, TerrainDef, Vec2 } from '../terrain';

export const TOMASZOW = {
  /** The brigade's assembly area in a clearing of the pine forest. */
  polishBase: { x: -130, z: -640 },
  /** German assembly area south of the town. */
  germanBase: { x: 90, z: 660 },
  /** Where the road from the north-west leaves the forest: the German outpost and the forester's lodge. */
  forestEdge: { x: -140, z: -385 },
  forestLodge: { x: -92, z: -402 },
  /** The bare sandy hill north of the town (its crest runs east-west). */
  hill: { x: 40, z: -85 },
  hillTop: 18,
  /** The market square (rynek): centre and half sizes. */
  rynek: { x: 70, z: 300, hx: 48, hz: 40 },
  /** The church of the Annunciation, east of the square. */
  church: { x: 210, z: 285 },
  /** Wet meadow dip between the hill and the town (z of its bottom at x). */
  dipZ: (x: number): number => 120 + 22 * Math.sin(x / 170 + 0.4) + 7 * Math.sin(x / 61),
  /** Southern edge of the northern pine forest (z at x). */
  forestEdgeZ: (x: number): number => -400 + 38 * Math.sin(x / 130 + 0.3) + 22 * Math.sin(x / 53 + 1.1) + 0.04 * x,
  roads: [] as Vec2[][],
};

const T = TOMASZOW;

const TM_ROADS: Road[] = [
  // 0: the road from the north-west (Zamość): out of the forest past the outpost, over the west shoulder of
  //    the hill, across the dip, up into the market square; out of its south side toward the German rear
  { kind: 'dirt', width: 5, points: pl([-300, -1300], [-190, -820], [-140, -660], [-150, -520], [-142, -385], [-100, -250], [-40, -130], [-22, -50], [4, 60], [34, 180], [58, 258], [64, 300], [80, 342], [92, 460], [96, 560], [100, 660], [150, 1300]) },
  // 1: the road from the north-east (Krasnobród) down the east side of the hill into the square's north-east corner
  { kind: 'dirt', width: 4.5, points: pl([460, -1300], [380, -720], [300, -430], [230, -210], [186, -20], [150, 150], [112, 258]) },
  // 2: the road in from the west (Józefów) to the west side of the square
  { kind: 'dirt', width: 4.5, points: pl([-1300, 240], [-700, 215], [-420, 240], [-200, 268], [-60, 290], [22, 292]) },
  // 3: the road out of the south-east corner (to Bełżec and Lwów)
  { kind: 'cobble', width: 5, points: pl([118, 334], [210, 360], [330, 400], [560, 470], [1300, 600]) },
  // 4: church lane from the east side of the square
  { kind: 'cobble', width: 4, points: pl([118, 286], [182, 286]) },
  // 5: forest ride (dukt) east-west through the pines north of the clearing
  { kind: 'dirt', width: 3.5, points: pl([-1300, -560], [-600, -566], [-150, -560], [300, -552], [1300, -560]) },
  // 6: forest ride north-south east of the hill road
  { kind: 'dirt', width: 3.5, points: pl([300, -1300], [296, -800], [302, -560]) },
  // 7: a back lane of the town behind the north frontage (gardens and barns)
  { kind: 'dirt', width: 3.5, points: pl([-40, 232], [20, 224], [58, 236], [120, 226], [190, 236]) },
];
T.roads = TM_ROADS.map((r) => r.points);
export const TOMASZOW_ROADS = TM_ROADS;

/** x of the main (north-west) road at z. */
export function tomaszowRoadX(z: number): number {
  const pts = TM_ROADS[0].points;
  if (z <= pts[0].z) return pts[0].x;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    if (z >= a.z && z <= c.z) return a.x + ((c.x - a.x) * (z - a.z)) / (c.z - a.z);
  }
  return pts[pts.length - 1].x;
}

/** Inside the market square (with a margin). */
export function inRynek(x: number, z: number, m = 0): boolean {
  return Math.abs(x - T.rynek.x) < T.rynek.hx + m && Math.abs(z - T.rynek.z) < T.rynek.hz + m;
}

/** Built-up town (square, frontages, streets with their gardens): 0..1. */
export function townMask(x: number, z: number): number {
  const R = T.rynek;
  const d = Math.hypot((x - R.x - 40) * 0.8, (z - R.z) * 1.05);
  return 1 - smoothstep(190, 260, d);
}

/** Flat pads (spawns, zone centres, square): [x, z, flat radius]. */
const TM_PADS: [number, number, number][] = [
  [T.polishBase.x, T.polishBase.z, 28], [T.germanBase.x, T.germanBase.z, 28],
  [-150, -445, 14], [-110, -330, 14], [-40, -215, 14], [40, -10, 14], [30, 385, 12],
  [T.forestLodge.x, T.forestLodge.z, 16],
];

function tmBase(x: number, z: number): number {
  // Roztocze: long rolling swells of sand, rising toward the forest plateau to the north
  let h = 26 + 11 * fbm(x / 650, z / 650, 301, 4) + 2.6 * fbm(x / 150, z / 150, 303, 3);
  h += 9 * smoothstep(-250, -720, z);
  // the Sołokija lowland south-east of the town
  h -= 7 * smoothstep(380, 620, z + 0.35 * (x - 150)) * smoothstep(80, 300, x);
  return h;
}

const TOWN_LEVEL = tmBase(T.rynek.x, T.rynek.z) + 7;

function tmRaw(x: number, z: number): number {
  let h = tmBase(x, z);
  // the hill north of the town: a long sandy back, steeper on its north face, a flatter crest
  {
    const dx = (x - T.hill.x) * 0.72, dz = (z - T.hill.z) * (z < T.hill.z ? 1.2 : 1.05);
    const d = Math.hypot(dx, dz);
    h += T.hillTop * (1 - smoothstep(20, 260, d)) + 2.5 * fbm(x / 90, z / 90, 307, 2) * (1 - smoothstep(60, 200, d));
    // a lower spur running north-east toward the Krasnobród road
    h += 6 * (1 - smoothstep(20, 140, Math.hypot(x - 190, (z + 160) * 1.2)));
  }
  // the wet meadow dip between the hill and the town
  {
    const dd = Math.abs(z - T.dipZ(x));
    h = lerp(Math.min(h, tmBase(x, T.dipZ(x)) - 5), h, smoothstep(18, 120, dd));
  }
  // the town on its rise: level ground under the square, the streets falling away gently
  {
    const R = T.rynek;
    const d = Math.hypot((x - R.x - 30) * 0.85, z - R.z);
    h = lerp(TOWN_LEVEL - d * 0.012, h, smoothstep(140, 300, d));
    const sq = rectMask(x, z, R.x, R.z, R.hx + 18, R.hz + 18, 22);
    h = lerp(h, TOWN_LEVEL, sq);
  }
  // a low knoll under the church
  h += 2.5 * (1 - smoothstep(20, 80, Math.hypot(x - T.church.x, z - T.church.z)));
  return h;
}

export const tomaszowTerrain: TerrainDef = {
  id: 'tomaszow',
  name: 'Roztocze at Tomaszów Lubelski',
  minX: -800, maxX: 800, minZ: -800, maxZ: 800,
  cell: 8,
  waterLevel: 0,
  margin: 2400,
  horizon: 12000,
  sandyShore: false,
  height(x, z) {
    let h = tmRaw(x, z);
    for (const [px, pz, r] of TM_PADS) {
      const pd = Math.hypot(x - px, z - pz);
      if (pd < r * 2) h = lerp(tmRaw(px, pz), h, smoothstep(r, r * 2, pd));
    }
    return h;
  },
  surface(x, z, h) {
    const rd = roadEdgeDistance(TM_ROADS, x, z);
    if (rd.d < 0) return 'road';
    // the bottom of the dip is a wet meadow
    if (Math.abs(z - T.dipZ(x)) < 26 && townMask(x, z) < 0.5) return fbm(x / 40, z / 40, 311, 2) > -0.1 ? 'mud' : 'grass';
    if (this.urban(x, z) > 0.3) return 'dirt';
    if (this.forest(x, z) > 0.35) return 'forest';
    // the sandy crest of the hill and the cuttings by the forest roads
    const hd = Math.hypot((x - T.hill.x) * 0.72, (z - T.hill.z) * 1.3);
    if ((hd < 120 && fbm(x / 35, z / 35, 313, 2) > 0.05) || rd.d < 1.5) return 'sand';
    if (this.farmland(x, z) > 0.5) {
      const v = fbm(x / 70, z / 70, 317, 2);
      return v > 0.15 ? 'fieldA' : v > -0.15 ? 'fieldB' : 'fieldC';
    }
    return h > 0 ? 'grass' : 'mud';
  },
  forest(x, z) {
    if (roadEdgeDistance(TM_ROADS, x, z).d < 6) return 0;
    for (const [px, pz, r] of TM_PADS) if (Math.hypot(x - px, z - pz) < r + 34) return 0;
    // the brigade's clearing in the forest (room for the tanks and lorries under the edge of the trees)
    if (Math.hypot((x - T.polishBase.x) * 0.8, z - T.polishBase.z) < 75) return 0;
    if (townMask(x, z) > 0.05) return 0;
    if (Math.abs(z - T.dipZ(x)) < 40) {
      // only alders and willows in clumps along the meadow
      return 0.55 * smoothstep(0.35, 0.55, fbm(x / 60, z / 60, 319, 2));
    }
    const n = 0.85 + 0.15 * fbm(x / 200, z / 200, 321, 3);
    // the Roztocze forest north of the open ground (the brigade's clearing cut out round its base)
    const edge = T.forestEdgeZ(x);
    const north = smoothstep(edge + 25, edge - 25, z);
    // forests closing in on both flanks (the open ground is a funnel toward the town)
    const westX = -500 + 60 * Math.sin(z / 140);
    const west = smoothstep(westX + 40, westX - 40, x) * (1 - smoothstep(120, 220, z));
    const eastX = 470 + 50 * Math.sin(z / 120 + 1);
    const east = smoothstep(eastX - 40, eastX + 40, x) * (1 - smoothstep(60, 180, z));
    // pine copses on the hill's north-west slope and its north-east spur
    const copse1 = 1 - smoothstep(35, 70, Math.hypot((x + 140) * 0.8, z + 120));
    const copse2 = 1 - smoothstep(30, 62, Math.hypot(x - 215, (z + 190) * 0.9));
    // the wood south of the German assembly area
    const south = smoothstep(720, 760, z + 30 * Math.sin(x / 90));
    return clamp(Math.max(north, west, east, copse1, copse2, south) * n, 0, 1);
  },
  farmland(x, z) {
    if (townMask(x, z) > 0.3) return 0;
    if (Math.abs(z - T.dipZ(x)) < 45) return 0;
    if (Math.hypot((x - T.hill.x) * 0.72, (z - T.hill.z) * 1.3) < 135) return 0; // sandy crest: grass and juniper
    return 0.9 * (1 - this.forest(x, z));
  },
  urban(x, z) {
    const R = T.rynek;
    const sq = rectMask(x, z, R.x, R.z, R.hx, R.hz, 6);
    return Math.max(0.85 * sq, 0.3 * townMask(x, z) * smoothstep(-1, 6, -roadEdgeDistance(TM_ROADS, x, z).d + 6));
  },
  roads: T.roads,
  typedRoads: TM_ROADS,
  rails: [],
  lakes: [],
};
