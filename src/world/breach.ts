// Shells and buildings: window panes that shatter, walls breached by high-explosive shells, rooms that
// confine a burst, and interiors wrecked by it.
//
// - Windows: a kit building's window is a COL_glass box (solid, not opaque). A bullet, shell or blast that
//   reaches it breaks it: the collider is taken out (bullets, men's sight and blast pass the opening), a
//   few shards fall, and the panes stop being drawn (a cut box in the kit materials' shader, see below).
// - Breaches: an HE shell striking a wall blows a ragged hole sized by its charge (breachSize); when the
//   hole goes through, the wall's colliders get an opening (wallPieces) and the shell bursts just inside.
// - Rooms: a burst in an enclosed room (roomClosure) is far deadlier to the men in it than in the open
//   (reflected blast, fragments ricocheting off the walls): roomBlastDamage.
// - Interiors: furniture (the kit's wooden COL_ boxes: shelves, counters, tables, wardrobes) near a burst
//   inside is smashed (taken out, its boards thrown) or has its goods blown off; boxes end up on the floor.
//
// Drawing the damage: the kit materials (shared by every placed kit building, merged or instanced) get a
// small shader patch that discards fragments inside the cut list (a float texture): ragged holes through
// walls, broken window panes, smashed furniture. It works the same for instanced Warsaw tenements and
// merged village houses, and costs one loop over the (few) cuts per kit fragment.
import {
  BufferGeometry, DataTexture, DoubleSide, Float32BufferAttribute, FloatType, Mesh, MeshStandardMaterial, NearestFilter, RGBAFormat,
  type Scene, Vector3,
} from 'three';
import type { Collider, CollisionWorld, RayHit } from './collision';
import { blastDamage, blastRadius, type Munition, type SurfaceMaterial } from '../sim/ballistics';
import type { RubbleSystem } from '../entities/debris';
import type { Effects } from '../entities/effects';
import { audio } from '../core/audio';

// ---------------------------------------------------------------------------------------------------
// Pure rules (unit tested in tests/breach.test.ts)
// ---------------------------------------------------------------------------------------------------

/** Crater/hole diameter per cube root of the charge (m per kg^(1/3)) by wall material. */
export const BREACH_K: Partial<Record<SurfaceMaterial, number>> = { brick: 3.0, concrete: 1.7, wood: 4.4, sandbag: 1.4, earth: 2.0, steel: 0.6 };

/**
 * The hole an explosive shell blows in a wall of the given material and thickness (m): its diameter and
 * whether it goes through. The crater scales with the cube root of the charge (blast scaling); it goes
 * through when the crater reaches past about two thirds of the wall. Masonry needs a real charge to be
 * holed at all (a 2 cm shell only spalls brick). A 37 mm HE shell (25 g) holes a 2-brick wall about
 * 0.9 m across; a 47 mm (60 g) about 1.2 m; a 7.5 cm Sprgr. 34 (0.66 kg) about 2.6 m; a 10.5 cm field howitzer
 * shell (about 2 kg) about 3.8 m; heavier shells and bombs up to CRATER_MAX (performance cap). An AP shot (no
 * charge) leaves a hole about twice its calibre.
 */
export function breachSize(explosiveKg: number, diameterMm: number, material: SurfaceMaterial, thicknessM: number): { diameter: number; through: boolean } {
  if (explosiveKg <= 0) return { diameter: Math.max(0.05, diameterMm * 0.0022), through: false };
  const k = BREACH_K[material] ?? 3.0;
  const crater = Math.min(CRATER_MAX, k * Math.cbrt(explosiveKg));
  const masonry = material === 'brick' || material === 'concrete';
  const through = crater * 0.5 >= thicknessM * 0.65 && (!masonry || explosiveKg >= 0.012) && material !== 'steel';
  return { diameter: through ? crater : crater * 0.6, through };
}

/** Largest hole a single burst blows (m): a heavy shell or a bomb takes out most of a house front. */
export const CRATER_MAX = 8;

/**
 * A burst that is not on the wall but standoff metres from it (a shell landing beside a house, a bomb in the
 * street): the hole shrinks with the distance and is gone beyond about half the contact crater (plus a little).
 * At contact it is breachSize.
 */
export function standoffBreach(explosiveKg: number, material: SurfaceMaterial, thicknessM: number, standoff: number): { diameter: number; through: boolean } {
  if (explosiveKg <= 0) return { diameter: 0, through: false };
  const contact = breachSize(explosiveKg, 0, material, thicknessM);
  const d0 = Math.min(CRATER_MAX, (BREACH_K[material] ?? 3.0) * Math.cbrt(explosiveKg));
  const reach = 0.45 * d0 + 0.3;
  const f = 1 - Math.max(0, standoff) / reach;
  if (f <= 0) return { diameter: 0, through: false };
  const diameter = (contact.through ? d0 : d0 * 0.6) * f;
  const masonry = material === 'brick' || material === 'concrete';
  const through = diameter * 0.5 >= thicknessM * 0.65 && (!masonry || explosiveKg >= 0.012) && material !== 'steel';
  return { diameter, through };
}

