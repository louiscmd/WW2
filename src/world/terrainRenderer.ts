// Terrain rendering: streamed chunks with four LOD levels (skirts hide LOD seams), a procedural
// splat shader that blends eight ground types with world-space noise (so nothing visibly tiles),
// a low-detail horizon ring that carries the landscape to the horizon, and an opaque animated water
// surface. Heights inside the playable area come from the collision grid (so what you see is what
// you collide with); outside they come from the analytic height function.
import {
  BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, DataTexture, LinearFilter, Mesh, MeshStandardMaterial, PlaneGeometry, RedFormat, Scene,
  SRGBColorSpace, UnsignedByteType, Vector2, Vector3, Vector4,
} from 'three';
import { quality } from '../core/quality';
import { surfaceWeights, TerrainDef } from '../sim/terrain';
import type { CollisionWorld } from './collision';

/** Cells per chunk side at LOD0: at least 64, and chunks at least 512 m across (fewer draw calls on fine-grid maps). */
const cellsFor = (cell: number): number => Math.max(64, Math.ceil(512 / cell / 8) * 8);
const LOD_STEPS = [1, 2, 4, 8];

/** Per-vertex render weights precomputed on the collision grid (8 channels, 0..255). */
export class WeightField {
  readonly data: Uint8Array;
  constructor(readonly col: CollisionWorld) {
    const t = col.terrain;
    this.data = new Uint8Array(col.cols * col.rows * 8);
    const w = new Float32Array(8);
    for (let j = 0; j < col.rows; j++) {
      for (let i = 0; i < col.cols; i++) {
        const k = j * col.cols + i;
        const x = t.minX + i * col.cell, z = t.minZ + j * col.cell;
        surfaceWeights(t, x, z, col.heights[k], w);
        for (let c = 0; c < 8; c++) this.data[k * 8 + c] = Math.round(w[c] * 255);
      }
    }
  }

  /** Nearest-vertex weight of one channel, 0..1. */
  sample(x: number, z: number, ch: number): number {
    const c = this.col;
    const i = Math.round((x - c.terrain.minX) / c.cell), j = Math.round((z - c.terrain.minZ) / c.cell);
    if (i < 0 || j < 0 || i >= c.cols || j >= c.rows) return 0;
    return this.data[(j * c.cols + i) * 8 + ch] / 255;
  }
}

// ---------------------------------------------------------------------------------------------
// Splat material
// ---------------------------------------------------------------------------------------------
const NOISE_GLSL = /* glsl */ `
float tHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tNoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(tHash(i), tHash(i+vec2(1.0,0.0)), u.x), mix(tHash(i+vec2(0.0,1.0)), tHash(i+vec2(1.0,1.0)), u.x), u.y); }
float tFbm(vec2 p){ return tNoise(p)*0.5 + tNoise(p*2.03+7.1)*0.25 + tNoise(p*4.07+3.3)*0.125 + tNoise(p*8.11+1.7)*0.0625; }
vec3 srgb(float r, float g, float b){ return pow(vec3(r,g,b), vec3(2.2)); }
// Polish strip fields: each ~400 m parcel has its own orientation; strips 12-30 m wide with varied crops.
vec3 stripFields(vec2 p){
  vec2 cell = floor(p / 420.0 + vec2(tNoise(p*0.002), tNoise(p*0.002+5.0))*0.25);
  float kind = tHash(cell + 3.0);
  // Some parcels are meadow or fallow rather than strips.
  if (kind > 0.72) return mix(srgb(0.40,0.45,0.25), srgb(0.47,0.48,0.29), tHash(cell + 9.0));
  float a = tHash(cell) * 3.14159;
  vec2 d = vec2(cos(a), sin(a));
  float w = 12.0 + 18.0 * tHash(cell + 7.0);
  float along = dot(p, d);
  float strip = floor(along / w);
  float h = tHash(vec2(strip, cell.x * 17.0 + cell.y * 3.0));
  // September in interwar Poland: harvested grain (golden stubble), fresh ploughing (dark), harrowed
  // ground, potato and beet rows still green, clover, fallow.
  float rows = 0.0;
  vec3 c;
  if (h < 0.26) c = srgb(0.62,0.55,0.32);                       // stubble
  else if (h < 0.42) { c = srgb(0.31,0.25,0.18); rows = 0.16; }  // ploughed
  else if (h < 0.52) c = srgb(0.43,0.35,0.25);                  // harrowed
  else if (h < 0.66) { c = srgb(0.30,0.38,0.18); rows = 0.22; }  // potatoes / beet in rows
  else if (h < 0.78) c = srgb(0.36,0.44,0.21);                  // clover
  else if (h < 0.90) c = srgb(0.55,0.50,0.30);                  // late stubble, greening
  else c = srgb(0.45,0.45,0.27);                                // fallow
  c = mix(c, srgb(0.50,0.48,0.31), 0.1);
  float across = fract(along / w) * w;
  // grass balk (miedza) between strips
  float balk = 1.0 - smoothstep(0.35, 0.9, min(across, w - across));
  float furrow = 1.0 - rows * (0.5 + 0.5 * sin(dot(p, vec2(-d.y, d.x)) * 9.0));
  float soft = 0.97 + 0.03 * sin(dot(p, vec2(-d.y, d.x)) * 2.6);
  return mix(c * furrow * soft, srgb(0.38,0.44,0.22), balk * 0.85);
}
`;

