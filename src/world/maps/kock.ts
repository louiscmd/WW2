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
import { MapLayout, crates } from './common';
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

const fbCottage: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 10, 6.6, 2.8, 0xcfc7b0, PALETTE.roofThatch, 'wood');
const fbBrick: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 11, 7.5, 3, PALETTE.plaster, PALETTE.roofTile, 'brick');
const fbBarn: Fallback = (b, x, z, yaw) => b.house(x, z, yaw, 14, 8, 4.2, PALETTE.wood, PALETTE.roofThatch, 'wood');

// ------------------------------------------------------------------------------------------- props

/** Sweep well (żuraw): a curb, a forked post and a long counterweighted pole over the shaft. */
function sweepWell(b: Builder, x: number, z: number, yaw: number): void {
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
function waysideCross(b: Builder, x: number, z: number, yaw: number): void {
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
function haystack(b: Builder, x: number, z: number, scale = 1): void {
  const g = b.ground(x, z);
  b.add(new CylinderGeometry(1.7 * scale, 2.2 * scale, 2.6 * scale, 10), mat(0xa8925a), x, g + 1.3 * scale, z);
  b.add(new CylinderGeometry(0.1, 1.75 * scale, 1.9 * scale, 10), mat(0x9a8550), x, g + 3.55 * scale, z);
  b.add(new BoxGeometry(0.08, 1.2, 0.08), mat(PALETTE.woodDark), x, g + 4.6 * scale, z);
  b.col.addBox(x, g + 1.4 * scale, z, 1.7 * scale, 1.4 * scale, 1.7 * scale, 0, 'earth', true, true);
}

/** Stacked firewood against a wall. */
function woodpile(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  b.box(x, g, z, 2.6, 1.1, 0.8, yaw, 0x7a5f40, 'wood');
  b.box(x, g + 1.1, z, 2.4, 0.08, 1.0, yaw, 0x4a3b2a, null); // planks on top against the rain
}

/**
 * Burnt-down cottage (spalenisko): only the brick stove and chimney stand, with charred sill beams,
 * a few wall stubs and the ash of the roof. The chimney is solid cover; the rest is low.
 */
function burntCottage(b: Builder, x: number, z: number, yaw: number, w: number, d: number): void {
  b.footprint(x, z, w, d, yaw);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const g = b.ground(x, z);
  b.add(new BoxGeometry(w, 0.06, d), mat(0x2a2622), x, g + 0.04, z, yaw); // ash and cinders
  const [cx, cz] = at(-w * 0.12, 0);
  b.box(cx, g - 0.2, cz, 1.6, 1.4, 1.9, yaw, 0xb8ad98, 'brick'); // the stove
  b.box(cx, g, cz, 0.8, 6.2, 0.8, yaw, 0x8f5a44, 'brick'); // chimney
  const charred = 0x231d18;
  for (const [lx, lz, ww, dd] of [[0, -d / 2, w, 0.3], [0, d / 2, w, 0.3], [-w / 2, 0, 0.3, d], [w / 2, 0, 0.3, d]] as const) {
    const [px, pz] = at(lx, lz);
    b.box(px, g - 0.1, pz, ww, 0.35, dd, yaw, charred, 'wood'); // sill beams
  }
  for (let i = 0; i < 5; i++) {
    const [px, pz] = at(b.rng.range(-w / 2, w / 2), b.rng.next() < 0.5 ? -d / 2 : d / 2);
    b.box(px, g, pz, 0.28, b.rng.range(0.6, 1.6), 0.28, yaw, charred, 'wood'); // stubs of the corner posts
  }
  for (let i = 0; i < 4; i++) {
    const [px, pz] = at(b.rng.range(-w / 3, w / 3), b.rng.range(-d / 3, d / 3));
    b.add(new BoxGeometry(b.rng.range(2, 4), 0.22, 0.22), mat(charred), px, g + 0.3, pz, b.rng.range(0, 3), 0, b.rng.range(-0.3, 0.3));
  }
}

/** Shell crater: a ring of thrown-up earth and a darker bottom. */
function crater(b: Builder, x: number, z: number, r: number): void {
  const g = b.ground(x, z);
  b.add(new CylinderGeometry(r * 0.75, r * 0.75, 0.05, 12), mat(0x3a3128), x, g + 0.03, z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + b.rng.range(-0.2, 0.2);
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    b.add(new BoxGeometry(r * 0.9, 0.35, 0.7), mat(0x5a4a36), px, b.ground(px, pz) + 0.12, pz, -a + Math.PI / 2, 0, 0);
  }
}

/** Foxhole: a horseshoe of earth thrown up toward the threat, with a cover point behind it. */
function foxhole(b: Builder, x: number, z: number, threat: { x: number; z: number }): void {
  const dx = threat.x - x, dz = threat.z - z, l = Math.hypot(dx, dz) || 1;
  const nx = dx / l, nz = dz / l;
  const tx = -nz, tz = nx;
  b.berm(x + nx * 0.9 - tx * 1.4, z + nz * 0.9 - tz * 1.4, x + nx * 0.9 + tx * 1.4, z + nz * 0.9 + tz * 1.4, threat);
  b.add(new CylinderGeometry(0.75, 0.75, 0.05, 10), mat(0x3e3428), x, b.ground(x, z) + 0.03, z);
}

/** Pup tent from German shelter quarters (Zeltbahnen): a low ridge tent. */
function tent(b: Builder, x: number, z: number, yaw: number): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const side of [-1, 1]) {
    const o = side * 0.7;
    b.add(new BoxGeometry(0.06, 1.75, 2.4), mat(0x58604a), x + o * c, g + 0.6, z - o * s, yaw, 0, side * 0.72);
  }
  b.col.addBox(x, g + 0.6, z, 1.1, 0.6, 1.2, yaw, 'wood', true, true);
}