/**
 * What is left of a wall pier or lintel beside a breach falls in when it is narrower than this (m): a big
 * hole takes the whole panel between two windows with it, a small one leaves a thin pier standing.
 */
export const pierCollapse = (r: number): number => 0.1 + 0.25 * r;

/** Ragged outline of a breach: radius at angle th (the shader draws the same outline). */
export function raggedRadius(r: number, th: number, seed: number): number {
  return r * (1 + 0.22 * Math.sin(3 * th + seed) + 0.12 * Math.sin(7 * th + 2.1 * seed) + 0.07 * Math.sin(13 * th + 0.7 * seed));
}

/** Smallest radius of the ragged outline relative to r (the opening that is surely clear). */
export const RAGGED_MIN = 0.59;

export interface WallPiece { u: number; y: number; hu: number; hy: number }

/**
 * A wall box (half length hL along the wall, half height hY, local centre 0) with a square opening of half
 * size a centred at (lu, ly): the pieces that remain (left, right, below, above the opening). Pieces thinner
 * than 2 cm are dropped; pieces narrower than minU (or lower than minY) collapse: they go into `dropped`.
 */
export function wallPieces(hL: number, hY: number, lu: number, ly: number, a: number, minU = 0.02, minY = 0.02, dropped?: WallPiece[]): WallPiece[] {
  const out: WallPiece[] = [];
  const u0 = Math.max(-hL, lu - a), u1 = Math.min(hL, lu + a);
  const y0 = Math.max(-hY, ly - a), y1 = Math.min(hY, ly + a);
  const push = (ua: number, ub: number, ya: number, yb: number): void => {
    if (ub - ua < 0.02 || yb - ya < 0.02) return;
    if (ub - ua < minU || yb - ya < minY) {
      // a pier or a lintel too thin to stand beside the hole: it comes down with it
      dropped?.push({ u: (ua + ub) / 2, y: (ya + yb) / 2, hu: (ub - ua) / 2, hy: (yb - ya) / 2 });
      return;
    }
    out.push({ u: (ua + ub) / 2, y: (ya + yb) / 2, hu: (ub - ua) / 2, hy: (yb - ya) / 2 });
  };
  if (u1 <= u0 || y1 <= y0) return [{ u: 0, y: 0, hu: hL, hy: hY }]; // the opening misses the box
  push(-hL, u0, -hY, hY);
  push(u1, hL, -hY, hY);
  push(u0, u1, -hY, y0);
  push(u0, u1, y1, hY);
  return out;
}

/** Damage (health points, 100 = a man) at distance d from a burst confined in a room: reflections and fragments. */
export function confinedDamage(explosiveKg: number, d: number): number {
  if (explosiveKg <= 0) return 0;
  const rc = 3.0 * blastRadius(explosiveKg);
  if (d >= rc) return 0;
  return (260 + 700 * Math.cbrt(explosiveKg)) * (1 - d / rc) ** 1.5;
}

/**
 * The room-confinement rule: a man in the same room as a burst (closure 0 = open air .. 1 = closed room)
 * takes the worse of the open-air blast and the confined blast scaled by how closed the room is. Men
 * outside the room are not in its line of sight and keep the open-air rule (walls absorb most of it).
 */
export function roomBlastDamage(explosiveKg: number, d: number, closure: number): number {
  // a shop or cafe with its front window gone (closure about 0.7) still holds the blast: full room rule
  return Math.max(blastDamage(explosiveKg, d), Math.max(0, Math.min(1, closure / 0.7)) * confinedDamage(explosiveKg, d));
}

/**
 * The charge that does `target` damage at distance d by the open-air rule (blastDamage), so the confined
 * damage can be handed to the ordinary blast handlers. Never less than the real charge.
 */
export function equivalentKg(explosiveKg: number, d: number, target: number): number {
  if (target <= 0 || blastDamage(explosiveKg, d) >= target) return explosiveKg;
  let lo = explosiveKg, hi = Math.max(explosiveKg * 2, 0.5);
  while (blastDamage(hi, d) < target && hi < 1e4) hi *= 2;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (blastDamage(mid, d) < target) lo = mid;
    else hi = mid;
  }
  return hi;
}

const _dir = new Vector3();
/**
 * How enclosed the space around p is: 0 in the open (or with no ceiling), up to 1 in a room. Twelve
 * level rays look for walls within 9 m (window glass and breaches count as open) and one ray looks for a
 * ceiling within 7 m.
 */
export function roomClosure(col: CollisionWorld, p: Vector3): number {
  if (!col.raycast(p, _dir.set(0, 1, 0), 7, { opaqueOnly: true })) return 0;
  let hits = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const h = col.raycast(p, _dir.set(Math.cos(a), 0, Math.sin(a)), 9, { opaqueOnly: true });
    if (h && !h.terrain) hits++;
  }
  // a shop with its big front window (or a breach) open is still a room: two thirds walled is closed
  return Math.max(0, Math.min(1, (hits / 12 - 0.25) / 0.42));
}

