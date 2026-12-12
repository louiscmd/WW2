// Second Battle of El Alamein, first light on 24 October 1942 (Operation Lightfoot): Miteirya Ridge.
// The British Eighth Army (XXX Corps: the 51st Highland and 2nd New Zealand Divisions, the sappers of the 10th
// Armoured Division sweeping the Boat, Bottle and Hat lanes) against the German-Italian line of the Panzerarmee
// Afrika (the 164th Light Afrika Division and Italian battalions of the Trento Division in the forward posts).
//
// A compact version of the ground (not a survey). From the east: the British assembly area with its lorries,
// carriers and the regimental aid post; the start line, a white tape across the desert with hurricane lamps; three
// swept lanes running west, each taped on both edges and lit by lamps in petrol tins showing the lane's sign, the
// sappers' piles of lifted Teller mines beside them; the forward minefield belt (a single strand of wire on pickets
// at its edges, the Axis' "Achtung Minen" boards on their own side); the outpost line in rock sangars and slit
// trenches (the ground is too hard to dig deep), machine guns, mortars, an observation post; open gravel desert
// with low hummocks, rock outcrops, camel-thorn scrub, shell holes of the barrage, the shallow deir (a sandy bowl
// where a supply column was caught) and the dry wadi on the south flank; the main belt, the Devil's Gardens, in
// front of the strongpoint: wire, a zig-zag trench, the 88 in its pit, Pak 38s, MG nests, dugouts, a dug-in Panzer
// III knocked out by the barrage; a thin belt at the foot of the ridge; Miteirya Ridge, a long swell of rock and
// gravel with sangars and MG nests along the crest, the trig cairn, the Shermans of the 9th Armoured Brigade burning
// on its forward slope; the Axis reserve in the hollow behind it. Along the north edge: the desert track and the
// telegraph line, the railway on its low bank with the Tel el Eisa halt and its water tower, and the coast road.
//
// Coordinates: x = east, z = south (the British come from the east). Layout in src/sim/terrains/alamein.ts.
import {
  BoxGeometry, CanvasTexture, CylinderGeometry, DodecahedronGeometry, DoubleSide, IcosahedronGeometry, MeshStandardMaterial, PlaneGeometry,
  SRGBColorSpace, Vector3,
} from 'three';
import { Faction } from '../../sim/ballistics';
import type { Vec2 } from '../../sim/terrain';
import { ALAMEIN, AXIS_GAPS, BELTS, LANE_HALF, LANES, laneDist, mined, polyDist, RISES } from '../../sim/terrains/alamein';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { World } from '../world';
import { crates, EmplacementDef, gunNest, MapLayout, railway } from './common';
import { crater, fieldKitchen } from './kock';
import { poles } from './railwayTown';

const A = ALAMEIN;
const EAST: Vec2 = { x: 2000, z: 0 };
const WEST: Vec2 = { x: -2000, z: 0 };

/** Desert colours. */
const STONE = [0x938469, 0x877a62, 0x7c725d, 0x9d8f72, 0x82775f];
const KHAKI_VEH = 0xb7a47c; // British light stone (desert scheme)
const AXIS_VEH = 0xa8915f; // Afrika Korps sand yellow over grey
const BURNT = 0x2c2724;
const RUST = 0x5b3b27;

/**
 * Knocked-out tanks (the battle script places them as burning or burnt-out wrecks): tank id, position, yaw of the hull
 * (tank yaw) and the turret's traverse.
 */
export const alameinWrecks: { id: string; faction: Faction; x: number; z: number; yaw: number; turret: number; burning: boolean }[] = [];

/** Fires and smoke of burning lorries and dumps (lit by the battle script). */
export const alameinFires: { x: number; z: number; fire: boolean }[] = [];

const KEEP: { x: number; z: number; r: number }[] = [
  { ...A.britishBase, r: 30 }, { ...A.britishNorth, r: 18 }, { ...A.britishSouth, r: 18 }, { ...A.axisBase, r: 30 },
  ...Object.values(A.spawns).map((p) => ({ ...p, r: 13 })),
  ...Object.values(A.zones).map((p) => ({ ...p, r: 9 })),
];
function clearOf(x: number, z: number, margin = 0): boolean {
  return KEEP.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + margin);
}

/** Distance from a point to the nearest road centre line. */
function roadDist(x: number, z: number): number {
  let best = Infinity;
  for (const line of A.roads) best = Math.min(best, polyDist(line, x, z));
  return best;
}

function inFootprint(b: Builder, x: number, z: number, m: number): boolean {
  return b.footprints.some(([fx, fz, fw, fd, yaw]) => {
    const dx = x - fx, dz = z - fz, c = Math.cos(yaw), s = Math.sin(yaw);
    return Math.abs(dx * c - dz * s) < fw / 2 + m && Math.abs(dx * s + dz * c) < fd / 2 + m;
  });
}

/** Free ground for a prop: off the roads and lanes, the spawn pads, other props, and (unless allowed) the minefields. */
function freeSpot(b: Builder, x: number, z: number, road = 5, margin = 3, inMines = false): boolean {
  if (x < -790 || x > 790 || z < -790 || z > 790) return false;
  if (inFireLane(x, z)) return false;
  return roadDist(x, z) > road && clearOf(x, z, margin) && !inFootprint(b, x, z, 1.2) && (inMines || !mined(x, z));
}

/** Yaw that turns a model's local -z (its front) toward a point. */
function yawToward(x: number, z: number, t: Vec2): number {
  return Math.atan2(-(t.x - x), -(t.z - z));
}

/** Local frame helper: a point (lx to the right, lz forward along local -z... here +z) of an object at (x, z) turned by yaw. */
function frame(x: number, z: number, yaw: number): (lx: number, lz: number) => [number, number] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
}

/** As frame, with a height: [x, y, z] for the (x, y, z) arguments of the builder's primitives. */
function frame3(x: number, z: number, yaw: number): (lx: number, lz: number, y: number) => [number, number, number] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (lx, lz, y) => [x + lx * c + lz * s, y, z - lx * s + lz * c];
}

const pick = <T>(b: Builder, list: T[]): T => list[Math.floor(b.rng.next() * list.length) % list.length];

// ------------------------------------------------------------------------------------------- painted boards

const canvasCache = new Map<string, MeshStandardMaterial>();
function canvasMat(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, emissive = 0): MeshStandardMaterial {
  const hit = canvasCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) draw(g);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  const m = new MeshStandardMaterial({ map: t, side: DoubleSide, roughness: 0.9 });
  if (emissive) {
    m.emissive.setHex(0xffffff);
    m.emissiveMap = t;
    m.emissiveIntensity = emissive;
  }
  canvasCache.set(key, m);
  return m;
}

/** The lane's sign, as the sappers painted it on the boards and cut it into the lamp tins. */
function drawSymbol(g: CanvasRenderingContext2D, lane: string, cx: number, cy: number, s: number): void {
  g.beginPath();
  if (lane === 'boat') {
    g.moveTo(cx - s, cy + s * 0.2);
    g.lineTo(cx + s, cy + s * 0.2);
    g.lineTo(cx + s * 0.6, cy + s * 0.65);
    g.lineTo(cx - s * 0.6, cy + s * 0.65);
    g.closePath();
    g.moveTo(cx - s * 0.05, cy - s);
    g.lineTo(cx - s * 0.05, cy + s * 0.1);
    g.lineTo(cx - s * 0.75, cy + s * 0.1);
    g.closePath();
  } else if (lane === 'bottle') {
    g.rect(cx - s * 0.18, cy - s, s * 0.36, s * 0.55);
    g.moveTo(cx - s * 0.18, cy - s * 0.45);
    g.lineTo(cx - s * 0.5, cy - s * 0.15);
    g.lineTo(cx - s * 0.5, cy + s);
    g.lineTo(cx + s * 0.5, cy + s);
    g.lineTo(cx + s * 0.5, cy - s * 0.15);
    g.lineTo(cx + s * 0.18, cy - s * 0.45);
    g.closePath();
  } else if (lane === 'star') {
    for (let k = 0; k < 10; k++) {
      const r = k % 2 ? s * 0.42 : s, a = -Math.PI / 2 + (k * Math.PI) / 5;
      if (k === 0) g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      else g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    g.closePath();
  } else if (lane === 'moon') {
    // a crescent: the full disc less a disc set off to the right
    g.arc(cx, cy, s * 0.9, Math.PI * 0.32, Math.PI * 1.68);
    g.arc(cx + s * 0.45, cy, s * 0.72, Math.PI * 1.55, Math.PI * 0.45, true);
    g.closePath();
  } else {
    // a bowler hat: the crown and the brim
    g.ellipse(cx, cy + s * 0.05, s * 0.55, s * 0.6, 0, Math.PI, 0);
    g.rect(cx - s * 0.55, cy, s * 1.1, s * 0.15);
    g.ellipse(cx, cy + s * 0.3, s * 1.0, s * 0.18, 0, 0, Math.PI * 2);
  }
  g.fill();
}

function laneBoardMat(lane: string, name: string): MeshStandardMaterial {
  return canvasMat(`lane-${lane}`, 128, 96, (g) => {
    g.fillStyle = '#e9e1c8';
    g.fillRect(0, 0, 128, 96);
    g.strokeStyle = '#2a2a2a';
    g.lineWidth = 4;
    g.strokeRect(3, 3, 122, 90);
    g.fillStyle = '#1e1e1e';
    drawSymbol(g, lane, 64, 38, 24);
    g.font = 'bold 20px sans-serif';
    g.textAlign = 'center';
    g.fillText(`${name.toUpperCase()} TRACK`, 64, 88);
  });
}

/** The lamp's lit face: the lane's sign cut out of the tin, the light behind it. */
function lampFaceMat(lane: string): MeshStandardMaterial {
  return canvasMat(`lamp-${lane}`, 32, 32, (g) => {
    g.fillStyle = '#1a1712';
    g.fillRect(0, 0, 32, 32);
    g.fillStyle = '#ffd38a';
    drawSymbol(g, lane, 16, 16, 11);
  }, 2.2);
}

function mineSignMat(): MeshStandardMaterial {
  return canvasMat('minen', 64, 48, (g) => {
    g.fillStyle = '#d8ccA0';
    g.fillRect(0, 0, 64, 48);
    g.fillStyle = '#141414';
    g.beginPath();
    g.arc(32, 14, 8, 0, Math.PI * 2);
    g.fill();
    g.fillRect(28, 18, 8, 6);
    g.save();
    g.translate(32, 29);
    for (const r of [0.6, -0.6]) {
      g.rotate(r);
      g.fillRect(-11, -1.5, 22, 3);
      g.rotate(-r);
    }
    g.restore();
    g.fillStyle = '#d8cca0';
    g.beginPath();
    g.arc(29, 13, 2.3, 0, Math.PI * 2);
    g.arc(35, 13, 2.3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#141414';
    g.font = 'bold 8px sans-serif';
    g.textAlign = 'center';
    g.fillText('ACHTUNG MINEN', 32, 44);
  });
}

function redCrossMat(): MeshStandardMaterial {
  return canvasMat('redcross', 64, 64, (g) => {
    g.fillStyle = '#f2efe6';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#b3201c';
    g.fillRect(24, 8, 16, 48);
    g.fillRect(8, 24, 48, 16);
  });
}

function stationSignMat(): MeshStandardMaterial {
  return canvasMat('station', 256, 48, (g) => {
    g.fillStyle = '#f0ead8';
    g.fillRect(0, 0, 256, 48);
    g.strokeStyle = '#222';
    g.lineWidth = 3;
    g.strokeRect(2, 2, 252, 44);
    g.fillStyle = '#222';
    g.font = 'bold 26px serif';
    g.textAlign = 'center';
    g.fillText('TEL EL EISA', 128, 33);
  });
}

// ------------------------------------------------------------------------------------------- ground cover

/**
 * A lump of limestone: a dodecahedron whose face normals are bent halfway toward its centre, so the low sun shades it
 * round instead of splitting each stone into hard light and dark facets.
 */
function stoneGeo(r: number): DodecahedronGeometry {
  const geo = new DodecahedronGeometry(r, 0);
  const p = geo.attributes.position, n = geo.attributes.normal;
  const v = new Vector3(), q = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    q.fromBufferAttribute(n, i).multiplyScalar(0.4).addScaledVector(v, 0.6).normalize();
    n.setXYZ(i, q.x, q.y, q.z);
  }
  return geo;
}

/** A rock outcrop: a few angular blocks of limestone half sunk in the gravel, with cover on both sides. */
function outcrop(b: Builder, x: number, z: number, size: number, cover = true): void {
  const n = 2 + Math.floor(b.rng.next() * 4);
  for (let i = 0; i < n; i++) {
    const r = size * b.rng.range(0.45, 1);
    const px = x + b.rng.range(-size, size), pz = z + b.rng.range(-size, size);
    const geo = stoneGeo(r);
    geo.scale(b.rng.range(0.9, 1.5), b.rng.range(0.45, 0.75), b.rng.range(0.8, 1.3));
    const g = b.ground(px, pz);
    b.add(geo, mat(pick(b, STONE), { roughness: 1 }), px, g + r * 0.15, pz, b.rng.range(0, 6.3), b.rng.range(-0.2, 0.2), 0);
    if (r > 0.55) b.col.addBox(px, g + r * 0.3, pz, r * 0.85, r * 0.45, r * 0.85, 0, 'brick');
  }
  if (cover && size > 0.8) {
    b.cover.push({ x: x - size - 0.9, y: b.ground(x - size - 0.9, z), z, nx: 1, nz: 0, claimedBy: -1 });
    b.cover.push({ x: x + size + 0.9, y: b.ground(x + size + 0.9, z), z, nx: -1, nz: 0, claimedBy: -1 });
  }
}

/** Camel-thorn and saltbush: low grey-green tufts, a few hand-spans high. */
function scrub(b: Builder, x: number, z: number): void {
  const r = b.rng.range(0.18, 0.45);
  const geo = new IcosahedronGeometry(r, 0);
  geo.scale(1.2, b.rng.range(0.5, 0.8), 1.1);
  b.add(geo, mat(pick(b, [0x6f6a4a, 0x7a7150, 0x5f5c40, 0x847a58]), { roughness: 1 }), x, b.ground(x, z) + r * 0.3, z, b.rng.range(0, 6));
}

// ------------------------------------------------------------------------------------------- the lanes

/** Points along a polyline every `step` m: position and unit direction. */
function along(pts: Vec2[], step: number): { x: number; z: number; ux: number; uz: number }[] {
  const out: { x: number; z: number; ux: number; uz: number }[] = [];
  // `next`: distance along the current segment of the next point
  let next = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], c = pts[i + 1];
    const len = Math.hypot(c.x - a.x, c.z - a.z), ux = (c.x - a.x) / len, uz = (c.z - a.z) / len;
    for (; next < len; next += step) out.push({ x: a.x + ux * next, z: a.z + uz * next, ux, uz });
    next -= len;
  }
  return out;
}

