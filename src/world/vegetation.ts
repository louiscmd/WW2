// Vegetation: trees in spatial tiles with two levels of detail (detailed near the camera, simple far
// away), procedural forest streaming for very large maps, and camera-local grass with wind.
// Everything is instanced so a whole forest costs a handful of draw calls.
import {
  BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Float32BufferAttribute,
  IcosahedronGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Scene, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { quality } from '../core/quality';
import { Rng } from '../core/math';
import type { TerrainDef } from '../sim/terrain';
import type { WeightField } from './terrainRenderer';

export type TreeKind = 0 | 1 | 2; // 0 Scots pine, 1 broadleaf (oak/linden), 2 birch

export interface TreeData {
  x: number;
  y: number;
  z: number;
  h: number;
  kind: TreeKind;
  tint: number;
  rot: number;
}

const TILE = 128;
/** Crown ellipsoid per tree kind in tree units: [centre height, horizontal radius, vertical radius] (see treeGeometry). */
const CROWN: Record<TreeKind, [number, number, number]> = { 0: [0.84, 0.15, 0.19], 1: [0.62, 0.38, 0.3], 2: [0.79, 0.17, 0.2] };
const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _c = new Color();
const UP = new Vector3(0, 1, 0);

function colored(g: BufferGeometry, hex: number, vary = 0): BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const n = ng.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  const base = new Color(hex);
  for (let i = 0; i < n; i++) {
    const k = 1 + (Math.sin(i * 12.9898) * 0.5) * vary;
    col[i * 3] = base.r * k;
    col[i * 3 + 1] = base.g * k;
    col[i * 3 + 2] = base.b * k;
  }
  ng.setAttribute('color', new BufferAttribute(col, 3));
  ng.deleteAttribute('uv');
  return ng;
}

/**
 * A trunk without the caps nobody can see: the bottom one always (it faces into the ground), the top one when
 * the crown encloses the trunk's top. Thousands of far trees are drawn at once, so the few triangles add up.
 */
function trunk(rTop: number, rBottom: number, h: number, segments: number, topHidden: boolean): BufferGeometry {
  const g = new CylinderGeometry(rTop, rBottom, h, segments);
  const index = g.getIndex();
  if (!index || g.groups.length < 3) return g;
  // CylinderGeometry's groups: 0 the side, 1 the top cap, 2 the bottom cap
  const keep = topHidden ? [g.groups[0]] : [g.groups[0], g.groups[1]];
  const out: number[] = [];
  for (const grp of keep) for (let i = grp.start; i < grp.start + grp.count; i++) out.push(index.getX(i));
  g.setIndex(out);
  g.clearGroups();
  return g;
}