// ---------------------------------------------------------------------------------------------------
// The cut list drawn by the kit materials
// ---------------------------------------------------------------------------------------------------
const TEX_W = 512;
const HOLE_MAX = 64, GLASS_MAX = 512, PROP_MAX = 128;
/** Holes kept free for tank shells when artillery and bombs breach walls. */
const HOLE_RESERVE = 16;
const cutData = new Float32Array(TEX_W * 6 * 4);
const cutTex = new DataTexture(cutData, TEX_W, 6, RGBAFormat, FloatType);
cutTex.magFilter = NearestFilter;
cutTex.minFilter = NearestFilter;
cutTex.needsUpdate = true;
/** Shared by every kit material: the cut texture and how many holes, broken panes and smashed props it holds. */
export const CUT_UNIFORMS = { cutTex: { value: cutTex }, cutHoles: { value: 0 }, cutGlass: { value: 0 }, cutProps: { value: 0 } };

function writeCut(row: number, i: number, a: number[], b: number[]): void {
  cutData.set(a, (row * TEX_W + i) * 4);
  cutData.set(b, ((row + 1) * TEX_W + i) * 4);
  cutTex.needsUpdate = true;
}

const VERT_HEAD = 'varying vec3 vCutW;\n';
const VERT_BODY = `#include <project_vertex>
{ vec4 cutP = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  cutP = instanceMatrix * cutP;
#endif
  vCutW = (modelMatrix * cutP).xyz; }`;
const FRAG_HEAD = 'varying vec3 vCutW;\nuniform highp sampler2D cutTex;\nuniform int cutHoles;\nuniform int cutGlass;\nuniform int cutProps;\n';
const boxLoop = (row: number, count: string, max: number): string => `
  for (int i = 0; i < ${max}; i++) {
    if (i >= ${count}) break;
    vec4 ca = texelFetch(cutTex, ivec2(i, ${row}), 0);
    vec4 cb = texelFetch(cutTex, ivec2(i, ${row + 1}), 0);
    vec3 cd = vCutW - ca.xyz;
    vec3 cl = vec3(cd.x * ca.w - cd.z * cb.w, cd.y, cd.x * cb.w + cd.z * ca.w);
    if (all(lessThanEqual(abs(cl), cb.xyz))) discard;
  }`;
const HOLE_LOOP = `
  for (int i = 0; i < ${HOLE_MAX}; i++) {
    if (i >= cutHoles) break;
    vec4 ha = texelFetch(cutTex, ivec2(i, 0), 0);
    vec4 hb = texelFetch(cutTex, ivec2(i, 1), 0);
    vec3 hd = vCutW - ha.xyz;
    float dn = hd.x * hb.x + hd.z * hb.y;
    if (abs(dn) > hb.z) continue;
    float hu = hd.z * hb.x - hd.x * hb.y;
    float r2 = hu * hu + hd.y * hd.y;
    if (r2 > ha.w * ha.w * 2.0) continue;
    float th = atan(hd.y, hu);
    float rr = ha.w * (1.0 + 0.22 * sin(3.0 * th + hb.w) + 0.12 * sin(7.0 * th + 2.1 * hb.w) + 0.07 * sin(13.0 * th + 0.7 * hb.w));
    if (r2 < rr * rr) discard;
  }`;

/**
 * Patches a kit material (models.ts calls it once per shared material) so it leaves out what the cut list
 * holds: glass materials leave out broken panes (and breach holes), the others breach holes and smashed
 * furniture.
 */
export function patchKitMaterial(m: MeshStandardMaterial): void {
  if (m.userData.kitCut) return;
  m.userData.kitCut = true;
  const glass = m.name.startsWith('glass');
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, CUT_UNIFORMS);
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <project_vertex>', VERT_BODY);
    const body = glass
      ? `#include <clipping_planes_fragment>\n${boxLoop(2, 'cutGlass', GLASS_MAX)}\n${HOLE_LOOP}`
      : `#include <clipping_planes_fragment>\n${HOLE_LOOP}\n${boxLoop(4, 'cutProps', PROP_MAX)}`;
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader.replace('#include <clipping_planes_fragment>', body);
  };
  m.customProgramCacheKey = (): string => (glass ? 'kitcut-glass' : 'kitcut');
}

// ---------------------------------------------------------------------------------------------------
// The system a battle owns
// ---------------------------------------------------------------------------------------------------
const WALLS = new Set<SurfaceMaterial>(['brick', 'concrete', 'wood']);
const TUBE_COLOR: Partial<Record<SurfaceMaterial, number>> = { brick: 0x7a4634, concrete: 0x86847c, wood: 0x5e4a36 };
const GOODS = [0xa58a5f, 0x8d6b45, 0xc2b08a, 0x6d7a5a, 0x9a4b3a, 0xd8d0b8, 0x4f5d6b];
const _p = new Vector3();
const _q = new Vector3();

