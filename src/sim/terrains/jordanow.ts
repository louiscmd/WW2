// =============================================================================================
// JORDANÓW, 1-2 SEPTEMBER 1939. The 10th Cavalry Brigade (motorised, Col. Stanisław Maczek) held the
// Wysoka heights and the pass of the road from Slovakia above Jordanów against the German 2nd Panzer Division.
// A compact, fictionalised version of the ground (not a survey) in the Beskid foothills: from the south, the
// valley where the Germans assemble; the road climbing in bends to the saddle of the Wysoka pass between
// Wysoka hill (west, the highest point, wooded flanks) and a wooded ridge to the east; the long north slope of
// strip fields and copses falling to the Skawa valley; Jordanów on its terrace in the valley with the market
// square, the church and the railway station on the Chabówka-Sucha line; the Skawa bending round the west of
// the town. X = east, Z = south: the Germans come from the SOUTH (positive z).
// =============================================================================================
import { clamp, fbm, lerp, smoothstep, valueNoise } from '../../core/math';
import { pl, rectMask, roadEdgeDistance } from '../terrain';
import type { Road, TerrainDef, Vec2 } from '../terrain';

export const JORDANOW = {
  /** German assembly area in the valley south of the pass (2nd Panzer Division). */
  germanBase: { x: 20, z: 690 },
  /** Brigade rear north of the town, on the road to Myślenice. */
  polishBase: { x: -40, z: -700 },
  /** The saddle of the Wysoka pass, where the road crests. */
  pass: { x: 40, z: 250 },
  /** Top of Wysoka hill. */
  wysoka: { x: -250, z: 40 },
  /** The wooded ridge east of the pass. */
  eastRidge: { x: 360, z: 190 },
  /** Jordanów market square (rynek): centre and half sizes; the house fronts stand on its edges. */
  market: { x: 40, z: -410, hx: 36, hz: 30 },
  /** The parish church on its low rise east of the road, south-east of the square (tower to the west). */
  church: { x: 150, z: -352 },
  /** Wysoka village: farms along the lane on the north slope of the hill. */
  wysokaVillage: { x: -300, z: -160 },
  /** Ground level of the town terrace. */
  townLevel: 9,
  /** Spawn points and zone centres (src/game/battles/jordanow.ts): flat pads, kept clear by the map. */
  spawns: {
    de_fob: { x: -20, z: 345 },
    de_fob2: { x: -80, z: -90 },
    pl_pass: { x: 60, z: 175 },
    pl_hill: { x: -270, z: -60 },
    pl_town: { x: 100, z: -474 },
  },
  /** The Skawa, bending round the west of the town (centre line). */
  skawa: pl([-900, -300], [-640, -360], [-470, -450], [-400, -600], [-395, -760], [-430, -900]),
  skawaHalfWidth: 13,
  /** The Chabówka-Sucha railway along the valley north of the square. */
  rail: pl([-330, -900], [-250, -700], [-120, -590], [60, -560], [250, -542], [450, -505], [900, -440]),
  /** Crest line of the range (x ascending): [x, z, height above the valley]. Saddle at the pass. */
  spine: [
    [-900, -80, 38], [-700, -60, 42], [-450, -10, 52], [-250, 40, 62], [-80, 170, 50], [40, 250, 38],
    [200, 240, 48], [360, 190, 58], [560, 140, 48], [900, 170, 44],
  ] as [number, number, number][],
  roads: [] as Vec2[][],
};

/** The main road: from the German side up the bends to the pass, down to the town, through the square, north. */
const MAIN = pl(
  [30, 1300], [20, 690], [-30, 600], [-55, 520], [5, 445], [85, 385], [72, 320], [40, 250], [22, 175], [-15, 95], [25, 5],
  [75, -85], [62, -185], [42, -285], [40, -380], [40, -440], [22, -500], [6, -568], [-18, -640], [-40, -700], [-75, -1300],
);

