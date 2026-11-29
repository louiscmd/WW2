// Blast damage to buildings, as debris: when a shell, bomb or grenade goes off near a house, roof tiles
// (or shingles, or zinc sheeting) are lifted off the slope facing the blast and either slide down and drop
// off the eave or are thrown over the roof, and brick and plaster spall off the wall nearest the blast,
// with dust rolling off the facade. The pieces are simulated by RubbleSystem (entities/debris.ts): they
// fall, bounce and settle on the ground, on collider tops and on roofs, stay a while and sink away.
//
// A building is read from the map once (footprint + its colliders): its walls' box, the eave and ridge
// heights, the ridge direction and its wall material. Visible-only roofs with no collider (the procedural
// tenement's low hipped roof) are rebuilt from the builder's own proportions.
import { Color, Vector3 } from 'three';
import type { Effects } from '../entities/effects';
import { roofAt, type RoofShape, type RubbleKind, type RubbleSystem } from '../entities/debris';
import type { SurfaceMaterial } from '../sim/ballistics';
import type { World } from './world';

export interface BuildingInfo {
  /** Wall box: centre, rotation and half extents (local x, z), ground and eave/ridge heights. */
  roof: RoofShape;
  ground: number;
  /** Walls' material (brick, wood, concrete...). */
  material: SurfaceMaterial;
  /** Roof covering. */
  covering: 'tile' | 'wood' | 'sheet' | 'concrete';
  /** Wall half extents (the roof overhangs them). */
  wx: number;
  wz: number;
  /** The roof surface is known well enough for debris to land and slide on it (else colliders are used). */
  fitted: boolean;
}

const cache = new WeakMap<World, Map<number, BuildingInfo | null>>();

/** Reads (and caches) the building on footprint i: null if it has no solid colliders (a ruin, a fence). */
export function buildingInfo(world: World, i: number): BuildingInfo | null {
  let m = cache.get(world);
  if (!m) cache.set(world, (m = new Map()));
  if (m.has(i)) return m.get(i)!;
  const info = analyse(world, i);
  m.set(i, info);
  return info;
}