/** GLSL vec3 of a colour triple. */
const v3 = (c: [number, number, number]): string => `srgb(${c.map((v) => v.toFixed(3)).join(',')})`;

export function createSplatMaterial(palette: TerrainDef['palette'] = {}): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ roughness: 0.96, metalness: 0 });
  const sandA = v3(palette.sand ?? [0.80, 0.67, 0.47]), sandB = v3(palette.sandDark ?? [0.71, 0.58, 0.40]);
  const urbA = v3(palette.urban ?? [0.47, 0.45, 0.41]), urbB = palette.urban ? v3(palette.urban.map((v) => v * 0.88) as [number, number, number]) : v3([0.40, 0.38, 0.35]);
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 splatA; attribute vec4 splatB;
varying vec4 vSplatA; varying vec4 vSplatB; varying vec3 vTWorld; varying float vUpN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vSplatA = splatA; vSplatB = splatB; vUpN = normal.y; vTWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vSplatA; varying vec4 vSplatB; varying vec3 vTWorld; varying float vUpN;
${NOISE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 p = vTWorld.xz;
  float n1 = tFbm(p * 0.06);
  float n2 = tNoise(p * 0.9);
  float n3 = tNoise(p * 3.7);
  float macro = tFbm(p * 0.0025);
  vec3 grass = mix(srgb(0.33,0.40,0.20), srgb(0.47,0.49,0.27), n1) * (0.82 + 0.26*n2) * (0.93 + 0.1*n3);
  grass = mix(grass, srgb(0.52,0.50,0.30), smoothstep(0.55, 0.8, tFbm(p*0.015)) * 0.6);
  vec3 field = stripFields(p) * (0.9 + 0.16*n2);
  vec3 forest = mix(srgb(0.21,0.22,0.13), srgb(0.32,0.27,0.17), n1) * (0.85 + 0.25*n3);
  // warm mid tan (Normandy and Baltic beach sand): a paler sand reads as snow or chalk under the bright
  // overcast, a cooler one as grey-green; it needs the saturation of real damp quartz sand
  vec3 sand = mix(${sandA}, ${sandB}, n2) * (0.94 + 0.10*n3);
  vec3 dirt = mix(srgb(0.45,0.37,0.26), srgb(0.36,0.30,0.21), n2) * (0.9 + 0.15*n3);
  vec3 mud = mix(srgb(0.27,0.24,0.18), srgb(0.33,0.30,0.22), n2);
  vec3 urban = mix(${urbA}, ${urbB}, n2) * (0.9 + 0.12*n3);
  vec3 scorch = srgb(0.13,0.12,0.10) * (0.8 + 0.4*n2);
  float wsum = dot(vSplatA, vec4(1.0)) + dot(vSplatB, vec4(1.0)) + 1e-4;
  vec3 col = (grass*vSplatA.x + field*vSplatA.y + forest*vSplatA.z + sand*vSplatA.w
            + dirt*vSplatB.x + mud*vSplatB.y + urban*vSplatB.z + scorch*vSplatB.w) / wsum;
  float slope = 1.0 - clamp(vUpN, 0.0, 1.0);
  vec3 rock = mix(srgb(0.44,0.40,0.35), srgb(0.34,0.31,0.27), tNoise(p*0.4)) * (0.85 + 0.3*n3);
  col = mix(col, rock, smoothstep(0.22, 0.45, slope));
  col *= 0.86 + 0.28 * macro;
  diffuseColor.rgb = col;
}`);
  };
  return m;
}

// ---------------------------------------------------------------------------------------------
interface Chunk {
  ix: number;
  iz: number;
  mesh: Mesh;
  lods: (BufferGeometry | null)[];
  lod: number;
}

export class TerrainRenderer {
  readonly material: MeshStandardMaterial;
  private readonly chunks = new Map<number, Chunk>();
  private readonly chunkSize: number;
  private readonly cells: number;
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  private horizonMesh: Mesh | null = null;
  private readonly tmpW = new Float32Array(8);
  builds = 0;

  constructor(
    private readonly scene: Scene,
    private readonly t: TerrainDef,
    private readonly col: CollisionWorld,
    private readonly weights: WeightField,
    /** Chunks beyond this distance are not drawn (fog hides them; the horizon ring takes over). */
    private readonly viewDistance = Infinity,
  ) {
    this.material = createSplatMaterial(t.palette);
    this.cells = cellsFor(t.cell);
    this.chunkSize = this.cells * t.cell;
    // Align chunk origins with the collision grid.
    this.x0 = t.minX - Math.ceil(t.margin / this.chunkSize) * this.chunkSize;
    this.z0 = t.minZ - Math.ceil(t.margin / this.chunkSize) * this.chunkSize;
    this.nx = Math.ceil((t.maxX + t.margin - this.x0) / this.chunkSize);
    this.nz = Math.ceil((t.maxZ + t.margin - this.z0) / this.chunkSize);
    this.buildHorizon();
  }

  get chunkCount(): number {
    return this.chunks.size;
  }

  private inGrid(x: number, z: number): boolean {
    const t = this.t;
    return x >= t.minX && x <= t.maxX && z >= t.minZ && z <= t.maxZ;
  }

  height(x: number, z: number): number {
    return this.inGrid(x, z) ? this.col.heightAt(x, z) : this.t.height(x, z);
  }

  private buildChunk(ix: number, iz: number, lod: number): BufferGeometry {
    this.builds++;
    const step = LOD_STEPS[lod];
    const n = this.cells / step;
    const cell = this.t.cell * step;
    const ox = this.x0 + ix * this.chunkSize, oz = this.z0 + iz * this.chunkSize;
    const vRow = n + 1;
    // the border ring (n + 1 north, n east, n south, n - 1 west) has exactly 4n vertices; spare vertices
    // would stay at the origin and blow the bounding sphere up to include it (no chunk was ever culled)
    const skirt = 4 * n;
    const count = vRow * vRow + skirt;
    const pos = new Float32Array(count * 3);
    const nrm = new Float32Array(count * 3);
    const sa = new Uint8Array(count * 4);
    const sb = new Uint8Array(count * 4);
    const e = this.t.cell;
    const v = new Vector3();
    const fill = (k: number, x: number, z: number, y: number): void => {
      pos[k * 3] = x;
      pos[k * 3 + 1] = y;
      pos[k * 3 + 2] = z;
      const hl = this.height(x - e, z), hr = this.height(x + e, z), hd = this.height(x, z - e), hu = this.height(x, z + e);
      v.set(hl - hr, 2 * e, hd - hu).normalize();
      nrm[k * 3] = v.x;
      nrm[k * 3 + 1] = v.y;
      nrm[k * 3 + 2] = v.z;
      if (this.inGrid(x, z)) {
        const gi = Math.round((x - this.t.minX) / e), gj = Math.round((z - this.t.minZ) / e);
        const base = (gj * this.col.cols + gi) * 8;
        for (let c = 0; c < 4; c++) {
          sa[k * 4 + c] = this.weights.data[base + c];
          sb[k * 4 + c] = this.weights.data[base + 4 + c];
        }
      } else {
        surfaceWeights(this.t, x, z, y, this.tmpW);
        for (let c = 0; c < 4; c++) {
          sa[k * 4 + c] = Math.round(this.tmpW[c] * 255);
          sb[k * 4 + c] = Math.round(this.tmpW[4 + c] * 255);
        }
      }
    };
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const x = ox + i * cell, z = oz + j * cell;
        fill(j * vRow + i, x, z, this.height(x, z));
      }
    }
    // Skirt vertices: copies of the border, pushed down.
    const drop = 1.5 + cell * 0.4;
    const border: number[] = [];
    for (let i = 0; i <= n; i++) border.push(i); // north edge (j=0)
    for (let j = 1; j <= n; j++) border.push(j * vRow + n); // east
    for (let i = n - 1; i >= 0; i--) border.push(n * vRow + i); // south
    for (let j = n - 1; j >= 1; j--) border.push(j * vRow); // west
    const sBase = vRow * vRow;
    border.forEach((src, b) => {
      const k = sBase + b;
      pos[k * 3] = pos[src * 3];
      pos[k * 3 + 1] = pos[src * 3 + 1] - drop;
      pos[k * 3 + 2] = pos[src * 3 + 2];
      for (let c = 0; c < 3; c++) nrm[k * 3 + c] = nrm[src * 3 + c];
      for (let c = 0; c < 4; c++) {
        sa[k * 4 + c] = sa[src * 4 + c];
        sb[k * 4 + c] = sb[src * 4 + c];
      }
    });
    const idx: number[] = [];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * vRow + i, b = a + 1, c = a + vRow, d = c + 1;
        idx.push(a, d, b, a, c, d);
      }
    }
    const bl = border.length;
    for (let b = 0; b < bl; b++) {
      const top0 = border[b], top1 = border[(b + 1) % bl];
      const bot0 = sBase + b, bot1 = sBase + ((b + 1) % bl);
      idx.push(top0, bot0, top1, top1, bot0, bot1, top0, top1, bot0, top1, bot1, bot0);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nrm, 3));
    g.setAttribute('splatA', new BufferAttribute(sa, 4, true));
    g.setAttribute('splatB', new BufferAttribute(sb, 4, true));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  /** Builds every chunk at a coarse LOD immediately (call once at load), then refines as the camera moves. */
  prime(camera: Vector3): void {
    this.update(camera, 1e9);
  }

  /** Creates/refines/disposes chunks around the camera. budgetMs limits build time per frame. */
  update(camera: Vector3, budgetMs = 4): void {
    const start = performance.now();
    const q = quality();
    const L = this.chunkSize;
    const far = Math.min(this.viewDistance, Math.max(L * 6, this.t.margin * 2 + Math.max(this.t.maxX - this.t.minX, this.t.maxZ - this.t.minZ)));
    // LOD by distance from the chunk's nearest edge: full grid only within ~160 m, then 2x, 4x, 8x coarser
    // (the skirts hide the seams). Beyond 160 m a 2x grid is not visible on the ground's gentle relief.
    const lodD = [160 * q.terrainLod, 450 * q.terrainLod, 1100 * q.terrainLod];
    const altitudeBoost = Math.max(0, camera.y - (this.t.waterLevel + 300)) * 1.5;
    const wanted: { key: number; ix: number; iz: number; lod: number; d: number }[] = [];
    for (let iz = 0; iz < this.nz; iz++) {
      for (let ix = 0; ix < this.nx; ix++) {
        const cx = this.x0 + (ix + 0.5) * L, cz = this.z0 + (iz + 0.5) * L;
        const d = Math.max(0, Math.hypot(cx - camera.x, cz - camera.z) - L * 0.5) + altitudeBoost;
        if (d > far) continue;
        const lod = d < lodD[0] ? 0 : d < lodD[1] ? 1 : d < lodD[2] ? 2 : 3;
        wanted.push({ key: iz * 10000 + ix, ix, iz, lod, d });
      }
    }
    wanted.sort((a, b) => a.d - b.d);
    const keep = new Set<number>();
    for (const w of wanted) {
      keep.add(w.key);
      let c = this.chunks.get(w.key);
      if (!c) {
        // New chunk: start at the coarsest LOD so it appears immediately.
        const g = this.buildChunk(w.ix, w.iz, 3);
        const mesh = new Mesh(g, this.material);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.scene.add(mesh);
        c = { ix: w.ix, iz: w.iz, mesh, lods: [null, null, null, g], lod: 3 };
        this.chunks.set(w.key, c);
      }
      if (c.lod !== w.lod) {
        if (!c.lods[w.lod]) {
          if (performance.now() - start > budgetMs) continue;
          c.lods[w.lod] = this.buildChunk(w.ix, w.iz, w.lod);
        }
        c.mesh.geometry = c.lods[w.lod]!;
        c.lod = w.lod;
        // Free detailed geometry that is no longer needed.
        for (let l = 0; l < 3; l++) {
          if (l < w.lod - 1 && c.lods[l]) {
            c.lods[l]!.dispose();
            c.lods[l] = null;
          }
        }
      }
    }
    for (const [k, c] of this.chunks) {
      if (keep.has(k)) continue;
      this.scene.remove(c.mesh);
      c.lods.forEach((g) => g?.dispose());
      this.chunks.delete(k);
    }
  }

  /**
   * The ground changed in a disc (a shell crater in the collision height grid): moves the vertices of the chunks
   * already built that lie in it, and their neighbours' normals, without rebuilding the chunks. Cheap: a few dozen
   * vertices, one buffer upload per LOD level held.
   */
  deform(x: number, z: number, radius: number): void {
    const L = this.chunkSize, e = this.t.cell;
    const v = new Vector3();
    for (const c of this.chunks.values()) {
      const ox = this.x0 + c.ix * L, oz = this.z0 + c.iz * L;
      if (x + radius < ox || x - radius > ox + L || z + radius < oz || z - radius > oz + L) continue;
      c.lods.forEach((g, lod) => {
        if (!g) return;
        const step = LOD_STEPS[lod], cell = e * step, n = this.cells / step, vRow = n + 1;
        const pos = g.getAttribute('position') as BufferAttribute, nrm = g.getAttribute('normal') as BufferAttribute;
        const r = radius + cell;
        const i0 = Math.max(0, Math.floor((x - r - ox) / cell)), i1 = Math.min(n, Math.ceil((x + r - ox) / cell));
        const j0 = Math.max(0, Math.floor((z - r - oz) / cell)), j1 = Math.min(n, Math.ceil((z + r - oz) / cell));
        if (i0 > i1 || j0 > j1) return;
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const k = j * vRow + i, px = ox + i * cell, pz = oz + j * cell;
            pos.setY(k, this.height(px, pz));
            const hl = this.height(px - e, pz), hr = this.height(px + e, pz), hd = this.height(px, pz - e), hu = this.height(px, pz + e);
            v.set(hl - hr, 2 * e, hd - hu).normalize();
            nrm.setXYZ(k, v.x, v.y, v.z);
          }
        }
        pos.needsUpdate = true;
        nrm.needsUpdate = true;
      });
    }
  }

  /** Low-detail polar ring from the edge of the chunk area out to the horizon. */
  private buildHorizon(): void {
    const t = this.t;
    const cx = (t.minX + t.maxX) / 2, cz = (t.minZ + t.maxZ) / 2;
    const inner = Math.hypot(t.maxX - t.minX, t.maxZ - t.minZ) / 2 + t.margin * 0.6;
    const outer = Math.max(t.horizon, inner * 2);
    const rings = 34, segs = 120;
    const pos: number[] = [], nrm: number[] = [], sa: number[] = [], sb: number[] = [];
    const halfX = (t.maxX - t.minX) / 2 + t.margin - this.chunkSize * 0.5;
    const halfZ = (t.maxZ - t.minZ) / 2 + t.margin - this.chunkSize * 0.5;
    const w = this.tmpW;
    for (let r = 0; r <= rings; r++) {
      const rad = inner * Math.pow(outer / inner, r / rings) * (r === 0 ? 0.55 : 1);
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
        let y = t.height(x, z);
        if (Math.abs(x - cx) < halfX && Math.abs(z - cz) < halfZ) y -= 60; // hidden under the detailed chunks
        pos.push(x, y, z);
        const e = Math.max(20, rad * 0.01);
        const n = new Vector3(t.height(x - e, z) - t.height(x + e, z), 2 * e, t.height(x, z - e) - t.height(x, z + e)).normalize();
        nrm.push(n.x, n.y, n.z);
        surfaceWeights(t, x, z, y, w);
        for (let c = 0; c < 4; c++) {
          sa.push(Math.round(w[c] * 255));
          sb.push(Math.round(w[4 + c] * 255));
        }
      }
    }
    const idx: number[] = [];
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * segs + s, b = r * segs + ((s + 1) % segs), c = a + segs, d = b + segs;
        idx.push(a, b, d, a, d, c);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
    g.setAttribute('splatA', new BufferAttribute(new Uint8Array(sa), 4, true));
    g.setAttribute('splatB', new BufferAttribute(new Uint8Array(sb), 4, true));
    g.setIndex(idx);
    g.computeBoundingSphere();
    this.horizonMesh = new Mesh(g, this.material);
    this.horizonMesh.matrixAutoUpdate = false;
    this.scene.add(this.horizonMesh);
  }

  dispose(): void {
    for (const c of this.chunks.values()) c.lods.forEach((g) => g?.dispose());
    this.horizonMesh?.geometry.dispose();
    this.material.dispose();
  }
}

// ---------------------------------------------------------------------------------------------
// Water: one opaque plane that follows the camera; normals perturbed in the shader for waves.
// Opaque + no shadow receiving keeps it cheap on weak GPUs (the old transparent version overdrew).
// ---------------------------------------------------------------------------------------------
/** Most landing craft wells cut out of the sea at once. */
export const MAX_WATER_HOLES = 10;

export class Water {
  readonly mesh: Mesh;
  /**
   * Dry rectangles cut out of the sea: the wells of the landing craft afloat (their floors are below the waterline, as
   * a real boat's are). Each hole is (centre x, centre z, cos yaw, sin yaw) and (half width, half length).
   */
  private readonly uniforms = {
    uTime: { value: 0 },
    uHoleN: { value: 0 },
    uHoleA: { value: Array.from({ length: MAX_WATER_HOLES }, () => new Vector4()) },
    uHoleB: { value: Array.from({ length: MAX_WATER_HOLES }, () => new Vector2()) },
    uDepth: { value: null as DataTexture | null },
    uDepthBox: { value: new Vector4() },
    uShallow: { value: new Color() },
    uShore: { value: new Color() },
  };

  /**
   * shallow: the water over shallow ground blends to `color` (a reef's turquoise): the depth under the plane is
   * sampled once into a coarse texture over `bounds` (deep water all round it).
   */
  constructor(scene: Scene, private readonly level: number, size: number, color = 0x2a3f45,
    shallow?: {
      color: number; depthAt: (x: number, z: number) => number; bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
      /** The beach sand (sRGB, as the terrain palette): the last few centimetres of water at the waterline take its colour (a soft edge). */
      shore?: [number, number, number];
    }) {
    const m = new MeshStandardMaterial({ color, roughness: 0.12, metalness: 0.05 });
    let depthTex: DataTexture | null = null;
    if (shallow) {
      // 4 m texels, the depth stored as its square root (fine steps near the waterline, where the edge is drawn)
      const B = shallow.bounds, step = 4;
      const nx = Math.ceil((B.maxX - B.minX) / step) + 1, nz = Math.ceil((B.maxZ - B.minZ) / step) + 1;
      const data = new Uint8Array(nx * nz);
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          // 0 = dry or awash, 255 = 8 m or deeper (the rim of the texture is deep: nothing smears beyond it)
          const rim = i === 0 || j === 0 || i === nx - 1 || j === nz - 1;
          const d = rim ? 8 : Math.max(0, Math.min(8, level - shallow.depthAt(B.minX + i * step, B.minZ + j * step)));
          data[j * nx + i] = Math.round(Math.sqrt(d / 8) * 255);
        }
      }
      depthTex = new DataTexture(data, nx, nz, RedFormat, UnsignedByteType);
      depthTex.magFilter = depthTex.minFilter = LinearFilter;
      depthTex.wrapS = depthTex.wrapT = ClampToEdgeWrapping;
      depthTex.needsUpdate = true;
      this.uniforms.uDepth.value = depthTex;
      this.uniforms.uDepthBox.value.set(B.minX, B.minZ, (nx - 1) * step, (nz - 1) * step);
      this.uniforms.uShallow.value.set(shallow.color);
      const sc = shallow.shore ?? [0.7, 0.62, 0.46];
      this.uniforms.uShore.value.setRGB(sc[0], sc[1], sc[2], SRGBColorSpace);
    }
    m.onBeforeCompile = (shader) => {
      if (depthTex) {
        shader.uniforms.uDepth = this.uniforms.uDepth;
        shader.uniforms.uDepthBox = this.uniforms.uDepthBox;
        shader.uniforms.uShallow = this.uniforms.uShallow;
        shader.uniforms.uShore = this.uniforms.uShore;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform sampler2D uDepth; uniform vec4 uDepthBox; uniform vec3 uShallow; uniform vec3 uShore;')
          .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 uv = (vWWorld.xz - uDepthBox.xy) / uDepthBox.zw;
  // (the texture's rows run with z; half a texel in so the edges sample the rim)
  float dr = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? 1.0 : texture2D(uDepth, uv).r;
  float dep = dr * dr * 8.0;
  float sh = 1.0 - smoothstep(0.4, 5.0, dep);
  vec3 sand = uShallow * vec3(1.12, 1.08, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, uShallow, sh);
  diffuseColor.rgb = mix(diffuseColor.rgb, sand, (1.0 - smoothstep(0.05, 0.5, dep)) * 0.35);
  // the waterline: the last centimetres of water show the wet sand under them, so the edge is soft, not a slab
  gShore = 1.0 - smoothstep(0.0, 0.32, dep);
  diffuseColor.rgb = mix(diffuseColor.rgb, uShore * vec3(0.78, 0.8, 0.8), gShore * 0.92);
}`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.55, gShore);`);
      }
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uHoleN = this.uniforms.uHoleN;
      shader.uniforms.uHoleA = this.uniforms.uHoleA;
      shader.uniforms.uHoleB = this.uniforms.uHoleB;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWWorld;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWWorld; uniform float uTime; float gShore = 0.0;
uniform int uHoleN; uniform vec4 uHoleA[${MAX_WATER_HOLES}]; uniform vec2 uHoleB[${MAX_WATER_HOLES}];
float wHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(wHash(i), wHash(i+vec2(1,0)), u.x), mix(wHash(i+vec2(0,1)), wHash(i+vec2(1,1)), u.x), u.y); }`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
for (int i = 0; i < ${MAX_WATER_HOLES}; i++) {
  if (i >= uHoleN) break;
  vec2 d = vWWorld.xz - uHoleA[i].xy;
  vec2 l = vec2(d.x * uHoleA[i].z - d.y * uHoleA[i].w, d.x * uHoleA[i].w + d.y * uHoleA[i].z);
  if (abs(l.x) < uHoleB[i].x && abs(l.y) < uHoleB[i].y) discard;
}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec2 p = vWWorld.xz;
  float e = 0.35;
  float t = uTime;
  float h0 = wNoise(p*0.35 + vec2(t*0.25, t*0.1)) + 0.5*wNoise(p*1.1 - vec2(t*0.4, t*0.3));
  float hx = wNoise((p+vec2(e,0.0))*0.35 + vec2(t*0.25, t*0.1)) + 0.5*wNoise((p+vec2(e,0.0))*1.1 - vec2(t*0.4, t*0.3));
  float hz = wNoise((p+vec2(0.0,e))*0.35 + vec2(t*0.25, t*0.1)) + 0.5*wNoise((p+vec2(0.0,e))*1.1 - vec2(t*0.4, t*0.3));
  float fadeW = 1.0 - smoothstep(150.0, 1500.0, length(vWWorld - cameraPosition));
  fadeW *= 1.0 - gShore * 0.85;
  vec3 wn = normalize(vec3((h0 - hx) * fadeW, e * 2.2, (h0 - hz) * fadeW));
  normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
}`);
    };
    this.mesh = new Mesh(new PlaneGeometry(size, size, 1, 1), m);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = level;
    this.mesh.renderOrder = -1;
    scene.add(this.mesh);
  }

  /** Sets the dry rectangles (see uniforms): at most MAX_WATER_HOLES, the rest ignored. */
  setHoles(holes: { x: number; z: number; yaw: number; hx: number; hz: number }[]): void {
    const n = Math.min(MAX_WATER_HOLES, holes.length);
    for (let i = 0; i < n; i++) {
      const h = holes[i];
      this.uniforms.uHoleA.value[i].set(h.x, h.z, Math.cos(h.yaw), Math.sin(h.yaw));
      this.uniforms.uHoleB.value[i].set(h.hx, h.hz);
    }
    this.uniforms.uHoleN.value = n;
  }

  update(dt: number, camera: Vector3): void {
    this.uniforms.uTime.value += dt;
    this.mesh.position.set(Math.round(camera.x / 50) * 50, this.level, Math.round(camera.z / 50) * 50);
  }
}