const TAPE = mat(0xece8dc, { roughness: 0.85, emissive: 0x2a2924 });
const PICKET = mat(0x3d3a33, { metalness: 0.4, roughness: 0.7 });
const TIN = mat(0x6d6a4f, { metalness: 0.3, roughness: 0.7 });

/** A hurricane lamp in a petrol tin on an iron picket; its lit face (the lane's sign) looks back east. */
function laneLamp(b: Builder, lane: string, x: number, z: number, faceYaw: number): void {
  const g = b.ground(x, z);
  b.add(new BoxGeometry(0.04, 0.85, 0.04), PICKET, x, g + 0.42, z);
  b.add(new BoxGeometry(0.24, 0.32, 0.24), TIN, x, g + 0.98, z, faceYaw);
  const [fx, fz] = [x + Math.sin(faceYaw) * -0.125, z + Math.cos(faceYaw) * -0.125];
  b.add(new PlaneGeometry(0.19, 0.19), lampFaceMat(lane), fx, g + 0.98, fz, faceYaw + Math.PI);
}

/**
 * The swept lanes: white tape on iron pickets along both edges, from the start line to the foot of the ridge;
 * hurricane lamps every 50-60 m on alternate edges (lit faces toward the British); boards with the lane's name and
 * sign at its head and at each belt; the sappers' piles of lifted Teller mines and their pickets beside the lane.
 */
function lanes(b: Builder): void {
  for (const l of LANES) {
    const pts = along(l.points, 10);
    let prev: { l: Vec2; r: Vec2 } | null = null;
    let lampSide = 1, sinceLamp = 0;
    for (const p of pts) {
      const nx = -p.uz, nz = p.ux;
      const left = { x: p.x + nx * LANE_HALF, z: p.z + nz * LANE_HALF }, right = { x: p.x - nx * LANE_HALF, z: p.z - nz * LANE_HALF };
      for (const e of [left, right]) b.add(new BoxGeometry(0.035, 0.5, 0.035), PICKET, e.x, b.ground(e.x, e.z) + 0.22, e.z);
      if (prev) {
        for (const [a, c] of [[prev.l, left], [prev.r, right]] as const) {
          const len = Math.hypot(c.x - a.x, c.z - a.z);
          const yaw = Math.atan2(-(c.z - a.z), c.x - a.x);
          const mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2;
          b.add(new BoxGeometry(len, 0.012, 0.05), TAPE, mx, (b.ground(a.x, a.z) + b.ground(c.x, c.z)) / 2 + 0.36, mz, yaw);
        }
      }
      prev = { l: left, r: right };
      sinceLamp += 10;
      if (sinceLamp >= 50 + (l.id === 'bottle' ? 0 : 10)) {
        sinceLamp = 0;
        lampSide = -lampSide;
        const e = lampSide > 0 ? left : right;
        laneLamp(b, l.id, e.x + nx * lampSide * 0.4, e.z + nz * lampSide * 0.4, Math.atan2(p.ux, p.uz));
      }
    }
    // boards at the lane head (by the start line) and where the lane enters each belt
    const boards: Vec2[] = [l.points[0]];
    for (const bt of BELTS) {
      const z = l.points.find((q) => Math.abs(q.x - (bt.x(q.z) + bt.half + 12)) < 40)?.z;
      if (z !== undefined) boards.push({ x: bt.x(z) + bt.half + 10, z });
    }
    for (const q of boards) {
      const zz = q.z + LANE_HALF + 2.2;
      const g = b.ground(q.x, zz);
      for (const o of [-0.4, 0.4]) b.add(new BoxGeometry(0.06, 1.5, 0.06), mat(PALETTE.woodDark), q.x, g + 0.75, zz + o);
      b.add(new PlaneGeometry(0.95, 0.72), laneBoardMat(l.id, l.name), q.x + 0.05, g + 1.35, zz, Math.PI / 2);
    }
    // the sappers' piles of lifted Teller mines and bundles of spare pickets at the edges of the lanes in the belts
    for (const p of along(l.points, 37)) {
      if (!BELTS.some((bt) => Math.abs(bt.x(p.z) - p.x) < bt.half)) continue;
      const side = b.rng.next() < 0.5 ? 1 : -1;
      const x = p.x - p.uz * side * (LANE_HALF + 1.2), z = p.z + p.ux * side * (LANE_HALF + 1.2);
      const g = b.ground(x, z);
      const n = 2 + Math.floor(b.rng.next() * 5);
      for (let i = 0; i < n; i++) b.add(new CylinderGeometry(0.16, 0.16, 0.09, 10), mat(0x4b4e3f, { metalness: 0.4 }), x + b.rng.range(-0.05, 0.05), g + 0.05 + i * 0.095, z + b.rng.range(-0.05, 0.05));
      if (b.rng.next() < 0.4) b.add(new BoxGeometry(1.3, 0.1, 0.25), PICKET, x + 0.8, g + 0.05, z, b.rng.range(0, 3));
    }
  }
}

/** The start line: a white tape on pickets right across the desert, a lamp every 80 m. */
function startLine(b: Builder): void {
  const x = A.startLineX;
  for (let z = -790; z < 790; z += 10) {
    const g0 = b.ground(x, z), g1 = b.ground(x, z + 10);
    b.add(new BoxGeometry(0.035, 0.5, 0.035), PICKET, x, g0 + 0.22, z);
    b.add(new BoxGeometry(0.05, 0.012, 10), TAPE, x, (g0 + g1) / 2 + 0.36, z + 5);
    if (Math.round(z) % 80 === 0) {
      const lane = laneDist(x, z).lane || 'bottle';
      laneLamp(b, lane, x + 0.6, z, Math.PI / 2);
    }
  }
}

/**
 * The edges of the minefield belts: a single strand of wire on angle-iron pickets (open at the lanes and the Axis
 * gaps), "Achtung Minen" boards along the Axis (west) edge facing their own men; a few mines lie exposed where the
 * wind has scoured the sand off them.
 */
function beltEdges(b: Builder): void {
  const WIRE = mat(0x34322e, { metalness: 0.6 });
  for (const bt of BELTS) {
    for (const side of [-1, 1]) {
      let prev: Vec2 | null = null;
      for (let z = -796; z <= 796; z += 8) {
        const x = bt.x(z) + side * bt.half;
        const open = laneDist(x, z).d < LANE_HALF + 1.5 || AXIS_GAPS.some((g) => g.belt === bt.id && Math.abs(z - g.z) < g.half + 1);
        if (open) { prev = null; continue; }
        const g = b.ground(x, z);
        b.add(new BoxGeometry(0.04, 0.95, 0.04), PICKET, x, g + 0.45, z, 0, b.rng.range(-0.08, 0.08), 0);
        if (prev) {
          const len = Math.hypot(x - prev.x, z - prev.z);
          b.add(new BoxGeometry(0.015, 0.015, len), WIRE, (x + prev.x) / 2, (g + b.ground(prev.x, prev.z)) / 2 + 0.75, (z + prev.z) / 2, Math.atan2(x - prev.x, z - prev.z));
        }
        prev = { x, z };
        if (side < 0 && Math.round(z) % 48 === 0) {
          const sx = x - 1.2;
          const sg = b.ground(sx, z);
          b.add(new BoxGeometry(0.07, 1.2, 0.07), mat(PALETTE.woodDark), sx, sg + 0.55, z);
          b.add(new PlaneGeometry(0.62, 0.46), mineSignMat(), sx - 0.05, sg + 1.0, z, -Math.PI / 2 + b.rng.range(-0.15, 0.15));
        }
      }
    }
    // exposed mines: Teller mines (anti-tank, a man's weight does not set them off) and the prongs of S-mines
    const n = Math.round(bt.half * 1.6);
    for (let i = 0; i < n; i++) {
      const z = b.rng.range(-780, 780), x = bt.x(z) + b.rng.range(-bt.half + 3, bt.half - 3);
      if (!mined(x, z)) continue;
      const g = b.ground(x, z);
      if (b.rng.next() < 0.6) b.add(new CylinderGeometry(0.16, 0.16, 0.08, 10), mat(0x50523f, { metalness: 0.4 }), x, g + 0.02, z, 0, b.rng.range(-0.2, 0.2), 0);
      else for (let k = 0; k < 3; k++) b.add(new BoxGeometry(0.012, 0.06, 0.012), PICKET, x + k * 0.02, g + 0.03, z);
    }
  }
}

