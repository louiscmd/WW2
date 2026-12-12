// Tarawa (Betio), 20-23 November 1943: Red Beaches 1-3 on the lagoon shore. The 2nd Marine Division against the
// 3rd Special Base Force and the Sasebo 7th Special Naval Landing Force of Rear Admiral Keiji Shibasaki.
//
// A compact version of the ground (not a survey). From the lagoon: the edge of the fringing reef where the LCVPs
// grounded, some 300 m of reef flat with a metre of water on it (wire, concrete tetrahedra and a fence of coconut
// logs set out on it, the hulk of a sunk freighter, burning amtracs, the drowned Shermans), the long Central Pier out
// across the reef between Red 2 and Red 3, the Burns-Philp wharf at the east end of Red 3, a narrow beach of white
// coral sand, the sea wall of coconut logs with machine guns in log pillboxes built into it, and behind it the
// island: shattered coconut palms, shell holes, pillboxes of logs and sand, concrete and steel pillboxes, trenches,
// sand-covered bombproofs (the great one near the Burns-Philp wharf), the taxiway "triangle" and the airstrip down
// the middle of the island with aircraft wrecked in their revetments, Shibasaki's two-storey command bunker behind
// Red 3, the barracks and the anti-aircraft guns by the ocean shore, and the 8-inch "Singapore" guns at the south-west
// point. Coordinates: x = east, z = south (the lagoon is at negative z). Layout in src/sim/terrains/tarawa.ts.
import {
  BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, DodecahedronGeometry, DoubleSide, Float32BufferAttribute, IcosahedronGeometry,
  MeshStandardMaterial, Vector3,
} from 'three';
import { fbm, smoothstep } from '../../core/math';
import { Faction } from '../../sim/ballistics';

import type { Vec2 } from '../../sim/terrain';
import {
  BEACH_W, coralRoadDist, MOUNDS, onAirfield, reefZ, RUNWAY, seawallZ, southShoreZ, TARAWA, westShoreX,
} from '../../sim/terrains/tarawa';
import { mat } from '../assets';
import { Builder } from '../builder';
import { World } from '../world';
import { crates, EmplacementDef, gunNest, MapLayout } from './common';
import { coverLine } from './railwayTown';

const T = TARAWA;
const SP = T.spawns, ZN = T.zones;
const LAGOON: Vec2 = { x: 0, z: -600 };

/** The burning wrecks and dumps (the battle script lights them: fire where `fire`, smoke from all). */
export const tarawaFires: { x: number; z: number; fire: boolean }[] = [];
/** Shermans of the tank company lost on the reef (in shell holes and potholes): the battle places the wrecks. */
export const tarawaWrecks: { x: number; z: number; yaw: number; turret: number }[] = [];
/** The machine guns in the sea wall (the battle script's bursts at the boats come from the nearest). */
export const tarawaNests: Vec2[] = [];

const KEEP: { x: number; z: number; r: number }[] = [
  { ...T.japanBase, r: 26 },
  { ...T.usRed1, r: 14 }, { ...T.usRed2, r: 14 }, { ...T.usRed3, r: 14 },
  ...Object.values(SP).map((p) => ({ ...p, r: 12 })),
  ...Object.values(ZN).map((p) => ({ ...p, r: 10 })),
];
const clearOf = (x: number, z: number, margin = 0): boolean => KEEP.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + margin);

function inFootprint(b: Builder, x: number, z: number, m: number): boolean {
  return b.footprints.some(([fx, fz, fw, fd, yaw]) => {
    const dx = x - fx, dz = z - fz, c = Math.cos(yaw), s = Math.sin(yaw);
    return Math.abs(dx * c - dz * s) < fw / 2 + m && Math.abs(dx * s + dz * c) < fd / 2 + m;
  });
}

/** On the island, `m` m or more inside its shores (behind the sea wall on the lagoon side). */
function onIsland(x: number, z: number, m = 0): boolean {
  return z > seawallZ(x) + 1.5 + m && z < southShoreZ(x) - m && x > westShoreX(z) + m && x < 1180;
}

function freeSpot(b: Builder, x: number, z: number, margin = 3, airfield = 6): boolean {
  return clearOf(x, z, margin) && !inFootprint(b, x, z, 1.5) && !onAirfield(x, z, airfield);
}

/** Yaw that turns a model's local -z (its front) toward a point. */
const yawToward = (x: number, z: number, t: Vec2): number => Math.atan2(-(t.x - x), -(t.z - z));

/** Local-to-world helper for a placed object. */
function frame(x: number, z: number, yaw: number): (lx: number, lz: number) => [number, number] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
}

// ------------------------------------------------------------------------------------------- materials

const LOG = mat(0x6e604c, { roughness: 1 });
const LOG_DARK = mat(0x4b4134, { roughness: 1 });
const TRUNK = mat(0x7b6c58, { roughness: 1 });
// charred, not black: the burnt trunks are a dark grey-brown with the grain still showing
const TRUNK_BURNT = mat(0x6b6054, { roughness: 1 });
const FROND = mat(0x56652d, { roughness: 0.9, side: DoubleSide });
const FROND_DRY = mat(0x8c7c4a, { roughness: 0.95, side: DoubleSide });
// the coral sand heaped on the roofs (as warm as the ground: a paler one reads as snow or concrete)
const SAND = 0x9a8560;
/** Japanese concrete with coral aggregate: pale, salt-stained. */
const CONC = 0xa39d8d;
const RUST = mat(0x5a3b28, { metalness: 0.4, roughness: 0.85 });
const BURNT = mat(0x24211e, { roughness: 1, metalness: 0.25 });
const STEEL = 0x4c4f4a;
const OLIVE = 0x4d5236; // US olive drab, the amtracs and boats

/** A log lying along direction (ux, uz) between two points at height y (axis horizontal). */
function logAlong(b: Builder, m: MeshStandardMaterial, ax: number, az: number, bx: number, bz: number, y: number, r: number): void {
  const len = Math.hypot(bx - ax, bz - az);
  b.add(new CylinderGeometry(r, r * 1.08, len, 6, 1, true), m, (ax + bx) / 2, y, (az + bz) / 2, Math.atan2(bx - ax, bz - az), Math.PI / 2, 0);
}

// ------------------------------------------------------------------------------------------- the coconut palms

/** One sandbag (laid as a stretcher): a box drawn in at the top and the ends so the courses read as filled bags. */
const BAG: BufferGeometry = (() => {
  const g = new BoxGeometry(0.6, 0.25, 0.38);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const top = p.getY(i) > 0;
    p.setX(i, p.getX(i) * (top ? 0.86 : 0.97));
    p.setZ(i, p.getZ(i) * (top ? 0.72 : 1));
  }
  g.computeVertexNormals();
  return g;
})();
const BAG_MATS = [0xa08f69, 0x938462, 0xab9b76, 0x887a5a, 0x9a8a62].map((c) => mat(c, { roughness: 1 }));

/**
 * Tarawa's sandbag walls (in place of Builder.sandbags for this map): staggered courses of bags of rice straw and
 * coral sand in a few tints, the same colliders (a box per 1.2 m piece) and cover points as the builder's.
 */
function bags(b: Builder, ax: number, az: number, bx: number, bz: number, threat: { x: number; z: number } | null, height = 1.05): void {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.05) return;
  const yaw = Math.atan2(-(bz - az), bx - ax);
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  const n = Math.max(1, Math.ceil(len / 1.2));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    b.col.addBox(x, b.ground(x, z) - 0.1 + height / 2, z, (len / n + 0.05) / 2, height / 2, 0.35, yaw, 'sandbag');
  }
  const courses = Math.max(2, Math.round(height / 0.24));
  const step = height / courses;
  for (let c = 0; c < courses; c++) {
    const inset = c === courses - 1 ? 0.12 : 0;
    // every other course shifted half a bag
    for (let d = c % 2 ? 0.05 : 0.35; d < len + 0.05; d += 0.6) {
      const dd = len < 0.5 ? len / 2 : Math.max(0.25, Math.min(d, len - 0.25));
      const x = ax + ux * dd, z = az + uz * dd;
      const g = b.ground(x, z) - 0.1;
      b.add(BAG, BAG_MATS[Math.floor(b.rng.next() * BAG_MATS.length)], x, g + step * (c + 0.5) - inset * 0.2, z,
        yaw + b.rng.range(-0.09, 0.09), b.rng.range(-0.03, 0.03), b.rng.range(-0.05, 0.05));
    }
  }
  if (threat) {
    let nx = -uz, nz = ux;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if ((threat.x - mx) * nx + (threat.z - mz) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    for (let d = 0.8; d < len; d += 2.2) {
      const x = ax + ux * d - nx * 0.75, z = az + uz * d - nz * 0.75;
      b.cover.push({ x, y: b.ground(x, z), z, nx, nz, claimedBy: -1 });
    }
  }
}

