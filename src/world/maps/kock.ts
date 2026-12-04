// Kock (Last Resistance): a village on the Lublin Upland, early October 1939.
//
// A fictional street village (ulicówka) modelled on the villages where the last battle of the campaign
// was fought (Serokomla, Wola Gułowska, Krasnówka): timber cottages standing gable-end to the street with
// the door to the yard, a barn closing each yard at the back, sweep wells, orchards behind, plots fenced
// off from the road. A brick church on a low rise east of the street with a walled churchyard, and the
// parish cemetery beside it. To the north, loess gullies (sunken lanes about 4 m deep) run down from the
// forest where the Germans assemble; three farms stand where the lane comes out. The Polish group's
// headquarters is a farm south of the village, above the stream.
//
// The defence: foxholes and a machine-gun nest at the farms, a trench across the north end of the village
// with a cart barricade on the road, riflemen behind the churchyard wall. Some cottages have burnt down in
// the earlier fighting (only the brick chimney and stove are left), and shell craters dot the approaches.
//
// Coordinates: x = east, z = south (the Germans are at negative z). Layout in src/sim/terrain.ts (KOCK).
import { BoxGeometry, CylinderGeometry, Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { KOCK, kockRoadX } from '../../sim/terrain';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { buildingAsset } from '../models';
import { World } from '../world';
import { MapLayout, crates, EmplacementDef, gunNest } from './common';
import { cart, coverLine, hedge, poles, shrine } from './railwayTown';

type Fallback = (b: Builder, x: number, z: number, yaw: number) => void;

const NORTH = KOCK.germanBase;
const SOUTH = KOCK.polishBase;

function half(id: string, fx: number, fz: number): { x: number; z: number } {
  const a = buildingAsset(id);
  return a ? { x: a.half.x, z: a.half.z } : { x: fx, z: fz };
}

function place(b: Builder, id: string, x: number, z: number, yaw: number, fallback: Fallback): void {
  if (!b.building(id, x, z, yaw)) fallback(b, x, z, yaw);
}

/**
 * A kit building, shell-damaged (its _damaged variant: holes, broken roof, scorching) when `damaged`; the
 * intact model if the damaged one is missing, the procedural stand-in if neither is loaded. Both variants
 * share the footprint, doors and floor, so the street plan and the AI routes do not change.
 */
function placeKit(b: Builder, id: string, damaged: boolean, x: number, z: number, yaw: number, fallback: Fallback): void {
  if (damaged && b.building(`${id}_damaged`, x, z, yaw)) return;
  place(b, id, x, z, yaw, fallback);
}

const fbCottage: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 10, 6.6, 2.8, 0xcfc7b0, PALETTE.roofThatch, 'wood');
const fbBrick: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 11, 7.5, 3, PALETTE.plaster, PALETTE.roofTile, 'brick');
const fbBarn: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 14, 8, 4.2, PALETTE.wood, PALETTE.roofThatch, 'wood');

// ------------------------------------------------------------------------------------------- props

/** Sweep well (żuraw): a curb, a forked post and a long counterweighted pole over the shaft. */
export function sweepWell(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  b.cylinder(x, g - 0.1, z, 0.62, 0.66, 0.85, 0x6e5b44, 'wood', 10);
  b.cylinder(x, g + 0.74, z, 0.5, 0.5, 0.04, 0x1a1a18, null, 10); // dark water far down
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const px = x + 3.2 * c, pz = z - 3.2 * s;
  const pg = b.ground(px, pz);
  b.box(px, pg, pz, 0.24, 3.7, 0.24, yaw, PALETTE.woodDark, 'wood');
  // the sweep: pivot on the post top, the long arm raised over the well, the short arm and a stone down
  const pivotY = pg + 3.6;
  const tilt = 0.42;
  const len = 8.5, off = -1.6; // centre of the beam from the pivot toward the well
  const bx = px + off * Math.cos(tilt) * c, bz = pz - off * Math.cos(tilt) * s;
  b.add(new BoxGeometry(len, 0.14, 0.14), mat(0x5a4632), bx, pivotY - off * Math.sin(tilt), bz, yaw, 0, -tilt);
  // the hanging pole with the bucket, from the beam's end down to the curb
  const endD = off - len / 2; // distance of the well end from the pivot (negative: toward the well)
  const ex = px + endD * Math.cos(tilt) * c, ez = pz - endD * Math.cos(tilt) * s;
  const ey = pivotY - endD * Math.sin(tilt);
  const hang = ey - (g + 1.2);
  b.add(new BoxGeometry(0.06, hang, 0.06), mat(0x4a3b2a), ex, g + 1.2 + hang / 2, ez);
  b.add(new CylinderGeometry(0.17, 0.14, 0.32, 8), mat(0x5d5f5c, { metalness: 0.5 }), ex, g + 1.05, ez);
  b.box(px + 4.4 * c, pg, pz - 4.4 * s, 0.5, 0.45, 0.5, yaw, 0x7d7a72, null); // the counterweight stone rests near the post
}

/** A tall wooden wayside cross with a small roof, at the village ends and crossroads. */
export function waysideCross(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  b.box(x, g, z, 0.22, 5.2, 0.22, yaw, 0x3e3226, 'wood');
  b.box(x, g + 3.9, z, 1.8, 0.18, 0.16, yaw, 0x3e3226, null);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const side of [-1, 1]) {
    // little tin roof over the crossing
    b.add(new BoxGeometry(0.5, 0.03, 0.42), mat(0x5c625f, { metalness: 0.4 }), x + side * 0.18 * s, g + 5.25, z + side * 0.18 * c, yaw, side * 0.6, 0);
  }
  // a fence of four low posts round the foot of the cross
  for (const [lx, lz] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]) {
    b.add(new BoxGeometry(0.08, 0.7, 0.08), mat(PALETTE.woodDark), x + lx * c + lz * s, g + 0.35, z - lx * s + lz * c);
  }
}