function treeGeometry(kind: TreeKind, detailed: boolean): BufferGeometry {
  const parts: BufferGeometry[] = [];
  if (kind === 0) {
    // Scots pine: tall bare reddish trunk, crown in the top third.
    parts.push(colored(trunk(0.014, 0.024, 1, detailed ? 6 : 4, false).translate(0, 0.5, 0), 0x6b4a32));
    if (detailed) {
      // Scots pine crowns are flat, irregular plates of needles high on the trunk.
      parts.push(colored(new IcosahedronGeometry(0.11, 0).scale(1.2, 0.55, 1).translate(0.02, 0.72, 0), 0x2a3b22, 0.3));
      parts.push(colored(new IcosahedronGeometry(0.09, 0).scale(1.3, 0.5, 1.1).translate(-0.05, 0.82, 0.03), 0x2f4126, 0.3));
      parts.push(colored(new IcosahedronGeometry(0.08, 0).scale(1.2, 0.55, 1.2).translate(0.05, 0.9, -0.03), 0x324427, 0.3));
      parts.push(colored(new ConeGeometry(0.06, 0.12, 6).translate(0, 0.97, 0), 0x2d3f24, 0.2));
    } else {
      parts.push(colored(new IcosahedronGeometry(0.12, 0).scale(1.1, 1.4, 1.1).translate(0, 0.8, 0), 0x2c3e24));
    }
  } else if (kind === 1) {
    // Oak / linden: short stout trunk, broad irregular crown of many overlapping clumps.
    parts.push(colored(trunk(0.035, 0.06, 0.5, detailed ? 6 : 4, true).translate(0, 0.25, 0), 0x4a3b2c));
    if (detailed) {
      const clumps: [number, number, number, number, number][] = [
        [0, 0.6, 0, 0.24, 0x3a4c22], [0.18, 0.52, 0.06, 0.17, 0x42552a], [-0.17, 0.55, -0.08, 0.18, 0x354620],
        [0.05, 0.78, 0.04, 0.17, 0x495c2e], [-0.06, 0.47, 0.17, 0.15, 0x3e5126], [0.09, 0.5, -0.18, 0.15, 0x384a22],
        [-0.14, 0.72, 0.1, 0.13, 0x46592b], [0.16, 0.7, -0.1, 0.13, 0x3f5226],
      ];
      for (const [x, y, z, r, c] of clumps) parts.push(colored(new IcosahedronGeometry(r, 0).scale(1, 0.8, 1).translate(x, y, z), c, 0.35));
    } else {
      parts.push(colored(new IcosahedronGeometry(0.3, 0).scale(1, 0.75, 1).translate(0, 0.62, 0), 0x3d5025));
    }
  } else {
    // Birch: white trunk with dark marks, light airy crown.
    const bark = colored(trunk(0.012, 0.018, 0.85, detailed ? 6 : 4, !detailed).translate(0, 0.42, 0), 0xd9d6cc);
    const col = bark.getAttribute('color') as BufferAttribute;
    const pos = bark.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < col.count; i++) if (Math.sin(pos.getY(i) * 60) > 0.6) col.setXYZ(i, 0.12, 0.12, 0.11);
    parts.push(bark);
    if (detailed) {
      parts.push(colored(new IcosahedronGeometry(0.13, 1).translate(0, 0.72, 0), 0x6f8a3c, 0.25));
      parts.push(colored(new IcosahedronGeometry(0.1, 1).translate(0.05, 0.88, 0.02), 0x7a9444, 0.25));
    } else {
      parts.push(colored(new IcosahedronGeometry(0.16, 0).translate(0, 0.78, 0), 0x718c3e));
    }
  }
  return mergeGeometries(parts, false)!;
}

function windMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  const u = { uTime: { value: 0 } };
  m.userData.uniforms = u;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = u.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 ip = instanceMatrix[3].xyz;
  float sway = sin(uTime * 1.3 + ip.x * 0.11 + ip.z * 0.07) * 0.018 * max(0.0, transformed.y - 0.35);
  transformed.x += sway;
  transformed.z += sway * 0.6;
#endif`);
  };
  return m;
}

export class Vegetation {
  private readonly tiles = new Map<number, TreeData[]>();
  private readonly extras = new Map<number, TreeData[]>();
  private readonly near: InstancedMesh[] = [];
  private readonly far: InstancedMesh[] = [];
  private readonly mat = windMaterial();
  private readonly lastPos = new Vector3(1e9, 0, 0);
  private timer = 0;
  private readonly procedural: boolean;
  /** For procedural forests: generated tiles kept in an LRU order. */
  private readonly lru: number[] = [];
  nearCount = 0;
  farCount = 0;