/** A frond as a drooping, tapered strip from the crown out along `a` (world geometry). */
function frond(x: number, y: number, z: number, a: number, len: number, droop: number, width = 0.6): BufferGeometry {
  const ux = Math.cos(a), uz = Math.sin(a), px = -uz, pz = ux;
  const pts: [number, number, number, number][] = [
    // along, rise, half width
    [0, 0, 0.12 * width / 0.6, 0], [len * 0.45, 0.35, width, 0], [len, -droop, 0.08 * width / 0.6, 0],
  ];
  const v: number[] = [];
  const at = (i: number, sd: number): number[] => {
    const [d, h, w] = pts[i];
    return [x + ux * d + px * w * sd, y + h, z + uz * d + pz * w * sd];
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a0 = at(i, -1), a1 = at(i, 1), b0 = at(i + 1, -1), b1 = at(i + 1, 1);
    v.push(...a0, ...a1, ...b1, ...a0, ...b1, ...b0);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * A coconut palm. The bombardment had stripped or snapped nearly every palm on Betio: most stand as bare shattered
 * trunks; some keep a few fronds, many of them brown. The trunk curves with its lean; a collider at its foot.
 */
function palm(b: Builder, x: number, z: number, h: number, intact: boolean): void {
  const g = b.ground(x, z) - 0.2;
  const a = b.rng.range(0, Math.PI * 2), lean = intact ? b.rng.range(0.03, 0.16) : b.rng.range(0, 0.1);
  const ux = Math.cos(a), uz = Math.sin(a);
  const burnt = !intact && b.rng.next() < 0.35;
  const segs = h > 6 ? 4 : 2;
  let px = x, py = g, pz = z;
  for (let i = 0; i < segs; i++) {
    const t1 = (i + 1) / segs;
    const off = lean * h * t1 * t1;
    const nx = x + ux * off, ny = g + h * t1, nz = z + uz * off;
    const dx = nx - px, dy = ny - py, dz = nz - pz, l = Math.hypot(dx, dy, dz);
    const r0 = 0.2 - 0.06 * (i / segs), r1 = 0.2 - 0.06 * t1;
    b.add(new CylinderGeometry(r1, r0, l, 6, 1, true), burnt ? TRUNK_BURNT : TRUNK, (px + nx) / 2, (py + ny) / 2, (pz + nz) / 2,
      Math.atan2(dx, dz), Math.acos(Math.min(1, dy / l)), 0);
    px = nx;
    py = ny;
    pz = nz;
  }
  if (intact) {
    const n = 5 + Math.floor(b.rng.next() * 4);
    for (let i = 0; i < n; i++) {
      const fa = (i / n) * Math.PI * 2 + b.rng.range(-0.3, 0.3);
      const dry = b.rng.next() < 0.35;
      b.add(frond(px, py, pz, fa, b.rng.range(3.2, 4.6), b.rng.range(1.2, 2.4) * (dry ? 1.6 : 1)), dry ? FROND_DRY : FROND, 0, 0, 0);
    }
  } else {
    // the snapped top: splinters
    b.add(new ConeGeometry(0.15, b.rng.range(0.5, 1.3), 4, 1, true), burnt ? TRUNK_BURNT : TRUNK, px, py + 0.35, pz, b.rng.range(0, 3), b.rng.range(-0.3, 0.3), 0);
  }
  // dead fronds on the sand round its foot (the crown blown off and lying beside a snapped one)
  const litter = intact ? Math.floor(b.rng.next() * 3) : b.rng.next() < 0.45 ? 3 + Math.floor(b.rng.next() * 3) : 0;
  for (let i = 0; i < litter; i++) {
    const la = b.rng.range(0, Math.PI * 2), ld = b.rng.range(1, intact ? 4 : 6);
    const lx = x + Math.cos(la) * ld, lz = z + Math.sin(la) * ld;
    b.add(frond(lx, b.ground(lx, lz) + 0.04, lz, b.rng.range(0, Math.PI * 2), b.rng.range(2.4, 4), 0.3), b.rng.next() < 0.25 ? FROND : FROND_DRY, 0, 0, 0);
  }
  b.col.addBox(x, g + Math.min(h, 4) / 2, z, 0.2, Math.min(h, 4) / 2, 0.2, 0, 'wood', true, true);
}

/** A palm felled by the shelling, lying on the sand: a log a man can lie behind. */
function fallenPalm(b: Builder, x: number, z: number, a: number): void {
  const len = b.rng.range(6, 11);
  const ux = Math.cos(a) * len / 2, uz = Math.sin(a) * len / 2;
  const g = b.ground(x, z);
  logAlong(b, b.rng.next() < 0.4 ? TRUNK_BURNT : TRUNK, x - ux, z - uz, x + ux, z + uz, g + 0.12, 0.2);
  b.col.addBox(x, g + 0.2, z, len / 2, 0.22, 0.22, Math.atan2(-uz, ux), 'wood', true, true);
  const threat = (x + z) % 2 > 1 ? LAGOON : { x, z: z - 100 };
  coverLine(b, x - ux * 0.8, z - uz * 0.8, x + ux * 0.8, z + uz * 0.8, threat);
}

/** Gun positions (kept clear of palms so their fields of fire stay open). */
const gunSpots: { x: number; z: number; bearing: number }[] = [];
/** Close to an inland gun, or in its field of fire (40 degrees either side, out to 140 m). */
const nearGun = (x: number, z: number): boolean => gunSpots.some((g) => {
  const d = Math.hypot(g.x - x, g.z - z);
  if (d < 25) return true;
  if (d > 140) return false;
  const f = (g.bearing * Math.PI) / 180;
  return ((x - g.x) * Math.sin(f) - (z - g.z) * Math.cos(f)) / d > Math.cos((40 * Math.PI) / 180);
});

function palms(b: Builder): void {
  // groves, not a grid: a jittered sweep with the density of the plantations (thinner where the shelling was
  // heaviest, behind the landing beaches; none on the airstrip)
  for (let z = -60; z < 520; z += 11) {
    for (let x = -840; x < 900; x += 11) {
      const px = x + b.rng.range(-5, 5), pz = z + b.rng.range(-5, 5);
      if (!onIsland(px, pz, 3) || onAirfield(px, pz, 8) || coralRoadDist(px, pz) < 4) continue;
      if (!clearOf(px, pz, 5) || inFootprint(b, px, pz, 3) || nearGun(px, pz)) continue;
      const behindBeach = px > -560 && px < 460 && pz < seawallZ(px) + 120;
      if (b.rng.next() > (behindBeach ? 0.4 : 0.7)) continue;
      const intact = b.rng.next() < (behindBeach ? 0.12 : 0.3);
      palm(b, px, pz, intact ? b.rng.range(9, 16) : b.rng.next() < 0.5 ? b.rng.range(1.5, 4.5) : b.rng.range(4.5, 9), intact);
    }
  }
  // the groves the shelling spared: tight clumps of standing palms, most of them away from the landing beaches
  for (let k = 0; k < 46; k++) {
    const cx = b.rng.range(-800, 880), cz = b.rng.range(40, 470);
    if (!onIsland(cx, cz, 15) || onAirfield(cx, cz, 14)) continue;
    const n = 5 + Math.floor(b.rng.next() * 8);
    for (let i = 0; i < n; i++) {
      const a = b.rng.range(0, Math.PI * 2), d = Math.sqrt(b.rng.next()) * 14;
      const px = cx + Math.cos(a) * d, pz = cz + Math.sin(a) * d;
      if (!onIsland(px, pz, 3) || onAirfield(px, pz, 8) || coralRoadDist(px, pz) < 4) continue;
      if (!clearOf(px, pz, 5) || inFootprint(b, px, pz, 3) || nearGun(px, pz)) continue;
      const intact = b.rng.next() < 0.5;
      palm(b, px, pz, intact ? b.rng.range(10, 17) : b.rng.range(3, 9), intact);
    }
  }
  for (let i = 0; i < 160; i++) {
    const x = b.rng.range(-800, 880), z = b.rng.range(-20, 500);
    if (!onIsland(x, z, 4) || onAirfield(x, z, 4) || !clearOf(x, z, 5) || inFootprint(b, x, z, 2) || nearGun(x, z)) continue;
    fallenPalm(b, x, z, b.rng.range(0, Math.PI));
  }
}

// ------------------------------------------------------------------------------------------- scrub and debris

/** Low bush shapes (beach naupaka and scrub): squashed icosahedra, cloned for each use (b.add moves its geometry). */
const SHRUB_DIMS = [[0.8, 0.8], [1.1, 0.7], [0.6, 1.0], [1.4, 0.6]];
const SHRUB_SHAPES: BufferGeometry[] = SHRUB_DIMS.map(([r, sy], k) => {
  // a lumpy, softly shaded mound: the corners pushed in and out a little, the normals those of a smooth dome
  const g = new IcosahedronGeometry(r, 0);
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const j = 1 + 0.18 * Math.sin(x * 7.1 + z * 5.3 + k * 1.7) * Math.cos(y * 6.2 - k);
    p.setXYZ(i, x * j, y * sy * j, z * j);
    const l = Math.hypot(x, y * 1.6, z) || 1;
    n.setXYZ(i, x / l, (y * 1.6) / l, z / l);
  }
  return g;
});
const SHRUB_MATS = [0x56672f, 0x4a5a2a, 0x63703a, 0x7f7447, 0x8e8150, 0x4a4433].map((c) => mat(c, { roughness: 0.95 }));
const RUBBLE_SHAPES: BufferGeometry[] = [0.18, 0.28, 0.42].map((r) => new DodecahedronGeometry(r, 0).scale(1, 0.6, 1));
const RUBBLE_MATS = [0xb9b2a1, 0x9f988b, 0xc9c0a8, 0x8a8478].map((c) => mat(c, { roughness: 1, flatShading: true }));
const PLANK = mat(0x7a6a52, { roughness: 1 });
const COCONUT = mat(0x5a4a30, { roughness: 0.9 });

/** A bush of a few blobs, no collider (it hides a man, it does not stop a bullet). */
function shrub(b: Builder, x: number, z: number, scale: number, dry: number): void {
  const n = 1 + Math.floor(b.rng.next() * 3);
  for (let i = 0; i < n; i++) {
    const sx = x + b.rng.range(-0.9, 0.9) * scale, sz = z + b.rng.range(-0.9, 0.9) * scale;
    const k = Math.floor(b.rng.next() * SHRUB_SHAPES.length);
    const shape = SHRUB_SHAPES[k].clone();
    if (scale !== 1) shape.scale(scale, scale, scale);
    const half = SHRUB_DIMS[k][0] * SHRUB_DIMS[k][1] * scale;
    const m = b.rng.next() < dry ? SHRUB_MATS[3 + Math.floor(b.rng.next() * 3)] : SHRUB_MATS[Math.floor(b.rng.next() * 3)];
    b.add(shape, m, sx, b.ground(sx, sz) + half * 0.5, sz, b.rng.range(0, 6));
  }
}

/** A pandanus (screw pine): a short leaning trunk on prop roots and a crown of long narrow leaves. */
function pandanus(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  const h = b.rng.range(1.6, 3.2), a = b.rng.range(0, Math.PI * 2), lean = b.rng.range(0.1, 0.35);
  const tx = x + Math.cos(a) * h * lean, tz = z + Math.sin(a) * h * lean;
  b.add(new CylinderGeometry(0.1, 0.13, h, 5, 1, true), TRUNK, (x + tx) / 2, g + h / 2, (z + tz) / 2, Math.atan2(tx - x, tz - z), Math.atan(lean), 0);
  for (let i = 0; i < 3; i++) {
    const ra = a + Math.PI + (i - 1) * 0.9;
    b.add(new CylinderGeometry(0.03, 0.04, 1.0, 4, 1, true), TRUNK, x + Math.cos(ra) * 0.3, g + 0.4, z + Math.sin(ra) * 0.3, ra, 0.6, 0);
  }
  const n = 9 + Math.floor(b.rng.next() * 5);
  for (let i = 0; i < n; i++) {
    const fa = (i / n) * Math.PI * 2 + b.rng.range(-0.2, 0.2);
    b.add(frond(tx, g + h, tz, fa, b.rng.range(1.3, 2.0), b.rng.range(0.4, 1.1), 0.12), b.rng.next() < 0.3 ? FROND_DRY : FROND, 0, 0, 0);
  }
}

/**
 * What lies between the landmarks: thickets of scrub and pandanus where the plantation was thin, coral rubble thrown
 * out of the shell holes and the dug-outs, splintered timbers and planks, sheets of roofing iron blown off the huts,
 * coconuts, ammunition boxes. All hand-scattered by rule (noise for the thickets), none of it on the airstrip.
 */
function scrubAndDebris(b: Builder): void {
  const land = (x: number, z: number, m: number): boolean =>
    onIsland(x, z, m) && z > seawallZ(x) + 5 && !onAirfield(x, z, 4) && coralRoadDist(x, z) > 3.5 && clearOf(x, z, 3) && !inFootprint(b, x, z, 1.5);
  // thickets: dense where the noise says, open sand between (the lanes stay readable)
  for (let z = -30; z < 520; z += 6) {
    for (let x = -840; x < 900; x += 6) {
      const px = x + b.rng.range(-2.8, 2.8), pz = z + b.rng.range(-2.8, 2.8);
      const thick = fbm(px / 55, pz / 55, 941, 3);
      if (b.rng.next() > smoothstep(-0.05, 0.3, thick) * 0.9) continue;
      if (!land(px, pz, 4) || nearGun(px, pz)) continue;
      // close behind the wall the shelling left little standing: smaller, drier, sparser
      const nearWall = pz < seawallZ(px) + 50;
      if (nearWall && b.rng.next() < 0.55) continue;
      if (!nearWall && b.rng.next() < 0.12) pandanus(b, px, pz);
      else shrub(b, px, pz, b.rng.range(0.6, nearWall ? 1.0 : 1.4), nearWall ? 0.7 : 0.3);
    }
  }
  // lone bushes everywhere else
  for (let i = 0; i < 1500; i++) {
    const x = b.rng.range(-820, 900), z = b.rng.range(-20, 520);
    if (land(x, z, 4) && !nearGun(x, z)) shrub(b, x, z, b.rng.range(0.4, 0.9), 0.5);
  }
  // coral rubble in heaps (thrown out of the dug-outs and shell holes) and scattered
  for (let k = 0; k < 420; k++) {
    const cx = b.rng.range(-820, 900), cz = b.rng.range(-10, 510);
    if (!land(cx, cz, 3)) continue;
    const n = 3 + Math.floor(b.rng.next() * 7);
    for (let i = 0; i < n; i++) {
      const x = cx + b.rng.range(-2.5, 2.5), z = cz + b.rng.range(-2.5, 2.5);
      b.add(RUBBLE_SHAPES[Math.floor(b.rng.next() * RUBBLE_SHAPES.length)].clone(), RUBBLE_MATS[Math.floor(b.rng.next() * RUBBLE_MATS.length)],
        x, b.ground(x, z) + 0.05, z, b.rng.range(0, 6), b.rng.range(-0.4, 0.4), b.rng.range(-0.4, 0.4));
    }
  }
  // splintered timbers, planks and roofing iron, ammunition boxes
  for (let i = 0; i < 950; i++) {
    const x = b.rng.range(-820, 900), z = b.rng.range(-10, 510);
    if (!land(x, z, 3)) continue;
    const g = b.ground(x, z), a = b.rng.range(0, Math.PI), r = b.rng.next();
    if (r < 0.35) {
      const l = b.rng.range(0.8, 2.6);
      logAlong(b, b.rng.next() < 0.4 ? TRUNK_BURNT : LOG, x - Math.cos(a) * l / 2, z - Math.sin(a) * l / 2, x + Math.cos(a) * l / 2, z + Math.sin(a) * l / 2, g + 0.08, b.rng.range(0.07, 0.14));
    } else if (r < 0.62) {
      b.add(new BoxGeometry(b.rng.range(1.2, 2.6), 0.04, 0.22), PLANK, x, g + 0.05, z, a, 0, b.rng.range(-0.15, 0.15));
    } else if (r < 0.8) {
      // a sheet of corrugated iron, bent and lying aslant
      b.add(new BoxGeometry(1.8, 0.03, 0.8, 1, 1, 1), RUST, x, g + 0.18, z, a, b.rng.range(-0.25, 0.25), b.rng.range(-0.3, 0.3));
    } else if (r < 0.9) {
      for (let k = 0; k < 4; k++) b.add(new IcosahedronGeometry(0.11, 0), COCONUT, x + b.rng.range(-1, 1), g + 0.08, z + b.rng.range(-1, 1));
    } else {
      b.box(x, g - 0.02, z, 0.75, 0.32, 0.42, a, b.rng.next() < 0.5 ? 0x6b5a3e : 0x5e5236, null);
    }
  }
}

// ------------------------------------------------------------------------------------------- the sea wall

/** Breaches in the wall (shell holes, the ramps for the carts) where men and vehicles get through. */
const WALL_GAPS = [-655, -590, -520, -455, -395, -330, -262, -198, -140, -86, -30, 32, 80, 136, 196, 252, 312, 372, 448, 520, 600, 690, 790];

/** The machine guns built into the wall (x), every 40-50 m, off the gaps. */
function wallGunSites(): number[] {
  const out: number[] = [];
  for (let x = -632; x < 560; x += 44) {
    let sx = x + 7 * Math.sin(x / 13);
    if (WALL_GAPS.some((g) => Math.abs(g - sx) < 9)) sx += 12;
    if (Math.abs(sx - T.pierX) < 14 || Math.abs(sx - T.wharfX) < 16) continue;
    out.push(sx);
  }
  return out;
}

/**
 * The sea wall of coconut logs along the lagoon shore, a metre and a half above the beach: logs laid between posts,
 * the gaps where it was breached, the broken logs strewn in them. Cover at its foot for the Marines on the beach,
 * the fire step behind it for the Japanese.
 */
function seaWall(b: Builder, guns: number[]): void {
  const top = T.land + 0.45;
  for (let x = -700; x < 880; x += 4) {
    const xm = x + 2;
    const z = seawallZ(xm);
    const yaw = Math.atan2(-(seawallZ(x + 4) - seawallZ(x)), 4);
    const ux = Math.cos(yaw), uz = -Math.sin(yaw);
    const gap = WALL_GAPS.some((g) => Math.abs(xm - g) < (Math.abs(g - T.pierX) < 20 ? 6 : 3.5)) || Math.abs(xm - T.pierX) < 6 || Math.abs(xm - T.wharfX) < 6;
    if (gap) {
      // logs thrown down in the breach
      if (b.rng.next() < 0.6) {
        const g = b.ground(xm, z - 1);
        logAlong(b, LOG_DARK, xm - 1.6, z - 1.2, xm + 1.2, z - 0.2 + b.rng.range(-1, 1), g + 0.15, 0.15);
      }
      continue;
    }
    if (guns.some((gx) => Math.abs(gx - xm) < 2.6)) continue; // a pillbox stands in the wall here
    const base = Math.min(b.ground(xm, z - 1.2), b.ground(xm, z)) - 0.3;
    const n = Math.ceil((top - base) / 0.31);
    for (let i = 0; i < n; i++) {
      const y = base + 0.15 + i * ((top - base - 0.15) / n);
      const m = (i + Math.floor(xm)) % 5 === 0 ? LOG_DARK : LOG;
      logAlong(b, m, xm - ux * 2.06, z - uz * 2.06, xm + ux * 2.06, z + uz * 2.06, y + 0.15, 0.155);
    }
    for (const o of [-1, 1]) {
      const px = xm + ux * o, pz = z + uz * o - 0.32;
      b.add(new CylinderGeometry(0.12, 0.14, top - base + 0.2, 6, 1, true), LOG_DARK, px, (top + base) / 2 + 0.1, pz);
    }
    b.col.addBox(xm, (top + base) / 2, z, 2.05, (top - base) / 2, 0.3, yaw, 'wood');
    // the Marines huddled at its foot on the beach; the Japanese fired over it from the step behind
    const cz = z - 0.95;
    b.cover.push({ x: xm, y: b.ground(xm, cz), z: cz, nx: 0, nz: 1, claimedBy: -1 });
    if ((Math.floor(xm / 4) & 1) === 0) b.cover.push({ x: xm, y: b.ground(xm, z + 1.1), z: z + 1.1, nx: 0, nz: -1, claimedBy: -1 });
  }
}

/**
 * A log pillbox in the sea wall: coconut logs and coral sand, its slit just over the wall's top, the machine gun
 * (a Type 92) laid obliquely across the reef. It stands forward of the wall line so the gun can sweep along the beach.
 */
function wallPillbox(b: Builder, x: number, aim: Vec2, guns: EmplacementDef[], hmg: string): void {
  const z = seawallZ(x);
  const yaw = yawToward(x, z, { x, z: z - 100 });
  const at = frame(x, z, yaw);
  const g = T.land;
  const base = b.ground(x, z - 1.4) - 0.3;
  // front wall below the slit, the side walls, the log roof and its sand
  const [fx, fz] = at(0, -1.25);
  b.box(fx, base, fz, 3.6, g + 0.28 - base, 0.6, yaw, 0x6a5d4a, 'wood');
  // the side walls and roof stop a metre short at the back: the open rear is the crew's way in, and the gunner's
  // place behind the Type 92 stays reachable on the 2 m navigation grid whatever lies along the wall
  for (const sd of [-1, 1]) {
    const [sx, sz] = at(sd * 1.65, -0.3);
    b.box(sx, base, sz, 0.6, g + 1.45 - base, 2.5, yaw, 0x6a5d4a, 'wood');
  }
  const [rx, rz] = at(0, -0.3);
  b.box(rx, g + 0.95, rz, 3.9, 0.5, 2.6, yaw, 0x5c5040, 'wood');
  b.add(new CylinderGeometry(1.4, 2.2, 0.9, 4, 1), mat(SAND, { roughness: 1 }), rx, g + 1.88, rz, yaw + Math.PI / 4);
  for (const lx of [-1.2, 0, 1.2]) {
    const [lxw, lzw] = at(lx, -1.5);
    b.add(new CylinderGeometry(0.15, 0.15, 3.6, 6, 1, true), LOG_DARK, lxw, g + 1.05, lzw, yaw + Math.PI / 2, Math.PI / 2, 0);
  }
  guns.push(gunNest(b, hmg, x, z + 0.25, aim, 'Type 92 heavy machine gun in a log pillbox in the sea wall, across the reef', 'none'));
  tarawaNests.push({ x, z });
}

// ------------------------------------------------------------------------------------------- on the reef

/** Double-apron wire on the reef, in runs with gaps (rusted, half under water). */
function reefWire(b: Builder, out: number, x0: number, x1: number): void {
  let x = x0;
  while (x < x1) {
    const len = b.rng.range(18, 40);
    const za = seawallZ(x) - BEACH_W - out + b.rng.range(-4, 4), zb = seawallZ(x + len) - BEACH_W - out + b.rng.range(-4, 4);
    if (clearOf(x, za, 6) && clearOf(x + len, zb, 6) && Math.abs(x + len / 2 - T.pierX) > len / 2 + 6) b.barbedWire(x, za, x + len, zb);
    x += len + b.rng.range(8, 20);
  }
}

/** A concrete tetrahedron (anti-boat obstacle), about 1.3 m high. */
function tetrahedron(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  b.add(new ConeGeometry(0.95, 1.35, 3, 1), mat(0x8e8a7c, { roughness: 1 }), x, g + 0.62, z, b.rng.range(0, 2));
  b.col.addBox(x, g + 0.5, z, 0.6, 0.5, 0.6, 0, 'concrete', true, true);
  b.cover.push({ x, y: g, z: z - 1, nx: 0, nz: 1, claimedBy: -1 });
}

/** The fence of coconut-log posts the Japanese set out on the reef to steer the boats into the guns' lanes. */
function logFence(b: Builder, x0: number, x1: number, out: number): void {
  for (let x = x0; x < x1; x += b.rng.range(1.4, 2.4)) {
    if (b.rng.next() < 0.12) { x += b.rng.range(4, 9); continue; } // shot away
    const z = seawallZ(x) - BEACH_W - out + 5 * Math.sin(x / 40);
    if (!clearOf(x, z, 4) || Math.abs(x - T.pierX) < 8) continue;
    const g = b.ground(x, z), h = b.rng.range(1.6, 2.3);
    b.add(new CylinderGeometry(0.14, 0.16, h, 6, 1, true), LOG_DARK, x, g + h / 2 - 0.1, z, 0, b.rng.range(-0.12, 0.12), b.rng.range(-0.12, 0.12));
    b.col.addBox(x, g + h / 2, z, 0.16, h / 2, 0.16, 0, 'wood', true, true);
  }
}

/**
 * The Central Pier: a deck of planks on coconut-log piles from the beach out across the reef to the deep water,
 * a shed near its end. Burnt through in places (it was set on fire to clear the snipers under it). Men walk under it
 * in the water; the piles stop bullets.
 */
function pier(b: Builder): void {
  const x = T.pierX, z0 = seawallZ(x) - 1, z1 = reefZ(x) - 24;
  const deckY = 1.7, w = 4.6;
  for (let z = z0; z > z1; z -= 4) {
    const zm = z - 2;
    const burnt = zm < z0 - 140 && zm > z0 - 180;
    if (!(burnt && b.rng.next() < 0.5)) {
      b.box(x, deckY - 0.12, zm, w, 0.16, 4.02, 0, burnt ? 0x2c2620 : 0x7a6a52, 'wood');
      // the stringers under the deck
      for (const sx of [-1.6, 0, 1.6]) b.add(new BoxGeometry(0.22, 0.28, 4.02), burnt ? BURNT : LOG_DARK, x + sx, deckY - 0.32, zm);
    }
    for (const sx of [-2.1, 2.1]) {
      const g = b.ground(x + sx, zm);
      const h = deckY - g;
      b.add(new CylinderGeometry(0.17, 0.19, h, 6, 1, true), LOG_DARK, x + sx, g + h / 2 - 0.15, zm);
      b.col.addBox(x + sx, g + h / 2, zm, 0.19, h / 2, 0.19, 0, 'wood');
    }
  }
  // the deck as a collider (it stops fire from below and above; men under it wade beneath)
  const len = z0 - z1;
  b.col.addBox(x, deckY - 0.2, (z0 + z1) / 2, w / 2, 0.2, len / 2, 0, 'wood', true, true);
  // cover along both sides of the pier for the men wading in beside it
  for (const sd of [-1, 1]) coverLine(b, x + sd * 3.2, z0 - 20, x + sd * 3.2, z1 + 10, { x: x - sd * 100, z: (z0 + z1) / 2 });
  // the T-head at the end and its shed
  b.box(x, deckY - 0.12, z1 - 4, 16, 0.16, 8, 0, 0x6e604c, 'wood');
  for (const sx of [-7, -2.5, 2.5, 7]) {
    const g = b.ground(x + sx, z1 - 4);
    b.add(new CylinderGeometry(0.17, 0.19, deckY - g, 6, 1, true), LOG_DARK, x + sx, (deckY + g) / 2, z1 - 4);
  }
  b.box(x + 3, deckY, z1 - 4, 6, 2.6, 4.5, 0, 0x5e5a50, 'wood');
  b.add(new BoxGeometry(6.6, 0.12, 5.1), mat(0x4a4a48, { metalness: 0.3 }), x + 3, deckY + 2.75, z1 - 4, 0, 0, 0.1);
  // a shed halfway along (the Japanese snipers' hide)
  const zs = z0 - 95;
  b.box(x - 0.6, deckY, zs, 3.2, 2.3, 3.6, 0, 0x5b5146, 'wood');
}

/** The Burns-Philp wharf: a short pier of coral fill faced with logs, a burnt-out warehouse at its root. */
function wharf(b: Builder): void {
  const x = T.wharfX, z0 = seawallZ(x), z1 = z0 - 70;
  for (let z = z0; z > z1; z -= 5) {
    const g = Math.min(b.ground(x - 5, z - 2.5), b.ground(x + 5, z - 2.5)) - 0.4;
    b.box(x, g, z - 2.5, 10, 2.1 - g, 5.02, 0, 0x8f8878, 'concrete');
  }
  coverLine(b, x - 6, z0 - 8, x - 6, z1 + 4, { x: x + 100, z: z0 - 30 });
  coverLine(b, x + 6, z0 - 8, x + 6, z1 + 4, { x: x - 100, z: z0 - 30 });
  b.ruin(x + 4, z0 + 24, 0.05, 22, 12, 4.2, 0x6f6a62);
}

/** The hulk of the sunk freighter on the reef: rusted, broken-backed, listing. */
function hulk(b: Builder): void {
  const { x, z, yaw } = T.hulk;
  const at = frame(x, z, yaw);
  const g = b.ground(x, z) - 0.6;
  const parts: [number, number, number][] = [[-15, 30, 0.07], [15.6, 28, -0.04]]; // (centre along, length, list)
  for (const [lz, len, list] of parts) {
    const [px, pz] = at(0, lz);
    b.add(new BoxGeometry(9, 5.8, len), RUST, px, g + 2.9, pz, yaw, lz > 0 ? 0.04 : -0.03, list);
    b.add(new BoxGeometry(8.4, 0.3, len - 1), mat(0x4a3424), px, g + 5.9, pz, yaw, 0, list);
    b.col.addBox(px, g + 2.9, pz, 4.5, 2.9, len / 2, yaw, 'steel');
    // cover in its lee for the men wading in
    b.cover.push({ x: px + Math.cos(yaw) * 0, y: b.ground(px, pz + 6), z: pz + 6, nx: 0, nz: 1, claimedBy: -1 });
  }
  // the bow and the bridge, the funnel, the masts
  const [bx, bz] = at(0, -32);
  b.add(new ConeGeometry(4.5, 7, 4, 1), RUST, bx, g + 3.2, bz, yaw + Math.PI / 4, Math.PI / 2, 0);
  const [hx, hz] = at(0, 6);
  b.add(new BoxGeometry(7, 4, 7), mat(0x6b4a34), hx, g + 7.8, hz, yaw);
  b.add(new CylinderGeometry(1.1, 1.2, 4.5, 10), BURNT, ...at(0, 12), g + 8.2, yaw);
  for (const lz of [-20, 22]) b.add(new CylinderGeometry(0.15, 0.2, 11, 6), mat(0x3a2c22), ...at(0, lz), g + 11, 0, 0.15, 0.05);
  coverLine(b, ...at(5.5, -28), ...at(5.5, 28), { x: x, z: z + 150 });
}

/** An LVT amtrac knocked out (burnt hull, tracks, the cab at the front): on the reef, the beach or against the wall. */
function deadAmtrac(b: Builder, x: number, z: number, yaw: number, nose = 0, fire = true): void {
  const at = frame(x, z, yaw);
  const g = b.ground(x, z) - 0.2;
  const hull = b.rng.next() < 0.5 ? BURNT : mat(OLIVE, { roughness: 0.9 });
  b.add(new BoxGeometry(3.2, 1.6, 7.6), hull, x, g + 1.15 + nose * 1.5, z, yaw, nose, 0);
  for (const sd of [-1, 1]) {
    const [tx, tz] = at(sd * 1.5, 0);
    b.add(new BoxGeometry(0.6, 1.2, 7.9), BURNT, tx, g + 0.6 + nose * 1.5, tz, yaw, nose, 0);
    // the grousers along the track
    for (let k = -3; k <= 3; k++) {
      const [gx, gz] = at(sd * 1.82, k * 1.1);
      b.add(new BoxGeometry(0.08, 0.5, 0.3), BURNT, gx, g + 0.6 + nose * (1.5 - k * 1.1 * Math.sin(nose)), gz, yaw);
    }
  }
  const [cx, cz] = at(0, -2.8);
  b.add(new BoxGeometry(3, 1.1, 1.6), hull, cx, g + 2.3 + nose * 2.6, cz, yaw, nose, 0);
  b.col.addBox(x, g + 1.2 + nose * 1.5, z, 1.75, 1.3, 3.9, yaw, 'steel', true, true);
  b.cover.push({ x: at(0, 4.6)[0], y: b.ground(...at(0, 4.6)), z: at(0, 4.6)[1], nx: 0, nz: 1, claimedBy: -1 });
  tarawaFires.push({ x, z, fire });
}

/** A landing craft (LCVP) holed on the edge of the reef, half sunk. */
function deadBoat(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z) - 0.5;
  const at = frame(x, z, yaw);
  const list = b.rng.range(-0.25, 0.25);
  b.add(new BoxGeometry(3.2, 0.45, 10.6), BURNT, x, g + 0.2, z, yaw, 0, list);
  for (const sd of [-1, 1]) b.add(new BoxGeometry(0.12, 1.4, 10.4), b.rng.next() < 0.5 ? mat(0x3b4038) : BURNT, ...at(sd * 1.55, 0), g + 0.85, yaw, 0, list);
  b.add(new BoxGeometry(3.2, 1.3, 3.2), mat(0x3b4038), ...at(0, 3.6), g + 0.9, yaw, 0, list);
  b.col.addBox(x, g + 0.8, z, 1.65, 0.8, 5.3, yaw, 'steel', true, true);
  tarawaFires.push({ x, z, fire: false });
}