const JD_ROADS: Road[] = [
  { kind: 'dirt', width: 5.5, points: MAIN },
  // the lane from the square west and up the north slope through Wysoka village to the hill top
  { kind: 'dirt', width: 4, points: pl([4, -410], [-90, -385], [-190, -305], [-280, -190], [-355, -105], [-345, -20], [-275, 30]) },
  // the track along the ridge from the hill top to the road below the pass
  { kind: 'dirt', width: 3.5, points: pl([-250, 40], [-160, 100], [-70, 165], [22, 175]) },
  // the road east out of the square
  { kind: 'dirt', width: 4.5, points: pl([76, -410], [200, -402], [330, -378], [520, -330], [900, -300]) },
  // church lane (cobbled) from the road to the churchyard gate
  { kind: 'cobble', width: 4.5, points: pl([42, -352], [124, -352]) },
  // station road (cobbled) from the road to the station forecourt
  { kind: 'cobble', width: 5, points: pl([25, -490], [100, -506], [175, -514]) },
  // the valley lane on the German side
  { kind: 'dirt', width: 4, points: pl([-900, 650], [-400, 625], [20, 660], [380, 600], [900, 630]) },
];
JORDANOW.roads = JD_ROADS.map((r) => r.points);

/** Polyline x at z (the polyline runs monotonically in z). */
function polyX(pts: Vec2[], z: number): number {
  const asc = pts[0].z < pts[pts.length - 1].z;
  const p = asc ? pts : [...pts].reverse();
  if (z <= p[0].z) return p[0].x;
  for (let i = 0; i + 1 < p.length; i++) {
    const a = p[i], c = p[i + 1];
    if (z >= a.z && z <= c.z) return a.x + ((c.x - a.x) * (z - a.z)) / (c.z - a.z || 1);
  }
  return p[p.length - 1].x;
}

const MAIN_DESC = [...MAIN].reverse();
/** x of the main road at z. */
export function jordanowRoadX(z: number): number {
  return polyX(MAIN_DESC, z);
}

/** z of the railway at x. */
export function jordanowRailZ(x: number): number {
  const p = JORDANOW.rail;
  if (x <= p[0].x) return p[0].z;
  for (let i = 0; i + 1 < p.length; i++) {
    const a = p[i], c = p[i + 1];
    if (x >= a.x && x <= c.x) return a.z + ((c.z - a.z) * (x - a.x)) / (c.x - a.x);
  }
  return p[p.length - 1].z;
}

/** Crest of the range at x: its z and its height above the valley. */
export function jordanowSpine(x: number): { z: number; a: number } {
  const s = JORDANOW.spine;
  if (x <= s[0][0]) return { z: s[0][1], a: s[0][2] };
  for (let i = 0; i + 1 < s.length; i++) {
    const a = s[i], c = s[i + 1];
    if (x >= a[0] && x <= c[0]) {
      const t = smoothstep(0, 1, (x - a[0]) / (c[0] - a[0]));
      return { z: lerp(a[1], c[1], (x - a[0]) / (c[0] - a[0])), a: lerp(a[2], c[2], t) };
    }
  }
  const l = s[s.length - 1];
  return { z: l[1], a: l[2] };
}

const bell = (u: number): number => (u >= 1 ? 0 : (1 - u * u) * (1 - u * u));

/** 0..1: how high up the range a point is (1 on the crest). */
export function jordanowRidge(x: number, z: number): number {
  const s = jordanowSpine(x);
  const dz = z - s.z;
  return bell(Math.abs(dz) / (dz < 0 ? 520 : 430));
}

function lineDist(line: Vec2[], x: number, z: number): { d: number; px: number; pz: number } {
  let best = Infinity, px = x, pz = z;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1];
    const vx = b.x - a.x, vz = b.z - a.z;
    const t = clamp(((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz), 0, 1);
    const qx = a.x + vx * t, qz = a.z + vz * t;
    const d = Math.hypot(qx - x, qz - z);
    if (d < best) {
      best = d;
      px = qx;
      pz = qz;
    }
  }
  return { d: best, px, pz };
}

/** Distance from a point to the Skawa centre line. */
export function skawaDistance(x: number, z: number): number {
  return lineDist(JORDANOW.skawa, x, z).d;
}

/** Elliptical distance from the town centre (the terrace). */
export function townDistance(x: number, z: number): number {
  return Math.hypot((x - 50) / 1.3, z + 430);
}