  constructor(
    scene: Scene,
    private readonly terrain: TerrainDef,
    private readonly heightAt: (x: number, z: number) => number,
    trees: TreeData[] | null,
    /** Hand-placed trees (hedgerows, orchards) added to the procedural forest tiles. */
    extra: TreeData[] = [],
  ) {
    this.procedural = trees === null;
    if (trees) for (const t of trees) this.tileOf(t.x, t.z).push(t);
    for (const t of extra) {
      const k = this.key(Math.floor(t.x / TILE), Math.floor(t.z / TILE));
      let l = this.extras.get(k);
      if (!l) this.extras.set(k, (l = []));
      l.push(t);
    }
    const nearMax = 9000, farMax = this.procedural ? 60000 : 30000;
    for (let k = 0 as TreeKind; k <= 2; k = (k + 1) as TreeKind) {
      const n = new InstancedMesh(treeGeometry(k, true), this.mat, nearMax);
      const f = new InstancedMesh(treeGeometry(k, false), this.mat, farMax);
      for (const im of [n, f]) {
        im.instanceMatrix.setUsage(DynamicDrawUsage);
        im.count = 0;
        im.frustumCulled = false;
        im.receiveShadow = true;
        scene.add(im);
      }
      n.castShadow = true;
      this.near.push(n);
      this.far.push(f);
    }
  }

  private key(tx: number, tz: number): number {
    return (tx + 2048) * 4096 + (tz + 2048);
  }

  private tileOf(x: number, z: number): TreeData[] {
    const k = this.key(Math.floor(x / TILE), Math.floor(z / TILE));
    let t = this.tiles.get(k);
    if (!t) this.tiles.set(k, (t = []));
    return t;
  }

  /** Procedural tile generation for big maps (no colliders; aircraft use forest density instead). */
  private generate(tx: number, tz: number): TreeData[] {
    const rng = new Rng((tx * 73856093) ^ (tz * 19349663));
    const out: TreeData[] = [];
    const step = 13;
    for (let z = tz * TILE; z < (tz + 1) * TILE; z += step) {
      for (let x = tx * TILE; x < (tx + 1) * TILE; x += step) {
        const px = x + rng.range(0, step), pz = z + rng.range(0, step);
        const d = this.terrain.forest(px, pz);
        if (d < 0.08 || rng.next() > d * 1.1) continue;
        const y = this.heightAt(px, pz);
        if (y < this.terrain.waterLevel + 1) continue;
        const r = rng.next();
        out.push({ x: px, y, z: pz, h: rng.range(13, 24), kind: r < 0.55 ? 0 : r < 0.85 ? 1 : 2, tint: rng.range(0.8, 1.15), rot: rng.range(0, 6.28) });
      }
    }
    return out;
  }

  /**
   * First entry of the segment a->b into a tree crown, as a fraction of the segment (0..1), or null. Each crown is an
   * ellipsoid around the clumps of treeGeometry (tree units: height 1, spread scaled by the same width factor as the
   * instances). Only trees in tiles already built are tested (all of them near the camera). Trunks are colliders.
   */
  crownHit(a: Vector3, b: Vector3): number | null {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const pad = 12; // widest crown half-spread (oak, 24 m tall)
    const t0x = Math.floor((Math.min(a.x, b.x) - pad) / TILE), t1x = Math.floor((Math.max(a.x, b.x) + pad) / TILE);
    const t0z = Math.floor((Math.min(a.z, b.z) - pad) / TILE), t1z = Math.floor((Math.max(a.z, b.z) + pad) / TILE);
    let best: number | null = null;
    for (let tz = t0z; tz <= t1z; tz++) {
      for (let tx = t0x; tx <= t1x; tx++) {
        const list = this.tiles.get(this.key(tx, tz));
        if (!list) continue;
        for (const t of list) {
          const [cy, rx, ry] = CROWN[t.kind];
          const wide = t.kind === 1 ? 1.0 : t.kind === 2 ? 0.7 : 0.85;
          const sx = t.h * wide * rx, sy = t.h * ry;
          // quick reject on the horizontal distance from the segment's box
          if (t.x < Math.min(a.x, b.x) - sx || t.x > Math.max(a.x, b.x) + sx || t.z < Math.min(a.z, b.z) - sx || t.z > Math.max(a.z, b.z) + sx) continue;
          // ray against the unit sphere in crown space
          const ox = (a.x - t.x) / sx, oy = (a.y - (t.y - 0.3 + t.h * cy)) / sy, oz = (a.z - t.z) / sx;
          const vx = dx / sx, vy = dy / sy, vz = dz / sx;
          const A = vx * vx + vy * vy + vz * vz;
          const B = 2 * (ox * vx + oy * vy + oz * vz);
          const C = ox * ox + oy * oy + oz * oz - 1;
          if (A < 1e-12) continue;
          const disc = B * B - 4 * A * C;
          if (disc < 0) continue;
          const q = Math.sqrt(disc);
          const f0 = (-B - q) / (2 * A), f1 = (-B + q) / (2 * A);
          if (f1 < 0 || f0 > 1) continue;
          const f = Math.max(0, f0);
          if (best === null || f < best) best = f;
        }
      }
    }
    return best;
  }