// ------------------------------------------------------------------------------------------- the Japanese works

/**
 * A pillbox of coconut logs and coral sand: a log box under a sloping mound of sand, the firing slit at the front,
 * the entrance at the back. Bullets stop on it; a man lies against its flanks.
 */
function logPillbox(b: Builder, x: number, z: number, toward: Vec2, w = 4.6, d = 4.2): void {
  const yaw = yawToward(x, z, toward);
  const at = frame(x, z, yaw);
  const g = b.ground(x, z) - 0.3;
  b.footprint(x, z, w + 3, d + 3, yaw);
  b.box(x, g, z, w, 1.9, d, yaw, 0x6a5d4a, 'wood');
  // the sand piled over it, the logs of the slit
  b.add(new CylinderGeometry(Math.min(w, d) * 0.45, Math.max(w, d) * 0.82, 2.0, 4, 1), mat(SAND, { roughness: 1 }), x, g + 1.25, z, yaw + Math.PI / 4);
  const [sx, sz] = at(0, -d / 2 - 0.05);
  b.add(new BoxGeometry(w * 0.5, 0.28, 0.1), mat(0x141210), sx, g + 1.25, sz, yaw);
  logAlong(b, LOG_DARK, ...at(-w * 0.35, -d / 2 - 0.2), ...at(w * 0.35, -d / 2 - 0.2), g + 1.55, 0.14);
  for (const lx of [-w / 2 - 1.1, w / 2 + 1.1]) {
    const [cx, cz] = at(lx, 0.6);
    const nx = Math.sign(lx) * Math.cos(yaw), nz = -Math.sign(lx) * Math.sin(yaw);
    b.cover.push({ x: cx, y: b.ground(cx, cz), z: cz, nx: -nx, nz: -nz, claimedBy: -1 });
  }
  const [bx, bz] = at(0, d / 2 + 1.2);
  b.cover.push({ x: bx, y: b.ground(bx, bz), z: bz, nx: -Math.sin(yaw) * -1, nz: -Math.cos(yaw) * -1, claimedBy: -1 });
}

