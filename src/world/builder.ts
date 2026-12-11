// Builds static map content: every visual box can also register a collider, and static geometry is
// merged per material so a whole map renders in a few dozen draw calls.
import {
  Box3, BoxGeometry, BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, Scene, Sphere, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../core/math';
import type { SurfaceMaterial } from '../sim/ballistics';
import { mat, PALETTE } from './assets';
import { buildingAsset, kitMaterial } from './models';
import { CollisionWorld } from './collision';
import { InstancedBuildings, lodMaterial, SHADOW_LAYER } from './lod';
import type { TreeData, TreeKind } from './vegetation';
import { SurfaceIndex, surfaceOf } from './surfaceIndex';
import type { ImpactMaterial } from './decals';

export interface CoverPoint {
  x: number;
  y: number;
  z: number;
  /** Direction the cover protects against (unit XZ vector pointing toward the threat side). */
  nx: number;
  nz: number;
  claimedBy: number;
  /** A hardened firing position (a bunker embrasure): defenders take it before trenches and walls. */
  strong?: boolean;
}

const _m = new Matrix4();

/** How a kit building is varied where it is placed: mirrored, and/or its facade plaster swapped. */
export interface BuildingVariant {
  mirror?: boolean;
  /** Name of a kit plaster material (bld_plaster_ochre / cream / grey) for the facade. */
  plaster?: string;
  /** Further kit materials swapped by name (e.g. red roof tiles for grey sheet, for a region's slate roofs). */
  swap?: Record<string, string>;
}

/** Reverses the triangle order of a non-indexed geometry (after a mirroring transform). */
function flipWinding(g: BufferGeometry): void {
  for (const name of Object.keys(g.attributes)) {
    const at = g.getAttribute(name);
    const n = at.itemSize, arr = at.array as Float32Array;
    for (let t = 0; t + 2 < at.count; t += 3) {
      for (let k = 0; k < n; k++) {
        const i1 = (t + 1) * n + k, i2 = (t + 2) * n + k;
        const v = arr[i1];
        arr[i1] = arr[i2];
        arr[i2] = v;
      }
    }
    at.needsUpdate = true;
  }
}
const _q = new Quaternion();
const _s = new Vector3();
const _p = new Vector3();
const _e = new Euler();
/** Side of the square tiles (m) the merged map geometry's shadow casters are split into (see Builder.merge). */
const SHADOW_TILE = 128;


export class Builder {
  readonly scene: Scene;
  col: CollisionWorld;
  readonly rng: Rng;
  readonly cover: CoverPoint[] = [];
  /** Doorways (centre and outward normal) the navigation grid must keep open. */
  readonly doorways: { x: number; z: number; nx: number; nz: number }[] = [];
  private buckets = new Map<MeshStandardMaterial, BufferGeometry[]>();
  /** Kit buildings with a light stand-in for distance (see lod.ts): placements per type, far geometry. */
  private readonly lodNear = new Map<string, { x: number; z: number; world: Matrix4 }[]>();
  private readonly lodFar = new Map<MeshStandardMaterial, BufferGeometry[]>();
  /** Vertex-colour batch materials, shared by all merges of this builder. */
  private readonly batchMats = new Map<string, MeshStandardMaterial>();
  readonly trees: TreeData[] = [];
  /** Building footprints for the tactical map: [x, z, w, d, yaw]. */
  readonly footprints: [number, number, number, number, number][] = [];

  constructor(scene: Scene, col: CollisionWorld, seed: number) {
    this.scene = scene;
    this.col = col;
    this.rng = new Rng(seed);
  }

  ground(x: number, z: number): number {
    return this.col.heightAt(x, z);
  }

  /** Adds a transformed copy of a geometry to the merge bucket of a material. */
  add(geom: BufferGeometry, material: MeshStandardMaterial, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0): void {
    const g = geom.index ? geom.toNonIndexed() : geom;
    _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ'));
    _m.compose(_p.set(x, y, z), _q, _s.set(1, 1, 1));
    g.applyMatrix4(_m);
    let list = this.buckets.get(material);
    if (!list) this.buckets.set(material, (list = []));
    list.push(g);
  }

  /**
   * Box with its BOTTOM at y. Registers a collider unless material is null.
   * Returns nothing; colliders are queried through the collision world.
   */
  box(x: number, y: number, z: number, w: number, h: number, d: number, yaw: number, color: number,
    material: SurfaceMaterial | null = 'wood', opts: { solid?: boolean; opaque?: boolean; pitch?: number; roll?: number; params?: object } = {}): void {
    this.add(new BoxGeometry(w, h, d), mat(color, opts.params), x, y + h / 2, z, yaw, opts.pitch ?? 0, opts.roll ?? 0);
    if (material) this.col.addBox(x, y + h / 2, z, w / 2, h / 2, d / 2, yaw, material, opts.solid ?? true, opts.opaque ?? true);
  }

  cylinder(x: number, y: number, z: number, rTop: number, rBottom: number, h: number, color: number, material: SurfaceMaterial | null,
    segments = 10, opts: { pitch?: number; yaw?: number; roll?: number } = {}): void {
    this.add(new CylinderGeometry(rTop, rBottom, h, segments), mat(color), x, y + h / 2, z, opts.yaw ?? 0, opts.pitch ?? 0, opts.roll ?? 0);
    if (material) {
      const r = Math.max(rTop, rBottom) * 0.8;
      this.col.addBox(x, y + h / 2, z, r, h / 2, r, 0, material);
    }
  }

  /** A wall from a to b (XZ) standing on the terrain, split into segments that follow the ground. */
  wall(ax: number, az: number, bx: number, bz: number, height: number, thickness: number, color: number, material: SurfaceMaterial,
    gaps: [number, number][] = [], segment = 6): void {
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    const n = Math.max(1, Math.ceil(len / segment));
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * len, t1 = ((i + 1) / n) * len;
      if (gaps.some(([g0, g1]) => t1 > g0 && t0 < g1)) continue;
      const tm = (t0 + t1) / 2;
      const x = ax + ((bx - ax) * tm) / len, z = az + ((bz - az) * tm) / len;
      const g = Math.min(this.ground(x - 1, z), this.ground(x + 1, z), this.ground(x, z)) - 0.3;
      this.box(x, g, z, t1 - t0 + 0.02, height + 0.3, thickness, yaw, color, material);
    }
  }

  /** Sandbag parapet with cover points on the side facing away from `threat`. */
  sandbags(ax: number, az: number, bx: number, bz: number, threat: { x: number; z: number } | null, height = 1.05): void {
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    const n = Math.max(1, Math.ceil(len / 1.2));
    const ux = (bx - ax) / len, uz = (bz - az) / len;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const g = this.ground(x, z) - 0.1;
      const tint = this.rng.range(0.9, 1.08);
      const c = new Color(PALETTE.sandbag).multiplyScalar(tint).getHex();
      this.box(x, g, z, len / n + 0.05, height, 0.7, yaw + this.rng.range(-0.03, 0.03), c, 'sandbag');
    }
    if (threat) {
      // normal of the wall, pointing toward the threat
      let nx = -uz, nz = ux;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if ((threat.x - mx) * nx + (threat.z - mz) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      for (let d = 0.8; d < len; d += 2.2) {
        const x = ax + ux * d - nx * 0.75, z = az + uz * d - nz * 0.75;
        this.cover.push({ x, y: this.ground(x, z), z, nx, nz, claimedBy: -1 });
      }
    }
  }

  /** Earth berm (trench parapet), low and wide. */
  berm(ax: number, az: number, bx: number, bz: number, threat: { x: number; z: number } | null): void {
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    const n = Math.max(1, Math.ceil(len / 4));
    const ux = (bx - ax) / len, uz = (bz - az) / len;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const g = this.ground(x, z) - 0.4;
      this.box(x, g, z, len / n + 0.4, 1.35, 1.6, yaw, PALETTE.earth, 'earth', { params: { roughness: 1 } });
    }
    if (threat) {
      let nx = -uz, nz = ux;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if ((threat.x - mx) * nx + (threat.z - mz) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      for (let d = 1; d < len; d += 2.5) {
        const x = ax + ux * d - nx * 1.3, z = az + uz * d - nz * 1.3;
        this.cover.push({ x, y: this.ground(x, z), z, nx, nz, claimedBy: -1 });
      }
    }
  }

  /**
   * Field trench line along a zig-zag: earth parapet toward the enemy, a lower parados behind,
   * duckboards between, and cover points along the fire step. Built up rather than dug, because
   * the terrain grid is coarser than a trench.
   */
  trench(points: { x: number; z: number }[], threat: { x: number; z: number }): void {
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i], c = points[i + 1];
      const len = Math.hypot(c.x - a.x, c.z - a.z);
      const ux = (c.x - a.x) / len, uz = (c.z - a.z) / len;
      let nx = -uz, nz = ux;
      const mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2;
      if ((threat.x - mx) * nx + (threat.z - mz) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      this.berm(a.x + nx * 1.2, a.z + nz * 1.2, c.x + nx * 1.2, c.z + nz * 1.2, threat);
      // Parados (rear wall) and duckboards
      const yaw = Math.atan2(-(c.z - a.z), c.x - a.x);
      const n = Math.max(1, Math.ceil(len / 4));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const x = a.x + (c.x - a.x) * t - nx * 1.3, z = a.z + (c.z - a.z) * t - nz * 1.3;
        this.box(x, this.ground(x, z) - 0.3, z, len / n + 0.3, 0.85, 1.0, yaw, PALETTE.earth, 'earth', { params: { roughness: 1 } });
        const bx = a.x + (c.x - a.x) * t, bz = a.z + (c.z - a.z) * t;
        this.add(new BoxGeometry(len / n, 0.05, 0.6), mat(PALETTE.woodDark), bx, this.ground(bx, bz) + 0.03, bz, yaw);
      }
    }
  }

  /** Barbed-wire entanglement: low posts and wire, blocks walking, does not stop bullets. */
  barbedWire(ax: number, az: number, bx: number, bz: number): void {
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    const n = Math.max(1, Math.ceil(len / 3));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const g = this.ground(x, z);
      this.add(new BoxGeometry(0.08, 1.2, 0.08), mat(PALETTE.woodDark), x, g + 0.6, z, 0, this.rng.range(-0.2, 0.2), 0);
      if (i < n) {
        const mx = ax + (bx - ax) * (t + 0.5 / n), mz = az + (bz - az) * (t + 0.5 / n);
        const mg = this.ground(mx, mz);
        for (const hgt of [0.35, 0.7, 1.05]) this.add(new BoxGeometry(len / n, 0.02, 0.02), mat(0x3a3a38, { metalness: 0.6 }), mx, mg + hgt, mz, yaw, 0, this.rng.range(-0.1, 0.1));
        this.add(new BoxGeometry(len / n, 0.02, 0.02), mat(0x3a3a38), mx, mg + 0.6, mz, yaw, 0, 0.6);
        this.add(new BoxGeometry(len / n, 0.02, 0.02), mat(0x3a3a38), mx, mg + 0.6, mz, yaw, 0, -0.6);
        this.col.addBox(mx, mg + 0.6, mz, len / n / 2, 0.6, 0.5, yaw, 'foliage', true, false);
      }
    }
  }

  /** Gabled-roof house (solid). */
  house(x: number, z: number, yaw: number, w: number, d: number, h: number, wallColor: number, roofColor: number,
    wallMat: SurfaceMaterial = 'brick'): void {
    this.footprint(x, z, w, d, yaw);
    const g = this.ground(x, z) - 0.3;
    this.box(x, g, z, w, h + 0.3, d, yaw, wallColor, wallMat);
    // windows and door (dark insets on the facades)
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const place = (lx: number, ly: number, lz: number, ww: number, hh: number, dd: number, color: number): void =>
      this.add(new BoxGeometry(ww, hh, dd), mat(color), x + lx * c + lz * s, g + 0.3 + ly, z - lx * s + lz * c, yaw);
    for (let i = -1; i <= 1; i += 2) {
      place(i * w * 0.25, h * 0.55, d / 2 + 0.01, 0.8, 0.9, 0.05, PALETTE.glass);
      place(i * w * 0.25, h * 0.55, -d / 2 - 0.01, 0.8, 0.9, 0.05, PALETTE.glass);
    }
    place(0, 1.0, d / 2 + 0.01, 1.0, 2.0, 0.06, PALETTE.woodDark);
    // roof: two slabs
    const pitch = 0.62;
    const half = d / 2 + 0.35;
    const slab = half / Math.cos(pitch);
    const rh = Math.tan(pitch) * half;
    for (const side of [-1, 1]) {
      const lz = (side * half) / 2;
      this.add(new BoxGeometry(w + 0.5, 0.15, slab), mat(roofColor), x + lz * s, g + 0.3 + h + rh / 2, z + lz * c, yaw, side * pitch, 0);
    }
    // gable ends
    this.add(new BoxGeometry(w - 0.02, rh * 0.95, d * 0.5), mat(wallColor), x, g + 0.3 + h + rh * 0.45, z, yaw);
    this.col.addBox(x, g + 0.3 + h + rh / 2, z, w / 2, rh / 2, d / 4, yaw, 'wood');
  }

  /**
   * City tenement (kamienica): a multi-storey block with a window grid on both long facades,
   * shop windows and a gateway on the ground floor, a cornice and a low roof. Windows are single
   * quads so a whole district stays light on triangles.
   */
  tenement(x: number, z: number, yaw: number, w: number, d: number, floors: number, wallColor: number, roofColor: number): void {
    this.footprint(x, z, w, d, yaw);
    const g = this.ground(x, z) - 0.3;
    const fh = 3.3;
    const h = floors * fh + 0.9;
    this.box(x, g, z, w, h, d, yaw, wallColor, 'brick');
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const glass = mat(PALETTE.glass, { roughness: 0.25, metalness: 0.2 });
    const lit = mat(0x6b5a3a, { roughness: 0.6 });
    const shop = mat(0x2f2b26);
    const cols = Math.max(2, Math.floor(w / 3.1));
    for (const side of [1, -1]) {
      const lz = side * (d / 2 + 0.02);
      for (let f = 0; f < floors; f++) {
        for (let i = 0; i < cols; i++) {
          const lx = -w / 2 + (i + 0.5) * (w / cols);
          const ground = f === 0;
          const ww = ground ? (i === Math.floor(cols / 2) ? 2.4 : 1.7) : 1.0;
          const hh = ground ? 2.3 : 1.6;
          const ly = 0.3 + f * fh + (ground ? 1.35 : 1.75);
          const m = ground ? shop : this.rng.next() < 0.06 ? lit : glass;
          this.add(new PlaneGeometry(ww, hh), m, x + lx * c + lz * s, g + ly, z - lx * s + lz * c, yaw + (side < 0 ? Math.PI : 0));
        }
      }
      // Floor band above the ground floor
      this.add(new PlaneGeometry(w, 0.25), mat(0x8a7d68), x + lz * 1.001 * s, g + 0.3 + fh, z + lz * 1.001 * c, yaw + (side < 0 ? Math.PI : 0));
    }
    // Cornice and a low hipped roof
    const dark = new Color(wallColor).multiplyScalar(0.75).getHex();
    this.add(new BoxGeometry(w + 0.5, 0.4, d + 0.5), mat(dark), x, g + h, z, yaw);
    const pitch = 0.38, half = d / 2 + 0.2;
    const slab = half / Math.cos(pitch), rh = Math.tan(pitch) * half;
    for (const side of [-1, 1]) {
      const lz = (side * half) / 2;
      this.add(new BoxGeometry(w + 0.2, 0.15, slab), mat(roofColor), x + lz * s, g + h + 0.2 + rh / 2, z + lz * c, yaw, side * pitch, 0);
    }
    this.add(new BoxGeometry(w - 0.1, rh * 0.95, d * 0.5), mat(dark), x, g + h + 0.2 + rh * 0.45, z, yaw);
    // Chimneys
    for (let i = 0; i < 2; i++) {
      const lx = (i ? 1 : -1) * w * 0.3;
      this.add(new BoxGeometry(0.7, 1.4, 0.7), mat(0x7a4a3a), x + lx * c, g + h + rh + 0.6, z - lx * s, yaw);
    }
  }

  /**
   * Hollow concrete blockhouse with embrasures: low wall, firing slit band, upper wall and roof slab.
   * Soldiers can stand inside and shoot out through the slits.
   */
  blockhouse(x: number, z: number, yaw: number, w: number, d: number, doorSide: 'n' | 's' | 'e' | 'w', color = PALETTE.concrete): void {
    this.footprint(x, z, w, d, yaw);
    const g = Math.max(this.ground(x - w / 2, z - d / 2), this.ground(x + w / 2, z + d / 2), this.ground(x, z)) - 0.05;
    const t = 0.6; // wall thickness
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const wx = (lx: number, lz: number): number => x + lx * c + lz * s;
    const wz = (lx: number, lz: number): number => z - lx * s + lz * c;
    const slitBottom = 1.25, slitTop = 1.6, roof = 2.6;
    // floor slab
    this.box(x, g - 0.2, z, w, 0.25, d, yaw, PALETTE.concreteDark, 'concrete');
    const sides: { name: 'n' | 's' | 'e' | 'w'; lx: number; lz: number; len: number; along: 'x' | 'z' }[] = [
      { name: 'n', lx: 0, lz: -d / 2 + t / 2, len: w, along: 'x' },
      { name: 's', lx: 0, lz: d / 2 - t / 2, len: w, along: 'x' },
      { name: 'w', lx: -w / 2 + t / 2, lz: 0, len: d - 2 * t, along: 'z' },
      { name: 'e', lx: w / 2 - t / 2, lz: 0, len: d - 2 * t, along: 'z' },
    ];
    for (const sd of sides) {
      const bw = sd.along === 'x' ? sd.len : t, bd = sd.along === 'x' ? t : sd.len;
      const door = sd.name === doorSide;
      if (door) {
        // two wall pieces leaving a 1.2 m doorway in the middle, full height
        const piece = (sd.len - 1.2) / 2;
        for (const k of [-1, 1]) {
          const off = k * (1.2 / 2 + piece / 2);
          const lx = sd.lx + (sd.along === 'x' ? off : 0), lz = sd.lz + (sd.along === 'z' ? off : 0);
          this.box(wx(lx, lz), g, wz(lx, lz), sd.along === 'x' ? piece : t, roof, sd.along === 'x' ? t : piece, yaw, color, 'concrete');
        }
        this.box(wx(sd.lx, sd.lz), g + 2.1, wz(sd.lx, sd.lz), sd.along === 'x' ? 1.2 : t, roof - 2.1, sd.along === 'x' ? t : 1.2, yaw, color, 'concrete');
        const dnx = sd.along === 'x' ? 0 : Math.sign(sd.lx), dnz = sd.along === 'x' ? Math.sign(sd.lz) : 0;
        this.doorways.push({ x: wx(sd.lx, sd.lz), z: wz(sd.lx, sd.lz), nx: dnx * c + dnz * s, nz: -dnx * s + dnz * c });
        continue;
      }
      this.box(wx(sd.lx, sd.lz), g, wz(sd.lx, sd.lz), bw, slitBottom, bd, yaw, color, 'concrete');
      this.box(wx(sd.lx, sd.lz), g + slitTop, wz(sd.lx, sd.lz), bw, roof - slitTop, bd, yaw, color, 'concrete');
      // pillars between slits
      const pillars = Math.max(2, Math.round(sd.len / 1.6));
      for (let i = 0; i <= pillars; i++) {
        if (i % 2 === 1) continue;
        const off = -sd.len / 2 + (i / pillars) * sd.len;
        const lx = sd.lx + (sd.along === 'x' ? off : 0), lz = sd.lz + (sd.along === 'z' ? off : 0);
        this.box(wx(lx, lz), g + slitBottom, wz(lx, lz), sd.along === 'x' ? 0.5 : t, slitTop - slitBottom, sd.along === 'x' ? t : 0.5, yaw, color, 'concrete');
      }
    }
    this.box(x, g + roof, z, w + 0.3, 0.5, d + 0.3, yaw, color, 'concrete');
    // inside cover points at each slit wall (protect outward)
    for (const sd of sides) {
      if (sd.name === doorSide) continue;
      const nlx = sd.along === 'x' ? 0 : Math.sign(sd.lx), nlz = sd.along === 'x' ? Math.sign(sd.lz) : 0;
      const nx = nlx * c + nlz * s, nz = -nlx * s + nlz * c;
      const ilx = sd.lx - nlx * 0.8, ilz = sd.lz - nlz * 0.8;
      this.cover.push({ x: wx(ilx, ilz), y: g, z: wz(ilx, ilz), nx, nz, claimedBy: -1 });
    }
  }

  tree(x: number, z: number, h: number, kind: 'pine' | 'leaf' | 'birch' | TreeKind): void {
    const y = this.ground(x, z);
    const k: TreeKind = typeof kind === 'number' ? kind : kind === 'pine' ? 0 : kind === 'leaf' ? 1 : 2;
    this.trees.push({ x, y, z, h, kind: k, tint: this.rng.range(0.8, 1.15), rot: this.rng.range(0, 6.28) });
    this.col.addBox(x, y + 2, z, 0.18 + h * 0.008, 2, 0.18 + h * 0.008, 0, 'wood', true, true);
  }

  /** Scatter trees according to the terrain's forest density (Scots pine, oak/linden, birch). */
  forest(step: number, minX: number, maxX: number, minZ: number, maxZ: number, pineShare = 0.6): void {
    const t = this.col.terrain;
    for (let z = minZ; z < maxZ; z += step) {
      for (let x = minX; x < maxX; x += step) {
        const px = x + this.rng.range(-step * 0.45, step * 0.45);
        const pz = z + this.rng.range(-step * 0.45, step * 0.45);
        const dens = t.forest(px, pz);
        if (dens <= 0.05 || this.rng.next() > dens) continue;
        if (this.ground(px, pz) < t.waterLevel + 0.6) continue;
        const r = this.rng.next();
        this.tree(px, pz, this.rng.range(12, 24), r < pineShare ? 0 : r < pineShare + (1 - pineShare) * 0.7 ? 1 : 2);
      }
    }
  }

  /** Aircraft hangar: walls plus a curved roof (half cylinder). Open front faces +local Z. */
  hangar(x: number, z: number, yaw: number, w: number, d: number, h: number, color = 0x6f6c5c): void {
    this.footprint(x, z, w, d, yaw);
    const g = this.ground(x, z) - 0.2;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
    let [px, pz] = at(0, -d / 2);
    this.box(px, g, pz, w, h, 0.4, yaw, color, 'wood');
    for (const side of [-1, 1]) {
      [px, pz] = at(side * w / 2, 0);
      this.box(px, g, pz, 0.4, h, d, yaw, color, 'wood');
    }
    const roof = new CylinderGeometry(w / 2, w / 2, d, 16, 1, true, -Math.PI / 2, Math.PI);
    this.add(roof, mat(0x55574e, { side: 2 }), x, g + h, z, yaw, Math.PI / 2, 0);
    this.col.addBox(x, g + h + w / 4, z, w / 2, w / 4, d / 2, yaw, 'wood');
  }

  /** Village church with a tower. */
  church(x: number, z: number, yaw: number): void {
    this.footprint(x, z, 12, 24, yaw);
    const g = this.ground(x, z) - 0.3;
    this.box(x, g, z, 12, 9, 22, yaw, PALETTE.plaster, 'brick');
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const tx = x + -13 * s, tz = z - 13 * c;
    this.box(tx, g, tz, 6, 22, 6, yaw, PALETTE.plaster, 'brick');
    this.add(new CylinderGeometry(0.1, 3.8, 7, 4), mat(0x3e4a48), tx, g + 25.5, tz, yaw + Math.PI / 4);
    const pitch = 0.62;
    for (const side of [-1, 1]) {
      const lx = side * 3.2;
      this.add(new BoxGeometry(7.4, 0.2, 23), mat(0x5a3b2c), x + lx * c, g + 11.2, z - lx * s, yaw, 0, -side * pitch);
    }
  }

  /** Shell-damaged building: broken walls, missing roof, rubble. */
  ruin(x: number, z: number, yaw: number, w: number, d: number, h: number, wallColor = PALETTE.brick): void {
    this.footprint(x, z, w, d, yaw);
    const g = this.ground(x, z) - 0.2;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
    const walls: [number, number, number, number][] = [[0, -d / 2, w, 0.4], [0, d / 2, w, 0.4], [-w / 2, 0, 0.4, d], [w / 2, 0, 0.4, d]];
    for (const [lx, lz, ww, dd] of walls) {
      const segs = 4;
      for (let i = 0; i < segs; i++) {
        const t = (i + 0.5) / segs - 0.5;
        const sx = lx + (ww > dd ? t * ww : 0), sz = lz + (dd > ww ? t * dd : 0);
        const hh = h * (0.25 + this.rng.next() * 0.75);
        if (this.rng.next() < 0.2) continue;
        const [px, pz] = at(sx, sz);
        this.box(px, g, pz, ww > dd ? ww / segs : 0.4, hh, dd > ww ? dd / segs : 0.4, yaw, wallColor, 'brick');
      }
    }
    for (let i = 0; i < 8; i++) {
      const [px, pz] = at(this.rng.range(-w / 2, w / 2), this.rng.range(-d / 2, d / 2));
      this.box(px, g - 0.2, pz, this.rng.range(1, 2.5), this.rng.range(0.4, 1.1), this.rng.range(1, 2.5), this.rng.range(0, 3), this.rng.next() < 0.5 ? wallColor : 0x6a655c, 'brick');
    }
    for (let i = 0; i < 3; i++) {
      const [px, pz] = at(this.rng.range(-w / 3, w / 3), this.rng.range(-d / 3, d / 3));
      this.box(px, g + h * 0.4, pz, 0.25, 0.25, this.rng.range(3, 6), this.rng.range(0, 3), PALETTE.woodDark, null, { pitch: this.rng.range(-0.6, 0.6) });
    }
  }

  /** Wooden fence along a line. */
  fence(ax: number, az: number, bx: number, bz: number): void {
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    const n = Math.max(1, Math.ceil(len / 2.5));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      this.add(new BoxGeometry(0.1, 1.2, 0.1), mat(PALETTE.woodDark), x, this.ground(x, z) + 0.6, z);
    }
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, g = this.ground(mx, mz);
    for (const hh of [0.5, 0.95]) this.add(new BoxGeometry(len, 0.08, 0.04), mat(PALETTE.wood), mx, g + hh, mz, yaw);
  }

  /**
   * Places an authored building (public/models/buildings/<id>.glb, see docs/ASSET_PIPELINE.md) at (x, z)
   * turned by yaw: its meshes join this map's material batches, its COL_ boxes become colliders, its
   * doors are kept open in the navigation grid and its window positions become cover points.
   * The floor sits at the highest terrain point under the footprint, so no ground shows through the floors
   * on a slope, but at most 0.55 m above the lowest point (the kit's plinth reaches 0.6 m down).
   * Returns false if the model is not loaded (the caller can fall back to a procedural building).
   */
  building(id: string, x: number, z: number, yaw: number, floorY?: number, instanced = false, variant: BuildingVariant = {}): boolean {
    const a = buildingAsset(id);
    if (!a) return false;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    // mirrored variant: the building's local x is flipped (a neighbour that is the same kit house reads as
    // its mirror image, door and shop front on the other side); only for merged (not instanced) placement
    const ms = variant.mirror && !instanced ? -1 : 1;
    const wx = (lx: number, lz: number): number => x + ms * lx * c + lz * s;
    const wz = (lx: number, lz: number): number => z - ms * lx * s + lz * c;
    const range = (): [number, number] => {
      let lo = Infinity, hi = -Infinity;
      for (let u = -1; u <= 1; u += 0.25) {
        for (let v = -1; v <= 1; v += 0.25) {
          const h = this.ground(wx(u * a.half.x, v * a.half.z), wz(u * a.half.x, v * a.half.z));
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
      }
      return [lo, hi];
    };
    let [lo, hi] = range();
    if (floorY === undefined && hi - lo > 0.5) {
      // On a slope steeper than the kit's 0.6 m plinth can hide, the house stands on a levelled terrace (as
      // real houses on slopes do): the ground under it is cut and filled to the middle height, blended over
      // 4 m round it. The floor then meets the ground at every door and no ground shows through the floors.
      const level = (lo + hi) / 2, r = Math.hypot(a.half.x, a.half.z) + 0.5;
      this.col.modifyHeight(x, z, r + 4, (old, d) => (d <= r ? level : old + (level - old) * (1 - (d - r) / 4)));
      [lo, hi] = range();
    }
    // the floor sits on the highest ground under the footprint; the plinth reaches 0.6 m down
    let g = hi + 0.03;
    if (floorY !== undefined) g = floorY;
    _q.setFromEuler(_e.set(0, yaw, 0, 'YXZ'));
    const world = new Matrix4().compose(_p.set(x, g, z), _q, _s.set(ms, 1, 1));
    if (instanced) {
      let list = this.lodNear.get(id);
      if (!list) this.lodNear.set(id, (list = []));
      list.push({ x, z, world });
    }
    for (const part of instanced ? [] : a.parts) {
      const geom = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
      geom.applyMatrix4(new Matrix4().multiplyMatrices(world, part.matrix));
      if (ms < 0) flipWinding(geom);
      // re-plastered variant: the facade plaster swapped for another kit plaster (same texture set and
      // batch, another colour), so identical neighbours do not share one colour
      const swapTo = variant.swap?.[part.material.name];
      const repl = (swapTo ? kitMaterial(swapTo) : null) ?? (variant.plaster && part.material.name.startsWith('bld_plaster_') && part.material.name !== 'bld_plaster_white'
        ? kitMaterial(variant.plaster) : null);
      const material = repl ?? part.material;
      let list = this.buckets.get(material);
      if (!list) this.buckets.set(material, (list = []));
      list.push(geom);
    }
    const SURF: SurfaceMaterial[] = ['earth', 'sand', 'sandbag', 'wood', 'brick', 'concrete', 'steel', 'glass'];
    for (const k of a.colliders) {
      const surf = SURF.includes(k.surface as SurfaceMaterial) ? (k.surface as SurfaceMaterial) : 'brick';
      this.col.addBox(wx(k.c.x, k.c.z), g + k.c.y, wz(k.c.x, k.c.z), k.h.x, k.h.y, k.h.z, yaw + ms * k.yaw, surf, true, surf !== 'glass');
    }
    const outward = (p: Vector3): [number, number] => {
      const ax = Math.abs(p.x) / Math.max(0.1, a.half.x) > Math.abs(p.z) / Math.max(0.1, a.half.z);
      const nlx = ax ? Math.sign(p.x) : 0, nlz = ax ? 0 : Math.sign(p.z);
      return [ms * nlx * c + nlz * s, -ms * nlx * s + nlz * c];
    };
    for (const d of a.doors) {
      const [nx, nz] = outward(d);
      this.doorways.push({ x: wx(d.x, d.z), z: wz(d.x, d.z), nx, nz });
    }
    // A firing position (COVER_, at floor level inside a window or loophole) faces the side where the
    // building's own wall is solid at knee height but open at eye height: that is its window. The position
    // in the footprint is only a fallback (porches and eaves make the footprint misleading).
    const solidAt = (qx: number, qy: number, qz: number): boolean => a.colliders.some((k) => {
      const kc = Math.cos(k.yaw), ks = Math.sin(k.yaw), px = qx - k.c.x, pz = qz - k.c.z;
      return Math.abs(qy - k.c.y) <= k.h.y && Math.abs(px * kc - pz * ks) <= k.h.x && Math.abs(px * ks + pz * kc) <= k.h.z;
    });
    const firingSide = (p: Vector3): [number, number] => {
      let best: [number, number] | null = null, bestT = Infinity;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        for (let t = 0.1; t <= 2; t += 0.1) {
          if (!solidAt(p.x + dx * t, p.y + 0.5, p.z + dz * t)) continue;
          // a wall at knee height: is it open at eye height just here (a window), or solid (a plain wall)?
          const open = !solidAt(p.x + dx * (t + 0.15), p.y + 1.45, p.z + dz * (t + 0.15));
          if (open && t < bestT) {
            bestT = t;
            best = [ms * dx * c + dz * s, -ms * dx * s + dz * c];
          }
          break;
        }
      }
      return best ?? outward(p);
    };
    for (const p of a.cover) {
      const [nx, nz] = firingSide(p);
      this.cover.push({ x: wx(p.x, p.z), y: g + p.y, z: wz(p.x, p.z), nx, nz, claimedBy: -1 });
    }
    this.footprint(x, z, a.half.x * 2, a.half.z * 2, yaw);
    return true;
  }

  /**
   * Drops cover points that ended up inside a solid object at body height (a doorway point at a row's end
   * that lands in the next building round the corner, a line drawn across a ramp): useless as cover, and
   * they send soldiers into walls. The map acceptance check (src/game/acceptance.ts) watches for them too.
   */
  pruneCover(): void {
    const col = this.col;
    let k = 0;
    for (const cp of this.cover) {
      let inside = false;
      col.forEachNear(cp.x - 1, cp.x + 1, cp.z - 1, cp.z + 1, (c) => {
        if (inside || !c.solid || !c.opaque) return;
        if (c.cy + c.hy < cp.y + 0.45 || c.cy - c.hy > cp.y + 1.85) return;
        if (col.pointInBoxXZ(c, cp.x, cp.z, 0.15)) inside = true;
      });
      if (!inside) this.cover[k++] = cp;
    }
    this.cover.length = k;
  }

  /**
   * A kit building drawn in full near the camera and as the procedural stand-in `far` beyond LOD_RADIUS
   * (lod.ts). Collision, cover, doorways and the footprint come from the kit building only; the stand-in is
   * drawn by `far` with this builder but adds nothing else. Returns false if the model is not loaded (then
   * nothing is placed and the caller places its procedural building normally).
   */
  buildingLOD(id: string, x: number, z: number, yaw: number, far: () => void): boolean {
    if (!buildingAsset(id)) return false;
    const tag = (target: Map<MeshStandardMaterial, BufferGeometry[]>, src: Map<MeshStandardMaterial, BufferGeometry[]>): void => {
      for (const [m, geoms] of src) {
        let list = target.get(m);
        if (!list) target.set(m, (list = []));
        for (const g of geoms) {
          const n = g.getAttribute('position').count;
          const c = new Float32Array(n * 2);
          for (let i = 0; i < n; i++) {
            c[i * 2] = x;
            c[i * 2 + 1] = z;
          }
          g.setAttribute('lodCenter', new Float32BufferAttribute(c, 2));
          list.push(g);
        }
      }
    };
    const main = this.buckets;
    // near: the authored model, drawn instanced, with its colliders, cover and doorways
    this.building(id, x, z, yaw, undefined, true);
    // far: the stand-in, geometry only (no colliders, cover, doorways, footprints or trees)
    const realCol = this.col;
    this.col = Object.create(realCol, { addBox: { value: (): void => undefined } }) as CollisionWorld;
    const n = [this.cover.length, this.doorways.length, this.footprints.length, this.trees.length];
    this.buckets = new Map();
    try {
      far();
    } finally {
      this.col = realCol;
      this.cover.length = n[0];
      this.doorways.length = n[1];
      this.footprints.length = n[2];
      this.trees.length = n[3];
    }
    tag(this.lodFar, this.buckets);
    this.buckets = main;
    return true;
  }

  /** Records a building footprint for the tactical map. */
  footprint(x: number, z: number, w: number, d: number, yaw: number): void {
    this.footprints.push([x, z, w, d, yaw]);
  }

  /**
   * Merges all buckets into meshes. Plain colour materials that differ only in colour share one batch
   * (the colour goes into a vertex attribute), so a map with hundreds of house, roof and prop colours
   * renders in a handful of draw calls; textured materials (the Blender kit) keep their own batch.
   */
  finish(): void {
    this.pruneCover();
    this.merge(this.buckets, this.scene, null);
    this.buckets.clear();
    if (this.lodFar.size) {
      const far = new Group();
      far.name = 'lod_far';
      this.merge(this.lodFar, far, true);
      this.scene.add(far);
      this.lodFar.clear();
    }
    const index = SurfaceIndex.of(this.scene);
    for (const [id, placements] of this.lodNear) {
      const a = buildingAsset(id);
      if (!a) continue;
      // the authored (near) model is what bullets meet up close: its surfaces go into the index
      for (const pl of placements) {
        for (const part of a.parts) {
          const g = part.geometry, n = g.index ? g.index.count : g.getAttribute('position').count;
          index.add(g, 0, Math.floor(n / 3), surfaceOf(part.material, PALETTE.glass), new Matrix4().multiplyMatrices(pl.world, part.matrix));
        }
      }
      const inst = new InstancedBuildings(a.parts, placements);
      inst.root.userData.lodInstances = inst;
      this.scene.add(inst.root);
    }
    this.lodNear.clear();
  }

  /**
   * Merges buckets of geometry into meshes under parent. lod: null for ordinary content, false for the near
   * (authored) and true for the far (stand-in) versions of LOD buildings, which get the LOD materials.
   */
  private merge(buckets: Map<MeshStandardMaterial, BufferGeometry[]>, parent: Object3D, lod: boolean | null): void {
    const shared = this.batchMats;
    const regrouped = new Map<MeshStandardMaterial, BufferGeometry[]>();
    // what each geometry is drawn as (glass, wood...), for the surface index (ordinary content only)
    const surfaces = new Map<BufferGeometry, ImpactMaterial | null>();
    if (lod === null) for (const [material, geoms] of buckets) for (const g of geoms) surfaces.set(g, surfaceOf(material, PALETTE.glass));
    const keep = lod === null ? ['position', 'normal', 'uv'] : ['position', 'normal', 'uv', 'lodCenter'];
    for (const [material, geoms] of buckets) {
      const plain = !material.map && !material.normalMap && !material.roughnessMap && !material.alphaMap && !material.transparent
        && material.opacity === 1 && !material.vertexColors && material.emissive.getHex() === 0 && !material.userData.custom;
      if (!plain) {
        regrouped.set(material, geoms);
        continue;
      }
      const key = `${material.roughness.toFixed(2)}|${material.metalness.toFixed(2)}|${material.side}|${material.flatShading}`;
      let target = shared.get(key);
      if (!target) {
        target = new MeshStandardMaterial({ vertexColors: true, roughness: material.roughness, metalness: material.metalness, side: material.side, flatShading: material.flatShading });
        target.name = `batch_${key}`;
        shared.set(key, target);
      }
      if (!regrouped.has(target)) regrouped.set(target, []);
      const out = regrouped.get(target)!;
      const c = material.color;
      for (const g of geoms) {
        const n = g.getAttribute('position').count;
        if (!g.getAttribute('normal')) g.computeVertexNormals();
        if (!g.getAttribute('uv')) g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(n * 2), 2));
        for (const name of Object.keys(g.attributes)) if (!keep.includes(name)) g.deleteAttribute(name);
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          col[i * 3] = c.r;
          col[i * 3 + 1] = c.g;
          col[i * 3 + 2] = c.b;
        }
        g.setAttribute('color', new Float32BufferAttribute(col, 3));
        out.push(g);
      }
    }
    // The pieces of each material are ordered by map tile (the tile of each piece's first vertex): the merged
    // mesh draws them all in the main pass, and for the sun's shadow (a box of ~140-190 m round the player)
    // each tile's run of it is a separate shadow-only mesh sharing the same vertex buffers, so the shadow
    // pass skips the tiles outside its box instead of drawing every building of the map (see SHADOW_LAYER).
    const tileOf = (g: BufferGeometry): string => {
      const p = g.getAttribute('position');
      return p.count ? `${Math.floor(p.getX(0) / SHADOW_TILE)}|${Math.floor(p.getZ(0) / SHADOW_TILE)}` : '';
    };
    for (const [material, all] of regrouped) {
      const byTile = new Map<string, BufferGeometry[]>();
      for (const g of all) {
        const k = tileOf(g);
        let list = byTile.get(k);
        if (!list) byTile.set(k, (list = []));
        list.push(g);
      }
      regrouped.set(material, [...byTile.values()].flat());
    }
    for (const [material, all] of regrouped) {
      for (let i = 0; i < all.length; i += 4000) {
        const geoms = all.slice(i, i + 4000);
        const merged = mergeGeometries(geoms, false);
        if (!merged) continue;
        if (lod === null) {
          // the drawn triangles, for bullet marks (see surfaceIndex.ts); the merged arrays are referenced
          const index = SurfaceIndex.of(this.scene);
          if (merged.index) index.add(merged, 0, merged.index.count / 3, surfaceOf(material, PALETTE.glass));
          else {
            let v = 0;
            for (const g of geoms) {
              const n = g.getAttribute('position').count;
              index.add(merged, v / 3, Math.floor(n / 3), surfaces.get(g) ?? null);
              v += n;
            }
          }
          this.shadowTiles(merged, geoms, material, parent, tileOf);
        }
        const mesh = new Mesh(merged, lod === null ? material : lodMaterial(material, lod));
        mesh.castShadow = lod !== null; // ordinary content casts through its shadow tiles
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        // LOD vertices are moved in the shader: the merged bounds stay valid, culling stays correct
        parent.add(mesh);
      }
    }
  }

  /**
   * Shadow-only meshes for one merged mesh: a draw range per tile over the same attributes (no extra
   * memory), each with the bounds of its own pieces, on SHADOW_LAYER (seen by the sun, not the camera).
   */
  private shadowTiles(merged: BufferGeometry, geoms: BufferGeometry[], material: MeshStandardMaterial, parent: Object3D, tileOf: (g: BufferGeometry) => string): void {
    const box = new Box3(), part = new Box3();
    let start = 0, n = 0, key: string | null = null;
    const flush = (): void => {
      if (!n) return;
      const g = new BufferGeometry();
      for (const [name, attr] of Object.entries(merged.attributes)) g.setAttribute(name, attr);
      if (merged.index) g.setIndex(merged.index);
      g.setDrawRange(start, n);
      g.boundingBox = box.clone();
      g.boundingSphere = box.getBoundingSphere(new Sphere());
      const m = new Mesh(g, material);
      m.castShadow = true;
      m.receiveShadow = false;
      m.matrixAutoUpdate = false;
      m.layers.set(SHADOW_LAYER);
      m.name = 'shadow_tile';
      parent.add(m);
    };
    for (const g of geoms) {
      const k = tileOf(g);
      if (k !== key) {
        flush();
        start += n;
        n = 0;
        key = k;
        box.makeEmpty();
      }
      if (!g.boundingBox) g.computeBoundingBox();
      box.union(part.copy(g.boundingBox!));
      n += g.index ? g.index.count : g.getAttribute('position').count;
    }
    flush();
  }
}