/** Haystack (stóg) on a pole: stops bullets poorly but hides a man. */
export function haystack(b: Builder, x: number, z: number, scale = 1): void {
  const g = b.ground(x, z);
  b.add(new CylinderGeometry(1.7 * scale, 2.2 * scale, 2.6 * scale, 10), mat(0xa8925a), x, g + 1.3 * scale, z);
  b.add(new CylinderGeometry(0.1, 1.75 * scale, 1.9 * scale, 10), mat(0x9a8550), x, g + 3.55 * scale, z);
  b.add(new BoxGeometry(0.08, 1.2, 0.08), mat(PALETTE.woodDark), x, g + 4.6 * scale, z);
  b.col.addBox(x, g + 1.4 * scale, z, 1.7 * scale, 1.4 * scale, 1.7 * scale, 0, 'earth', true, true);
}

/** Split firewood stacked against a wall: rows of log ends between two posts, boards on top against the rain. */
export function woodpile(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const len = 2.6, depth = 0.8, r = 0.1, rows = 5;
  const tones = [0x7a5f40, 0x8a6c48, 0x6c5236, 0x947652];
  for (let row = 0; row < rows; row++) {
    const n = Math.floor(len / (2 * r)) - (row % 2);
    for (let i = 0; i < n; i++) {
      const lx = -len / 2 + r + (row % 2) * r + i * 2 * r;
      // the logs lie across the stack, so their ends show on the long side; some stick out a little
      b.add(new CylinderGeometry(r * b.rng.range(0.82, 1), r * b.rng.range(0.82, 1), depth + b.rng.range(-0.06, 0.12), 6),
        mat(tones[(row * 7 + i * 3) % tones.length]), x + lx * c, g + r + row * r * 1.75, z - lx * s, yaw, Math.PI / 2, 0);
    }
  }
  for (const e of [-1, 1]) {
    b.add(new BoxGeometry(0.09, 1.25, 0.09), mat(PALETTE.woodDark), x + e * (len / 2 + 0.06) * c, g + 0.62, z - e * (len / 2 + 0.06) * s, yaw);
  }
  b.add(new BoxGeometry(len + 0.3, 0.04, depth + 0.3), mat(0x4a3b2a), x, g + rows * r * 1.75 + 0.06, z, yaw, 0, 0.05);
  b.col.addBox(x, g + 0.5, z, len / 2, 0.5, depth / 2, yaw, 'wood', true, true);
}

/**
 * Burnt-down timber cottage (spalenisko): the thatch and the log walls have burnt away. What stands is the
 * fieldstone foundation with the charred bottom log course on it, one corner of the log crib, and the
 * brick stove with its chimney, blackened at the top. Fallen rafters, ash and the household iron inside.
 * The foundation is low enough to step over (cover for a man lying down); the stove and chimney are solid.
 */