function analyse(world: World, i: number): BuildingInfo | null {
  const [fx, fz, fw, fd, yaw] = world.footprints[i];
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const toLocal = (x: number, z: number): [number, number] => {
    const dx = x - fx, dz = z - fz;
    return [dx * c - dz * s, dx * s + dz * c];
  };
  const col = world.col;
  const r = Math.hypot(fw, fd) / 2 + 1;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, peak = -Infinity;
  const vol = new Map<SurfaceMaterial, number>();
  const ground = world.heightAt(fx, fz);
  let n = 0;
  col.forEachNear(fx - r, fx + r, fz - r, fz + r, (k) => {
    if (!k.solid || k.material === 'foliage' || k.material === 'glass') return;
    const [lx, lz] = toLocal(k.cx, k.cz);
    if (Math.abs(lx) > fw / 2 + 0.3 || Math.abs(lz) > fd / 2 + 0.3) return;
    if (k.cy + k.hy < ground + 1.2) return; // steps, plinths, kerbs
    // corners of the box (box-local -> world -> footprint-local)
    for (const [ax, az] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const ox = ax * k.hx, oz = az * k.hz;
      const [qx, qz] = toLocal(k.cx + ox * k.cos + oz * k.sin, k.cz - ox * k.sin + oz * k.cos);
      minX = Math.min(minX, qx); maxX = Math.max(maxX, qx);
      minZ = Math.min(minZ, qz); maxZ = Math.max(maxZ, qz);
    }
    // chimneys and dormers are not the roof
    if (k.hx * k.hz >= 0.5) peak = Math.max(peak, k.cy + k.hy);
    // the walls' material: tall, thin boxes (floors and roof slabs are often timber in a brick house)
    const thin = Math.min(k.hx, k.hz), wide = Math.max(k.hx, k.hz);
    if (thin < 0.45 && k.hy > 0.6) vol.set(k.material, (vol.get(k.material) ?? 0) + wide * k.hy);
    n++;
  });
  if (!n || peak === -Infinity) return null;
  if (!vol.size) vol.set('brick', 1);
  minX = Math.max(minX, -fw / 2); maxX = Math.min(maxX, fw / 2);
  minZ = Math.max(minZ, -fd / 2); maxZ = Math.min(maxZ, fd / 2);
  if (maxX - minX < 1.5 || maxZ - minZ < 1.5) return null;
  let material: SurfaceMaterial = 'brick', best = 0;
  for (const [k, v] of vol) if (v > best) { best = v; material = k; }
  let lcx = (minX + maxX) / 2, lcz = (minZ + maxZ) / 2;
  let wx = (maxX - minX) / 2, wz = (maxZ - minZ) / 2;
  const ridgeX = wx >= wz;
  // highest solid top (chimneys aside) at a footprint-local point
  const topAt = (lx: number, lz: number): number => {
    const x = fx + lx * c + lz * s, z = fz - lx * s + lz * c;
    let t = -Infinity;
    col.forEachNear(x - 0.2, x + 0.2, z - 0.2, z + 0.2, (k) => {
      if (!k.solid || k.material === 'foliage' || k.material === 'glass' || k.hx * k.hz < 0.5) return;
      if (col.pointInBoxXZ(k, x, z)) t = Math.max(t, k.cy + k.hy);
    });
    return t;
  };
  // across the ridge, through the middle: v is the across-ridge coordinate from the bbox centre
  const across = (v: number): number => (ridgeX ? topAt(lcx, lcz + v) : topAt(lcx + v, lcz));
  // The walls proper (a porch, steps or a lean-to widen the collider box): scan in from each side to the
  // first full-height wall.
  const hp0 = ridgeX ? wz : wx;
  const edge: number[] = [];
  for (const side of [-1, 1]) {
    let e = hp0;
    for (let v = hp0; v > hp0 * 0.3; v -= 0.05) {
      if (across(side * v) > ground + 2.2) { e = v; break; }
    }
    edge.push(e);
  }
  const shift = (edge[1] - edge[0]) / 2, hp = (edge[0] + edge[1]) / 2;
  if (ridgeX) { lcz += shift; wz = hp; } else { lcx += shift; wx = hp; }
  const cx = fx + lcx * c + lcz * s, cz = fz - lcx * s + lcz * c;
  const acrossC = (v: number): number => across(shift + v);
  let eave = -Infinity;
  for (let inset = 0.25; inset <= Math.min(2, hp * 0.5) && eave < ground + 1.5; inset += 0.25) {
    for (const side of [-1, 1]) {
      const t = acrossC(side * (hp - inset));
      if (t > ground + 1.5) eave = Math.max(eave, t);
    }
  }
  if (eave === -Infinity) eave = peak;
  let roofPeak = peak;
  if (roofPeak - eave < 0.3) roofPeak = eave;
  const covering: BuildingInfo['covering'] = material === 'wood' ? 'wood' : material === 'steel' ? 'sheet'
    : material === 'concrete' || material === 'sandbag' || material === 'earth' ? 'concrete'
    // flat roofs are tar paper; pitched ones clay tile
    : roofPeak - eave < 0.3 && n > 1 ? 'sheet' : 'tile';
  let overhang = 0.2;
  if (roofPeak === eave && covering !== 'concrete' && n === 1) {
    // a single solid block with no roof collider: the procedural tenement, whose low hipped roof
    // (pitch 0.38 over a 0.4 m cornice) is visual only
    eave += 0.2;
    roofPeak = eave + Math.tan(0.38) * (hp + 0.2);
    overhang = 0.2;
  }
  const roof: RoofShape = { x: cx, z: cz, cos: c, sin: s, hx: wx + overhang, hz: wz + overhang, eave, peak: roofPeak, ridgeX, overhang };
  // with an overhang the eave sits a little lower than the wall top
  if (roofPeak > eave) roof.eave = eave - ((roofPeak - eave) / hp) * overhang;
  let fitted = true;
  // A kit roof is a staircase of thin collider slabs: the tiled surface runs along the outer corners of
  // the steps, a little below them. Fit that line on each slope; a roof whose two slopes disagree (a
  // monopitch, a cross gable) is left to its colliders.
  const fits: { slope: number; icpt: number; m: number; res: number }[] = [];
  for (const side of [-1, 1]) {
    const corners: [number, number][] = [];
    let prev = -Infinity;
    for (let u = hp + 0.6; u >= 0; u -= 0.05) {
      const t = acrossC(side * u);
      if (t > prev + 0.05 && prev > ground + 1.5 && u < hp - 0.1) corners.push([u + 0.025, t]);
      prev = t;
    }
    let su = 0, sy = 0, suu = 0, suy = 0;
    for (const [u, y] of corners) { su += u; sy += y; suu += u * u; suy += u * y; }
    const m = corners.length, den = m * suu - su * su;
    if (m < 3 || Math.abs(den) < 1e-6) { fits.push({ slope: 0, icpt: 0, m, res: 0 }); continue; }
    const slope = (m * suy - su * sy) / den, icpt = (sy - slope * su) / m;
    let res = 0;
    for (const [u, y] of corners) res = Math.max(res, Math.abs(y - (icpt + slope * u)));
    fits.push({ slope, icpt, m, res });
  }
  if (fits[0].m >= 3 || fits[1].m >= 3) {
    const [a, b] = fits;
    if (a.m >= 3 && b.m >= 3 && a.slope < -0.15 && Math.abs(a.slope - b.slope) < 0.2 * Math.abs(a.slope) && Math.abs(a.icpt - b.icpt) < 0.3
      && a.res < 0.3 && b.res < 0.3) {
      const slope = (a.slope + b.slope) / 2, icpt = (a.icpt + b.icpt) / 2;
      roof.peak = icpt - 0.14;
      roof.eave = icpt + slope * (hp + overhang) - 0.14;
    } else {
      fitted = false;
    }
  }
  if (covering === 'concrete') roof.peak = roof.eave = peak;
  return { roof, ground, material, covering, wx, wz, fitted };
}