export interface BreachStats { windows: number; breaches: number; craters: number; propsWrecked: number; goodsSpilled: number; piersDown: number }

export class BreachSystem {
  readonly stats: BreachStats = { windows: 0, breaches: 0, craters: 0, propsWrecked: 0, goodsSpilled: 0, piersDown: 0 };
  /** Breach holes made (centre, radius, wall normal), for checks. */
  readonly holes: { center: Vector3; radius: number; normal: Vector3; opening: number }[] = [];
  private readonly tubeMats = new Map<SurfaceMaterial, MeshStandardMaterial>();

  constructor(private readonly scene: Scene, private readonly col: CollisionWorld, private readonly rubble: RubbleSystem,
    private readonly effects: Effects) {
    // a new battle: the cut list starts empty (the kit materials are shared between battles)
    CUT_UNIFORMS.cutHoles.value = 0;
    CUT_UNIFORMS.cutGlass.value = 0;
    CUT_UNIFORMS.cutProps.value = 0;
  }

  /** How enclosed the space at p is (0 open .. 1 closed room). */
  closure(p: Vector3): number {
    return roomClosure(this.col, p);
  }

  /** World axes of a box: its thin horizontal axis (the wall normal), its long axis, and their half sizes. */
  private axes(c: Collider): { n: Vector3; u: Vector3; ht: number; hl: number; thinX: boolean } {
    const thinX = c.hx < c.hz;
    const ex = new Vector3(c.cos, 0, -c.sin), ez = new Vector3(c.sin, 0, c.cos);
    return thinX ? { n: ex, u: ez, ht: c.hx, hl: c.hz, thinX } : { n: ez, u: ex, ht: c.hz, hl: c.hx, thinX };
  }

  /**
   * A window pane is hit (by a bullet, a shell or a blast from `from` along dir): it shatters. Returns false
   * if it was already broken or the cut list is full.
   */
  breakWindow(c: Collider, point: Vector3 | null, dir: Vector3 | null): boolean {
    if (c.removed || c.material !== 'glass') return false;
    const i = CUT_UNIFORMS.cutGlass.value;
    if (i >= GLASS_MAX) return false;
    this.col.removeBox(c);
    const ax = this.axes(c);
    // the cut covers the frame's depth and the inner sashes of box windows
    const hx = ax.thinX ? 0.45 : c.hx + 0.03, hz = ax.thinX ? c.hz + 0.03 : 0.45;
    writeCut(2, i, [c.cx, c.cy, c.cz, c.cos], [hx, c.hy + 0.03, hz, c.sin]);
    CUT_UNIFORMS.cutGlass.value = i + 1;
    this.stats.windows++;
    // shards: most fall at the foot of the window, a few are carried on by the round or the blast
    const d = dir ?? ax.n;
    const n = Math.max(4, Math.min(12, Math.round(ax.hl * c.hy * 4 * 6)));
    for (let k = 0; k < n; k++) {
      const s = (Math.random() * 2 - 1) * ax.hl, h = (Math.random() * 2 - 1) * c.hy;
      const push = (dir ? 1.5 : 0.5) + Math.random() * 2.5;
      this.rubble.spawn('glass', c.cx + ax.u.x * s, c.cy + h, c.cz + ax.u.z * s,
        d.x * push + (Math.random() - 0.5), d.y * push + Math.random() * 0.6, d.z * push + (Math.random() - 0.5), 0.6 + Math.random() * 0.8, 0xc9dade);
    }
    audio.impactOn(point ?? _p.set(c.cx, c.cy, c.cz), 'glass');
    return true;
  }

  /** Windows within reach of a blast at p, seen from it, shatter. Returns how many broke. */
  blastWindows(p: Vector3, explosiveKg: number): number {
    const r = Math.min(40, 12 * Math.cbrt(Math.max(explosiveKg, 0)) + 2);
    const near: Collider[] = [];
    this.col.forEachNear(p.x - r, p.x + r, p.z - r, p.z + r, (c) => {
      if (c.material === 'glass' && !c.removed && _q.set(c.cx, c.cy, c.cz).distanceTo(p) < r) near.push(c);
    });
    let n = 0;
    for (const c of near) {
      if (n >= 40) break;
      _q.set(c.cx, c.cy, c.cz);
      const d = _q.distanceTo(p);
      const dir = _q.clone().sub(p).normalize();
      if (d > 0.3 && this.col.raycast(p, dir, d - 0.25, { opaqueOnly: true })) continue;
      if (this.breakWindow(c, null, dir)) n++;
    }
    return n;
  }