function jordanowRaw(x: number, z: number): number {
  const J = JORDANOW;
  let h = 8 + 3 * fbm(x / 500, z / 500, 301, 3);
  // the valley on the German side lies higher (the ground rises toward the Tatra foothills)
  h += 9 * smoothstep(250, 700, z);
  // the range: a long north slope to the Skawa valley, a shorter, steeper south slope
  const s = jordanowSpine(x);
  const dz = z - s.z;
  const r = bell(Math.abs(dz) / (dz < 0 ? 520 : 430));
  h += s.a * (0.92 + 0.16 * fbm(x / 300, z / 300, 303, 3)) * r;
  // Wysoka's dome, the east ridge's top
  h += 9 * bell(Math.hypot(x - J.wysoka.x, z - J.wysoka.z) / 240);
  h += 6 * bell(Math.hypot(x - J.eastRidge.x, z - J.eastRidge.z) / 210);
  // spurs and hollows on the slopes, small unevenness everywhere
  h += 5 * fbm(x / 220, z / 220, 307, 3) * smoothstep(0.05, 0.4, r) + 1.2 * fbm(x / 70, z / 70, 309, 2);
  // the town on its terrace above the river, the church on a low rise
  h = lerp(J.townLevel + 0.8 * fbm(x / 120, z / 120, 311, 2), h, smoothstep(170, 330, townDistance(x, z)));
  h += 3 * bell(Math.hypot(x - J.church.x, z - J.church.z) / 85);
  // the Skawa: a flat flood plain, then the channel
  const dr = skawaDistance(x, z);
  h = lerp(2.4, h, smoothstep(25, 230, dr));
  if (dr < J.skawaHalfWidth + 6) h = lerp(-2.2, Math.min(h, 2.4), smoothstep(J.skawaHalfWidth - 4, J.skawaHalfWidth + 6, dr));
  return h;
}

interface Bed { line: Vec2[]; half: number; bx0: number; bx1: number; bz0: number; bz1: number }
const BEDS: Bed[] = [...JD_ROADS.map((r) => ({ line: r.points, half: r.width / 2 })), { line: JORDANOW.rail, half: 2.4 }].map((b) => ({
  ...b,
  bx0: Math.min(...b.line.map((p) => p.x)) - 12, bx1: Math.max(...b.line.map((p) => p.x)) + 12,
  bz0: Math.min(...b.line.map((p) => p.z)) - 12, bz1: Math.max(...b.line.map((p) => p.z)) + 12,
}));

/** Roads and the railway get a level bed across the slope (cut on the uphill side, fill on the downhill). */
function jordanowBedded(x: number, z: number): number {
  let h = jordanowRaw(x, z);
  for (const b of BEDS) {
    if (x < b.bx0 || x > b.bx1 || z < b.bz0 || z > b.bz1) continue;
    const q = lineDist(b.line, x, z);
    const k = 1 - smoothstep(b.half + 1, b.half + 7, q.d);
    if (k > 0) h = lerp(h, Math.max(jordanowRaw(q.px, q.pz), 0.6), k);
  }
  return h;
}

/** Flat pads (spawns, zone centres, the gun line): [x, z, flat radius]. */
const JD_PADS: [number, number, number][] = [
  [JORDANOW.germanBase.x, JORDANOW.germanBase.z, 26], [JORDANOW.polishBase.x, JORDANOW.polishBase.z, 26],
  ...Object.values(JORDANOW.spawns).map((p): [number, number, number] => [p.x, p.z, 15]),
  [JORDANOW.pass.x, JORDANOW.pass.z, 18], [JORDANOW.wysoka.x, JORDANOW.wysoka.z, 16],
];
const padH: number[] = [];