/** A steel pillbox (a turret of riveted plate with slits) half dug into the sand. */
function steelPillbox(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z) - 0.5;
  b.cylinder(x, g, z, 1.5, 1.7, 2.1, STEEL, 'steel', 10);
  b.add(new CylinderGeometry(1.2, 1.55, 0.5, 10), mat(0x45473f, { metalness: 0.4 }), x, g + 2.35, z);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    b.add(new BoxGeometry(0.6, 0.15, 0.1), mat(0x101010), x + Math.cos(a) * 1.68, g + 1.7, z + Math.sin(a) * 1.68, -a + Math.PI / 2);
  }
  b.add(new CylinderGeometry(2.2, 3.0, 0.8, 10), mat(SAND, { roughness: 1 }), x, g + 0.6, z);
  b.footprint(x, z, 4, 4, 0);
}

/**
 * Shibasaki's command post: a two-storey blockhouse of reinforced concrete, walls about a metre thick, sand banked
 * against its long sides; steel doors at the ends behind blast walls, loopholes, the ventilators on the roof, the
 * scars of the shells that could not break it.
 */
function commandBunker(b: Builder): void {
  const { x, z, yaw } = T.command;
  const at = frame(x, z, yaw);
  const g = Math.min(b.ground(x - 13, z), b.ground(x + 13, z), b.ground(x, z)) - 0.3;
  const W = 26, D = 15;
  b.footprint(x, z, W + 6, D + 8, yaw);
  b.box(x, g, z, W, 4.4, D, yaw, CONC, 'concrete');
  b.box(x, g + 4.4, z, W - 5, 3.4, D - 4, yaw, 0x9c9686, 'concrete');
  b.box(x, g + 7.8, z, W - 4.4, 0.5, D - 3.4, yaw, 0x8f897a, 'concrete');
  // the sand banked against the long sides (a sloping skirt)
  for (const sd of [-1, 1]) {
    const [sx, sz] = at(0, sd * (D / 2 + 1.6));
    b.add(new BoxGeometry(W - 2, 3.4, 4), mat(SAND, { roughness: 1 }), sx, g + 1.4, sz, yaw, sd * 0.55, 0);
    b.col.addBox(sx, g + 1.2, sz, (W - 2) / 2, 1.2, 1.6, yaw, 'earth');
  }
  // loopholes on the ends and the upper storey, the doors, the blast walls
  for (const sd of [-1, 1]) {
    for (const y of [1.6, 5.6]) {
      for (const lz of [-3, 0, 3]) {
        const [lx, lzw] = at(sd * (y > 4 ? (W - 5) / 2 + 0.02 : W / 2 + 0.02), lz * (y > 4 ? 0.7 : 1));
        b.add(new BoxGeometry(0.1, 0.3, 0.8), mat(0x151412), lx, g + y, lzw, yaw);
      }
    }
    const [dx, dz] = at(sd * (W / 2 + 0.03), 4.6);
    b.add(new BoxGeometry(0.12, 2.1, 1.3), mat(0x3b3d38, { metalness: 0.5 }), dx, g + 1.05, dz, yaw);
    const [wx, wz] = at(sd * (W / 2 + 2.6), 4.6);
    b.box(wx, g - 0.2, wz, 0.9, 2.4, 3.6, yaw, CONC, 'concrete');
    coverLine(b, ...at(sd * (W / 2 + 3.6), 2.8), ...at(sd * (W / 2 + 3.6), 6.4), { x: x + sd * 100 * Math.cos(yaw), z: z - sd * 100 * Math.sin(yaw) });
  }
  for (const lx of [-6, 0, 6]) {
    const [vx, vz] = at(lx, 0);
    b.cylinder(vx, g + 8.2, vz, 0.35, 0.4, 1.1, 0x5f5b52, null, 8);
  }
  // shell scars (dark scorch on the walls)
  for (let i = 0; i < 9; i++) {
    const [sx, sz] = at(b.rng.range(-W / 2, W / 2), -D / 2 - 0.03);
    b.add(new BoxGeometry(b.rng.range(0.8, 2.2), b.rng.range(0.6, 1.6), 0.06), mat(0x4a463e), sx, g + b.rng.range(1, 6.5), sz, yaw);
  }
  // cover all round it for the men working in with the charges
  coverLine(b, ...at(-W / 2, -D / 2 - 2), ...at(W / 2, -D / 2 - 2), { x: x + Math.sin(yaw) * 100, z: z + Math.cos(yaw) * 100 });
}