// ------------------------------------------------------------------------------------------- positions

/** Hessian sandbags of the desert, three shades (a material each, so they merge into few draws). */
const BAG = [0x8f7d5c, 0x9a8763, 0x857454].map((c) => mat(c, { roughness: 1 }));

/**
 * A sandbag wall from a to b like Builder.sandbags (the same colliders and cover points), but drawn bag by bag: courses
 * of filled bags laid in a stretcher bond, each a little askew, instead of one plain block per segment.
 */
function bags(b: Builder, ax: number, az: number, bx: number, bz: number, threat: Vec2 | null, height = 1.05): void {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.1) return;
  const yaw = Math.atan2(-(bz - az), bx - ax);
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  const n = Math.max(1, Math.ceil(len / 1.2));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    b.col.addBox(x, b.ground(x, z) - 0.1 + height / 2, z, len / n / 2 + 0.025, height / 2, 0.35, yaw, 'sandbag');
    // draw from the map's generator exactly as Builder.sandbags does (tint, yaw), so the rest of the layout and the
    // balance tuned on it stay the same; the bags' own jitter comes from a hash of the wall's position
    b.rng.range(0.9, 1.08);
    b.rng.range(-0.03, 0.03);
  }
  let seed = (Math.imul(Math.round(ax * 10), 73856093) ^ Math.imul(Math.round(az * 10), 19349663)) >>> 0;
  const rnd = (lo: number, hi: number): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return lo + (hi - lo) * (seed / 4294967296);
  };
  const courses = Math.max(2, Math.round(height / 0.2)), bh = height / courses;
  for (let c = 0; c < courses; c++) {
    const per = Math.max(1, Math.round(len / 0.6)), bl = len / per;
    for (let i = c % 2 ? -0.5 : 0; i < per; i++) {
      const s0 = Math.max(0, i * bl), s1 = Math.min(len, (i + 1) * bl);
      if (s1 - s0 < 0.2) continue;
      const m = (s0 + s1) / 2, x = ax + ux * m, z = az + uz * m;
      const top = c === courses - 1;
      b.add(new BoxGeometry(s1 - s0 - 0.03, bh * (top ? 0.9 : 1.02), 0.62 - c * 0.04), BAG[Math.floor(rnd(0, BAG.length)) % BAG.length],
        x, b.ground(x, z) - 0.1 + bh * (c + 0.5), z, yaw + rnd(-0.06, 0.06), rnd(-0.04, 0.04), rnd(-0.05, 0.05));
    }
  }
  if (threat) {
    let nx = -uz, nz = ux;
    if ((threat.x - (ax + bx) / 2) * nx + (threat.z - (az + bz) / 2) * nz < 0) { nx = -nx; nz = -nz; }
    for (let d = 0.8; d < len; d += 2.2) {
      const x = ax + ux * d - nx * 0.75, z = az + uz * d - nz * 0.75;
      b.cover.push({ x, y: b.ground(x, z), z, nx, nz, claimedBy: -1 });
    }
  }
}

/** A rock sangar: a horseshoe of piled stones a metre high, open at the back (the ground is too hard to dig). */
function sangar(b: Builder, x: number, z: number, threat: Vec2, r = 1.5): void {
  const base = Math.atan2(threat.x - x, threat.z - z);
  for (let i = 0; i < 7; i++) {
    const a = base + ((i - 3) / 3) * 1.75;
    const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
    const g = b.ground(px, pz);
    const w = b.rng.range(0.9, 1.3), h = b.rng.range(0.7, 0.95);
    // the collider is the wall's block; what shows is the pile itself: a course of big flat-bottomed stones
    // and smaller ones heaped on them, each its own lump of limestone, never a dressed block
    b.col.addBox(px, g - 0.15 + h / 2, pz, w / 2, h / 2, 0.35, -a, 'brick');
    const tx = Math.cos(a), tz = -Math.sin(a);
    for (let k = 0; k < 3; k++) {
      const s = (k - 1) * w * 0.34 + b.rng.range(-0.08, 0.08), rr = b.rng.range(0.26, 0.36);
      const geo = stoneGeo(rr);
      geo.scale(b.rng.range(1.1, 1.5), b.rng.range(0.7, 1.0), b.rng.range(0.9, 1.2));
      const sx = px + tx * s, sz = pz + tz * s;
      b.add(geo, mat(pick(b, STONE), { roughness: 1 }), sx, b.ground(sx, sz) + rr * 0.45, sz, -a + b.rng.range(-0.5, 0.5), b.rng.range(-0.25, 0.25), b.rng.range(-0.2, 0.2));
    }
    for (let k = 0; k < 2; k++) {
      if (k === 1 && b.rng.next() < 0.4) continue;
      const s = (k - 0.5) * w * 0.4 + b.rng.range(-0.1, 0.1), rr = b.rng.range(0.18, 0.26);
      const geo = stoneGeo(rr);
      geo.scale(b.rng.range(1.1, 1.6), b.rng.range(0.6, 0.85), b.rng.range(0.9, 1.3));
      const sx = px + tx * s, sz = pz + tz * s;
      b.add(geo, mat(pick(b, STONE), { roughness: 1 }), sx, g + h - 0.38 + rr * 0.3, sz, b.rng.range(0, 6.3), b.rng.range(-0.3, 0.3), b.rng.range(-0.3, 0.3));
    }
  }
  const l = Math.hypot(threat.x - x, threat.z - z) || 1;
  b.cover.push({ x, y: b.ground(x, z), z, nx: (threat.x - x) / l, nz: (threat.z - z) / l, claimedBy: -1 });
}

/** A slit trench in the gravel: a shallow scrape with a parapet of sandbags and stones toward the threat. */
function slitTrench(b: Builder, x: number, z: number, threat: Vec2, len = 3.6): void {
  const dx = threat.x - x, dz = threat.z - z, l = Math.hypot(dx, dz) || 1;
  const nx = dx / l, nz = dz / l, tx = -nz, tz = nx;
  bags(b, x + nx * 0.9 - tx * len / 2, z + nz * 0.9 - tz * len / 2, x + nx * 0.9 + tx * len / 2, z + nz * 0.9 + tz * len / 2, threat, 0.6);
  b.add(new BoxGeometry(len, 0.04, 0.9), mat(0x5d4f3a), x, b.ground(x, z) + 0.02, z, Math.atan2(-tz, tx));
}

/** A covered dugout: a roof of timber, corrugated iron and sandbags just above the ground, the steps at the back. */
function dugout(b: Builder, x: number, z: number, yaw: number, mast = false): void {
  const at = frame(x, z, yaw), at3 = frame3(x, z, yaw);
  const g = b.ground(x, z);
  b.footprint(x, z, 5.4, 4.2, yaw);
  b.box(x, g - 0.2, z, 5, 0.75, 3.8, yaw, 0x7d6d52, 'earth', { params: { roughness: 1 } });
  b.box(x, g + 0.5, z, 4.6, 0.12, 3.4, yaw, 0x6b6558, null, { params: { metalness: 0.3 } });
  for (let i = -1; i <= 1; i++) b.box(...at3(i * 1.4, 0, g + 0.6), 1.3, 0.28, 3.2, yaw, PALETTE.sandbag, null);
  // the entrance steps behind, a blanket hung as a gas curtain
  const [ex, ez] = at(0, 2.6);
  bags(b, ...at(-1, 2.2), ...at(-1, 3.6), null, 0.6);
  bags(b, ...at(1, 2.2), ...at(1, 3.6), null, 0.6);
  b.add(new BoxGeometry(0.9, 0.8, 0.04), mat(0x4e4a3c), ex, g + 0.1, ez, yaw);
  b.cylinder(...at3(1.6, -1, g + 0.6), 0.06, 0.06, 0.8, 0x2a2826, null, 6);
  if (mast) {
    const [mx, mz] = at(-2.2, 0.5);
    b.cylinder(mx, g, mz, 0.03, 0.05, 8, 0x4a4a44, null, 5);
  }
}

/**
 * An 8.8 cm Flak 36 dug in for the ground role: the cruciform platform on its levelling jacks, the pedestal, the
 * carriage side plates, the long L/56 barrel on its cradle with the recuperator above it and the kill rings the
 * crews painted near the muzzle, the breech and the equilibrator springs, the shield with its folded-back wings
 * and a slot for the barrel, the laying handwheels; a ring of sandbags round the pit.
 */
function flak88(b: Builder, x: number, z: number, toward: Vec2): void {
  const yaw = yawToward(x, z, toward);
  const at = frame(x, z, yaw), at3 = frame3(x, z, yaw);
  const g = b.ground(x, z);
  const GUN = 0x9c8658, DARK = 0x6f6143;
  const gunMat = mat(GUN, { metalness: 0.35, roughness: 0.75 });
  const darkMat = mat(DARK, { metalness: 0.4, roughness: 0.7 });
  // the platform: the long beam and the two outriggers, a jack under each end
  for (const r of [0, Math.PI / 2]) b.box(x, g, z, 7.2, 0.3, 0.55, yaw + r, 0x7d6e4c, null);
  for (const [lx, lz] of [[3.4, 0], [-3.4, 0], [0, 3.4], [0, -3.4]] as const) b.cylinder(...at3(lx, lz, g - 0.05), 0.28, 0.32, 0.25, DARK, null, 8);
  b.cylinder(x, g + 0.3, z, 0.45, 0.6, 1.0, GUN, 'steel', 10);
  // the carriage: the turntable, the side plates carrying the trunnions
  b.box(...at3(0, 0.3, g + 1.3), 1.1, 0.35, 2.4, yaw, GUN, 'steel');
  for (const e of [-1, 1]) b.add(new BoxGeometry(0.1, 0.95, 1.5), gunMat, ...at3(e * 0.5, -0.1, g + 2.05), yaw);
  // the cradle, the barrel, the muzzle, the recuperator, the breech
  const H = g + 2.05;
  b.add(new BoxGeometry(0.42, 0.42, 2.4), darkMat, ...at3(0, -0.6, H), yaw);
  b.add(new CylinderGeometry(0.075, 0.1, 4.9, 12), gunMat, ...at3(0, -3.2, H), yaw, -Math.PI / 2, 0);
  b.add(new CylinderGeometry(0.095, 0.095, 0.22, 12), darkMat, ...at3(0, -5.55, H), yaw, -Math.PI / 2, 0);
  for (let i = 0; i < 4; i++) b.add(new CylinderGeometry(0.082, 0.082, 0.045, 10), mat(0xe8e2d0), ...at3(0, -4.4 + i * 0.12, H), yaw, -Math.PI / 2, 0);
  b.add(new CylinderGeometry(0.085, 0.085, 2.3, 10), darkMat, ...at3(0, -1.3, H + 0.3), yaw, -Math.PI / 2, 0);
  b.add(new BoxGeometry(0.4, 0.4, 0.75), darkMat, ...at3(0, 1.0, H), yaw);
  b.add(new BoxGeometry(0.5, 0.06, 0.9), mat(0x4a4436), ...at3(0, 1.55, H - 0.35), yaw, 0.3, 0);
  // the equilibrators either side of the cradle
  for (const e of [-1, 1]) b.add(new CylinderGeometry(0.1, 0.1, 1.2, 10), darkMat, ...at3(e * 0.34, -0.55, g + 1.85), yaw, 0.45, 0);
  // the shield: two plates either side of the barrel slot, a strip under it, the folded-back wings, the top plate
  const S = -1.25;
  for (const e of [-1, 1]) {
    b.box(...at3(e * 0.68, S, g + 1.15), 0.95, 1.65, 0.08, yaw, GUN, 'steel');
    b.add(new BoxGeometry(0.06, 1.4, 0.85), gunMat, ...at3(e * 1.3, S + 0.32, g + 1.85), yaw + e * 0.55, 0, 0);
  }
  b.add(new BoxGeometry(0.42, 0.65, 0.08), gunMat, ...at3(0, S, g + 1.48), yaw);
  b.add(new BoxGeometry(2.3, 0.06, 0.55), gunMat, ...at3(0, S + 0.22, g + 2.82), yaw, 0.35, 0);
  // the laying handwheels and the layers' seats on the left
  for (const [lz, ly] of [[0.2, 1.75], [0.7, 1.55]] as const) b.add(new CylinderGeometry(0.17, 0.17, 0.04, 12), mat(0x2f2c26, { metalness: 0.5 }), ...at3(-0.72, lz, g + ly), yaw, 0, Math.PI / 2);
  for (const lz of [0.5, 1.1]) b.add(new BoxGeometry(0.32, 0.06, 0.3), mat(0x3a352b), ...at3(-0.95, lz, g + 1.35), yaw);
  // the pit: a ring of sandbags, waist high, the way in at the back
  for (let i = 0; i < 14; i++) {
    const a0 = (i / 14) * Math.PI * 2, a1 = ((i + 1) / 14) * Math.PI * 2;
    if (Math.abs((a0 + a1) / 2 - Math.PI) < Math.PI / 14 + 1e-6) continue;
    const [ax, az] = at(Math.sin(a0) * 5.4, -Math.cos(a0) * 5.4), [cx, cz] = at(Math.sin(a1) * 5.4, -Math.cos(a1) * 5.4);
    bags(b, ax, az, cx, cz, toward, 0.95);
  }
  // shells in their wicker cases
  for (let i = 0; i < 6; i++) b.box(...at3(3.2, 2 + i * 0.35, g), 1.0, 0.25, 0.3, yaw, 0x6c5a3a, null);
}