export const jordanowTerrain: TerrainDef = {
  id: 'jordanow',
  name: 'Wysoka pass above Jordanów',
  minX: -800, maxX: 800, minZ: -800, maxZ: 800,
  cell: 8,
  waterLevel: 0,
  margin: 2400,
  horizon: 12000,
  sandyShore: false,
  height(x, z) {
    let h = jordanowBedded(x, z);
    for (let i = 0; i < JD_PADS.length; i++) {
      const [px, pz, r] = JD_PADS[i];
      const pd = Math.hypot(x - px, z - pz);
      if (pd >= r * 2.5) continue;
      if (padH[i] === undefined) padH[i] = jordanowBedded(px, pz);
      h = lerp(padH[i], h, smoothstep(r, r * 2.5, pd));
    }
    return h;
  },
  surface(x, z, h) {
    if (h < 0.9) return 'mud';
    if (roadEdgeDistance(JD_ROADS, x, z).d < 0) return 'road';
    if (lineDist(JORDANOW.rail, x, z).d < 2.6) return 'dirt'; // ballast
    if (this.forest(x, z) > 0.35) return 'forest';
    if (this.farmland(x, z) > 0.5) {
      // Beskid strip fields: long narrow strips running up and down the slope, each its own crop
      const strip = Math.floor((x + 10 * fbm(x / 160, z / 160, 315, 2)) / 13);
      const v = valueNoise(strip * 0.731, Math.floor(z / 170) + 0.5, 317);
      return v > 0.35 ? 'fieldA' : v > -0.1 ? 'fieldB' : v > -0.5 ? 'fieldC' : 'grass';
    }
    return 'grass';
  },
  forest(x, z) {
    const J = JORDANOW;
    if (skawaDistance(x, z) < 40 || townDistance(x, z) < 300) return 0;
    if (roadEdgeDistance(JD_ROADS, x, z).d < 6 || lineDist(J.rail, x, z).d < 14) return 0;
    for (const [px, pz, r] of JD_PADS) if (Math.hypot(x - px, z - pz) < r + 35) return 0;
    // the meadows of the saddle (the fields of fire of the pass) and the cleared top of Wysoka
    if (Math.hypot((x - J.pass.x) * 0.8, z - J.pass.z) < 140) return 0;
    if (Math.hypot(x - J.wysoka.x, z - J.wysoka.z) < 80) return 0;
    if (Math.hypot((x - J.wysokaVillage.x) * 1.4, z - J.wysokaVillage.z) < 150) return 0;
    if (Math.abs(z - 630) < 90 && Math.abs(x) < 520) return 0; // the valley farms on the German side
    const r = jordanowRidge(x, z);
    const n = fbm(x / 260, z / 260, 321, 3);
    // the crest of the range is wooded (beech and fir) with ragged edges; the east ridge and Wysoka's west flank
    // more widely; a wood on Wysoka's south-east shoulder above the ridge track; the slopes below are fields
    let f = smoothstep(0.72, 0.86, r + 0.2 * n);
    f = Math.max(f, smoothstep(170, 260, x) * smoothstep(0.45, 0.62, r + 0.15 * n));
    f = Math.max(f, smoothstep(-340, -430, x) * smoothstep(0.32, 0.5, r + 0.15 * n));
    f = Math.max(f, 1 - smoothstep(70, 125, Math.hypot(x + 165, (z - 150) * 1.3) + 30 * n));
    // copses and shelter belts on the lower slopes
    const copse = smoothstep(0.42, 0.56, fbm(x / 150, z / 150, 323, 3)) * 0.8;
    return clamp(Math.max(f, copse) * (0.85 + 0.15 * fbm(x / 90, z / 90, 325, 2)), 0, 1);
  },
  farmland(x, z) {
    if (skawaDistance(x, z) < 70 || townDistance(x, z) < 150) return 0;
    if (roadEdgeDistance(JD_ROADS, x, z).d < 2) return 0;
    // hay meadows high on the range
    if (jordanowRidge(x, z) > 0.8) return 0.2;
    return 0.88 * (1 - this.forest(x, z));
  },
  urban(x, z) {
    const M = JORDANOW.market;
    return Math.max(
      0.6 * rectMask(x, z, M.x, M.z, M.hx - 2, M.hz - 2, 6),
      0.35 * rectMask(x, z, 130, -508, 60, 12, 8, -0.05),
      0.2 * rectMask(x, z, M.x, M.z, 110, 90, 30),
    );
  },
  roads: JORDANOW.roads,
  typedRoads: JD_ROADS,
  rails: [JORDANOW.rail],
  lakes: [],
};