  /**
   * A shell struck a wall (hit). An HE shell blows a hole sized by its charge: through the wall, the wall's
   * colliders get the opening and the shell bursts just inside (the point is returned); otherwise it spalls
   * a crater and bursts on the face (null). An AP shot that penetrated leaves a small clean hole (null).
   */
  shellOnWall(hit: RayHit, m: Munition, dir: Vector3, penetrated: boolean): Vector3 | null {
    const c = hit.collider;
    if (!c || c.removed || hit.terrain || !WALLS.has(c.material) || Math.abs(hit.normal.y) > 0.5) return null;
    const ax = this.axes(c);
    if (ax.ht > 0.75 || ax.hl < 0.3 || c.hy < 0.5) return null; // not a wall: a block, a slab, a post
    const thick = ax.ht * 2;
    const size = breachSize(m.explosiveKg, m.diameterMm, c.material, thick);
    const into = ax.n.clone().multiplyScalar(Math.sign(ax.n.dot(dir)) || 1);
    if (m.explosiveKg <= 0) {
      if (penetrated) this.addHole(c, hit.point, size.diameter / 2, false);
      return null;
    }
    if (!size.through) {
      this.stats.craters++;
      this.spall(hit.point, into.clone().negate(), c.material, size.diameter / 2, 0.4);
      return null;
    }
    const r = size.diameter / 2;
    const center = this.addHole(c, hit.point, r, true);
    if (!center) return null;
    this.stats.breaches++;
    // brick and plaster: most of it blown into the room, some thrown back out
    this.spall(center.clone().addScaledVector(into, ax.ht), into, c.material, r, 1);
    this.spall(center.clone().addScaledVector(into, -ax.ht), into.clone().negate(), c.material, r, 0.35);
    // bursts just inside, along the shell's path (sooner if a counter or a cross wall stands right behind
    // the hole); where nothing is free behind the wall it bursts in the masonry (on the face, as with no breach)
    const back = Math.min(hit.thickness, thick * 2);
    for (const extra of [0.4, 0.2, 0.06]) {
      const burst = hit.point.clone().addScaledVector(dir, back + extra);
      if (!this.inSolid(burst)) return burst;
    }
    return null;
  }

  /** True if p lies inside a solid opaque box (a wall, a pier). */
  private inSolid(p: Vector3): boolean {
    let inside = false;
    this.col.forEachNear(p.x - 1, p.x + 1, p.z - 1, p.z + 1, (k) => {
      if (inside || !k.solid || !k.opaque || Math.abs(p.y - k.cy) > k.hy) return;
      if (this.col.pointInBoxXZ(k, p.x, p.z, 0.05)) inside = true;
    });
    return inside;
  }

  /** Draws a ragged hole through wall c at p (radius r) and, if open is set, cuts the opening into the colliders. */
  private addHole(c: Collider, p: Vector3, r: number, open: boolean): Vector3 | null {
    const i = CUT_UNIFORMS.cutHoles.value;
    if (i >= HOLE_MAX) return null;
    const ax = this.axes(c);
    // the hole's centre on the wall's mid-plane, kept within the wall's height (not through the floor slabs)
    const dx = p.x - c.cx, dz = p.z - c.cz;
    const lu = dx * ax.u.x + dz * ax.u.z;
    const ly = c.hy > r * 0.7 ? Math.max(-c.hy + r * 0.6, Math.min(c.hy - r * 0.6, p.y - c.cy)) : p.y - c.cy;
    const center = new Vector3(c.cx + ax.u.x * lu, c.cy + ly, c.cz + ax.u.z * lu);
    const seed = Math.random() * 6.283;
    const depth = ax.ht + 0.07;
    writeCut(0, i, [center.x, center.y, center.z, r], [ax.n.x, ax.n.z, depth, seed]);
    CUT_UNIFORMS.cutHoles.value = i + 1;
    // the outline's tangent is the one the shader uses (n turned +90 degrees about y)
    this.scene.add(this.tube(center, ax.n, new Vector3(-ax.n.z, 0, ax.n.x), r, ax.ht, seed, c.material));
    let opening = 0;
    if (open && r * RAGGED_MIN >= 0.15) {
      // every wall box in this plane that the opening reaches is cut (a hole may span a pier and the next
      // wall piece); window panes in its way shatter
      const a = r * 0.68;
      opening = a * 2;
      const hit: Collider[] = [];
      this.col.forEachNear(center.x - r - 1, center.x + r + 1, center.z - r - 1, center.z + r + 1, (k) => {
        if (k.removed || !k.solid) return;
        const kdx = center.x - k.cx, kdz = center.z - k.cz;
        const lx = kdx * k.cos - kdz * k.sin, lz = kdx * k.sin + kdz * k.cos;
        if (Math.abs(lx) > k.hx + a || Math.abs(lz) > k.hz + a || Math.abs(center.y - k.cy) > k.hy + a) return;
        if (k.material === 'glass') {
          hit.push(k);
          return;
        }
        // the same wall: parallel and in the plane of the hole
        const kx = this.axes(k);
        if (kx.ht > 0.75 || Math.abs(kx.n.dot(ax.n)) < 0.97) return;
        if (Math.abs((center.x - k.cx) * kx.n.x + (center.z - k.cz) * kx.n.z) > kx.ht + 0.05) return;
        hit.push(k);
      });
      for (const k of hit) {
        if (k.material === 'glass') {
          this.breakWindow(k, center, ax.n);
          continue;
        }
        const kx = this.axes(k);
        const ku = (center.x - k.cx) * kx.u.x + (center.z - k.cz) * kx.u.z;
        const minU = pierCollapse(r);
        const fallen: WallPiece[] = [];
        const pieces = wallPieces(kx.hl, k.hy, ku, center.y - k.cy, a, minU, minU * 0.6, fallen);
        this.col.removeBox(k);
        for (const q of fallen) this.collapsePiece(k, kx, q);
        for (const q of pieces) {
          const wx = k.cx + kx.u.x * q.u, wz = k.cz + kx.u.z * q.u;
          this.col.addBox(wx, k.cy + q.y, wz, kx.thinX ? k.hx : q.hu, q.hy, kx.thinX ? q.hu : k.hz, k.yaw, k.material, true, true);
        }
      }
    }
    this.holes.push({ center, radius: r, normal: ax.n.clone(), opening });
    return center;
  }