  update(dt: number, camera: Vector3): void {
    (this.mat.userData.uniforms as { uTime: { value: number } }).uTime.value += dt;
    this.timer -= dt;
    if (this.timer > 0 && camera.distanceToSquared(this.lastPos) < 18 * 18) return;
    this.timer = 0.6;
    this.lastPos.copy(camera);
    const q = quality();
    const nearD = q.treeNear, farD = q.treeFar * (1 + Math.max(0, camera.y - 200) / 1500);
    const counts = [0, 0, 0], fcounts = [0, 0, 0];
    const r = Math.ceil(farD / TILE);
    const ctx = Math.floor(camera.x / TILE), ctz = Math.floor(camera.z / TILE);
    for (let tz = ctz - r; tz <= ctz + r; tz++) {
      for (let tx = ctx - r; tx <= ctx + r; tx++) {
        const cx = (tx + 0.5) * TILE, cz = (tz + 0.5) * TILE;
        const tileD = Math.hypot(cx - camera.x, cz - camera.z) - TILE * 0.71;
        if (tileD > farD) continue;
        const k = this.key(tx, tz);
        let list = this.tiles.get(k);
        if (!list && this.procedural) {
          list = this.generate(tx, tz).concat(this.extras.get(k) ?? []);
          this.tiles.set(k, list);
          this.lru.push(k);
          if (this.lru.length > 6000) this.tiles.delete(this.lru.shift()!);
        }
        if (!list || !list.length) continue;
        // Distant tiles: thin out (every 2nd/3rd tree) - forest density reads from the ground colour too.
        const thin = tileD > farD * 0.6 ? 3 : tileD > farD * 0.35 ? 2 : 1;
        for (let i = 0; i < list.length; i += thin) {
          const t = list[i];
          const d = Math.hypot(t.x - camera.x, t.z - camera.z);
          if (d > farD) continue;
          const isNear = d < nearD;
          const im = isNear ? this.near[t.kind] : this.far[t.kind];
          const arr = isNear ? counts : fcounts;
          if (arr[t.kind] >= (im.instanceMatrix.count)) continue;
          const wide = t.kind === 1 ? 1.0 : t.kind === 2 ? 0.7 : 0.85;
          _q.setFromAxisAngle(UP, t.rot);
          _m.compose(_p.set(t.x, t.y - 0.3, t.z), _q, _s.set(t.h * wide * (thin > 1 ? 1.15 : 1), t.h, t.h * wide));
          im.setMatrixAt(arr[t.kind], _m);
          _c.setScalar(t.tint);
          im.setColorAt(arr[t.kind], _c);
          arr[t.kind]++;
        }
      }
    }
    this.nearCount = this.farCount = 0;
    for (let k = 0; k < 3; k++) {
      for (const [im, n] of [[this.near[k], counts[k]], [this.far[k], fcounts[k]]] as const) {
        im.count = n;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
      this.nearCount += counts[k];
      this.farCount += fcounts[k];
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Grass: deterministic clumps in a radius around the camera, swaying in the wind.
// ---------------------------------------------------------------------------------------------
function grassClump(): BufferGeometry {
  const pos: number[] = [], col: number[] = [], nrm: number[] = [];
  const blades = 7;
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + b;
    const r = 0.06 + (b % 3) * 0.05;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const w = 0.035, h = 0.7 + ((b * 37) % 10) / 25;
    const lean = 0.12;
    const tx = x + Math.cos(a) * lean, tz = z + Math.sin(a) * lean;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    pos.push(x - px, 0, z - pz, x + px, 0, z + pz, tx, h, tz);
    col.push(0.05, 0.07, 0.025, 0.05, 0.07, 0.025, 0.17, 0.2, 0.07);
    for (let i = 0; i < 3; i++) nrm.push(0, 1, 0);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  return g;
}

export class Grass {
  private readonly mesh: InstancedMesh;
  private readonly last = new Vector3(1e9, 0, 0);
  private readonly u = { uTime: { value: 0 }, uCam: { value: new Vector3() }, uRadius: { value: 40 } };

  constructor(
    scene: Scene,
    private readonly heightAt: (x: number, z: number) => number,
    private readonly weights: WeightField,
  ) {
    const m = new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: 2, envMapIntensity: 0.4 });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.u);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uCam; uniform float uRadius;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 ip = instanceMatrix[3].xyz;
  float fade = 1.0 - smoothstep(uRadius * 0.7, uRadius, distance(ip.xz, uCam.xz));
  transformed *= fade;
  float sw = sin(uTime * 2.1 + ip.x * 0.5 + ip.z * 0.3) * 0.12 + sin(uTime * 3.7 + ip.z) * 0.04;
  transformed.x += sw * transformed.y * transformed.y;
#endif`);
    };
    this.mesh = new InstancedMesh(grassClump(), m, 16000);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    scene.add(this.mesh);
  }