/** The entrances and vents of a sand-covered bombproof (the mound itself is part of the ground). */
function bombproof(b: Builder, m: (typeof MOUNDS)[number]): void {
  const at = frame(m.x, m.z, m.yaw);
  b.footprint(m.x, m.z, (m.hx + m.r) * 2 * 0.8, (m.hz + m.r) * 2 * 0.8, m.yaw);
  for (const sd of [-1, 1]) {
    // the entrance at each end: a concrete portal and its blast wall
    const [ex, ez] = at(sd * (m.hx + m.r * 0.75), m.hz * 0.3);
    const g = b.ground(ex, ez);
    const yaw = m.yaw + (sd > 0 ? -Math.PI / 2 : Math.PI / 2);
    b.box(ex, g - 0.4, ez, 2.6, 2.6, 0.6, yaw, CONC, 'concrete');
    b.add(new BoxGeometry(1.1, 1.8, 0.1), mat(0x121110), ...at(sd * (m.hx + m.r * 0.75 - 0.32), m.hz * 0.3), g + 0.6, yaw);
    const [wx, wz] = at(sd * (m.hx + m.r * 0.75 + 2.2), m.hz * 0.3);
    b.box(wx, b.ground(wx, wz) - 0.3, wz, 0.7, 2.1, 3, m.yaw, CONC, 'concrete');
  }
  for (const lx of [-m.hx * 0.5, m.hx * 0.5]) {
    const [vx, vz] = at(lx, 0);
    b.cylinder(vx, b.ground(vx, vz) - 0.2, vz, 0.3, 0.32, 1.0, 0x6a675e, null, 8);
  }
}

/**
 * An 8-inch coast defence gun (a British Vickers gun, one of the "Singapore guns") in its concrete pit: the pedestal,
 * the gunhouse of steel plate, the long barrel to the sea; its magazine beside it under the sand. `wrecked`: thrown
 * off its mounting by a hit on the magazine.
 */
function eightInchGun(b: Builder, x: number, z: number, aim: number, wrecked: boolean): void {
  const g = b.ground(x, z);
  // the pit: a ring of concrete
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2, a1 = ((i + 1) / 12) * Math.PI * 2;
    const r = 7.5;
    const ax = x + Math.cos(a0) * r, az = z + Math.sin(a0) * r, bx = x + Math.cos(a1) * r, bz = z + Math.sin(a1) * r;
    b.box((ax + bx) / 2, g - 0.4, (az + bz) / 2, Math.hypot(bx - ax, bz - az) + 0.1, 1.5, 1.2, Math.atan2(-(bz - az), bx - ax), CONC, 'concrete');
  }
  b.footprint(x, z, 16, 16, 0);
  b.cylinder(x, g - 0.2, z, 1.6, 2.0, 1.3, 0x55574f, 'steel', 12);
  const ux = Math.sin(aim), uz = Math.cos(aim);
  const tilt = wrecked ? 0.35 : 0;
  b.add(new BoxGeometry(4.6, 2.7, 5.4), mat(wrecked ? 0x2f2c28 : 0x5b5e55, { metalness: 0.35 }), x, g + 2.4 + tilt * 1.5, z, aim, 0, tilt);
  b.col.addBox(x, g + 2.4, z, 2.3, 1.35, 2.7, aim, 'steel');
  const len = 9.2;
  const bx = x + ux * (2.6 + len / 2), bz = z + uz * (2.6 + len / 2);
  b.add(new CylinderGeometry(0.17, 0.26, len, 12), mat(0x3e403a, { metalness: 0.5 }), bx, g + 2.6 - (wrecked ? 1.4 : -0.4), bz, aim, Math.PI / 2 - (wrecked ? -0.18 : 0.06), 0);
  // the magazine behind, under its sand
  const mx = x - ux * 16, mz = z - uz * 16;
  b.box(mx, b.ground(mx, mz) - 0.3, mz, 7, 2.8, 5, aim, CONC, 'concrete');
  b.add(new CylinderGeometry(3, 5.6, 2.2, 4, 1), mat(SAND, { roughness: 1 }), mx, b.ground(mx, mz) + 1.6, mz, aim + Math.PI / 4);
  b.footprint(mx, mz, 9, 7, aim);
  if (wrecked) tarawaFires.push({ x: mx, z: mz, fire: false });
}