  /**
   * A pier or lintel left too thin beside a breach comes down: it is no longer drawn (a box in the cut list)
   * and falls as bricks and plaster on both sides of the wall.
   */
  private collapsePiece(k: Collider, kx: { n: Vector3; u: Vector3; ht: number; thinX: boolean }, q: WallPiece): void {
    const wx = k.cx + kx.u.x * q.u, wz = k.cz + kx.u.z * q.u, wy = k.cy + q.y;
    const i = CUT_UNIFORMS.cutProps.value;
    if (i < PROP_MAX) {
      const t = kx.ht + 0.08; // the plaster faces stand a little proud of the collider
      writeCut(4, i, [wx, wy, wz, k.cos], kx.thinX ? [t, q.hy + 0.01, q.hu + 0.01, k.sin] : [q.hu + 0.01, q.hy + 0.01, t, k.sin]);
      CUT_UNIFORMS.cutProps.value = i + 1;
    }
    this.stats.piersDown++;
    const n = Math.min(30, Math.round(8 + 6 * q.hu * q.hy * 4));
    const wood = k.material === 'wood';
    for (let j = 0; j < n; j++) {
      const s = (Math.random() * 2 - 1) * q.hu, h = (Math.random() * 2 - 1) * q.hy, side = Math.random() < 0.5 ? 1 : -1;
      const sp = 0.5 + Math.random() * 2.5;
      const kind = wood ? 'wood' : Math.random() < 0.6 ? 'brick' : 'plaster';
      this.rubble.spawn(kind, wx + kx.u.x * s, wy + h, wz + kx.u.z * s,
        kx.n.x * side * sp + (Math.random() - 0.5), Math.random() * 1.5, kx.n.z * side * sp + (Math.random() - 0.5),
        0.6 + Math.random() * 0.7, kind === 'brick' ? (k.material === 'concrete' ? 0x8f8d86 : 0x8e5442) : kind === 'plaster' ? 0xc8bca4 : 0x6e5a42);
    }
  }

  /**
   * A heavy burst (an artillery shell or a bomb) near buildings: every wall in reach that it can see takes a
   * hole sized by the charge and the standoff (standoffBreach), cut through the colliders as a shell breach
   * is. At most maxWalls walls per burst, and a reserve of holes is kept for tank shells (performance cap).
   * Returns the number of walls breached.
   */
  blastWalls(p: Vector3, explosiveKg: number, maxWalls = 3): number {
    if (explosiveKg < 0.3) return 0;
    const d0 = Math.min(CRATER_MAX, 3.0 * Math.cbrt(explosiveKg));
    const reach = 0.45 * d0 + 0.3 + 0.75;
    const cand: [Collider, number, Vector3][] = [];
    this.col.forEachNear(p.x - reach, p.x + reach, p.z - reach, p.z + reach, (c) => {
      if (c.removed || !c.solid || !c.opaque || !WALLS.has(c.material)) return;
      const ax = this.axes(c);
      if (ax.ht > 0.75 || ax.hl < 0.3 || c.hy < 0.5) return;
      // the nearest point of the box
      const dx = p.x - c.cx, dz = p.z - c.cz;
      const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos;
      const fx = Math.max(-c.hx, Math.min(c.hx, lx)), fz = Math.max(-c.hz, Math.min(c.hz, lz));
      const q = new Vector3(c.cx + fx * c.cos + fz * c.sin, Math.max(c.cy - c.hy, Math.min(c.cy + c.hy, p.y)), c.cz - fx * c.sin + fz * c.cos);
      const d = q.distanceTo(p);
      if (d < reach) cand.push([c, d, q]);
    });
    cand.sort((a, b) => a[1] - b[1]);
    let n = 0;
    for (const [c, d, q] of cand) {
      if (n >= maxWalls || CUT_UNIFORMS.cutHoles.value >= HOLE_MAX - HOLE_RESERVE) break;
      if (c.removed) continue; // already cut by a hole through the same wall
      const ax = this.axes(c);
      const size = standoffBreach(explosiveKg, c.material, ax.ht * 2, d);
      if (size.diameter < 0.3) continue;
      // only a wall the burst sees (not the back wall of the house behind the front one)
      if (d > 0.3) {
        const dir = q.clone().sub(p).normalize();
        const h = this.col.raycast(p, dir, d + 0.05, { opaqueOnly: true });
        if (h && h.collider !== c && h.distance < d - 0.3) continue;
      }
      const out = ax.n.clone().multiplyScalar(Math.sign(ax.n.x * (p.x - c.cx) + ax.n.z * (p.z - c.cz)) || 1);
      const r = size.diameter / 2;
      if (!size.through) {
        this.stats.craters++;
        this.spall(q, out, c.material, r, 0.5);
        continue;
      }
      const center = this.addHole(c, q, r, true);
      if (!center) break;
      this.stats.breaches++;
      n++;
      const into = out.clone().negate();
      this.spall(center.clone().addScaledVector(into, ax.ht), into, c.material, r, 1);
      this.spall(center.clone().addScaledVector(out, ax.ht), out, c.material, r, 0.4);
    }
    return n;
  }