/** A 5 cm Pak 38 in a scrape: split trails, the low double shield, the long barrel; `knocked` lies askew. */
function pak38(b: Builder, x: number, z: number, toward: Vec2, knocked = false): void {
  const yaw = yawToward(x, z, toward) + (knocked ? 0.6 : 0);
  const at = frame(x, z, yaw), at3 = frame3(x, z, yaw);
  const g = b.ground(x, z);
  const C = knocked ? BURNT : AXIS_VEH;
  b.box(x, g + 0.45, z, 1.7, 0.95, 0.12, yaw, C, 'steel', { roll: knocked ? 0.15 : 0 });
  const [bx, bz] = at(0, -1.4);
  b.add(new CylinderGeometry(0.05, 0.07, 3.0, 8), mat(C, { metalness: 0.4 }), bx, g + 0.8, bz, yaw, -Math.PI / 2 + (knocked ? 0.25 : 0.02), 0);
  for (const e of [-1, 1]) {
    b.add(new CylinderGeometry(0.42, 0.42, 0.14, 12), mat(0x2b2a26), ...at3(e * 0.95, 0.15, g + 0.42), yaw, 0, Math.PI / 2);
    const [tx, tz] = at(e * 0.45, 1.6);
    b.add(new BoxGeometry(0.12, 0.12, 2.4), mat(C), tx, g + 0.2, tz, yaw + e * 0.25, -0.15, 0);
  }
  bags(b, ...at(-2, -1.6), ...at(2, -1.6), toward, 0.55);
}

/** A field observation post on a hummock: a stone breastwork, a scissors telescope, the telephone. */
function observationPost(b: Builder, x: number, z: number, toward: Vec2): void {
  sangar(b, x, z, toward, 1.7);
  const g = b.ground(x, z);
  const yaw = yawToward(x, z, toward);
  b.add(new CylinderGeometry(0.02, 0.02, 1.2, 5), mat(0x2f2f2a), x, g + 0.6, z);
  for (const e of [-1, 1]) b.add(new CylinderGeometry(0.03, 0.03, 0.5, 6), mat(0x3a3a33), x + Math.cos(yaw) * e * 0.18, g + 1.35, z - Math.sin(yaw) * e * 0.18, yaw, 0, e * 0.5);
  b.box(x + 0.8, g, z + 0.6, 0.3, 0.2, 0.2, yaw, 0x3a3d31, null);
}

/** A mortar pit: a ring of stones and sandbags, the 8 cm Granatwerfer 34 on its baseplate, bombs in their cases. */
function mortarPit(b: Builder, x: number, z: number): void {
  for (let i = 0; i < 7; i++) {
    const a0 = (i / 8) * Math.PI * 2 + 0.4, a1 = ((i + 1) / 8) * Math.PI * 2 + 0.4;
    bags(b, x + Math.cos(a0) * 2, z + Math.sin(a0) * 2, x + Math.cos(a1) * 2, z + Math.sin(a1) * 2, null, 0.7);
  }
  const g = b.ground(x, z);
  b.add(new BoxGeometry(0.5, 0.06, 0.5), mat(0x3a3d36), x, g + 0.05, z);
  b.add(new CylinderGeometry(0.045, 0.045, 1.15, 8), mat(0x6f6446), x, g + 0.5, z + 0.25, 0, 0.8, 0);
  for (let i = 0; i < 4; i++) b.box(x - 0.9, g, z + 0.6 - i * 0.35, 0.5, 0.25, 0.3, 0, 0x5b5236, null);
  b.cover.push({ x, y: g, z, nx: 1, nz: 0, claimedBy: -1 });
}

// ------------------------------------------------------------------------------------------- vehicles and stores

/**
 * A 3-ton lorry (a Bedford or a Chevrolet of the 8th Army, an Opel Blitz or a Lancia of the Axis): bonnet, cab, the
 * load bed with its canvas tilt; `burnt` a gutted, rusted shell on its rims, the tilt burnt off to the hoops.
 */
function lorry(b: Builder, x: number, z: number, yaw: number, colour: number, burnt: boolean): void {
  const at = frame(x, z, yaw);
  const g = b.ground(x, z) + (burnt ? -0.15 : 0);
  const body = burnt ? pick(b, [BURNT, RUST, 0x3b302a]) : colour;
  b.footprint(x, z, 2.5, 6.6, yaw);
  b.box(x, g + 0.55, z, 2.2, 0.25, 6.2, yaw, 0x2a2824, null);
  const [cx, cz] = at(0, -2.2);
  b.box(cx, g + 0.8, cz, 2.2, 1.45, 1.5, yaw, body, 'steel', { roll: burnt ? b.rng.range(-0.05, 0.05) : 0 });
  const [hx, hz] = at(0, -3.25);
  b.box(hx, g + 0.8, hz, 1.25, 0.85, 0.8, yaw, body, 'steel');
  // the radiator grille (or its burnt-out hole), the front bumper, the mudguards over the front wheels
  const at3 = frame3(x, z, yaw);
  b.add(new BoxGeometry(1.0, 0.72, 0.05), mat(burnt ? 0x1a1816 : 0x3a372f, { metalness: 0.5 }), ...at3(0, -3.67, g + 1.2), yaw);
  b.add(new BoxGeometry(2.1, 0.14, 0.14), mat(burnt ? RUST : 0x2b2925, { metalness: 0.4 }), ...at3(0, -3.78, g + 0.72), yaw);
  for (const e of [-1, 1]) {
    b.add(new BoxGeometry(0.42, 0.05, 1.15), mat(body, { metalness: 0.3 }), ...at3(e * 0.98, -2.75, g + 1.08), yaw, 0, e * -0.25);
    b.add(new BoxGeometry(0.42, 0.05, 0.5), mat(body, { metalness: 0.3 }), ...at3(e * 0.98, -3.45, g + 0.86), yaw, -0.7, 0);
    // the headlamps
    if (!burnt) b.add(new CylinderGeometry(0.11, 0.11, 0.1, 10), mat(0x2a2a26, { metalness: 0.6 }), ...at3(e * 0.6, -3.7, g + 1.62), yaw, -Math.PI / 2, 0);
  }
  // the cab: windscreen (glass, or the empty frame of a burnt cab), side windows, the roof's lip
  const glass = burnt ? mat(0x141210) : mat(PALETTE.glass);
  b.add(new BoxGeometry(1.9, 0.55, 0.04), glass, ...at3(0, -2.96, g + 1.95), yaw, 0.1, 0);
  for (const e of [-1, 1]) b.add(new BoxGeometry(0.04, 0.45, 0.8), glass, ...at3(e * 1.11, -2.2, g + 1.95), yaw);
  b.add(new BoxGeometry(2.3, 0.06, 1.6), mat(body, { metalness: 0.3 }), ...at3(0, -2.2, g + 2.27), yaw);
  // the spare wheel behind the cab
  b.add(new CylinderGeometry(0.44, 0.44, 0.25, 12), mat(burnt ? 0x2f2823 : 0x1f1e1c), ...at3(1.0, -1.25, g + 1.3), yaw, 0, Math.PI / 2);
  const [bx, bz] = at(0, 1.0);
  b.box(bx, g + 0.8, bz, 2.3, 0.55, 4.0, yaw, body, 'steel');
  if (!burnt) b.box(bx, g + 1.35, bz, 2.3, 1.5, 4.0, yaw, 0x9b8c68, 'wood', { solid: false });
  else for (const t of [-1.6, -0.5, 0.6, 1.7]) {
    const [px, pz] = at(0, 1.0 + t);
    b.add(new BoxGeometry(2.2, 0.05, 0.05), mat(RUST), px, g + 2.6, pz, yaw);
  }
  for (const [lx, lz] of [[-1, -2.6], [1, -2.6], [-1, 1.2], [1, 1.2], [-1, 2.3], [1, 2.3]] as const) {
    const [wx, wz] = at(lx, lz);
    b.add(new CylinderGeometry(burnt ? 0.36 : 0.48, burnt ? 0.36 : 0.48, 0.3, 12), mat(burnt ? 0x3b2f27 : 0x1f1e1c), wx, g + (burnt ? 0.36 : 0.48), wz, yaw + Math.PI / 2, 0, Math.PI / 2);
  }
  const l = 1;
  b.cover.push({ x: at(1.9, 0)[0], y: g, z: at(1.9, 0)[1], nx: -Math.cos(yaw) * l, nz: Math.sin(yaw) * l, claimedBy: -1 });
  b.cover.push({ x: at(-1.9, 0)[0], y: g, z: at(-1.9, 0)[1], nx: Math.cos(yaw) * l, nz: -Math.sin(yaw) * l, claimedBy: -1 });
}

/**
 * A Universal (Bren) carrier: the low open hull with its sloped nose and the driver's and gunner's armoured
 * cabs either side of the engine, the tracks on three road wheels a side, the stowage bins on the track guards.
 */