const _c = new Color();
function vary(hex: number, amount: number): number {
  _c.setHex(hex);
  const f = 1 + (Math.random() - 0.5) * 2 * amount;
  _c.r = Math.min(1, _c.r * f * (1 + (Math.random() - 0.5) * amount * 0.4));
  _c.g = Math.min(1, _c.g * f);
  _c.b = Math.min(1, _c.b * f);
  return _c.getHex();
}

const TILE = [0xa8502f, 0x9a4a30, 0xb45a36, 0x8a4230, 0xc0623c];
const BRICK = [0x8c4632, 0x7e3e2c, 0x9a5238, 0x73402f, 0xa0908a];
const PLASTER = [0xb9ad95, 0xc4baa2, 0xa89c86, 0x9d9584, 0xb2a48a];
const WOOD = [0x6b5843, 0x7a705e, 0x5c4a36, 0x857a66];
const SHEET = [0x7c8184, 0x6a6f70, 0x8b8f8c, 0x2e2b28, 0x34302c];
const CONCRETE = [0x8f8d86, 0x9a978e, 0x7e7c75];
const pick = (a: number[]): number => vary(a[Math.floor(Math.random() * a.length)], 0.12);
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/** Debris thrown by one blast, for checks. */
export interface DebrisReport {
  buildings: number;
  pieces: number;
}

/**
 * Knocks debris off the buildings near a blast at point with explosiveKg of high explosive.
 * Cheap when no building is near; a building is analysed once.
 */
export function knockBuildingDebris(world: World, rubble: RubbleSystem, effects: Effects, point: Vector3, explosiveKg: number): DebrisReport {
  const rep: DebrisReport = { buildings: 0, pieces: 0 };
  if (explosiveKg < 0.15 || !world.footprints.length) return rep;
  rubble.col = world.col;
  const cb = Math.cbrt(explosiveKg);
  const R = 3 + 5.5 * cb;
  const size = Math.min(1.6, cb / 2.4);
  const near: { i: number; d: number }[] = [];
  for (let i = 0; i < world.footprints.length; i++) {
    const [x, z, w, d, yaw] = world.footprints[i];
    const dx = point.x - x, dz = point.z - z;
    if (Math.abs(dx) > R + w + d || Math.abs(dz) > R + w + d) continue;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const dh = Math.hypot(Math.max(0, Math.abs(lx) - w / 2), Math.max(0, Math.abs(lz) - d / 2));
    if (dh < R) near.push({ i, d: dh });
  }
  near.sort((a, b) => a.d - b.d);
  let budget = 220;
  for (const { i } of near.slice(0, 5)) {
    const b = buildingInfo(world, i);
    if (!b) continue;
    const n = hitBuilding(b, world, rubble, effects, point, R, size, budget);
    if (n > 0) rep.buildings++;
    rep.pieces += n;
    budget -= n;
    if (budget <= 0) break;
  }
  return rep;
}

const _v = new Vector3();

/** Highest solid collider top at (x, z), or fallback where there is none. */
function solidTop(world: World, x: number, z: number, fallback: number): number {
  let t = -Infinity;
  world.col.forEachNear(x - 0.1, x + 0.1, z - 0.1, z + 0.1, (k) => {
    if (k.solid && k.material !== 'foliage' && k.material !== 'glass' && world.col.pointInBoxXZ(k, x, z)) t = Math.max(t, k.cy + k.hy);
  });
  return t === -Infinity ? fallback : t;
}