/** A twin 12.7 cm dual-purpose gun in a sandbagged ring (by the ocean shore). */
function twinDP(b: Builder, x: number, z: number, aim: number): void {
  const g = b.ground(x, z);
  for (let i = 0; i < 10; i++) {
    const a0 = (i / 10) * Math.PI * 2, a1 = ((i + 1) / 10) * Math.PI * 2;
    if (i === 7) continue;
    b.sandbags(x + Math.cos(a0) * 5, z + Math.sin(a0) * 5, x + Math.cos(a1) * 5, z + Math.sin(a1) * 5, null, 1.1);
  }
  b.cylinder(x, g, z, 1.1, 1.3, 1.2, 0x50534b, 'steel', 10);
  b.add(new BoxGeometry(3, 2, 3.4), mat(0x5a5d55, { metalness: 0.3 }), x, g + 2.1, z, aim);
  for (const sd of [-0.45, 0.45]) {
    const ox = Math.cos(aim) * sd, oz = -Math.sin(aim) * sd;
    b.add(new CylinderGeometry(0.08, 0.11, 5.8, 8), mat(0x3e403a, { metalness: 0.5 }), x + ox - Math.sin(aim) * 3.6, g + 2.9, z + oz - Math.cos(aim) * 3.6, aim, -Math.PI / 2 + 0.55, 0);
  }
  b.footprint(x, z, 11, 11, 0);
}

/** A 75 mm mountain gun or a 37 mm gun in a log revetment (open at the back). */
function fieldGun(b: Builder, x: number, z: number, toward: Vec2, big: boolean): void {
  const yaw = yawToward(x, z, toward);
  const at = frame(x, z, yaw);
  const g = b.ground(x, z);
  for (const [ax, az, bx, bz] of [[-2.6, -1.8, 2.6, -1.8], [-2.6, -1.8, -2.8, 1.6], [2.6, -1.8, 2.8, 1.6]]) {
    const [p, q] = at(ax, az), [r, s] = at(bx, bz);
    for (let k = 0; k < 3; k++) logAlong(b, LOG, p, q, r, s, g + 0.15 + k * 0.28, 0.14);
    b.col.addBox((p + r) / 2, g + 0.45, (q + s) / 2, Math.hypot(r - p, s - q) / 2, 0.45, 0.2, Math.atan2(-(s - q), r - p), 'wood');
  }
  b.add(new BoxGeometry(1.6, 0.9, 0.08), mat(0x4d5040, { metalness: 0.3 }), ...at(0, -0.6), g + 0.8, yaw);
  b.add(new CylinderGeometry(0.05, 0.07, big ? 1.9 : 1.6, 8), mat(0x33352f, { metalness: 0.5 }), ...at(0, -1.4), g + 0.85, yaw, -Math.PI / 2 + 0.05, 0);
  for (const sd of [-0.7, 0.7]) b.add(new CylinderGeometry(0.42, 0.42, 0.1, 10), mat(0x2f2c26), ...at(sd, 0), g + 0.42, yaw, 0, Math.PI / 2);
  b.cover.push({ x: at(1.6, 0.4)[0], y: g, z: at(1.6, 0.4)[1], nx: -Math.sin(yaw), nz: -Math.cos(yaw), claimedBy: -1, strong: true });
}

/** A Japanese aircraft burnt out in its revetment (a fighter or a twin-engined bomber). */
function deadPlane(b: Builder, x: number, z: number, yaw: number, bomber: boolean): void {
  const at = frame(x, z, yaw);
  const g = b.ground(x, z);
  const L = bomber ? 19 : 9, R = bomber ? 1.0 : 0.6, span = bomber ? 25 : 12;
  const skin = b.rng.next() < 0.5 ? BURNT : mat(0x6d6f5c, { roughness: 0.8, metalness: 0.3 });
  b.add(new CylinderGeometry(R * 0.5, R, L * 0.7, 10, 1, true), skin, x, g + R * 0.9, z, yaw, Math.PI / 2, 0);
  b.add(new CylinderGeometry(0.1, R * 0.5, L * 0.3, 8, 1, true), skin, ...at(0, L * 0.5), g + R * 1.1, yaw, Math.PI / 2 - 0.08, 0);
  // the wings: one whole, one broken off and lying beside
  b.add(new BoxGeometry(span * 0.5, 0.16, bomber ? 3.4 : 2), skin, ...at(-span * 0.25, -L * 0.05), g + 0.5, yaw, 0, -0.08);
  b.add(new BoxGeometry(span * 0.4, 0.16, bomber ? 3 : 1.8), BURNT, ...at(span * 0.3, L * 0.1), g + 0.12, yaw + 0.3, 0, 0.05);
  b.add(new BoxGeometry(bomber ? 6 : 3.2, 0.12, 1.2), skin, ...at(0, L * 0.6), g + R * 1.2, yaw);
  if (bomber) for (const sd of [-4, 4]) b.add(new CylinderGeometry(0.75, 0.6, 2.6, 8), BURNT, ...at(sd, -2.5), g + 0.8, yaw, Math.PI / 2, 0);
  b.col.addBox(x, g + R, z, R + 0.2, R, L * 0.45, yaw, 'steel', true, true);
}

/** A U-shaped aircraft revetment of logs and sand, open to the taxiway. */
function revetment(b: Builder, x: number, z: number, yaw: number, w: number): void {
  const at = frame(x, z, yaw);
  const d = w * 0.8;
  for (const [ax, az, bx, bz] of [[-w / 2, d / 2, w / 2, d / 2], [-w / 2, -d / 2, -w / 2, d / 2], [w / 2, -d / 2, w / 2, d / 2]]) {
    const [p, q] = at(ax, az), [r, s] = at(bx, bz);
    const n = Math.ceil(Math.hypot(r - p, s - q) / 4);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, mx = p + (r - p) * t, mz = q + (s - q) * t;
      const g = b.ground(mx, mz) - 0.4;
      b.box(mx, g, mz, Math.hypot(r - p, s - q) / n + 0.3, 2.3, 2.6, Math.atan2(-(s - q), r - p), SAND, 'earth', { params: { roughness: 1 } });
    }
    coverLine(b, p, q, r, s, { x: x + Math.sin(yaw) * 100, z: z + Math.cos(yaw) * 100 });
  }
}

/** A Type 95 light tank of the SNLF knocked out (they had seven on Betio). */
function deadType95(b: Builder, x: number, z: number, yaw: number): void {
  const at = frame(x, z, yaw);
  const g = b.ground(x, z);
  b.add(new BoxGeometry(2.1, 1.1, 4.3), BURNT, x, g + 0.95, z, yaw);
  for (const sd of [-1, 1]) b.add(new BoxGeometry(0.4, 0.75, 4.2), BURNT, ...at(sd * 1.05, 0), g + 0.4, yaw);
  b.add(new CylinderGeometry(0.75, 0.85, 0.75, 8), mat(0x3a3a30), ...at(0.2, -0.3), g + 1.85, yaw);
  b.add(new CylinderGeometry(0.04, 0.05, 1.3, 6), BURNT, ...at(0.2, -1.3), g + 1.9, yaw, -Math.PI / 2, 0);
  b.col.addBox(x, g + 1, z, 1.15, 1, 2.2, yaw, 'steel');
  tarawaFires.push({ x, z, fire: false });
}

/** Fuel drums stacked and toppled (some burning: the fuel dumps hit by the bombardment). */
function drums(b: Builder, x: number, z: number, n: number, fire: boolean): void {
  for (let i = 0; i < n; i++) {
    const px = x + b.rng.range(-3.5, 3.5), pz = z + b.rng.range(-3.5, 3.5);
    const g = b.ground(px, pz);
    const down = b.rng.next() < 0.3;
    b.add(new CylinderGeometry(0.29, 0.29, 0.88, 9), mat(b.rng.next() < 0.5 ? 0x4c4e3c : 0x6b3b26, { roughness: 0.8, metalness: 0.3 }), px, g + (down ? 0.29 : 0.44), pz, b.rng.range(0, 3), down ? Math.PI / 2 : 0, 0);
  }
  b.col.addBox(x, b.ground(x, z) + 0.45, z, 2.6, 0.45, 2.6, 0, 'steel', true, false);
  tarawaFires.push({ x, z, fire });
}

/** A concrete water cistern, shell-holed. */
function cistern(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  b.cylinder(x, g - 0.2, z, 3, 3, 3, 0x9a9585, 'concrete', 14);
  b.add(new BoxGeometry(1.4, 1.1, 0.2), mat(0x141311), x + 2.95, g + 1.7, z, Math.PI / 2);
  b.footprint(x, z, 6.4, 6.4, 0);
}

/** A wooden barracks or store shed of the garrison, burnt out to its frame and its iron roof sheets. */
function hutRuin(b: Builder, x: number, z: number, yaw: number): void {
  b.ruin(x, z, yaw, b.rng.range(14, 22), b.rng.range(7, 9), b.rng.range(1.6, 2.8), b.rng.next() < 0.5 ? 0x5a4e40 : 0x6f6a5e);
  const at = frame(x, z, yaw);
  for (let i = 0; i < 5; i++) {
    const [px, pz] = at(b.rng.range(-8, 8), b.rng.range(-3.5, 3.5));
    b.add(new BoxGeometry(2.4, 0.05, 1.1), mat(0x5d4b3d, { metalness: 0.35, roughness: 0.7 }), px, b.ground(px, pz) + b.rng.range(0.1, 1.4), pz, b.rng.range(0, 3), b.rng.range(-0.5, 0.5), b.rng.range(-0.4, 0.4));
  }
}