/** Field kitchen on two wheels (the German Gulaschkanone or the Polish kuchnia polowa). */
function fieldKitchen(b: Builder, x: number, z: number, yaw: number, color: number): void {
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
function graves(b: Builder, x0: number, z0: number, x1: number, z1: number, keepOut: (x: number, z: number) => boolean): void {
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
function cartBarricade(b: Builder, x: number, z: number, threat: { x: number; z: number }): void {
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
function farmstead(b: Builder, z: number, side: 1 | -1, opts: { burnt?: boolean; brick?: boolean; orchard?: boolean; barn?: boolean } = {}): void {
  const rx = kockRoadX(z);
  const cid = opts.brick ? 'pl_cottage_brick' : 'pl_cottage_wood';
  const h = half(cid, opts.brick ? 5.5 : 5, opts.brick ? 3.75 : 3.3);
  // the cottage: long axis across the plot (x), front (door) facing south into the yard
  const cx = rx + side * (2.6 + 2.5 + h.x);
  if (opts.burnt) burntCottage(b, cx, z, 0, h.x * 2, h.z * 2);
  else place(b, cid, cx, z, 0, opts.brick ? fbBrick : fbCottage);
  // fence along the road with a gate into the yard (south of the cottage)
  const fx = rx + side * 3.2;
  b.fence(fx, z - 12, fx, z + h.z + 2);
  b.fence(fx, z + h.z + 6, fx, z + 12.5);
  // the barn closes the yard at the back of the plot, its doors facing the yard (toward the road)
  const bh = half('pl_barn', 7, 4);
  const barnX = cx + side * (h.x + 7 + bh.z);
  if (opts.barn !== false) place(b, 'pl_barn', barnX, z + 3, side > 0 ? -Math.PI / 2 : Math.PI / 2, fbBarn);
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
  const burnt = new Set([1, 6, 11, 16]);
  let n = 0;
  for (let z = -20; z <= 350; z += 27) {
    for (const side of [-1, 1] as const) {
      n++;
      // keep the mouth of the church lane and the village pond clear
      if (side > 0 && z > 40 && z < 80) continue;
      if (side < 0 && z > 150 && z < 200) continue;
      farmstead(b, z, side, { burnt: burnt.has(n), brick: n % 7 === 3, orchard: n % 5 !== 2 });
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
  place(b, 'pl_cottage_brick', kockRoadX(40) - 13, 40, 0, fbBrick);
  shrine(b, kockRoadX(58) + 4, 64, Math.PI / 2);
  waysideCross(b, kockRoadX(-45) - 5, -45, 0);
  waysideCross(b, kockRoadX(385) + 5, 385, 0);
  poles(b, kockRoadX(-60) + 4, -60, kockRoadX(380) + 4, 380);
  // pollarded willows along the road south of the village, poplars at the north end
  for (let z = 390; z < 600; z += 9) for (const side of [-1, 1]) b.tree(kockRoadX(z) + side * 4.5, z, b.rng.range(4, 5.5), 'leaf');

  // ---- The church on the rise, the walled churchyard, the parish cemetery ----
  const C = K.church;
  // the church: tower front to the west, toward the lane and the churchyard gate (kit model if loaded)
  place(b, 'pl_church', C.x - 1, C.z, -Math.PI / 2, (bb) => bb.church(C.x, C.z, Math.PI / 2));
  const cy0 = C.z - 27, cy1 = C.z + 27, cx0 = C.x - 30, cx1 = C.x + 26;
  const wallC = 0x9c5a44;
  b.wall(cx0, cy0, cx1, cy0, 1.7, 0.55, wallC, 'brick', [[40, 44]]); // north wall, a side gate
  b.wall(cx0, cy1, cx1, cy1, 1.7, 0.55, wallC, 'brick');
  b.wall(cx0, cy0, cx0, cy1, 1.7, 0.55, wallC, 'brick', [[23, 31]]); // west wall, the main gate on the lane
  b.wall(cx1, cy0, cx1, cy1, 1.7, 0.55, wallC, 'brick', [[20, 25]]); // east wall, gate to the cemetery
  // gate piers of the main gate
  for (const dz of [-4.4, 4.4]) b.box(cx0, b.ground(cx0, C.z + dz) - 0.2, C.z + dz, 1.1, 3.2, 1.1, 0, 0xd2c7ae, 'brick');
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
  place(b, 'pl_cottage_wood', F.x - 16, F.z - 4, 0, fbCottage);
  place(b, 'pl_barn', F.x - 32, F.z + 8, Math.PI / 2, fbBarn);
  burntCottage(b, F.x + 18, F.z - 10, 0, 10, 6.6);
  place(b, 'pl_barn', F.x + 34, F.z + 6, -Math.PI / 2, fbBarn);
  place(b, 'pl_cottage_wood', F.x + 16, F.z + 22, 0, fbCottage);
  sweepWell(b, F.x + 6, F.z + 10, 0);
  b.fence(F.x - 46, F.z - 18, F.x - 6, F.z - 18);
  b.fence(F.x + 6, F.z - 22, F.x + 46, F.z - 22);
  for (const [hx, hz] of [[F.x - 50, F.z + 30], [F.x + 55, F.z - 30], [F.x - 70, F.z - 10]]) haystack(b, hx, hz);
  // the Polish outpost: an MG nest covering the mouth of the gully, foxholes in an arc
  b.sandbags(F.x - 26, F.z - 42, F.x - 12, F.z - 46, NORTH);
  b.sandbags(F.x - 26, F.z - 42, F.x - 29, F.z - 34, NORTH);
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
  b.sandbags(kockRoadX(lineZ) + 84, lineZ - 9, kockRoadX(lineZ) + 96, lineZ - 12, NORTH); // MG on the flank toward the church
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
    spawns: {
      [Faction.Poland]: [S, { x: S.x + 20, z: S.z + 12 }, { x: S.x - 20, z: S.z + 12 }],
      [Faction.Germany]: [N, { x: N.x + 30, z: N.z - 10 }, { x: N.x - 30, z: N.z - 10 }],
    },
  };
}