function carrier(b: Builder, x: number, z: number, yaw: number, burnt: boolean): void {
  const at3 = frame3(x, z, yaw);
  const g = b.ground(x, z);
  const C = burnt ? BURNT : KHAKI_VEH;
  const hull = mat(C, { metalness: 0.35, roughness: 0.8 });
  b.footprint(x, z, 2.2, 3.8, yaw);
  b.box(x, g + 0.25, z, 1.55, 0.75, 3.4, yaw, C, 'steel');
  // the sloped nose plate and the two cabs (the Bren's, the driver's) rising above the hull at the front
  b.add(new BoxGeometry(1.55, 0.06, 0.7), hull, ...at3(0, -1.85, g + 0.75), yaw, -0.75, 0);
  for (const e of [-1, 1]) b.add(new BoxGeometry(0.62, 0.42, 0.75), hull, ...at3(e * 0.42, -1.25, g + 1.18), yaw);
  b.add(new BoxGeometry(0.6, 0.36, 0.9), hull, ...at3(0, 0.1, g + 1.1), yaw);
  for (const e of [-1, 1]) {
    // track and track guard, three road wheels, the sprocket at the back, the idler at the front
    b.box(...at3(e * 0.92, 0, g), 0.32, 0.55, 3.7, yaw, 0x2c2b27, null);
    b.add(new BoxGeometry(0.4, 0.05, 3.5), hull, ...at3(e * 0.92, 0, g + 0.6), yaw);
    for (const lz of [-0.95, 0, 0.95]) b.add(new CylinderGeometry(0.26, 0.26, 0.12, 10), mat(burnt ? RUST : 0x3a3833), ...at3(e * 1.1, lz, g + 0.3), yaw, 0, Math.PI / 2);
    for (const lz of [-1.65, 1.65]) b.add(new CylinderGeometry(0.22, 0.22, 0.14, 10), mat(0x2a2925), ...at3(e * 1.1, lz, g + 0.33), yaw, 0, Math.PI / 2);
    b.add(new BoxGeometry(0.34, 0.3, 0.9), hull, ...at3(e * 0.92, 0.9, g + 0.78), yaw);
  }
  if (!burnt) b.add(new CylinderGeometry(0.03, 0.03, 0.9, 6), mat(0x2a2a26), ...at3(0.42, -1.75, g + 1.42), yaw, -Math.PI / 2 + 0.1, 0);
}

/** A stack of 4-gallon petrol "flimsies" or jerrycans. */
function cans(b: Builder, x: number, z: number, n: number, colour: number): void {
  for (let i = 0; i < n; i++) {
    const px = x + (i % 4) * 0.3 + b.rng.range(-0.03, 0.03), pz = z + Math.floor(i / 4) % 3 * 0.25;
    b.box(px, b.ground(px, pz) + Math.floor(i / 12) * 0.45, pz, 0.26, 0.42, 0.2, b.rng.range(-0.1, 0.1), colour, null);
  }
}

/** 200-litre fuel and water drums, standing and lying. */
function drums(b: Builder, x: number, z: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const px = x + b.rng.range(-2, 2), pz = z + b.rng.range(-2, 2);
    const g = b.ground(px, pz);
    if (b.rng.next() < 0.7) b.cylinder(px, g, pz, 0.3, 0.3, 0.88, pick(b, [0x5c5a4c, 0x6a5d3d, 0x4b4b40]), 'steel', 10);
    else b.add(new CylinderGeometry(0.3, 0.3, 0.88, 10), mat(0x5c5a4c, { metalness: 0.3 }), px, g + 0.3, pz, b.rng.range(0, 3), 0, Math.PI / 2);
  }
}

/** A bivouac or a ridge tent in desert canvas. */
function desertTent(b: Builder, x: number, z: number, yaw: number, big = false): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const w = big ? 2.6 : 1.4, h = big ? 2.4 : 1.4, d = big ? 5 : 2.4;
  for (const side of [-1, 1]) {
    const o = side * w * 0.5;
    b.add(new BoxGeometry(0.06, h * 1.22, d), mat(0xb7a681, { roughness: 1 }), x + o * c, g + h * 0.48, z - o * s, yaw, 0, side * 0.68);
  }
  b.col.addBox(x, g + h * 0.5, z, w * 0.8, h * 0.5, d * 0.5, yaw, 'wood', true, true);
  b.footprint(x, z, w * 1.6, d, yaw);
}

/** The regimental aid post: a big tent with the red cross on its roof and a flag, stretchers outside. */
function aidPost(b: Builder, x: number, z: number, yaw: number): void {
  desertTent(b, x, z, yaw, true);
  const g = b.ground(x, z);
  b.add(new PlaneGeometry(1.6, 1.6), redCrossMat(), x, g + 2.55, z, yaw, -Math.PI / 2, 0);
  const at = frame(x, z, yaw), at3 = frame3(x, z, yaw);
  const [fx, fz] = at(2.6, -3);
  b.cylinder(fx, g, fz, 0.03, 0.04, 4, 0xd0ccc0, null, 5);
  b.add(new PlaneGeometry(1.0, 1.0), redCrossMat(), fx + 0.52, g + 3.5, fz, yaw);
  for (let i = 0; i < 3; i++) b.box(...at3(-3.2, -2 + i * 1.1, g), 2.0, 0.18, 0.6, yaw + Math.PI / 2, 0x6e6450, null);
}

/** A camouflage net on poles over a vehicle or a dump. */
function camoNet(b: Builder, x: number, z: number, yaw: number, w: number, d: number): void {
  const at = frame(x, z, yaw), at3 = frame3(x, z, yaw);
  const g = b.ground(x, z);
  for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]] as const) b.cylinder(...at3(lx, lz, b.ground(...at(lx, lz))), 0.05, 0.05, 3.1, 0x4a3b2a, null, 5);
  b.add(new BoxGeometry(w + 1, 0.06, d + 1), mat(0x9a8a62, { roughness: 1 }), x, g + 3.05, z, yaw);
  for (const e of [-1, 1]) b.add(new BoxGeometry(w + 1, 0.05, 1.6), mat(0x8c7c56, { roughness: 1 }), ...at3(0, e * (d / 2 + 1.0), g + 2.5), yaw, e * 0.7, 0);
}

/**
 * A Junkers Ju 87 shot down over the lines: the fuselage nosed into the gravel, its sand-and-green camouflage scorched
 * black round the engine, the cranked left wing still on, the right wing torn off and lying behind, the tail standing
 * up, one spatted wheel leg bent under it, the furrow it ploughed.
 */
function stukaWreck(b: Builder, x: number, z: number, yaw: number): void {
  const at3 = frame3(x, z, yaw);
  const g = b.ground(x, z);
  const SKIN = mat(0xb39b6c, { metalness: 0.25, roughness: 0.8 });
  const SCORCH = mat(0x2a2522, { roughness: 1 });
  const SPLINTER = mat(0x6f6a4a, { roughness: 0.9 });
  b.footprint(x, z, 9, 13, yaw);
  // the furrow it ploughed before it stopped, lumps of spoil along it
  b.add(new BoxGeometry(2.2, 0.03, 12), mat(0x7a6446, { roughness: 1 }), ...at3(0, 6.5, g + 0.02), yaw);
  for (let i = 0; i < 6; i++) b.add(new IcosahedronGeometry(0.35 + (i % 3) * 0.12, 0), mat(0x8a7350, { roughness: 1 }), ...at3((i % 2 ? 1.4 : -1.4) + (i % 3) * 0.2, 2 + i * 1.8, g + 0.1), yaw + i);
  // the fuselage, nose down: the scorched engine and cowling, the long glazed canopy, the tapering rear fuselage
  b.add(new CylinderGeometry(0.62, 0.78, 2.2, 12), SCORCH, ...at3(0, -3.3, g + 0.7), yaw, -Math.PI / 2, 0);
  b.add(new CylinderGeometry(0.3, 0.3, 0.4, 8), SCORCH, ...at3(0, -4.55, g + 0.62), yaw, -Math.PI / 2, 0);
  b.add(new CylinderGeometry(0.78, 0.72, 3.0, 12), SKIN, ...at3(0, -0.7, g + 0.95), yaw, -Math.PI / 2, 0);
  b.add(new BoxGeometry(0.85, 0.55, 2.6), mat(0x3d4a4a, { metalness: 0.5, roughness: 0.3 }), ...at3(0, -0.7, g + 1.75), yaw);
  b.add(new CylinderGeometry(0.72, 0.28, 4.6, 12), SKIN, ...at3(0, 3.1, g + 1.05), yaw, -Math.PI / 2, 0);
  b.add(new BoxGeometry(0.5, 0.25, 0.8), SPLINTER, ...at3(0, 0.9, g + 1.75), yaw);
  b.col.addBox(...at3(0, 0, g + 1.0), 0.8, 1.0, 4.5, yaw, 'steel');
  // the tail: fin and rudder standing up, the tailplane with its struts
  b.add(new BoxGeometry(0.1, 1.5, 1.3), SKIN, ...at3(0, 5.1, g + 1.9), yaw);
  b.add(new BoxGeometry(3.6, 0.08, 1.1), SKIN, ...at3(0, 5.0, g + 1.3), yaw, 0, 0.08);
  // the left wing still on, its crank: the inner panel down, the outer panel up, the tip crumpled into the ground
  b.add(new BoxGeometry(2.6, 0.18, 2.1), SPLINTER, ...at3(-1.9, -0.9, g + 0.75), yaw, 0.1, 0.22);
  b.add(new BoxGeometry(3.6, 0.14, 1.7), SKIN, ...at3(-4.8, -0.8, g + 0.75), yaw, 0.1, -0.18);
  b.add(new BoxGeometry(0.4, 0.35, 0.9), SCORCH, ...at3(-1.9, -1.3, g + 0.2), yaw, 0, 0.5);
  b.col.addBox(...at3(-3.4, -0.9, g + 0.7), 3.2, 0.4, 1.0, yaw, 'steel');
  // the spatted wheel leg, bent back
  b.add(new BoxGeometry(0.35, 1.2, 0.7), SKIN, ...at3(-1.4, -1.6, g + 0.35), yaw, 1.1, 0.3);
  // the right wing lying upside down behind, the black cross showing on its underside
  const [wx, wy, wz] = at3(5.5, 7.5, g + 0.12);
  b.add(new BoxGeometry(5.6, 0.14, 1.9), mat(0x9aa6a8, { metalness: 0.25, roughness: 0.75 }), wx, wy, wz, yaw + 0.5, 0, 0.06);
  for (const [w, d] of [[0.9, 0.22], [0.22, 0.9]] as const) b.add(new BoxGeometry(w, 0.02, d), mat(0x161616), wx, wy + 0.09, wz, yaw + 0.5, 0, 0.06);
  b.col.addBox(wx, wy, wz, 2.8, 0.2, 1.0, yaw + 0.5, 'steel');
  // scattered panels
  for (const [lx, lz] of [[3, -5], [-2.5, 5.5], [2.2, 9]] as const) b.add(new BoxGeometry(0.9, 0.04, 0.6), SKIN, ...at3(lx, lz, g + 0.05), yaw + lx, 0, 0.1);
  const l = 1, c = Math.cos(yaw), s = Math.sin(yaw);
  b.cover.push({ ...{ x: at3(1.6, 0, 0)[0], z: at3(1.6, 0, 0)[2] }, y: g, nx: -c * l, nz: s * l, claimedBy: -1 });
  b.cover.push({ ...{ x: at3(-1.6, 2, 0)[0], z: at3(-1.6, 2, 0)[2] }, y: g, nx: c * l, nz: -s * l, claimedBy: -1 });
}