/** A trench of the defence: a zig-zag of points from a to b, facing `threat`. */
function zigzag(b: Builder, a: Vec2, c: Vec2, threat: Vec2, posts: NonNullable<MapLayout['posts']>): void {
  const len = Math.hypot(c.x - a.x, c.z - a.z), n = Math.max(2, Math.round(len / 9));
  const nx = -(c.z - a.z) / len, nz = (c.x - a.x) / len;
  let run: Vec2[] = [];
  const flush = (): void => {
    if (run.length > 1) b.trench(run, threat);
    run = [];
  };
  for (let i = 0; i <= n; i++) {
    const t = i / n, o = i % 2 ? 2.6 : -2.6;
    const p = { x: a.x + (c.x - a.x) * t + nx * o, z: a.z + (c.z - a.z) * t + nz * o };
    if (!freeSpot(b, p.x, p.z, 2, 3) || !onIsland(p.x, p.z, 2)) flush();
    else {
      run.push(p);
      if (i % 2 === 0) posts.push({ x: p.x, z: p.z, kind: 'rifle' });
    }
  }
  flush();
}

/** Riflemen's posts in the landward half of a zone, each behind a short log or sandbag wall facing `threat`. */
function garrison(b: Builder, c: Vec2, r: number, n: number, threat: Vec2, posts: NonNullable<MapLayout['posts']>): void {
  let made = 0;
  for (let i = 0; i < n * 8 && made < n; i++) {
    const a = b.rng.range(0, Math.PI * 2), d = b.rng.range(6, r);
    const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
    if (!onIsland(x, z, 2) || !freeSpot(b, x, z, 1.5, 2) || posts.some((p) => Math.hypot(p.x - x, p.z - z) < 5)) continue;
    const tx = threat.x - x, tz = threat.z - z, l = Math.hypot(tx, tz) || 1;
    const px = -tz / l, pz = tx / l;
    const fx = x + (tx / l) * 1.0, fz = z + (tz / l) * 1.0;
    if (b.rng.next() < 0.5) b.sandbags(fx - px * 1.1, fz - pz * 1.1, fx + px * 1.1, fz + pz * 1.1, threat, 0.85);
    else {
      const g = b.ground(fx, fz);
      for (let k = 0; k < 3; k++) logAlong(b, LOG, fx - px * 1.3, fz - pz * 1.3, fx + px * 1.3, fz + pz * 1.3, g + 0.14 + k * 0.27, 0.14);
      b.col.addBox(fx, g + 0.42, fz, 1.3, 0.42, 0.2, Math.atan2(-pz, px), 'wood');
      b.cover.push({ x, y: b.ground(x, z), z, nx: tx / l, nz: tz / l, claimedBy: -1 });
    }
    posts.unshift({ x, z, kind: 'rifle' });
    made++;
  }
}

/** A knee-mortar (Type 89 grenade discharger) pit: a scrape ringed with sand-filled bags. */
function mortarPit(b: Builder, x: number, z: number): void {
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 7) * Math.PI * 2 + 0.3, a1 = ((i + 1) / 7) * Math.PI * 2 + 0.3;
    b.sandbags(x + Math.cos(a0) * 1.7, z + Math.sin(a0) * 1.7, x + Math.cos(a1) * 1.7, z + Math.sin(a1) * 1.7, null, 0.7);
  }
  const g = b.ground(x, z);
  b.add(new CylinderGeometry(0.03, 0.03, 0.6, 6), mat(0x33352f), x, g + 0.3, z - 0.1, 0, -0.75, 0);
  b.cover.push({ x, y: g, z, nx: 0, nz: -1, claimedBy: -1 });
}

/**
 * Share of a gun's field of fire (35 degrees either side of `aim`, out to 150 m at a man's height) clear of what is
 * built already (the measure of the map check).
 */
function fieldClear(b: Builder, x: number, z: number, aim: Vec2): number {
  const from = new Vector3(x, b.ground(x, z) + 0.5, z);
  const base = Math.atan2(aim.x - x, aim.z - z);
  const dir = new Vector3();
  let clear = 0, n = 0;
  for (let i = 0; i <= 10; i++) {
    const a = base + ((i - 5) / 5) * (35 * Math.PI / 180);
    const tx = x + Math.sin(a) * 150, tz = z + Math.cos(a) * 150;
    dir.set(tx - x, b.ground(tx, tz) + 1.0 - from.y, tz - z);
    const len = dir.length();
    dir.normalize();
    const start = from.clone().addScaledVector(dir, 2.6);
    const hit = b.col.raycast(start, dir, len - 2.6);
    clear += hit ? Math.min(hit.distance + 2.6, 150) / 150 : 1;
    n++;
  }
  return clear / n;
}

/** A machine-gun nest inland (sandbagged), placed only where its field of fire is mostly clear. */
function inlandNest(b: Builder, x: number, z: number, aim: Vec2, note: string, guns: EmplacementDef[], hmg: string, posts: NonNullable<MapLayout['posts']>): void {
  for (let k = 0; k < 6; k++) {
    const px = x + (k % 3 - 1) * 6, pz = z + (k < 3 ? 0 : 6);
    if (!freeSpot(b, px, pz, 3, 3) || !onIsland(px, pz, 3)) continue;
    if (fieldClear(b, px, pz, aim) < 0.8) continue;
    guns.push(gunNest(b, hmg, px, pz, aim, note));
    for (const o of [-7, 7]) {
      const rx = px + o, rz = pz + b.rng.range(-1, 2);
      if (freeSpot(b, rx, rz, 2, 2)) {
        const l = Math.hypot(aim.x - rx, aim.z - rz) || 1;
        b.cover.push({ x: rx, y: b.ground(rx, rz), z: rz, nx: (aim.x - rx) / l, nz: (aim.z - rz) / l, claimedBy: -1 });
        posts.push({ x: rx, z: rz, kind: 'rifle' });
      }
    }
    return;
  }
}

// ------------------------------------------------------------------------------------------- the map