export function burntCottage(b: Builder, x: number, z: number, yaw: number, w: number, d: number): void {
  b.footprint(x, z, w, d, yaw);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const charred = 0x1f1b17, charred2 = 0x2e251d, stone = 0x46433d, ash = 0x3a3733;
  const hw = w / 2 - 0.3, hd = d / 2 - 0.3;
  // scorched earth round the site, ash and cinders in patches that follow the ground
  b.add(new CylinderGeometry(Math.max(w, d) * 0.6, Math.max(w, d) * 0.62, 0.03, 14), mat(0x2f2a24), x, b.ground(x, z) + 0.012, z);
  for (let i = 0; i < 6; i++) {
    const [px, pz] = at(b.rng.range(-hw * 0.6, hw * 0.6), b.rng.range(-hd * 0.5, hd * 0.5));
    b.add(new BoxGeometry(b.rng.range(2.2, 4), 0.02, b.rng.range(1.6, 2.6)), mat(i % 2 ? 0x262220 : ash),
      px, b.ground(px, pz) + 0.02 + i * 0.004, pz, yaw + b.rng.range(-0.4, 0.4));
  }
  // the fieldstone foundation (podmurówka) with the charred bottom log on it, open where the doors were
  // and where the walls fell outward
  const walls: [number, number, number, number][] = [[-hw, -hd, hw, -hd], [-hw, hd, hw, hd], [-hw, -hd, -hw, hd], [hw, -hd, hw, hd]];
  const gaps: [number, number][][] = [[[0.3, 0.46]], [[0.5, 0.68]], [], [[0.34, 0.64]]];
  walls.forEach(([ax, az, bx, bz], wi) => {
    const L = Math.hypot(bx - ax, bz - az);
    const along = Math.abs(bx - ax) > Math.abs(bz - az);
    const wy = yaw + (along ? 0 : Math.PI / 2);
    let t = 0;
    for (const [g0, g1] of [...gaps[wi], [1, 1] as [number, number]]) {
      if (g0 - t > 0.02) {
        const m = (t + g0) / 2, len = (g0 - t) * L;
        const mx = ax + (bx - ax) * m, mz = az + (bz - az) * m;
        const [px, pz] = at(mx, mz);
        const gy = b.ground(px, pz);
        b.add(new BoxGeometry(len + 0.45, 0.6, 0.5), mat(stone), px, gy - 0.05, pz, wy); // 0.25 m of stone shows
        let u = 0;
        while (u < len - 0.3) {
          const seg = Math.min(len - u, b.rng.range(1.4, 3.2));
          const mid = -len / 2 + u + seg / 2;
          const [qx, qz] = along ? at(mx + mid, mz) : at(mx, mz + mid);
          b.add(new CylinderGeometry(0.13, 0.14, seg - 0.1, 7), mat(b.rng.next() < 0.5 ? charred : charred2),
            qx, gy + 0.37, qz, wy + b.rng.range(-0.04, 0.04), 0, Math.PI / 2);
          u += seg + b.rng.range(0, 0.5);
        }
        b.col.addBox(px, gy + 0.2, pz, (len + 0.45) / 2, 0.25, 0.25, wy, 'brick', true, true);
      }
      t = Math.max(t, g1);
    }
  });
  // one corner of the log crib still stands: interlocked logs, burnt down at a slant
  const ks = b.rng.next() < 0.5 ? -1 : 1, kz = b.rng.next() < 0.5 ? -1 : 1;
  const kg = b.ground(...at(ks * hw, kz * hd));
  for (let k = 0; k < 6; k++) {
    const y = kg + 0.62 + k * 0.24;
    if (k % 2 === 0) {
      const lenX = Math.max(0.6, 2.6 - k * 0.38 + b.rng.range(-0.2, 0.2));
      const [px, pz] = at(ks * (hw - lenX / 2 + 0.2), kz * hd);
      b.add(new CylinderGeometry(0.13, 0.13, lenX, 7), mat(charred2), px, y, pz, yaw, 0, Math.PI / 2);
    } else {
      const lenZ = Math.max(0.5, 2.0 - k * 0.33 + b.rng.range(-0.2, 0.2));
      const [px, pz] = at(ks * hw, kz * (hd - lenZ / 2 + 0.2));
      b.add(new CylinderGeometry(0.13, 0.13, lenZ, 7), mat(charred), px, y, pz, yaw + Math.PI / 2, 0, Math.PI / 2);
    }
  }
  {
    const [p1x, p1z] = at(ks * (hw - 0.6), kz * hd), [p2x, p2z] = at(ks * hw, kz * (hd - 0.5));
    b.col.addBox(p1x, kg + 0.95, p1z, 0.75, 0.55, 0.15, yaw, 'wood', true, true);
    b.col.addBox(p2x, kg + 0.95, p2z, 0.15, 0.55, 0.6, yaw, 'wood', true, true);
    // two rafters fell inward off the corner and lie propped on it, burnt through at the ends
    // (each rests its top end on the highest log still standing at that distance from the corner)
    for (const [o, cy, p] of [[1.2, 0.72, 0.3], [2.1, 0.5, 0.16]] as const) {
      const [rx, rz] = at(ks * (hw - o), kz * (hd - 1.55));
      b.add(new BoxGeometry(0.14, 0.14, 3.4), mat(o < 2 ? charred : charred2), rx, kg + cy, rz, yaw, -kz * p, 0);
    }
  }
  // the brick stove and kitchen range, whitewash gone grey and sooted above the fire doors, an iron hob,
  // and the chimney stack standing free above it
  const sx = -w * 0.12, sz = -d * 0.08;
  const [cx, cz] = at(sx, sz);
  const sg = b.ground(cx, cz);
  b.box(cx, sg - 0.3, cz, 2.0, 1.95, 1.5, yaw, 0x706b63, 'brick');
  b.add(new BoxGeometry(2.04, 0.55, 1.54), mat(0x3b3732), cx, sg + 1.35, cz, yaw); // the soot band
  {
    const [hx, hz] = at(sx + 0.35, sz);
    b.add(new BoxGeometry(0.95, 0.04, 0.62), mat(0x1c1c1c, { metalness: 0.5, roughness: 0.6 }), hx, sg + 1.67, hz, yaw);
  }
  for (const [ox, oy, ow, oh] of [[-0.45, 0.55, 0.32, 0.26], [0.35, 0.4, 0.62, 0.48]] as const) {
    // the fire door and the bread-oven mouth on the yard side: dark openings in iron frames
    const [fx, fz] = at(sx + ox, sz + 0.76), [ix, iz] = at(sx + ox, sz + 0.775);
    b.add(new BoxGeometry(ow + 0.08, oh + 0.08, 0.03), mat(0x2b2b2b, { metalness: 0.4 }), fx, sg + oy, fz, yaw);
    b.add(new BoxGeometry(ow, oh, 0.01), mat(0x0d0b0a), ix, sg + oy, iz, yaw);
  }
  const chH = 5.4;
  const [chx, chz] = at(sx - 0.55, sz);
  b.box(chx, sg + 1.6, chz, 0.64, chH - 1.6, 0.64, yaw, 0x6c3f31, 'brick');
  b.add(new BoxGeometry(0.67, 0.9, 0.67), mat(0x2a211c), chx, sg + chH - 0.45, chz, yaw); // blackened top
  b.add(new BoxGeometry(0.8, 0.14, 0.8), mat(0x3a2a22), chx, sg + chH + 0.02, chz, yaw); // the cap course
  b.add(new BoxGeometry(0.76, 0.12, 0.76), mat(0x6e4232), chx, sg + chH - 1.3, chz, yaw); // a corbel where the roof was
  // fallen charred rafters and beams: one leaning on the stove, the rest across the floor
  {
    const [rx, rz] = at(sx + 1.6, sz + 0.4);
    b.add(new BoxGeometry(0.16, 0.16, 4.2), mat(charred), rx, sg + 1.0, rz, yaw + 1.2, 0.5, 0);
  }
  for (let i = 0; i < 5; i++) {
    const [px, pz] = at(b.rng.range(-w / 3, w / 3), b.rng.range(-d / 3, d / 3));
    b.add(new BoxGeometry(b.rng.range(1.8, 4.2), 0.18, 0.2), mat(i % 2 ? charred : charred2), px, b.ground(px, pz) + 0.14, pz,
      b.rng.range(0, Math.PI), 0, b.rng.range(-0.08, 0.08));
  }
  // posts of the door frame and the porch, burnt to stumps
  for (let i = 0; i < 3; i++) {
    const [px, pz] = at(b.rng.range(-hw, hw), hd + 0.05);
    b.box(px, b.ground(px, pz), pz, 0.2, b.rng.range(0.5, 1.3), 0.2, yaw + b.rng.range(-0.1, 0.1), charred, 'wood');
  }
  // the household iron that survived: a cooking pot and a tipped wash tub by the stove
  {
    const [px, pz] = at(sx + 1.4, sz + 1.1);
    b.cylinder(px, b.ground(px, pz) + 0.02, pz, 0.24, 0.18, 0.3, 0x262422, null, 10);
    const [tx, tz] = at(sx - 1.8, sz + 1.4);
    b.add(new CylinderGeometry(0.42, 0.34, 0.3, 12), mat(0x4a4c4a, { metalness: 0.4 }), tx, b.ground(tx, tz) + 0.17, tz, 0, 0.3, 0.2);
  }
}