  update(dt: number, camera: Vector3): void {
    const q = quality();
    this.u.uTime.value += dt;
    this.u.uCam.value.copy(camera);
    this.u.uRadius.value = q.grassRadius;
    if (q.grassRadius <= 0 || camera.y - this.heightAt(camera.x, camera.z) > 60) {
      this.mesh.count = 0;
      return;
    }
    if (camera.distanceToSquared(this.last) < 25) return;
    this.last.copy(camera);
    const cell = 0.85 / Math.sqrt(q.grassDensity);
    const R = q.grassRadius;
    const i0 = Math.floor((camera.x - R) / cell), i1 = Math.floor((camera.x + R) / cell);
    const j0 = Math.floor((camera.z - R) / cell), j1 = Math.floor((camera.z + R) / cell);
    let n = 0;
    const max = this.mesh.instanceMatrix.count;
    for (let j = j0; j <= j1 && n < max; j++) {
      for (let i = i0; i <= i1 && n < max; i++) {
        const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
        const r1 = h - Math.floor(h);
        const h2 = Math.sin(i * 269.5 + j * 183.3) * 43758.5453;
        const r2 = h2 - Math.floor(h2);
        const x = (i + r1) * cell, z = (j + r2) * cell;
        if ((x - camera.x) ** 2 + (z - camera.z) ** 2 > R * R) continue;
        const g = (this.weights.sample(x, z, 0) + this.weights.sample(x, z, 1) * 0.45 + this.weights.sample(x, z, 2) * 0.35) * (1 - this.weights.sample(x, z, 6) * 4);
        if (r1 * 0.7 + r2 * 0.3 > g) continue;
        const s = 0.55 + r2 * 0.6;
        _q.setFromAxisAngle(UP, r1 * 6.28);
        _m.compose(_p.set(x, this.heightAt(x, z) - 0.02, z), _q, _s.set(s, s * (0.8 + r1 * 0.5), s));
        this.mesh.setMatrixAt(n++, _m);
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