  /** The hole's ragged reveal: the inside of the wall (brick, concrete or split boards) around the opening. */
  private tube(center: Vector3, n: Vector3, u: Vector3, r: number, ht: number, seed: number, mat: SurfaceMaterial): Mesh {
    const N = 40;
    const pos: number[] = [], nor: number[] = [];
    const ring: [number, number, number, number][] = [];
    for (let k = 0; k <= N; k++) {
      const th = (k / N) * Math.PI * 2;
      const rr = raggedRadius(r, th, seed) * 0.995;
      ring.push([Math.cos(th) * rr, Math.sin(th) * rr, -Math.cos(th), -Math.sin(th)]);
    }
    const at = (cu: number, cv: number, dn: number): number[] => [
      center.x + u.x * cu + n.x * dn, center.y + cv, center.z + u.z * cu + n.z * dn,
    ];
    for (let k = 0; k < N; k++) {
      const [u0, v0, nu0, nv0] = ring[k], [u1, v1, nu1, nv1] = ring[k + 1];
      // jagged depth: bricks broken back unevenly
      const e0 = ht * (0.92 + 0.08 * Math.sin(k * 2.3 + seed)), e1 = ht * (0.92 + 0.08 * Math.sin((k + 1) * 2.3 + seed));
      const a = at(u0, v0, -e0), b = at(u1, v1, -e1), c = at(u1, v1, e1), d = at(u0, v0, e0);
      const na = [u.x * nu0, nv0, u.z * nu0], nb = [u.x * nu1, nv1, u.z * nu1];
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      nor.push(...na, ...nb, ...nb, ...na, ...nb, ...na);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
    g.computeBoundingSphere();
    let m = this.tubeMats.get(mat);
    if (!m) {
      m = new MeshStandardMaterial({ color: TUBE_COLOR[mat] ?? 0x7a4634, roughness: 0.97, side: DoubleSide });
      this.tubeMats.set(mat, m);
    }
    const mesh = new Mesh(g, m);
    mesh.name = 'breach';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  /** Brick, plaster or splinters thrown from a wall face at p along out; scale 1 for a breach. */
  private spall(p: Vector3, out: Vector3, mat: SurfaceMaterial, r: number, scale: number): void {
    const n = Math.round((6 + 40 * r) * scale);
    const wood = mat === 'wood';
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, rr = Math.random() * r;
      const sp = (wood ? 4 : 5) + Math.random() * 9 * scale;
      const kind = wood ? 'wood' : Math.random() < 0.55 ? 'brick' : 'plaster';
      this.rubble.spawn(kind, p.x + Math.cos(a) * rr * Math.abs(out.z), p.y + Math.sin(a) * rr, p.z + Math.cos(a) * rr * Math.abs(out.x),
        out.x * sp + (Math.random() - 0.5) * 3, out.y * sp + Math.random() * 3, out.z * sp + (Math.random() - 0.5) * 3,
        0.6 + Math.random() * 0.6, kind === 'brick' ? (mat === 'concrete' ? 0x8f8d86 : 0x8e5442) : kind === 'plaster' ? 0xc8bca4 : 0x6e5a42);
    }
    this.effects.buildingDust(p, out.x, out.z, wood ? 0x7a6a55 : 0xb0a28a, 0.6 + r);
  }

  /**
   * A burst inside a room (closure > 0.3): the furniture near it is smashed or has its goods blown off,
   * dust and smoke fill the room, sometimes a fire starts. Returns the number of pieces of furniture hit.
   */
  wreckInterior(p: Vector3, explosiveKg: number, closure: number): number {
    if (closure < 0.3 || explosiveKg <= 0) return 0;
    const reach = 2.6 * blastRadius(explosiveKg);
    const props: [Collider, number][] = [];
    this.col.forEachNear(p.x - reach, p.x + reach, p.z - reach, p.z + reach, (c) => {
      if (c.removed || !c.solid || c.material !== 'wood') return;
      // furniture is a free-standing block: not a floor, a stair flight (thin step columns), a rail, a door
      // leaf or a platform
      if (c.hy < 0.3 || c.hy > 1.25 || Math.min(c.hx, c.hz) < 0.15 || Math.max(c.hx, c.hz) > 1.55) return;
      const bottom = c.cy - c.hy;
      if (bottom < p.y - 2.6 || bottom > p.y + 0.6) return; // another storey
      const d = Math.max(0, Math.hypot(c.cx - p.x, c.cz - p.z) - Math.min(c.hx, c.hz));
      if (d < reach) props.push([c, d]);
    });
    let n = 0;
    for (const [c, d] of props) {
      _q.set(c.cx, c.cy, c.cz);
      const dist = _q.distanceTo(p);
      const dir = _q.clone().sub(p).normalize();
      const blocker = dist > 0.3 ? this.col.raycast(p, dir, dist, { opaqueOnly: true }) : null;
      if (blocker && blocker.collider !== c) continue; // behind a wall
      const s = 1 - d / reach;
      const tall = c.hy > 0.7;
      const pushX = dir.x, pushZ = dir.z;
      let smashed = false;
      if (s > 0.32 && CUT_UNIFORMS.cutProps.value < PROP_MAX) {
        smashed = true;
        // smashed: taken out, its boards and what stood on it thrown across the room
        this.col.removeBox(c);
        const i = CUT_UNIFORMS.cutProps.value;
        writeCut(4, i, [c.cx, c.cy + 0.012, c.cz, c.cos], [c.hx - 0.012, c.hy - 0.006, c.hz - 0.012, c.sin]);
        CUT_UNIFORMS.cutProps.value = i + 1;
        this.stats.propsWrecked++;
        const boards = Math.round(4 + 8 * s);
        for (let k = 0; k < boards; k++) {
          const sp = 3 + Math.random() * 10 * s;
          this.rubble.spawn('wood', c.cx + (Math.random() - 0.5) * c.hx, c.cy + (Math.random() - 0.5) * c.hy, c.cz + (Math.random() - 0.5) * c.hz,
            pushX * sp + (Math.random() - 0.5) * 3, 1 + Math.random() * 4 * s, pushZ * sp + (Math.random() - 0.5) * 3, 0.7 + Math.random() * 0.8, 0x6b4e33, true);
        }
      }
      // goods: boxes, tins and parcels off the shelves. From a smashed piece they fly with the blast (the slow
      // ones drop by it); from one still standing they tumble off its face toward the burst onto the floor.
      const goods = tall ? Math.round(3 + 6 * s) : Math.round(1 + 2 * s);
      // the point of the box nearest the burst, just outside its face
      const lx = (p.x - c.cx) * c.cos - (p.z - c.cz) * c.sin, lz = (p.x - c.cx) * c.sin + (p.z - c.cz) * c.cos;
      const fx = Math.max(-c.hx, Math.min(c.hx, lx)), fz = Math.max(-c.hz, Math.min(c.hz, lz));
      const face = new Vector3(c.cx + fx * c.cos + fz * c.sin, c.cy, c.cz - fx * c.sin + fz * c.cos);
      face.addScaledVector(dir, -0.22);
      for (let k = 0; k < goods; k++) {
        const h = (Math.random() * 1.6 - 0.6) * c.hy;
        if (smashed) {
          const slow = Math.random() < 0.45;
          const sp = slow ? 0.4 + Math.random() * 1.6 : 2 + Math.random() * 8 * s;
          this.rubble.spawn('box', c.cx + (Math.random() - 0.5) * c.hx * 1.6, c.cy + h, c.cz + (Math.random() - 0.5) * c.hz * 1.6,
            pushX * sp + (Math.random() - 0.5) * 1.5, Math.random() * (slow ? 1 : 3), pushZ * sp + (Math.random() - 0.5) * 1.5,
            0.6 + Math.random() * 0.7, GOODS[Math.floor(Math.random() * GOODS.length)], true);
        } else {
          const sp = 0.5 + Math.random() * 2 * s;
          this.rubble.spawn('box', face.x + (Math.random() - 0.5) * 0.6, c.cy + h, face.z + (Math.random() - 0.5) * 0.6,
            -pushX * sp + (Math.random() - 0.5), Math.random() * 0.8, -pushZ * sp + (Math.random() - 0.5),
            0.6 + Math.random() * 0.7, GOODS[Math.floor(Math.random() * GOODS.length)], true);
        }
        this.stats.goodsSpilled++;
      }
      n++;
    }
    // plaster dust and smoke hang in the room; a small chance of fire
    const room = p.clone();
    this.effects.buildingDust(room, 0, 0, 0xa89c86, 1.2);
    this.effects.burn(() => room, 5 + 4 * closure, 'smoke', 0.7);
    if (Math.random() < 0.05) this.effects.burn(() => room, 45, 'fire', 0.5);
    return n;
  }
}