export function buildTarawa(w: World): MapLayout {
  const b = new Builder(w.scene, w.col, 1943_11_20);
  // bags in courses instead of the builder's plain blocks (the nests in common.ts draw theirs through this too)
  b.sandbags = (ax, az, bx, bz, threat, height) => bags(b, ax, az, bx, bz, threat, height);
  const guns: EmplacementDef[] = [];
  const posts: NonNullable<MapLayout['posts']> = [];
  tarawaFires.length = 0;
  tarawaWrecks.length = 0;
  tarawaNests.length = 0;
  // the Rikusentai's Type 92 heavy machine gun
  const hmg = 'type92_hmg';

  // ======================== The landmarks that fix the ground first ========================
  commandBunker(b);
  for (const m of MOUNDS) bombproof(b, m);
  eightInchGun(b, T.gun8[0].x, T.gun8[0].z, T.gun8[0].aim, false);
  eightInchGun(b, T.gun8[1].x, T.gun8[1].z, T.gun8[1].aim, true);

  // ======================== The reef ========================
  pier(b);
  wharf(b);
  hulk(b);
  reefWire(b, 55, -620, 560);
  reefWire(b, 95, -560, 480);
  logFence(b, -560, -140, 150);
  logFence(b, 120, 520, 140);
  // concrete tetrahedra off Red Beach 1 and the beak, and off Red 3 by the wharf
  for (const [x0, x1, out] of [[-700, -520, 40], [-650, -560, 70], [300, 470, 35]] as const) {
    for (let x = x0; x < x1; x += b.rng.range(5, 9)) {
      const z = seawallZ(x) - BEACH_W - out + b.rng.range(-6, 6);
      if (clearOf(x, z, 5)) tetrahedron(b, x, z);
    }
  }
  // the amtracs knocked out on the reef and the beach (the 37s and the machine guns), one nosed up on the wall
  for (const [x, out, yaw] of [[-438, 160, 0.3], [-205, 120, -0.2], [-96, 60, 0.15], [92, 210, -0.4], [228, 90, 0.5], [-330, 240, 0.1], [310, 170, -0.1]] as const) {
    const z = seawallZ(x) - BEACH_W - out;
    if (clearOf(x, z, 6)) deadAmtrac(b, x, z, Math.PI + yaw, 0, b.rng.next() < 0.6);
  }
  for (const [x, yaw] of [[-252, 0.25], [-60, -0.15], [168, 0.35], [-474, -0.2]] as const) {
    const z = seawallZ(x) - 6.5;
    if (clearOf(x, z, 5)) deadAmtrac(b, x, z, Math.PI + yaw, 0, true);
  }
  deadAmtrac(b, -168, seawallZ(-168) - 3.4, Math.PI - 0.1, 0.32, true);
  // the LCVPs holed on the reef edge, and the Shermans drowned in shell holes on the reef
  for (const x of [-520, -380, -230, -40, 120, 260]) {
    const z = reefZ(x) + b.rng.range(4, 14);
    if (clearOf(x, z, 7)) deadBoat(b, x + b.rng.range(-10, 10), z, Math.PI + b.rng.range(-0.5, 0.5));
  }
  for (const [x, out, yaw, tur] of [[148, 150, 0.2, 0.7], [262, 220, -0.3, -0.5]] as const) {
    const z = seawallZ(x) - BEACH_W - out;
    tarawaWrecks.push({ x, z, yaw, turret: tur });
    b.col.addBox(x, b.ground(x, z) + 1.0, z, 1.28, 0.95, 2.85, yaw, 'steel');
  }

  // ======================== The sea wall and its guns ========================
  const sites = wallGunSites();
  seaWall(b, sites);
  for (const [i, sx] of sites.entries()) {
    // laid obliquely across the reef, alternately left and right, unless the wharf, the pier or a wreck masks that
    // side: then the other way
    const sd = i % 2 ? 1 : -1;
    const aim = (k: number): Vec2 => ({ x: sx + k * 70, z: seawallZ(sx) - 160 });
    const fz = seawallZ(sx) - 2.2;
    const keep = fieldClear(b, sx, fz, aim(sd)) >= fieldClear(b, sx, fz, aim(-sd)) - 0.08;
    wallPillbox(b, sx, aim(keep ? sd : -sd), guns, hmg);
  }
  // the firing step behind the wall: riflemen every few metres, the first men the garrison puts out
  for (let x = -640; x < 560; x += b.rng.range(9, 15)) {
    const z = seawallZ(x) + 2.2;
    if (!freeSpot(b, x, z, 2, 2) || sites.some((s) => Math.abs(s - x) < 4)) continue;
    posts.push({ x, z, kind: 'rifle' });
  }
  // a trench line twenty to forty metres behind the wall, broken where the roads cross
  for (let x = -600; x < 520; x += 70) {
    const za = seawallZ(x) + b.rng.range(22, 38), zc = seawallZ(x + 55) + b.rng.range(22, 38);
    zigzag(b, { x, z: za }, { x: x + 55, z: zc }, LAGOON, posts);
  }

  // ======================== Behind the beaches: pillboxes, blockhouses, guns ========================
  // the Pocket at the junction of Red 1 and Red 2: pillboxes close together that held out to the last day
  for (const [x, dz] of [[-352, 28], [-322, 46], [-296, 24], [-338, 70], [-304, 66]] as const) logPillbox(b, x, seawallZ(x) + dz, { x: x + 40, z: seawallZ(x) - 100 });
  for (const [x, z, tx, tz] of [
    [-560, 120, -500, -50], [-470, 80, -430, -60], [-410, 170, -380, 40], [-190, 70, -170, -60], [-110, 120, -90, 0], [-20, 80, 10, -60],
    [70, 64, 120, -60], [150, 90, 170, -40], [260, 70, 280, -60], [330, 150, 300, 30], [460, 60, 470, -60], [520, 130, 480, 0],
    [-260, 290, -260, 200], [-60, 300, -60, 200], [120, 290, 120, 200], [-520, 330, -520, 240], [380, 280, 360, 200], [600, 160, 560, 60],
  ] as const) {
    if (freeSpot(b, x, z, 6, 5) && onIsland(x, z, 4)) logPillbox(b, x, z, { x: tx, z: tz });
  }
  for (const [x, z, yaw, door] of [[-430, 120, 0.1, 's'], [-150, 160, -0.05, 's'], [110, 120, 0.12, 's'], [300, 230, 0.2, 'w'], [-330, 380, 0.05, 'n'], [440, 190, -0.3, 's']] as const) {
    if (freeSpot(b, x, z, 6, 6)) b.blockhouse(x, z, yaw, 8, 6, door, CONC);
  }
  for (const [x, z] of [[-250, 60], [30, 150], [210, 62], [-600, 230], [500, 260]] as const) if (freeSpot(b, x, z, 4, 4)) steelPillbox(b, x, z);
  // 75 mm mountain guns and 37 mm guns covering the beaches and the airstrip
  for (const [x, z, tx, tz, big] of [[-400, 60, -360, -80, true], [-130, 52, -90, -80, false], [180, 50, 150, -80, false], [-30, 210, -30, 300, true], [360, 60, 380, -60, true], [-560, 60, -560, -80, false]] as const) {
    if (freeSpot(b, x, z, 5, 4)) fieldGun(b, x, z, { x: tx, z: tz }, big);
  }
  // twin 12.7 cm guns and their ammunition by the ocean shore
  for (const [x, aim] of [[-180, 3.0], [260, 2.8], [520, 3.3]] as const) {
    const z = southShoreZ(x) - 40;
    if (freeSpot(b, x, z, 8, 6)) twinDP(b, x, z, aim);
  }

  // ======================== The airstrip ========================
  // revetments along the taxiway and the runway, aircraft burnt in some of them
  for (const [x, z, yaw, wd, plane] of [
    [-500, 120, 2.6, 16, 'f'], [-420, 96, 2.8, 16, ''], [-260, 76, 3.0, 16, 'f'], [-110, 74, 3.2, 16, 'f'], [40, 92, 3.5, 16, ''],
    [-640, 280, 0.0, 16, 'f'], [-520, 290, 0.0, 24, 'b'], [-300, 292, 0.0, 16, ''], [340, 288, 0.1, 24, 'b'], [460, 284, 0.0, 16, 'f'],
  ] as const) {
    if (!freeSpot(b, x, z, 10, 0)) continue;
    revetment(b, x, z, yaw, wd);
    if (plane) deadPlane(b, x + Math.sin(yaw) * 1.5, z + Math.cos(yaw) * 1.5, yaw + Math.PI, plane === 'b');
  }
  // wrecks on the runway itself (caught on the ground by the carrier strikes)
  deadPlane(b, -380, RUNWAY.z + 6, 1.4, false);
  deadPlane(b, 230, RUNWAY.z - 9, -1.9, true);
  deadType95(b, -70, RUNWAY.z - 30, 0.9);
  deadType95(b, 250, 168, -0.6);
  // ======================== The garrison area by the ocean shore ========================
  for (const [x, z, yaw] of [[-40, 404, 0.05], [30, 418, -0.1], [150, 420, 0.1], [210, 396, -0.05], [-120, 420, 0.0], [-260, 410, 0.15], [330, 380, 0.2]] as const) {
    if (freeSpot(b, x, z, 6, 3) && onIsland(x, z, 6)) hutRuin(b, x, z, yaw);
  }
  for (const [x, z] of [[-20, 360], [180, 350], [-300, 360]] as const) if (freeSpot(b, x, z, 4, 3)) cistern(b, x, z);
  // the power plant and the radio station
  if (freeSpot(b, 260, 330, 6, 3)) {
    b.box(260, b.ground(260, 330) - 0.3, 330, 12, 5, 9, 0.1, 0x8c877a, 'concrete');
    b.cylinder(266, b.ground(266, 330), 330, 0.6, 0.7, 11, 0x5a554d, 'concrete', 8);
    b.footprint(260, 330, 12, 9, 0.1);
  }
  for (const [x, z] of [[-180, 362], [-150, 352]] as const) {
    const g = b.ground(x, z);
    b.add(new CylinderGeometry(0.12, 0.22, 26, 6), mat(0x4a4a46, { metalness: 0.4 }), x, g + 13, z, 0, 0.02, 0);
    b.col.addBox(x, g + 2, z, 0.3, 2, 0.3, 0, 'steel', true, true);
  }
  // fuel and stores dumps (burning), crates
  for (const [x, z, fire] of [[-380, 250, true], [80, 250, false], [420, 330, true], [-560, 380, false], [330, 120, true]] as const) {
    if (freeSpot(b, x, z, 5, 3)) drums(b, x, z, 18, fire);
  }
  crates(b, T.japanBase.x + 22, T.japanBase.z - 20, 8);
  crates(b, ZN.bunker.x + 34, ZN.bunker.z + 40, 5);

  // ======================== The garrisons, the trenches inland, the mortar pits ========================
  garrison(b, ZN.seawall, 34, 10, LAGOON, posts);
  garrison(b, ZN.airfield, 42, 12, { x: ZN.airfield.x, z: -200 }, posts);
  garrison(b, ZN.bunker, 36, 12, { x: ZN.bunker.x - 60, z: -100 }, posts);
  for (const [ax, az, cx, cz] of [[-250, 196, -60, 200], [-40, 282, 140, 290], [140, 210, 330, 196], [-520, 200, -380, 230], [330, 240, 470, 250]] as const) {
    zigzag(b, { x: ax, z: az }, { x: cx, z: cz }, { x: (ax + cx) / 2, z: -300 }, posts);
  }
  for (const [x, z] of [[-520, 90], [-400, 110], [-260, 110], [-60, 130], [60, 110], [180, 100], [320, 110], [470, 110], [-160, 190], [100, 200]] as const) {
    if (freeSpot(b, x, z, 3, 4) && onIsland(x, z, 3)) {
      mortarPit(b, x, z);
      posts.unshift({ x: x + 0.8, z: z + 0.6, kind: 'mortar' });
    }
  }

  // machine guns across the airstrip from its south side, and covering the bunker
  inlandNest(b, -200, RUNWAY.z + 40, { x: -180, z: RUNWAY.z - 80 }, 'Type 92 across the airstrip from the south', guns, hmg, posts);
  inlandNest(b, -60, RUNWAY.z + 42, { x: -110, z: RUNWAY.z - 80 }, 'Type 92 across the airstrip from the south', guns, hmg, posts);
  inlandNest(b, -330, RUNWAY.z + 38, { x: -260, z: RUNWAY.z - 70 }, 'Type 92 along the airstrip', guns, hmg, posts);
  inlandNest(b, 270, 120, { x: 140, z: 60 }, 'Type 92 by the command bunker, toward Red 3', guns, hmg, posts);
  inlandNest(b, 150, 176, { x: 60, z: 120 }, 'Type 92 by the command bunker, west', guns, hmg, posts);
  inlandNest(b, -150, 100, { x: -120, z: 20 }, 'Type 92 behind Red 2, on the beachhead', guns, hmg, posts);

  // ======================== Shell holes and the palms ========================
  for (let i = 0; i < 400; i++) {
    const x = b.rng.range(-780, 880), z = b.rng.range(-10, 500);
    if (!onIsland(x, z, 4) || !clearOf(x, z, 5) || inFootprint(b, x, z, 2)) continue;
    const r = b.rng.range(1.8, 3.4);
    b.col.crater(x, z, r * 1.9, 0.6 + 0.18 * r);
    b.cover.push({ x, y: b.ground(x, z), z, nx: 0, nz: -1, claimedBy: -1 });
  }
  gunSpots.length = 0;
  for (const g of guns) if (!tarawaNests.some((n) => Math.abs(n.x - g.x) < 1)) gunSpots.push({ x: g.x, z: g.z, bearing: g.bearing });
  palms(b);
  scrubAndDebris(b);

  b.pruneCover();
  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  w.finalize(b.trees, new Vector3(-60, 20, -200));
  w.buildNav(2, 0.45);
  w.buildVehicleNav(4, 2.2);
  // a gun whose crew could not get in behind it is left out (the crew comes up from behind the pivot)
  for (let i = guns.length - 1; i >= 0; i--) {
    const gd = guns[i];
    if (!w.nav) break;
    const r = (gd.bearing * Math.PI) / 180;
    const ax = gd.x - Math.sin(r) * 1.65, az = gd.z + Math.cos(r) * 1.65;
    if (!w.nav.isFree(ax, az) && !w.nav.nearestFree(ax, az, 1.5)) guns.splice(i, 1);
  }
  return {
    emplacements: guns,
    posts,
    spawns: {
      [Faction.Poland]: [T.usRed2, T.usRed3, T.usRed1],
      [Faction.Germany]: [T.japanBase, SP.jp_airfield, SP.jp_bunker],
    },
  };
}