function hitBuilding(b: BuildingInfo, world: World, rubble: RubbleSystem, effects: Effects, point: Vector3, R: number, size: number, budget: number): number {
  const r = b.roof;
  const c = r.cos, s = r.sin;
  const toWorld = (lx: number, lz: number): [number, number] => [r.x + lx * c + lz * s, r.z - lx * s + lz * c];
  const dx = point.x - r.x, dz = point.z - r.z;
  const bx = dx * c - dz * s, bz = dx * s + dz * c;
  const inside = Math.abs(bx) <= b.wx && Math.abs(bz) <= b.wz;
  // the face nearest the blast and its outward normal (local)
  const ox = Math.abs(bx) - b.wx, oz = Math.abs(bz) - b.wz;
  const onX = inside ? b.wx - Math.abs(bx) < b.wz - Math.abs(bz) : ox > oz;
  const nlx = onX ? Math.sign(bx) || 1 : 0, nlz = onX ? 0 : Math.sign(bz) || 1;
  const nwx = nlx * c + nlz * s, nwz = -nlx * s + nlz * c;
  // nearest point on the wall rectangle
  const clx = Math.max(-b.wx, Math.min(b.wx, bx)), clz = Math.max(-b.wz, Math.min(b.wz, bz));
  const [qx, qz] = toWorld(clx, clz);
  const roofY = roofAt(r, qx, qz);
  const fall = (d: number): number => Math.pow(Math.max(0, 1 - d / R), 1.5);
  const dRoof = inside ? Math.max(0, roofY - point.y) * 0.5 : Math.hypot(qx - point.x, roofY - point.y, qz - point.z);
  const wy = Math.max(b.ground, Math.min(r.eave, point.y));
  const dWall = inside ? 0 : Math.hypot(qx - point.x, wy - point.y, qz - point.z);
  const Ir = size * fall(dRoof), Iw = inside ? 0 : size * fall(dWall);
  // away from the blast, horizontally
  const away = (x: number, z: number): [number, number] => {
    const ax = x - point.x, az = z - point.z, l = Math.hypot(ax, az);
    return l > 0.01 ? [ax / l, az / l] : [nwx, nwz];
  };
  let made = 0;
  const throwOne = (kind: RubbleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, sz: number, color: number): void => {
    if (made >= budget) return;
    if (rubble.spawn(kind, x, y, z, vx, vy, vz, sz, color)) made++;
  };

  // --- roof covering ---
  const nRoof = Math.min(80, Math.round((b.covering === 'concrete' ? 0 : 75) * Ir));
  if (nRoof > 0 && b.fitted) rubble.addRoof(r);
  // tangent along the facing side
  const tHalf = onX ? b.wz : b.wx;
  const tc = onX ? clz : clx;
  const depthMax = onX ? b.wx : b.wz;
  const kindRoof: RubbleKind = b.covering === 'wood' ? 'wood' : b.covering === 'sheet' ? 'sheet' : 'tile';
  const palette = kindRoof === 'wood' ? WOOD : kindRoof === 'sheet' ? SHEET : TILE;
  for (let k = 0; k < nRoof; k++) {
    let lx: number, lz: number;
    if (inside) {
      // direct hit: a hole in the roof round the burst
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * (1 + 2.5 * size);
      lx = Math.max(-b.wx, Math.min(b.wx, bx + Math.cos(a) * rr));
      lz = Math.max(-b.wz, Math.min(b.wz, bz + Math.sin(a) * rr));
    } else {
      const t = Math.max(-tHalf, Math.min(tHalf, tc + (Math.random() - 0.5) * 2 * (1.5 + 4 * Ir)));
      const dep = Math.random() * Math.min(depthMax, 0.8 + 3.5 * Ir);
      const fl = (onX ? b.wx : b.wz) - dep;
      lx = onX ? nlx * fl : t;
      lz = onX ? t : nlz * fl;
    }
    const [x, z] = toWorld(lx, lz);
    const y = (b.fitted ? roofAt(r, x, z) : solidTop(world, x, z, roofAt(r, x, z))) + 0.06;
    const [ax, az] = away(x, z);
    let vx: number, vy: number, vz: number;
    if (inside || Math.random() < 0.45) {
      // thrown by the blast: up and away
      const sp = rnd(2, 9) * Math.min(1.3, Ir + 0.3);
      vx = ax * sp + rnd(-1, 1); vz = az * sp + rnd(-1, 1);
      vy = rnd(2, 8) * Math.min(1.3, Ir + 0.3);
    } else {
      // shaken loose: lifts a little and slides off the near slope
      vx = nwx * rnd(0.3, 1.6) + rnd(-0.4, 0.4); vz = nwz * rnd(0.3, 1.6) + rnd(-0.4, 0.4);
      vy = rnd(0.4, 2.2);
    }
    throwOne(kindRoof, x, y, z, vx, vy, vz, kindRoof === 'sheet' ? rnd(0.6, 1.3) : 1, pick(palette));
  }
  if (nRoof > 4 && !inside) {
    const [ex, ez] = toWorld(onX ? nlx * b.wx : tc, onX ? tc : nlz * b.wz);
    effects.buildingDust(_v.set(ex + nwx * 0.5, r.eave + 0.3, ez + nwz * 0.5), nwx, nwz, kindRoof === 'tile' ? 0x9a7a66 : 0x8c8478, 0.6 + Ir * 0.8);
  }

  // --- chimney / ridge bricks on a direct hit, wall spall otherwise ---
  const wallKind: RubbleKind = b.material === 'wood' ? 'wood' : 'plaster';
  if (inside) {
    const nb = Math.round(30 * size);
    for (let k = 0; k < nb; k++) {
      const a = Math.random() * Math.PI * 2, rr = Math.random() * (1 + 2 * size);
      const [x, z] = toWorld(Math.max(-b.wx, Math.min(b.wx, bx + Math.cos(a) * rr)), Math.max(-b.wz, Math.min(b.wz, bz + Math.sin(a) * rr)));
      const [ax, az] = away(x, z);
      const sp = rnd(3, 10) * size;
      throwOne(b.material === 'wood' ? 'wood' : 'brick', x, (b.fitted ? roofAt(r, x, z) : solidTop(world, x, z, roofAt(r, x, z))) + 0.2, z, ax * sp, rnd(3, 10) * size, az * sp, 1,
        pick(b.material === 'wood' ? WOOD : BRICK));
    }
    effects.buildingDust(_v.set(point.x, roofAt(r, point.x, point.z) + 0.5, point.z), 0, 0, 0x8c7a68, 1 + size);
    return made;
  }
  const nWall = Math.min(70, Math.round(60 * Iw));
  if (nWall <= 0) return made;
  const top = r.eave; // the wall top (cornice)
  const faceH = top - b.ground;
  for (let k = 0; k < nWall; k++) {
    const t = Math.max(-tHalf + 0.1, Math.min(tHalf - 0.1, tc + (Math.random() - 0.5) * 2 * (1 + 3.5 * Iw)));
    // mostly near the height of the burst; some cornice pieces from the top of the wall
    let y = Math.random() < 0.2 ? top - rnd(0.1, 0.5) : point.y + (Math.random() + Math.random() - 1) * (2 + 4 * Iw);
    y = Math.max(b.ground + 0.4, Math.min(top - 0.1, y));
    if (faceH < 1) continue;
    const fl = (onX ? b.wx : b.wz) + 0.12;
    const [x, z] = toWorld(onX ? nlx * fl : t, onX ? t : nlz * fl);
    const out = rnd(0.3, 0.6 + 2.8 * Iw);
    const vx = nwx * out + rnd(-0.8, 0.8) * (onX ? s : c), vz = nwz * out + rnd(-0.8, 0.8) * (onX ? c : -s);
    const vy = rnd(-0.3, 1.8) * (0.5 + Iw);
    let kind: RubbleKind = wallKind;
    let color: number;
    if (b.material === 'wood') color = pick(WOOD);
    else if (b.material === 'concrete' || b.material === 'sandbag' || b.material === 'earth') color = pick(CONCRETE);
    else if (Math.random() < 0.35) { kind = 'brick'; color = pick(BRICK); } // the brick under the render
    else color = pick(PLASTER);
    throwOne(kind, x, y, z, vx, vy, vz, rnd(0.8, 1.5), color);
  }
  // dust rolling off the facade where it was hit
  const [dx0, dz0] = toWorld(onX ? nlx * (b.wx + 0.4) : tc, onX ? tc : nlz * (b.wz + 0.4));
  const dustCol = b.material === 'wood' ? 0x8a7a60 : b.material === 'concrete' ? 0x9a978e : 0xb3a68e;
  const dy0 = Math.max(b.ground + 1, Math.min(top - 0.5, point.y + 1));
  effects.buildingDust(_v.set(dx0, dy0, dz0), nwx, nwz, dustCol, 0.6 + Iw);
  if (Iw > 0.5) effects.buildingDust(_v.set(dx0, Math.min(top - 0.5, dy0 + 3), dz0), nwx, nwz, dustCol, 0.5 + Iw * 0.6);
  return made;
}