/** Shell crater: a ring of thrown-up earth and a darker bottom. */
export function crater(b: Builder, x: number, z: number, r: number): void {
  const g = b.ground(x, z);
  b.add(new CylinderGeometry(r * 0.75, r * 0.75, 0.05, 12), mat(0x3a3128), x, g + 0.03, z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + b.rng.range(-0.2, 0.2);
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    b.add(new BoxGeometry(r * 0.9, 0.35, 0.7), mat(0x5a4a36), px, b.ground(px, pz) + 0.12, pz, -a + Math.PI / 2, 0, 0);
  }
}

/** Foxhole: a horseshoe of earth thrown up toward the threat, with a cover point behind it. */
export function foxhole(b: Builder, x: number, z: number, threat: { x: number; z: number }): void {
  const dx = threat.x - x, dz = threat.z - z, l = Math.hypot(dx, dz) || 1;
  const nx = dx / l, nz = dz / l;
  const tx = -nz, tz = nx;
  b.berm(x + nx * 0.9 - tx * 1.4, z + nz * 0.9 - tz * 1.4, x + nx * 0.9 + tx * 1.4, z + nz * 0.9 + tz * 1.4, threat);
  b.add(new CylinderGeometry(0.75, 0.75, 0.05, 10), mat(0x3e3428), x, b.ground(x, z) + 0.03, z);
}

/** Pup tent from German shelter quarters (Zeltbahnen): a low ridge tent. */
export function tent(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const side of [-1, 1]) {
    const o = side * 0.7;
    b.add(new BoxGeometry(0.06, 1.75, 2.4), mat(0x58604a), x + o * c, g + 0.6, z - o * s, yaw, 0, side * 0.72);
  }
  b.col.addBox(x, g + 0.6, z, 1.1, 0.6, 1.2, yaw, 'wood', true, true);
}

/** Field kitchen on two wheels (the German Gulaschkanone or the Polish kuchnia polowa). */
export function fieldKitchen(b: Builder, x: number, z: number, yaw: number, color: number): void {
  const g = b.ground(x, z);
  b.cylinder(x, g + 0.55, z, 0.55, 0.55, 1.0, color, 'steel', 12);
  b.cylinder(x, g + 1.55, z, 0.07, 0.07, 1.4, 0x2a2a2a, null, 6); // stovepipe
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const side of [-1, 1]) {
    b.add(new CylinderGeometry(0.5, 0.5, 0.1, 12), mat(0x3b2e22), x + side * 0.75 * c, g + 0.5, z - side * 0.75 * s, yaw + Math.PI / 2, 0, Math.PI / 2);
  }
  b.add(new BoxGeometry(0.08, 0.08, 2.4), mat(0x3b3b36), x - 1.4 * s, g + 0.55, z - 1.4 * c, yaw, 0.2, 0);
}

/** Wooden crosses and a few stone tombs in rows (the parish cemetery and the churchyard). */
export function graves(b: Builder, x0: number, z0: number, x1: number, z1: number, keepOut: (x: number, z: number) => boolean): void {
  for (let z = z0; z <= z1; z += 3.2) {
    for (let x = x0; x <= x1; x += 2.4) {
      if (b.rng.next() < 0.3 || keepOut(x, z)) continue;
      const px = x + b.rng.range(-0.3, 0.3), pz = z + b.rng.range(-0.3, 0.3);
      const g = b.ground(px, pz);
      b.add(new BoxGeometry(0.9, 0.25, 1.9), mat(0x5d5240), px, g + 0.12, pz + 1); // the mound
      if (b.rng.next() < 0.75) {
        b.add(new BoxGeometry(0.1, 1.3, 0.1), mat(0x4a3b2a), px, g + 0.65, pz);
        b.add(new BoxGeometry(0.6, 0.09, 0.1), mat(0x4a3b2a), px, g + 1.0, pz);
      } else {
        b.box(px, g, pz, 0.7, 0.9, 0.25, 0, 0x8a8780, 'concrete'); // stone headstone: real cover for a man lying down
      }
    }
  }
}