/**
 * A bir: an old Bedouin cistern cut in the rock, its mouth ringed with dressed stones, a broken drinking trough and
 * the tumbled walls of a stone hut beside it (landmarks on the maps of both sides, fought over for the water).
 */
function bir(b: Builder, x: number, z: number, yaw: number): void {
  const at3 = frame3(x, z, yaw);
  const g = b.ground(x, z);
  const WALL = 0xa89a7c;
  b.footprint(x + 0, z + 0, 16, 14, yaw);
  // the cistern mouth: a low ring of stones round a dark hole
  b.add(new CylinderGeometry(0.9, 0.9, 0.04, 14), mat(0x1c1914), x, g + 0.03, z);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    b.add(new BoxGeometry(0.62, 0.42, 0.34), mat(pick(b, STONE), { roughness: 1 }), x + Math.cos(a) * 1.15, g + 0.2, z + Math.sin(a) * 1.15, -a + Math.PI / 2);
  }
  b.col.addBox(x, g + 0.2, z, 1.4, 0.2, 1.4, 0, 'brick');
  b.box(...at3(2.4, 0.4, g), 2.2, 0.5, 0.7, yaw, 0x9d8f72, 'brick');
  // the hut: three walls standing to different heights, the fourth fallen into a heap, the roof gone
  const walls: [number, number, number, number, number][] = [[-5.5, -2.4, 4.6, 0.6, 2.1], [-7.8, 0, 0.6, 5.4, 1.3], [-3.2, 0.8, 0.6, 3.8, 0.9]];
  for (const [lx, lz, w, d, h] of walls) {
    // the collider is the wall; what shows is its rubble masonry, laid in stretches of uneven height
    b.col.addBox(...at3(lx, lz, g - 0.1 + h / 2), w / 2, h / 2, d / 2, yaw, 'brick');
    const long = w > d, n = Math.max(1, Math.round(Math.max(w, d) / 1.1)), seg = Math.max(w, d) / n;
    for (let i = 0; i < n; i++) {
      const o = -Math.max(w, d) / 2 + seg * (i + 0.5), hh = h * b.rng.range(0.7, 1.05);
      const [px, py, pz] = at3(lx + (long ? o : 0), lz + (long ? 0 : o), g - 0.1 + hh / 2);
      b.add(new BoxGeometry(long ? seg + 0.02 : Math.min(w, d), hh, long ? Math.min(w, d) : seg + 0.02), mat(pick(b, [WALL, 0x9d8f72, 0xb2a586, 0x958870]), { roughness: 1 }), px, py, pz, yaw);
    }
  }
  for (let i = 0; i < 7; i++) b.add(new BoxGeometry(0.5, 0.3, 0.4), mat(WALL, { roughness: 1 }), ...at3(-6.2 + i * 0.4, 2.6 + (i % 3) * 0.3, g + 0.15 + (i % 2) * 0.2), yaw + i);
  const l = 1, c = Math.cos(yaw), s = Math.sin(yaw);
  b.cover.push({ x: at3(-5.5, -3.2, 0)[0], y: g, z: at3(-5.5, -3.2, 0)[2], nx: s * l, nz: c * l, claimedBy: -1 });
  b.cover.push({ x: at3(-8.6, 0, 0)[0], y: g, z: at3(-8.6, 0, 0)[2], nx: c * l, nz: -s * l, claimedBy: -1 });
  b.cover.push({ x: at3(-1.9, 0, 0)[0], y: g, z: at3(-1.9, 0, 0)[2], nx: c * l, nz: -s * l, claimedBy: -1 });
}

// ------------------------------------------------------------------------------------------- field of fire

