// Builds static map content: every visual box can also register a collider, and static geometry is
// merged per material so a whole map renders in a few dozen draw calls.
import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Euler, IcosahedronGeometry, InstancedMesh,
  Matrix4, Mesh, MeshStandardMaterial, Quaternion, Scene, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../core/math';
import type { SurfaceMaterial } from '../sim/ballistics';
import { mat, PALETTE } from './assets';
import { CollisionWorld } from './collision';

export interface CoverPoint {
  x: number;
  y: number;
  z: number;
  /** Direction the cover protects against (unit XZ vector pointing toward the threat side). */
  nx: number;
  nz: number;
  claimedBy: number;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3();
const _p = new Vector3();
const _e = new Euler();
const Y = new Vector3(0, 1, 0);

interface TreeInstance {
  x: number;
  y: number;
  z: number;
  h: number;
  kind: 'pine' | 'leaf';
  tint: number;
}

export class Builder {
  readonly scene: Scene;
  readonly col: CollisionWorld;
  readonly rng: Rng;
  readonly cover: CoverPoint[] = [];
  private readonly buckets = new Map<MeshStandardMaterial, BufferGeometry[]>();
  private readonly trees: TreeInstance[] = [];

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
   * Hollow concrete blockhouse with embrasures: low wall, firing slit band, upper wall and roof slab.
   * Soldiers can stand inside and shoot out through the slits.
   */
  blockhouse(x: number, z: number, yaw: number, w: number, d: number, doorSide: 'n' | 's' | 'e' | 'w', color = PALETTE.concrete): void {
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

  tree(x: number, z: number, h: number, kind: 'pine' | 'leaf'): void {
    const y = this.ground(x, z);
    this.trees.push({ x, y, z, h, kind, tint: this.rng.range(0.75, 1.15) });
    this.col.addBox(x, y + 2, z, 0.18 + h * 0.008, 2, 0.18 + h * 0.008, 0, 'wood', true, true);
  }

  /** Scatter trees according to the terrain's forest density. */
  forest(step: number, minX: number, maxX: number, minZ: number, maxZ: number, pineShare = 0.6): void {
    const t = this.col.terrain;
    for (let z = minZ; z < maxZ; z += step) {
      for (let x = minX; x < maxX; x += step) {
        const px = x + this.rng.range(-step * 0.45, step * 0.45);
        const pz = z + this.rng.range(-step * 0.45, step * 0.45);
        const dens = t.forest(px, pz);
        if (dens <= 0.05 || this.rng.next() > dens) continue;
        if (this.ground(px, pz) < t.waterLevel + 0.6) continue;
        this.tree(px, pz, this.rng.range(11, 22), this.rng.next() < pineShare ? 'pine' : 'leaf');
      }
    }
  }

  /** Merges all buckets into meshes and builds instanced trees. */
  finish(): void {
    for (const [material, geoms] of this.buckets) {
      for (let i = 0; i < geoms.length; i += 4000) {
        const merged = mergeGeometries(geoms.slice(i, i + 4000), false);
        if (!merged) continue;
        const mesh = new Mesh(merged, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.scene.add(mesh);
      }
    }
    this.buckets.clear();
    if (this.trees.length) {
      const trunk = new InstancedMesh(new CylinderGeometry(0.12, 0.22, 1, 6), mat(0x4b3a2a), this.trees.length);
      const pines = this.trees.filter((t) => t.kind === 'pine');
      const leafs = this.trees.filter((t) => t.kind === 'leaf');
      const pineCrown = new InstancedMesh(new ConeGeometry(1, 1, 7), mat(0xffffff, { roughness: 1 }), Math.max(1, pines.length * 2));
      const leafCrown = new InstancedMesh(new IcosahedronGeometry(1, 1), mat(0xffffff, { roughness: 1 }), Math.max(1, leafs.length));
      const col = new Color();
      this.trees.forEach((t, i) => {
        _m.compose(_p.set(t.x, t.y + t.h * 0.35, t.z), _q.identity(), _s.set(1 + t.h * 0.03, t.h * 0.7, 1 + t.h * 0.03));
        trunk.setMatrixAt(i, _m);
      });
      pines.forEach((t, i) => {
        const yawQ = _q.setFromAxisAngle(Y, t.tint * 10);
        _m.compose(_p.set(t.x, t.y + t.h * 0.62, t.z), yawQ, _s.set(t.h * 0.17, t.h * 0.55, t.h * 0.17));
        pineCrown.setMatrixAt(i * 2, _m);
        _m.compose(_p.set(t.x, t.y + t.h * 0.85, t.z), yawQ, _s.set(t.h * 0.11, t.h * 0.35, t.h * 0.11));
        pineCrown.setMatrixAt(i * 2 + 1, _m);
        col.setHex(0x2f4a2a).multiplyScalar(t.tint);
        pineCrown.setColorAt(i * 2, col);
        pineCrown.setColorAt(i * 2 + 1, col);
      });
      leafs.forEach((t, i) => {
        _m.compose(_p.set(t.x, t.y + t.h * 0.72, t.z), _q.identity(), _s.set(t.h * 0.26, t.h * 0.3, t.h * 0.26));
        leafCrown.setMatrixAt(i, _m);
        col.setHex(0x4a5e2c).multiplyScalar(t.tint);
        leafCrown.setColorAt(i, col);
      });
      for (const im of [trunk, pineCrown, leafCrown]) {
        im.castShadow = true;
        im.receiveShadow = true;
        im.instanceMatrix.setUsage(DynamicDrawUsage);
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
        this.scene.add(im);
      }
    }
  }
}