/** A cart barricade across the road: two tipped carts, furniture and sacks, cover on the defenders' side. */
export function cartBarricade(b: Builder, x: number, z: number, threat: { x: number; z: number }): void {
  cart(b, x - 2.2, z, Math.PI / 2 + 0.15, true, true);
  cart(b, x + 2.4, z + 0.6, Math.PI / 2 - 0.2, false, true);
  b.box(x + 0.2, b.ground(x, z) - 0.1, z - 0.2, 1.6, 1.1, 0.6, 0.1, 0x5a4632, 'wood'); // a wardrobe on its side
  b.sandbags(x - 4.5, z + 1.2, x + 4.5, z + 1.4, threat, 0.9);
}

// ------------------------------------------------------------------------------------------- farmsteads

/**
 * One village plot (zagroda) beside the street: the cottage gable-end to the road with its door on the
 * yard side (south), the yard behind a fence with a gate, a barn across the back of the yard, a well,
 * a woodpile, the orchard behind. side = +1 east of the road, -1 west.
 */
function farmstead(b: Builder, z: number, side: 1 | -1,
  opts: { burnt?: boolean; damaged?: boolean; barnDamaged?: boolean; brick?: boolean; orchard?: boolean; barn?: boolean } = {}): void {
  const rx = kockRoadX(z);
  const cid = opts.brick ? 'pl_cottage_brick' : 'pl_cottage_wood';
  const h = half(cid, opts.brick ? 5.5 : 5, opts.brick ? 3.75 : 3.3);
  // the cottage: long axis across the plot (x), front (door) facing south into the yard
  const cx = rx + side * (2.6 + 2.5 + h.x);
  // a burnt cottage is the size of the log walls (the kit's footprint takes in the eaves and the porch)
  if (opts.burnt) burntCottage(b, cx, z, 0, Math.min(h.x * 2, 10.6), Math.min(h.z * 2, 7));
  else placeKit(b, cid, !!opts.damaged, cx, z, 0, opts.brick ? fbBrick : fbCottage);
  // fence along the road with a gate into the yard (south of the cottage)
  const fx = rx + side * 3.2;
  b.fence(fx, z - 12, fx, z + h.z + 2);
  b.fence(fx, z + h.z + 6, fx, z + 12.5);
  // the barn closes the yard at the back of the plot, its doors facing the yard (toward the road)
  const bh = half('pl_barn', 7, 4);
  const barnX = cx + side * (h.x + 7 + bh.z);
  if (opts.barn !== false) placeKit(b, 'pl_barn', !!opts.barnDamaged, barnX, z + 3, side > 0 ? -Math.PI / 2 : Math.PI / 2, fbBarn);
  // well and woodpile in the yard
  if (b.rng.next() < 0.6) sweepWell(b, cx + side * b.rng.range(-1, 3), z + h.z + 6.5, side > 0 ? 0 : Math.PI);
  if (!opts.burnt) woodpile(b, cx + side * (h.x - 1.5), z - h.z - 0.6, 0);
  // the boundary fence to the next plot (north side), road to barn
  if (b.rng.next() < 0.6) b.fence(fx, z - 12.5, barnX - side * bh.z, z - 12.5);
  // orchard behind the barn: plums and apples in rows
  if (opts.orchard !== false) {
    const ox = barnX + side * (bh.z + 5);
    for (let i = 0; i < 3; i++) for (let j = -1; j <= 1; j++) {
      if (b.rng.next() < 0.25) continue;
      b.tree(ox + side * i * 6 + b.rng.range(-1, 1), z + j * 7 + b.rng.range(-1, 1), b.rng.range(4.2, 6.2), 'leaf');
    }
  }
}

// ------------------------------------------------------------------------------------------- the map