/** Share of a gun's field of fire (35 degrees either side of `aim`, out to 150 m) clear of the colliders already built. */
function fieldClear(b: Builder, x: number, z: number, aim: Vec2): number {
  const from = new Vector3(x, b.ground(x, z) + 0.5, z);
  const base = Math.atan2(aim.x - x, aim.z - z);
  const dir = new Vector3();
  let clear = 0, n = 0;
  for (let i = 0; i <= 10; i++) {
    const a = base + ((i - 5) / 5) * (40 * Math.PI / 180);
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

/** An MG 34 on its Lafette in a nest of sandbags and stones, if its field of fire is open; rifle pits either side. */
/** The machine guns' fields of fire (no prop with a collider is put in them): gun position and unit direction. */
const ARCS: { x: number; z: number; ux: number; uz: number }[] = [];

/** True within 45 m in front of a machine gun, inside 40 degrees either side of its line of fire. */
function inFireLane(x: number, z: number): boolean {
  return ARCS.some((a) => {
    const dx = x - a.x, dz = z - a.z, along = dx * a.ux + dz * a.uz;
    return along > 1.5 && along < 45 && Math.abs(dx * a.uz - dz * a.ux) < along * 0.85 + 2.5;
  });
}

/**
 * An MG 34 on its Lafette in a nest of sandbags, with rifle pits either side. From the spot given it moves forward
 * along its line of fire (down a convex slope to the military crest) until most of its field of fire is open.
 */
function mgNest(b: Builder, guns: EmplacementDef[], posts: NonNullable<MapLayout['posts']>, x0: number, z0: number, aim: Vec2, note: string): void {
  const l0 = Math.hypot(aim.x - x0, aim.z - z0) || 1;
  let x = x0, z = z0, ok = false;
  for (let k = 0; k <= 72 && !ok; k += 6) {
    x = x0 + ((aim.x - x0) / l0) * k;
    z = z0 + ((aim.z - z0) / l0) * k;
    ok = freeSpot(b, x, z, 4, 2) && !inFireLane(x, z) && fieldClear(b, x, z, aim) >= 0.62;
  }
  if (!ok) return;
  guns.push(gunNest(b, 'mg34_lafette', x, z, aim, note));
  { const l = Math.hypot(aim.x - x, aim.z - z) || 1; ARCS.push({ x, z, ux: (aim.x - x) / l, uz: (aim.z - z) / l }); }
  const l = Math.hypot(aim.x - x, aim.z - z) || 1, ux = (aim.x - x) / l, uz = (aim.z - z) / l;
  for (const o of [-8, 8]) {
    const px = x - uz * o + b.rng.range(-1.5, 1.5), pz = z + ux * o + b.rng.range(-1.5, 1.5);
    if (freeSpot(b, px, pz, 3, 1.5)) {
      sangar(b, px, pz, aim, 1.3);
      posts.push({ x: px, z: pz, kind: 'rifle' });
    }
  }
}

/** `n` rifle posts in sangars or slit trenches on the threatened side of a position. */
function garrison(b: Builder, c: Vec2, r: number, n: number, threat: Vec2, posts: NonNullable<MapLayout['posts']>): void {
  let made = 0;
  const base = Math.atan2(threat.x - c.x, threat.z - c.z);
  for (let i = 0; i < n * 8 && made < n; i++) {
    const a = base + b.rng.range(-1.35, 1.35);
    const d = b.rng.range(10, r);
    const x = c.x + Math.sin(a) * d, z = c.z + Math.cos(a) * d;
    if (!freeSpot(b, x, z, 3, 1) || posts.some((p) => Math.hypot(p.x - x, p.z - z) < 6) || laneDist(x, z).d < LANE_HALF + 2) continue;
    const t = { x: x + Math.sin(a) * 100, z: z + Math.cos(a) * 100 };
    if (b.rng.next() < 0.55) sangar(b, x, z, t);
    else slitTrench(b, x, z, t);
    posts.unshift({ x, z, kind: 'rifle' });
    made++;
  }
}

// ------------------------------------------------------------------------------------------- the map

export function buildAlamein(w: World): MapLayout {
  const b = new Builder(w.scene, w.col, 1942_10_24);
  const guns: EmplacementDef[] = [];
  const posts: NonNullable<MapLayout['posts']> = [];
  alameinWrecks.length = 0;
  ARCS.length = 0;
  alameinFires.length = 0;

  // ======================== The lanes, the start line, the belts ========================
  lanes(b);
  startLine(b);
  beltEdges(b);

  // ======================== The British assembly area ========================
  {
    const B = A.britishBase;
    aidPost(b, B.x + 46, B.z - 40, Math.PI / 2);
    for (let i = 0; i < 4; i++) lorry(b, B.x + 24 + i * 6, B.z + 46 + b.rng.range(-2, 2), Math.PI + b.rng.range(-0.1, 0.1), KHAKI_VEH, false);
    carrier(b, B.x - 20, B.z - 28, -Math.PI / 2 + 0.2, false);
    carrier(b, B.x - 24, B.z - 36, -Math.PI / 2 - 0.1, false);
    carrier(b, B.x + 4, B.z - 52, -Math.PI / 2, false);
    cans(b, B.x + 30, B.z - 18, 22, 0x8d8a6b);
    crates(b, B.x + 34, B.z + 24, 6);
    for (let i = 0; i < 6; i++) desertTent(b, B.x + 60 + (i % 3) * 6, B.z + 10 + Math.floor(i / 3) * 7, Math.PI / 2 + b.rng.range(-0.15, 0.15));
    for (const [dx, dz] of [[-30, 32], [-34, -6], [-8, 40], [6, -34]] as const) slitTrench(b, B.x + dx, B.z + dz, WEST);
    // the sappers' stores: bundles of pickets, drums of tape, the mine detectors in their boxes
    for (let i = 0; i < 5; i++) b.add(new BoxGeometry(1.4, 0.22, 0.4), PICKET, B.x - 6 + b.rng.range(-1, 1), b.ground(B.x - 6, B.z + 22 + i * 0.5) + 0.11 + (i % 2) * 0.2, B.z + 22 + i * 0.5, b.rng.range(-0.1, 0.1));
    for (let i = 0; i < 6; i++) b.cylinder(B.x - 2 + i * 0.6, b.ground(B.x - 2 + i * 0.6, B.z + 26), B.z + 26, 0.25, 0.25, 0.2, 0xdcd6c6, null, 10);
    for (const [hx, hz] of [[A.britishNorth.x, A.britishNorth.z], [A.britishSouth.x, A.britishSouth.z]]) {
      lorry(b, hx + 30, hz + 18, Math.PI, KHAKI_VEH, false);
      carrier(b, hx - 14, hz - 22, -Math.PI / 2, false);
      slitTrench(b, hx - 26, hz + 14, WEST);
      slitTrench(b, hx - 24, hz - 8, WEST);
      cans(b, hx + 14, hz - 24, 12, 0x8d8a6b);
      desertTent(b, hx + 40, hz - 8, Math.PI / 2);
    }
  }

  // ======================== The outpost line (behind the forward belt) ========================
  {
    const O = A.outposts;
    observationPost(b, O.x - 22, O.z - 6, EAST);
    mgNest(b, guns, posts, O.x + 30, O.z - 46, { x: O.x + 180, z: O.z - 80 }, 'Outpost line: MG 34 in a sangar, across the forward belt and the Boat lane');
    mgNest(b, guns, posts, O.x + 32, O.z + 58, { x: O.x + 180, z: O.z + 90 }, 'Outpost line: MG 34, across the forward belt and the Hat lane');
    mgNest(b, guns, posts, O.x + 22, O.z + 4 - 22, { x: O.x + 180, z: O.z + 10 }, 'Outpost line: MG 34 down the Bottle lane');
    mgNest(b, guns, posts, O.x - 4, -198 + 36, { x: O.x + 160, z: -230 }, 'Outpost line, north: MG 34 over the Boat lane exit');
    mgNest(b, guns, posts, O.x - 6, 238 - 34, { x: O.x + 160, z: 270 }, 'Outpost line, south: MG 34 over the Hat lane exit');
    garrison(b, O, 55, 14, EAST, posts);
    dugout(b, O.x - 30, O.z + 26, Math.PI / 2, true);
    for (const [dx, dz] of [[-34, -32], [-36, 48]] as const) {
      mortarPit(b, O.x + dx, O.z + dz);
      posts.unshift({ x: O.x + dx + 1.2, z: O.z + dz + 0.8, kind: 'mortar' });
    }
    // wire in short aprons between the posts, gaps where the lanes and paths run through
    for (const [z0, z1] of [[-110, -50], [-30, 6], [52, 120], [150, 200]] as const) {
      const x = A.outposts.x + 52;
      if (laneDist(x, (z0 + z1) / 2).d > 12 && !inFireLane(x, z0) && !inFireLane(x, z1) && !inFireLane(x, (z0 + z1) / 2)) b.barbedWire(x, z0, x + 4, z1);
    }
    lorry(b, O.x - 48, O.z - 70, 0.9, AXIS_VEH, true);
    alameinFires.push({ x: O.x - 48, z: O.z - 70, fire: false });
  }

  // ======================== The strongpoint (behind the main belt) ========================
  {
    const S = A.strongpoint;
    mgNest(b, guns, posts, S.x + 34, S.z - 30, { x: S.x + 200, z: S.z - 40 }, 'Strongpoint: MG 34 over the main belt and the Bottle lane');
    mgNest(b, guns, posts, S.x + 40, S.z + 40, { x: S.x + 200, z: S.z + 60 }, 'Strongpoint: MG 34 over the main belt, south');
    mgNest(b, guns, posts, S.x + 10, -150 + 34, { x: S.x + 180, z: -160 }, 'Strongpoint, north: MG 34 over the Boat lane where it leaves the gardens');
    mgNest(b, guns, posts, S.x + 18, 226 - 36, { x: S.x + 180, z: 236 }, 'Strongpoint, south: MG 34 over the Hat lane');
    flak88(b, A.gun88.x, A.gun88.z, { x: A.gun88.x + 300, z: A.gun88.z - 10 });
    pak38(b, S.x + 28, S.z - 62, { x: S.x + 300, z: S.z - 100 });
    pak38(b, S.x + 34, S.z + 70, { x: S.x + 300, z: S.z + 110 }, true);
    // the zig-zag trench facing east, broken where the Bottle lane runs in
    const tr: Vec2[] = [];
    for (let z = S.z - 92, k = 0; z <= S.z + 118; z += 10, k++) tr.push({ x: S.x + 40 + (k % 2 ? 4 : 0), z });
    let run: Vec2[] = [];
    const flush = (): void => {
      if (run.length > 1) b.trench(run, EAST);
      run = [];
    };
    let n = 0;
    for (const p of tr) {
      if (laneDist(p.x, p.z).d < LANE_HALF + 4 || !clearOf(p.x, p.z, 3) || inFireLane(p.x + 1.2, p.z)) flush();
      else {
        run.push(p);
        if (n++ % 2 === 0) posts.push({ x: p.x - 1.2, z: p.z, kind: 'rifle' });
      }
    }
    flush();
    garrison(b, S, 60, 14, EAST, posts);
    dugout(b, S.x - 34, S.z - 20, Math.PI / 2, true);
    dugout(b, S.x - 20, S.z + 52, Math.PI / 2);
    dugout(b, S.x - 46, S.z + 18, Math.PI / 2 + 0.3);
    for (const [dx, dz] of [[-62, -28], [-66, 70], [-50, 130]] as const) {
      mortarPit(b, S.x + dx, S.z + dz);
      posts.unshift({ x: S.x + dx + 1.2, z: S.z + dz + 0.8, kind: 'mortar' });
    }
    // the perimeter wire on the east face, with the gaps the garrison kept for its own patrols
    for (let a = -1.25; a < 1.25; a += 0.12) {
      const r = 82;
      const x0 = S.x + Math.cos(a) * r, z0 = S.z + Math.sin(a) * r, x1 = S.x + Math.cos(a + 0.12) * r, z1 = S.z + Math.sin(a + 0.12) * r;
      if (laneDist((x0 + x1) / 2, (z0 + z1) / 2).d < LANE_HALF + 3 || inFireLane((x0 + x1) / 2, (z0 + z1) / 2)) continue;
      if (Math.abs(a - 0.62) < 0.07 || Math.abs(a + 0.75) < 0.07) continue;
      b.barbedWire(x0, z0, x1, z1);
    }
    crates(b, S.x - 40, S.z + 4, 6);
    drums(b, S.x - 70, S.z + 30, 6);
    // the dug-in Panzer III in its scrape, knocked out by the barrage
    alameinWrecks.push({ id: 'pz3e', faction: Faction.Germany, x: S.x + 22, z: S.z + 122, yaw: -Math.PI / 2, turret: 0.2, burning: true });
    bags(b, S.x + 26, S.z + 116, S.x + 26, S.z + 128, EAST, 0.9);
  }

  // ======================== Miteirya Ridge ========================
  {
    const R = A.zones.ridge;
    mgNest(b, guns, posts, A.ridgeX(-110) + 10, -110, { x: -150, z: -140 }, 'Miteirya Ridge: MG 34 on the crest over the Boat lane');
    mgNest(b, guns, posts, A.ridgeX(10) + 12, 10, { x: -150, z: 20 }, 'Miteirya Ridge: MG 34 on the crest down the forward slope');
    mgNest(b, guns, posts, A.ridgeX(90) + 12, 90, { x: -150, z: 120 }, 'Miteirya Ridge: MG 34 on the crest, south');
    mgNest(b, guns, posts, A.ridgeX(220) + 10, 220, { x: -150, z: 250 }, 'Miteirya Ridge: MG 34 over the Hat lane');
    // sangars along the crest every 22-30 m, on the forward edge (the military crest)
    for (let z = -260; z <= 300; z += b.rng.range(22, 30)) {
      const x = A.ridgeX(z) + b.rng.range(4, 14);
      if (!freeSpot(b, x, z, 4, 2) || laneDist(x, z).d < LANE_HALF + 2) continue;
      sangar(b, x, z, EAST, 1.6);
      if (Math.hypot(x - R.x, z - R.z) < 160) posts.push({ x, z, kind: 'rifle' });
    }
    garrison(b, R, 45, 8, EAST, posts);
    observationPost(b, A.ridgeX(-30) + 3, -30 + 14, EAST);
    // the trig cairn on the crest
    {
      const c = A.cairn, g = b.ground(c.x, c.z);
      b.box(c.x, g - 0.2, c.z, 1.6, 1.1, 1.6, 0.3, 0xb7aa8c, 'brick');
      b.box(c.x, g + 0.9, c.z, 1.1, 0.8, 1.1, 0.5, 0xa89c80, 'brick');
      b.box(c.x, g + 1.7, c.z, 0.6, 0.6, 0.6, 0.2, 0xc4b89a, 'brick');
      b.cylinder(c.x, g + 2.3, c.z, 0.04, 0.04, 1.4, 0x3a3a36, null, 5);
    }
    for (const z of [-180, -60, 70, 190]) dugout(b, A.ridgeX(z) - 58, z, Math.PI / 2, z === 70);
    for (const z of [-90, 40, 150]) {
      const x = A.ridgeX(z) - 40;
      if (freeSpot(b, x, z, 4, 3)) {
        mortarPit(b, x, z);
        posts.unshift({ x: x + 1.2, z: z + 0.8, kind: 'mortar' });
      }
    }
    // the 9th Armoured Brigade's Shermans (Sherman IIs) knocked out on the forward slope at first light
    for (const [z, off, yaw, burning] of [[-40, 150, Math.PI / 2 + 0.2, true], [64, 120, Math.PI / 2 - 0.15, false], [140, 175, Math.PI / 2 + 0.05, true], [250, 140, Math.PI / 2 - 0.3, false]] as const) {
      alameinWrecks.push({ id: 'm4a1', faction: Faction.Poland, x: A.ridgeX(z) + off, z, yaw, turret: b.rng.range(-0.6, 0.6), burning });
    }
    // an anti-tank gun on the crest that fought them
    pak38(b, A.ridgeX(100) + 4, 104, { x: -150, z: 104 });
    pak38(b, A.ridgeX(-150) + 4, -150, { x: -150, z: -150 }, true);
  }

  // ======================== The Axis reserve behind the ridge ========================
  {
    const X = A.axisBase;
    for (let i = 0; i < 3; i++) {
      const x = X.x - 40 + i * 12, z = X.z - 60;
      lorry(b, x, z, 0.05, AXIS_VEH, false);
      camoNet(b, x, z, 0.05, 3.2, 7.2);
    }
    for (let i = 0; i < 6; i++) desertTent(b, X.x + 30 + (i % 3) * 7, X.z + 40 + Math.floor(i / 3) * 8, Math.PI / 2);
    dugout(b, X.x - 20, X.z + 30, 0, true);
    dugout(b, X.x + 10, X.z - 30, 0.4);
    fieldKitchen(b, X.x - 34, X.z + 6, 0.3, 0x857552);
    drums(b, X.x + 46, X.z - 30, 12);
    cans(b, X.x + 40, X.z - 14, 16, 0x4e5240);
    crates(b, X.x - 50, X.z - 20, 8);
    camoNet(b, X.x - 54, X.z - 20, 0.2, 5, 5);
    // a signpost of the Panzerarmee: unit boards nailed to a post
    {
      const g = b.ground(X.x + 22, X.z - 4);
      b.cylinder(X.x + 22, g, X.z - 4, 0.06, 0.07, 2.6, PALETTE.woodDark, 'wood', 6);
      for (let i = 0; i < 3; i++) b.add(new BoxGeometry(1.1, 0.24, 0.04), mat(pick(b, [0xd6c9a2, 0x7a3b2c, 0xe0dccf])), X.x + 22 + (i % 2 ? 0.5 : -0.5), g + 2.2 - i * 0.32, X.z - 4, b.rng.range(-0.2, 0.2));
    }
  }

  // ======================== The north edge: track, telegraph, railway, station, coast road ========================
  {
    for (let x = -800; x < 800; x += 225) poles(b, x, A.trackZ(x) + 9, x + 225, A.trackZ(x + 225) + 9);
    railway(b, [{ x: -800, z: A.railZ(-800) }, { x: 800, z: A.railZ(800) }]);
    // Tel el Eisa halt: a whitewashed stone station house with a flat roof, the platform, the water tower, the board
    const S = A.station;
    const g = b.ground(S.x, S.z);
    b.footprint(S.x, S.z + 9, 14, 7, 0);
    b.box(S.x, g - 0.3, S.z + 9, 14, 4.2, 7, 0, 0xd8cfb8, 'brick');
    b.box(S.x, g + 3.9, S.z + 9, 14.6, 0.35, 7.6, 0, 0xc4b9a0, null);
    for (const dx of [-4.5, 0, 4.5]) b.add(new BoxGeometry(1.0, 1.4, 0.05), mat(PALETTE.glass), S.x + dx, g + 2.2, S.z + 5.47);
    b.add(new BoxGeometry(1.1, 2.1, 0.06), mat(0x4a3826), S.x + 2.2, g + 1.0, S.z + 5.46);
    b.doorways.push({ x: S.x + 2.2, z: S.z + 5.5, nx: 0, nz: -1 });
    b.box(S.x, g - 0.3, S.z + 3.2, 40, 1.0, 3.6, 0, 0xbab09a, 'concrete');
    b.add(new PlaneGeometry(2.8, 0.52), stationSignMat(), S.x - 12, g + 2.6, S.z + 1.6);
    for (const dx of [-13.2, -10.8]) b.add(new BoxGeometry(0.08, 2.4, 0.08), mat(0x3a3a36), S.x + dx, g + 1.2, S.z + 1.6);
    const tx = S.x + 34, tz = S.z + 14, tg = b.ground(tx, tz);
    for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]] as const) b.add(new BoxGeometry(0.22, 7, 0.22), mat(0x4a4642, { metalness: 0.5 }), tx + lx, tg + 3.5, tz + lz);
    b.cylinder(tx, tg + 7, tz, 2.4, 2.4, 3.2, 0x55524c, 'steel', 14);
    b.col.addBox(tx, tg + 3.5, tz, 1.8, 3.5, 1.8, 0, 'steel');
    lorry(b, S.x + 60, S.z + 26, 1.4, AXIS_VEH, true);
    alameinFires.push({ x: S.x + 60, z: S.z + 26, fire: false });
    // lorries shot up on the coast road by the Desert Air Force
    for (const x of [-560, -120, 330]) {
      const z = A.coastRoadZ(x) + b.rng.range(-6, 6);
      lorry(b, x, z, Math.PI / 2 + b.rng.range(-0.5, 0.5), AXIS_VEH, true);
    }
  }

  // ======================== The deir: a supply column caught in the open ========================
  {
    const D = A.deir;
    for (const [dx, dz, yaw] of [[-30, -10, 0.7], [8, 14, 2.2], [36, -18, -0.4]] as const) {
      lorry(b, D.x + dx, D.z + dz, yaw, AXIS_VEH, true);
      alameinFires.push({ x: D.x + dx, z: D.z + dz, fire: dx === 8 });
    }
    drums(b, D.x - 10, D.z + 30, 7);
    cans(b, D.x + 20, D.z + 26, 10, 0x4e5240);
  }

  // ======================== Burnt-out vehicles of the night on the plain ========================
  {
    // carriers and lorries that ran onto mines at the edges of the lanes, an Axis lorry burnt by the barrage
    const spots: [number, number, number, boolean][] = [
      [352, 30, Math.PI + 0.4, false], [44, -146, Math.PI - 0.6, false], [36, 262, Math.PI + 0.9, true], [180, 120, 2.6, true], [-180, -260, 0.6, true],
      [440, -320, 1.2, true], [-560, 300, -0.4, true], [140, 560, 0.3, true], [-300, 520, 2.0, true],
    ];
    for (const [x, z, yaw, lor] of spots) {
      if (!freeSpot(b, x, z, 3, 4, true)) continue;
      if (lor) lorry(b, x, z, yaw, x < 0 ? AXIS_VEH : KHAKI_VEH, true);
      else carrier(b, x, z, yaw, true);
      alameinFires.push({ x, z, fire: b.rng.next() < 0.5 });
    }
    // Shermans that hit mines in the lanes at first light, and a Panzer IV of the 15th Panzer Division counter-attack
    alameinWrecks.push({ id: 'm4a1', faction: Faction.Poland, x: 78, z: 50, yaw: Math.PI / 2 + 0.35, turret: -0.3, burning: true });
    alameinWrecks.push({ id: 'm4a1', faction: Faction.Poland, x: 330, z: -228, yaw: Math.PI / 2 - 0.4, turret: 0.5, burning: false });
    alameinWrecks.push({ id: 'pz4c', faction: Faction.Germany, x: -250, z: 140, yaw: -Math.PI / 2 + 0.5, turret: -0.4, burning: false });
    alameinWrecks.push({ id: 'pz3e', faction: Faction.Germany, x: 120, z: -40, yaw: -Math.PI / 2 - 0.3, turret: 0.8, burning: true });
  }

  // ======================== The desert floor ========================
  // rock outcrops: thicker on the ridge and its spurs and along the wadi banks, scattered over the plain
  for (let i = 0; i < 380; i++) {
    const x = b.rng.range(-790, 790), z = b.rng.range(-680, 790);
    const onRidge = Math.abs(x - A.ridgeX(z)) < 120;
    const inWadi = polyDist(A.wadi, x, z) < 22;
    if (!onRidge && !inWadi && b.rng.next() < 0.55) continue;
    if (!freeSpot(b, x, z, 6, 6) || laneDist(x, z).d < LANE_HALF + 3) continue;
    outcrop(b, x, z, b.rng.range(0.7, onRidge ? 2.4 : 1.8));
  }
  // shell holes of the barrage, thick over the Axis positions, thinner elsewhere
  for (let i = 0; i < 260; i++) {
    const near = [A.outposts, A.strongpoint, A.zones.ridge][i % 3];
    const x = i < 180 ? near.x + b.rng.range(-130, 130) : b.rng.range(-760, 520);
    const z = i < 180 ? near.z + b.rng.range(-200, 200) : b.rng.range(-640, 760);
    if (!freeSpot(b, x, z, 4, 4, true) || laneDist(x, z).d < LANE_HALF + 1) continue;
    crater(b, x, z, b.rng.range(1.3, 2.6));
  }
  // camel-thorn and saltbush, thicker in the wadi and the deir
  for (let i = 0; i < 3800; i++) {
    const x = b.rng.range(-795, 795), z = b.rng.range(-795, 795);
    const wet = polyDist(A.wadi, x, z) < 14 || Math.hypot(x - A.deir.x, z - A.deir.z) < A.deir.r;
    if (!wet && b.rng.next() < 0.35) continue;
    if (roadDist(x, z) < 4 || !clearOf(x, z, 2) || inFootprint(b, x, z, 1)) continue;
    scrub(b, x, z);
  }
  // the litter of the battle: ammunition boxes, cans, a helmet here and there
  for (let i = 0; i < 90; i++) {
    const c = [A.outposts, A.strongpoint, A.zones.ridge, A.britishBase][i % 4];
    const x = c.x + b.rng.range(-90, 90), z = c.z + b.rng.range(-120, 120);
    if (!freeSpot(b, x, z, 3, 2)) continue;
    const g = b.ground(x, z);
    if (b.rng.next() < 0.5) b.box(x, g, z, 0.5, 0.25, 0.3, b.rng.range(0, 3), 0x5b5236, null);
    else b.box(x, g, z, 0.2, 0.42, 0.26, b.rng.range(0, 3), pick(b, [0x8d8a6b, 0x4e5240]), null, { roll: b.rng.next() < 0.5 ? Math.PI / 2 : 0 });
  }

  // ======================== Features of the plain ========================
  {
    // rock bands cropping out along the steep faces of the low rises between the lanes
    for (const r of RISES) {
      const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
      const n = Math.round(r.len / 8);
      for (let i = 0; i < n; i++) {
        if (b.rng.next() < 0.25) continue;
        const u = -r.len * 0.7 + (i / Math.max(1, n - 1)) * r.len * 1.4 + b.rng.range(-3, 3);
        const v = r.steep * r.wid * b.rng.range(0.12, 0.38);
        const x = r.x + u * c + v * s, z = r.z - u * s + v * c;
        if (!freeSpot(b, x, z, 6, 6) || laneDist(x, z).d < LANE_HALF + 3) continue;
        outcrop(b, x, z, b.rng.range(1.0, 2.3));
      }
    }
    // more of the night's wrecks: carriers and lorries of the follow-up columns that strayed off the tape, Axis
    // lorries and a staff car caught by the barrage behind their line
    const more: [number, number, number, 'lorryUK' | 'lorryAX' | 'carrier'][] = [
      [262, -118, 2.3, 'carrier'], [418, 148, 0.9, 'lorryUK'], [508, -318, -0.6, 'lorryUK'], [548, 404, 1.9, 'carrier'],
      [-38, -298, 1.1, 'lorryAX'], [-470, 262, -0.9, 'lorryAX'], [-372, 498, 2.4, 'lorryAX'], [206, -560, 0.2, 'lorryAX'],
      [-150, 300, 0.4, 'carrier'], [-612, -120, 1.7, 'lorryAX'],
    ];
    for (const [x, z, yaw, kind] of more) {
      if (!freeSpot(b, x, z, 4, 5, true)) continue;
      if (kind === 'carrier') carrier(b, x, z, yaw, true);
      else lorry(b, x, z, yaw, kind === 'lorryUK' ? KHAKI_VEH : AXIS_VEH, true);
      alameinFires.push({ x, z, fire: false });
    }
    // a Sherman of the 9th Armoured Brigade knocked out short of the ridge, a Panzer III of the counter-attack
    alameinWrecks.push({ id: 'm4a1', faction: Faction.Poland, x: -198, z: 92, yaw: Math.PI / 2 + 0.2, turret: 0.4, burning: false });
    alameinWrecks.push({ id: 'pz3e', faction: Faction.Germany, x: -318, z: -196, yaw: -Math.PI / 2 + 0.3, turret: -0.6, burning: false });
    // a Stuka brought down by the Bofors over the lanes
    if (freeSpot(b, 392, -520, 8, 10)) stukaWreck(b, 392, -520, 0.7);
    // the old cistern on the south flank, beyond the wadi
    if (freeSpot(b, -470, 520, 8, 10)) bir(b, -470, 520, 0.3);
    // the Axis field telephone line on its poles from the halt up the supply track to the ridge
    const fl: Vec2[] = [{ x: -238, z: -700 }, { x: -318, z: -560 }, { x: -456, z: -384 }, { x: -548, z: -186 }, { x: -626, z: -40 }];
    for (let i = 0; i + 1 < fl.length; i++) poles(b, fl[i].x, fl[i].z, fl[i + 1].x, fl[i + 1].z);
  }

  b.pruneCover();
  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  w.finalize(null, new Vector3(200, 40, 20));
  w.buildNav(2, 0.45);
  w.buildVehicleNav(4, 2.2);
  closeMinefields(w);
  // an MG whose crew could not get in behind it (the nest backed against rocks) is left out
  for (let i = guns.length - 1; i >= 0; i--) {
    const gd = guns[i];
    if (!w.nav) continue;
    const r = (gd.bearing * Math.PI) / 180;
    const ax = gd.x - Math.sin(r) * 1.65, az = gd.z + Math.cos(r) * 1.65;
    if (!w.nav.isFree(ax, az) && !w.nav.nearestFree(ax, az, 1.5)) guns.splice(i, 1);
  }
  return {
    emplacements: guns,
    posts,
    spawns: {
      [Faction.Poland]: [A.britishBase, A.britishNorth, A.britishSouth],
      [Faction.Germany]: [A.axisBase, A.spawns.ax_ridge, A.spawns.ax_station],
    },
  };
}

/**
 * The AI knows where the gardens are: the navigation cells of the minefields are closed, so the men walk the swept
 * lanes and the Axis gaps (a man who leaves them for cover can still tread on a mine: src/game/battles/alamein.ts).
 */
function closeMinefields(w: World): void {
  for (const nav of [w.nav, w.navVehicle]) {
    if (!nav) continue;
    for (let j = 0; j < nav.rows; j++) {
      for (let i = 0; i < nav.cols; i++) {
        const x = nav.minX + (i + 0.5) * nav.cell, z = nav.minZ + (j + 0.5) * nav.cell;
        if (mined(x, z)) nav.blocked[j * nav.cols + i] = 1;
      }
    }
  }
}