export function buildKock(w: World): MapLayout {
  const K = KOCK;
  const b = new Builder(w.scene, w.col, 1939_10_05);

  // ---- The street village: plots both sides of the road from the north end to the south end ----
  // Battle damage follows the fighting: the German guns ranged on the trench across the north end of the
  // village and on the church on its rise, so the north plots (z < 40) are burnt or shell-holed, round the
  // church lane a few houses are hit, and the south half of the village, which the Germans never reached,
  // stands nearly whole (one cottage burnt by a stray shell, one barn holed). Plot n counts west/east pairs
  // from the north end: z = -20 + 27 * floor((n - 1) / 2), odd n west of the road, even n east.
  const burnt = new Set([1, 6, 11, 16]);
  const damaged = new Set([2, 3, 4, 5, 10, 12]); // plot 12 is the cottage still smoking (campaign kk-smoke)
  const barnDamaged = new Set([1, 2, 4, 5, 6, 9, 21]);
  let n = 0;
  for (let z = -20; z <= 350; z += 27) {
    for (const side of [-1, 1] as const) {
      n++;
      // keep the mouth of the church lane and the village pond clear
      if (side > 0 && z > 40 && z < 80) continue;
      if (side < 0 && z > 150 && z < 200) continue;
      farmstead(b, z, side, {
        burnt: burnt.has(n), damaged: damaged.has(n), barnDamaged: barnDamaged.has(n), brick: n % 7 === 3, orchard: n % 5 !== 2,
      });
    }
  }
  // the village pond (a dip with willows) on the west side
  {
    const px = kockRoadX(175) - 22, pz = 175;
    const g = b.ground(px, pz);
    b.add(new CylinderGeometry(9, 9, 0.06, 18), mat(0x3a4a44, { roughness: 0.15, metalness: 0.2 }), px, g + 0.05, pz);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      b.tree(px + Math.cos(a) * 11, pz + Math.sin(a) * 11, b.rng.range(6, 9), 'leaf');
    }
  }
  // a shop and the village hall (brick) at the crossing of the church lane
  placeKit(b, 'pl_cottage_brick', true, kockRoadX(40) - 13, 40, 0, fbBrick); // hit by the guns ranging on the church
  shrine(b, kockRoadX(58) + 4, 64, Math.PI / 2);
  waysideCross(b, kockRoadX(-45) - 5, -45, 0);
  waysideCross(b, kockRoadX(385) + 5, 385, 0);
  poles(b, kockRoadX(-60) + 4, -60, kockRoadX(380) + 4, 380);
  // pollarded willows along the road south of the village, poplars at the north end
  for (let z = 390; z < 600; z += 9) for (const side of [-1, 1]) b.tree(kockRoadX(z) + side * 4.5, z, b.rng.range(4, 5.5), 'leaf');

  // ---- The church on the rise, the walled churchyard, the parish cemetery ----
  const C = K.church;
  // the church: tower front to the west, toward the lane and the churchyard gate (kit model if loaded).
  // A strongpoint of the defence and a landmark for the German guns: the tower and the roof are shot
  // through, as were the churches of the villages round Kock after the battle.
  placeKit(b, 'pl_church', true, C.x - 1, C.z, -Math.PI / 2, (bb) => bb.church(C.x, C.z, Math.PI / 2));
  const cy0 = C.z - 27, cy1 = C.z + 27, cx0 = C.x - 30, cx1 = C.x + 26;
  const wallC = 0x9c5a44;
  b.wall(cx0, cy0, cx1, cy0, 1.7, 0.55, wallC, 'brick', [[40, 44]]); // north wall, a side gate
  b.wall(cx0, cy1, cx1, cy1, 1.7, 0.55, wallC, 'brick');
  b.wall(cx0, cy0, cx0, cy1, 1.7, 0.55, wallC, 'brick', [[23, 31]]); // west wall, the main gate on the lane
  b.wall(cx1, cy0, cx1, cy1, 1.7, 0.55, wallC, 'brick', [[20, 25]]); // east wall, gate to the cemetery
  // gate piers of the main gate
  // brick piers with a plinth, a plastered cornice and a little pyramid cap
  for (const dz of [-4.4, 4.4]) {
    const pz = C.z + dz, pg = b.ground(cx0, pz);
    b.box(cx0, pg - 0.3, pz, 1.1, 3.2, 1.1, 0, wallC, 'brick');
    b.add(new BoxGeometry(1.24, 0.5, 1.24), mat(0x7e4a38), cx0, pg + 0.15, pz); // plinth
    b.add(new BoxGeometry(1.26, 0.16, 1.26), mat(0xb9ae98), cx0, pg + 2.62, pz); // plastered cornice
    b.add(new BoxGeometry(1.18, 0.12, 1.18), mat(0xb9ae98), cx0, pg + 2.95, pz);
    b.add(new CylinderGeometry(0.02, 0.8, 0.7, 4), mat(0x6e6a62), cx0, pg + 3.36, pz, Math.PI / 4); // stone cap
    b.add(new BoxGeometry(0.12, 0.42, 0.12), mat(0x3a3a38, { metalness: 0.4 }), cx0, pg + 3.85, pz); // iron finial
  }
  coverLine(b, cx0 + 2, cy0 + 1, cx1 - 2, cy0 + 1, NORTH); // behind the north wall
  coverLine(b, cx0 + 1, cy0 + 2, cx0 + 1, C.z - 5, { x: -200, z: C.z });
  coverLine(b, cx0 + 1, C.z + 5, cx0 + 1, cy1 - 2, { x: -200, z: C.z });
  // old limes inside the wall, a few graves of priests by the church
  for (let i = 0; i < 12; i++) {
    const t = i / 12, a = t * Math.PI * 2;
    const tx = C.x - 2 + Math.cos(a) * 25, tz = C.z + Math.sin(a) * 22;
    if (Math.abs(tz - C.z) < 6 && tx < C.x) continue;
    b.tree(tx, tz, b.rng.range(15, 20), 'leaf');
  }
  graves(b, C.x + 10, C.z - 22, C.x + 22, C.z - 12, () => false);
  // the parish cemetery east of the churchyard: low wall, birches, crosses and headstones
  const G = { x0: cx1 + 8, x1: cx1 + 60, z0: C.z - 30, z1: C.z + 32 };
  b.wall(G.x0, G.z0, G.x1, G.z0, 1.1, 0.45, 0x8c8578, 'concrete');
  b.wall(G.x0, G.z1, G.x1, G.z1, 1.1, 0.45, 0x8c8578, 'concrete');
  b.wall(G.x1, G.z0, G.x1, G.z1, 1.1, 0.45, 0x8c8578, 'concrete');
  b.wall(G.x0, G.z0, G.x0, G.z1, 1.1, 0.45, 0x8c8578, 'concrete', [[26, 33]]);
  graves(b, G.x0 + 3, G.z0 + 3, G.x1 - 3, G.z1 - 4, (x, z) => Math.abs(z - C.z) < 2.5 || Math.abs(x - (G.x0 + G.x1) / 2) < 1.5);
  for (let i = 0; i < 14; i++) b.tree(b.rng.range(G.x0 + 3, G.x1 - 3), b.rng.range(G.z0 + 3, G.z1 - 3), b.rng.range(10, 16), 'birch');
  b.box((G.x0 + G.x1) / 2, b.ground((G.x0 + G.x1) / 2, C.z), C.z, 0.3, 4.5, 0.3, 0, 0x3e3226, 'wood'); // the cemetery cross
  b.box((G.x0 + G.x1) / 2, b.ground((G.x0 + G.x1) / 2, C.z) + 3.2, C.z, 2.2, 0.25, 0.25, 0, 0x3e3226, null);
  coverLine(b, G.x0 + 2, G.z0 + 1, G.x1 - 2, G.z0 + 1, NORTH);
  // the presbytery (plebania) south of the church
  place(b, 'pl_cottage_brick', C.x - 6, C.z + 44, 0, fbBrick);
  hedge(b, C.x - 26, C.z + 36, C.x + 20, C.z + 36, null);

  // ---- North farms where the sunken lane comes out of the gully ----
  const F = K.northFarms;
  // fought over for days: the front cottage and its barn are shell-holed, one cottage burnt down
  placeKit(b, 'pl_cottage_wood', true, F.x - 16, F.z - 4, 0, fbCottage);
  placeKit(b, 'pl_barn', true, F.x - 32, F.z + 8, Math.PI / 2, fbBarn);
  burntCottage(b, F.x + 18, F.z - 10, 0, 10, 6.6);
  place(b, 'pl_barn', F.x + 34, F.z + 6, -Math.PI / 2, fbBarn);
  place(b, 'pl_cottage_wood', F.x + 16, F.z + 22, 0, fbCottage);
  sweepWell(b, F.x + 6, F.z + 10, 0);
  b.fence(F.x - 46, F.z - 18, F.x - 6, F.z - 18);
  b.fence(F.x + 6, F.z - 22, F.x + 46, F.z - 22);
  for (const [hx, hz] of [[F.x - 50, F.z + 30], [F.x + 55, F.z - 30], [F.x - 70, F.z - 10]]) haystack(b, hx, hz);
  // the Polish outpost: an MG nest covering the mouth of the gully (a Maxim laid straight up the sunken lane:
  // whoever comes down it comes into its fire), foxholes in an arc
  const guns: EmplacementDef[] = [];
  guns.push(gunNest(b, 'ckm_wz08', F.x - 30, F.z - 62, { x: -20, z: -300 }, 'North farms: straight up the sunken lane'));
  for (const [fx, fz] of [[F.x - 60, F.z - 30], [F.x - 44, F.z - 38], [F.x + 4, F.z - 44], [F.x + 26, F.z - 40], [F.x + 48, F.z - 34], [F.x + 66, F.z - 26]]) {
    foxhole(b, fx, fz, NORTH);
  }

  // ---- The sunken lanes (loess gullies): cover along the walls for whoever uses them ----
  for (const line of K.gullies) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], c = line[i + 1];
      const len = Math.hypot(c.x - a.x, c.z - a.z), nx = -(c.z - a.z) / len, nz = (c.x - a.x) / len;
      for (const o of [-2.6, 2.6]) {
        coverLine(b, a.x + nx * o, a.z + nz * o, c.x + nx * o, c.z + nz * o, o < 0 ? { x: a.x + nx * -60, z: a.z + nz * -60 } : { x: a.x + nx * 60, z: a.z + nz * 60 });
      }
      // the rims are overgrown (hazel, blackthorn, young birch and acacia), with a few big trees
      for (let d = 0; d < len; d += 3) {
        const t = d / len;
        for (const o of [-9, 9]) {
          if (b.rng.next() < 0.3) continue;
          const big = b.rng.next() < 0.08;
          b.tree(a.x + (c.x - a.x) * t + nx * (o + b.rng.range(-1.5, 1.5)), a.z + (c.z - a.z) * t + nz * (o + b.rng.range(-1.5, 1.5)),
            big ? b.rng.range(10, 15) : b.rng.range(2, 4.2), b.rng.next() < 0.6 ? 'leaf' : 'birch');
        }
      }
    }
  }

  // ---- The Polish main line across the north end of the village ----
  const lineZ = -62;
  b.trench([
    { x: kockRoadX(lineZ) - 110, z: lineZ + 6 }, { x: kockRoadX(lineZ) - 80, z: lineZ - 2 }, { x: kockRoadX(lineZ) - 55, z: lineZ + 4 },
    { x: kockRoadX(lineZ) - 30, z: lineZ - 3 }, { x: kockRoadX(lineZ) - 6, z: lineZ },
  ], NORTH);
  b.trench([
    { x: kockRoadX(lineZ) + 6, z: lineZ }, { x: kockRoadX(lineZ) + 30, z: lineZ - 4 }, { x: kockRoadX(lineZ) + 58, z: lineZ + 2 },
    { x: kockRoadX(lineZ) + 84, z: lineZ - 6 },
  ], NORTH);
  cartBarricade(b, kockRoadX(lineZ), lineZ + 1, NORTH);
  // MG on the flank toward the church: oblique fire across the whole front of the trench and the open slope
  guns.push(gunNest(b, 'ckm_wz30', kockRoadX(lineZ) + 105, lineZ - 23, { x: kockRoadX(-120) - 40, z: -125 }, 'Main line, east flank: across the front of the trench'));
  b.barbedWire(kockRoadX(lineZ) - 70, lineZ - 22, kockRoadX(lineZ) - 20, lineZ - 24);
  b.barbedWire(kockRoadX(lineZ) + 20, lineZ - 24, kockRoadX(lineZ) + 60, lineZ - 26);
  // the open slope north of the line: craters from the German guns, a dead horse's cart, a lost field gun limber
  for (let i = 0; i < 14; i++) {
    const x = kockRoadX(-110) + b.rng.range(-140, 160), z = b.rng.range(-130, -75);
    crater(b, x, z, b.rng.range(1.6, 3));
  }
  for (let i = 0; i < 8; i++) crater(b, C.x + b.rng.range(-45, 45), C.z + b.rng.range(-60, -30), b.rng.range(1.5, 2.6));
  cart(b, kockRoadX(-100) + 8, -100, 0.4, true, true);
  for (let i = 0; i < 18; i++) {
    const x = b.rng.range(-400, 420), z = b.rng.range(-400, 560);
    if (Math.abs(x - kockRoadX(z)) < 120 && z > -100 && z < 400) continue;
    if (w.terrain.forest(x, z) > 0.2 || Math.abs(z - K.streamZ(x)) < 60) continue;
    haystack(b, x, z, b.rng.range(0.85, 1.15));
  }

  // ---- German assembly area at the forest edge ----
  const N = NORTH;
  for (let i = 0; i < 8; i++) tent(b, N.x - 60 + (i % 4) * 7, N.z - 22 + Math.floor(i / 4) * 6, 0);
  crates(b, N.x + 22, N.z - 18, 8);
  fieldKitchen(b, N.x - 30, N.z + 8, 0.3, 0x4c5246);
  for (let i = 0; i < 6; i++) b.cylinder(N.x + 40 + (i % 3) * 0.7, b.ground(N.x + 40, N.z - 6), N.z - 6 + Math.floor(i / 3) * 0.7, 0.3, 0.3, 0.88, 0x3d4436, 'steel', 10); // fuel drums
  b.sandbags(N.x - 20, N.z + 34, N.x + 20, N.z + 36, SOUTH, 1.0);
  // German machine guns: one forward of the forest edge west of the lane firing over the farms, one on the rim of the
  // western lane enfilading the Polish trench from its open west end
  guns.push(gunNest(b, 'mg34_lafette', N.x - 20, N.z + 90, K.northFarms, 'Forward of the forest edge, west of the lane: over the north farms'));
  guns.push(gunNest(b, 'mg34_lafette', -161, -99, { x: kockRoadX(-62) - 100, z: -58 }, 'West lane rim: along the Polish trench from its west end'));
  // a 2 cm Flak 30 of the motorised division at the forest edge: no Polish aircraft were left in October,
  // and the flak was turned on the ground as so often (Flak 30 crews fired on men and carts in the open)
  guns.push(gunNest(b, 'flak30', N.x - 46, N.z + 40, 170, 'Forest edge: light flak in the ground role'));
  for (const [mx, mz] of [[N.x + 50, N.z + 20], [N.x + 62, N.z + 18]]) {
    // mortar pits: a ring of sandbags
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      b.box(mx + Math.cos(a) * 1.6, b.ground(mx, mz) - 0.1, mz + Math.sin(a) * 1.6, 1.0, 0.6, 0.6, -a, PALETTE.sandbag, 'sandbag');
    }
  }
  b.box(N.x + 4, b.ground(N.x + 4, N.z - 4), N.z - 4, 1.8, 0.8, 0.9, 0, PALETTE.wood, 'wood'); // the company command post's map table
  // the forest itself
  b.forest(11, -1180, 1180, -1180, 1180, 0.65);

  // ---- Polish group headquarters: a farm south of the village ----
  const S = SOUTH;
  const sx = kockRoadX(S.z);
  place(b, 'pl_cottage_brick', sx - 26, S.z - 18, 0, fbBrick);
  place(b, 'pl_barn', sx - 50, S.z + 2, Math.PI / 2, fbBarn);
  place(b, 'pl_barn', sx - 22, S.z + 26, Math.PI, fbBarn);
  sweepWell(b, sx - 30, S.z + 4, 0);
  b.fence(sx - 64, S.z - 34, sx - 4, S.z - 34);
  b.fence(sx - 64, S.z - 34, sx - 64, S.z + 40);
  fieldKitchen(b, sx - 12, S.z + 8, 1.2, 0x5a5a3c);
  crates(b, sx - 8, S.z - 8, 7);
  // the baggage train (tabory): horse carts lined up along the fence
  for (let i = 0; i < 4; i++) cart(b, sx - 56 + i * 4, S.z - 28, 0, i % 2 === 0);
  b.sandbags(sx - 30, S.z - 46, sx + 20, S.z - 48, NORTH, 1.0);
  for (let i = 0; i < 16; i++) b.tree(sx + 30 + b.rng.range(0, 40), S.z - 40 + b.rng.range(0, 60), b.rng.range(4.5, 6.5), 'leaf'); // orchard
  // willows along the stream
  for (let x = -600; x < 600; x += 8) if (b.rng.next() < 0.6) b.tree(x + b.rng.range(-2, 2), K.streamZ(x) + b.rng.range(-12, 12), b.rng.range(5, 9), 'leaf');

  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  w.finalize(b.trees, new Vector3(K.village.x, 30, K.village.z));
  w.buildNav(2, 0.45);
  w.buildVehicleNav(4, 2.2);
  return {
    emplacements: guns,
    spawns: {
      [Faction.Poland]: [S, { x: S.x + 20, z: S.z + 12 }, { x: S.x - 20, z: S.z + 12 }],
      [Faction.Germany]: [N, { x: N.x + 30, z: N.z - 10 }, { x: N.x - 30, z: N.z - 10 }],
    },
  };
}
