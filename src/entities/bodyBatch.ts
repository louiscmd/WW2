// The fallen, drawn cheaply: bodies stay for the whole battle, so their cost to draw must not grow with
// their number.
//
// A body at rest (Soldier.freezeBody) is still a skinned figure of eight or so meshes (the far level of
// detail, helmet, pack, bread bag) plus the weapon beside it: eight draw calls and eight skinned vertex
// passes, every frame, for something that never moves again. Beyond a few metres from the camera it is
// therefore baked once into a plain static geometry in world space (positions from the final bone pose,
// colours taken from the materials and their textures at each vertex), and the baked bodies of one 48 m
// tile of ground are drawn together as one mesh with one shared material. A hundred bodies spread over a
// town are then a handful of draw calls; a tile beyond the body draw distance is not drawn at all.
// Close to the camera the body is shown as the real figure again (full detail, textures, the stains on it).
import {
  BufferAttribute, BufferGeometry, Color, Mesh, MeshStandardMaterial, Object3D, Scene, SkinnedMesh, SRGBColorSpace, Texture,
  Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const TILE = 48;

// ---------------------------------------------------------------------------------------------
// Baking

interface Sampler { d: Uint8ClampedArray; w: number; h: number }
const samplers = new WeakMap<Texture, Sampler | null>();
const SRGB_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) SRGB_TO_LINEAR[i] = new Color().setRGB(i / 255, 0, 0, SRGBColorSpace).r;

/** A small copy of a texture's pixels for colour look-ups (null where there is no DOM or no image). */
function samplerOf(t: Texture): Sampler | null {
  if (samplers.has(t)) return samplers.get(t)!;
  let s: Sampler | null = null;
  try {
    const img = t.image as (CanvasImageSource & { width: number; height: number }) | undefined;
    if (img && img.width > 0 && typeof document !== 'undefined') {
      const w = Math.min(128, img.width), h = Math.min(128, img.height);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (g) {
        g.drawImage(img, 0, 0, w, h);
        s = { d: g.getImageData(0, 0, w, h).data, w, h };
      }
    }
  } catch {
    s = null;
  }
  samplers.set(t, s);
  return s;
}

const _v = new Vector3(), _uv = new Vector2(), _col = new Color();

/**
 * One static, vertex-coloured, world-space copy of the visible skinned meshes under `figure` in their
 * current pose. Returns null when there is nothing to bake.
 */
export function bakeFigure(figure: Object3D): BufferGeometry | null {
  const parts: BufferGeometry[] = [];
  figure.traverseVisible((o) => {
    const sm = o as SkinnedMesh;
    if (!sm.isSkinnedMesh) return;
    const src = sm.geometry;
    const pos = src.getAttribute('position');
    if (!pos) return;
    const uv = src.getAttribute('uv');
    const mat = (Array.isArray(sm.material) ? sm.material[0] : sm.material) as MeshStandardMaterial;
    const map = mat.map ?? null;
    const smp = map && uv ? samplerOf(map) : null;
    const n = pos.count;
    const P = new Float32Array(n * 3), C = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      sm.getVertexPosition(i, _v); // morphs and skinning, in the mesh's frame
      _v.applyMatrix4(sm.matrixWorld);
      P[i * 3] = _v.x;
      P[i * 3 + 1] = _v.y;
      P[i * 3 + 2] = _v.z;
      _col.copy(mat.color);
      if (smp && map && uv) {
        _uv.set(uv.getX(i), uv.getY(i));
        map.transformUv(_uv);
        const px = Math.min(smp.w - 1, Math.max(0, Math.floor(_uv.x * smp.w)));
        const py = Math.min(smp.h - 1, Math.max(0, Math.floor(_uv.y * smp.h)));
        const k = (py * smp.w + px) * 4;
        _col.r *= SRGB_TO_LINEAR[smp.d[k]];
        _col.g *= SRGB_TO_LINEAR[smp.d[k + 1]];
        _col.b *= SRGB_TO_LINEAR[smp.d[k + 2]];
      }
      C[i * 3] = _col.r;
      C[i * 3 + 1] = _col.g;
      C[i * 3 + 2] = _col.b;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(P, 3));
    g.setAttribute('color', new BufferAttribute(C, 3));
    if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>));
    else {
      const idx = new Array<number>(n);
      for (let i = 0; i < n; i++) idx[i] = i;
      g.setIndex(idx);
    }
    g.computeVertexNormals();
    parts.push(g);
  });
  if (!parts.length) return null;
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (merged !== parts[0]) for (const p of parts) p.dispose();
  return merged;
}

// ---------------------------------------------------------------------------------------------
// Tiles

interface Tile {
  cx: number;
  cz: number;
  items: Map<object, BufferGeometry>;
  mesh: Mesh | null;
  dirty: boolean;
}

export class BodyBatches {
  private readonly tiles = new Map<number, Tile>();
  private readonly owner = new Map<object, Tile>();
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });

  constructor(private readonly scene: Scene) {
    this.material.name = 'fallen_baked';
  }

  /** Bodies drawn by the tiles. */
  get count(): number {
    return this.owner.size;
  }

  /** Tiles drawn last update (for checks). */
  drawn = 0;

  has(key: object): boolean {
    return this.owner.has(key);
  }

  /** Adds a baked body (the geometry is owned by the caller, who keeps it for later re-adds). */
  add(key: object, geom: BufferGeometry, x: number, z: number): void {
    if (this.owner.has(key)) return;
    const ix = Math.floor(x / TILE), iz = Math.floor(z / TILE);
    const k = (ix + 32768) * 65536 + (iz + 32768);
    let t = this.tiles.get(k);
    if (!t) this.tiles.set(k, (t = { cx: (ix + 0.5) * TILE, cz: (iz + 0.5) * TILE, items: new Map(), mesh: null, dirty: false }));
    t.items.set(key, geom);
    t.dirty = true;
    this.owner.set(key, t);
  }

  remove(key: object): void {
    const t = this.owner.get(key);
    if (!t) return;
    this.owner.delete(key);
    t.items.delete(key);
    t.dirty = true;
  }

  /** Rebuilds the tiles that changed and draws those within `range` of the camera. */
  update(cam: Vector3, range: number): void {
    const reach = range + TILE * 0.71;
    this.drawn = 0;
    for (const t of this.tiles.values()) {
      if (t.dirty) this.rebuild(t);
      if (!t.mesh) continue;
      t.mesh.visible = Math.hypot(t.cx - cam.x, t.cz - cam.z) < reach;
      if (t.mesh.visible) this.drawn++;
    }
  }

  private rebuild(t: Tile): void {
    t.dirty = false;
    if (t.mesh) {
      t.mesh.removeFromParent();
      t.mesh.geometry.dispose();
      t.mesh = null;
    }
    if (!t.items.size) return;
    const geoms = [...t.items.values()];
    const merged = mergeGeometries(geoms, false);
    if (!merged) return;
    merged.computeBoundingSphere();
    const m = new Mesh(merged, this.material);
    m.name = 'fallen';
    m.castShadow = false; // only bodies near the camera cast shadows, and those are drawn as figures
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    this.scene.add(m);
    t.mesh = m;
  }

  dispose(): void {
    for (const t of this.tiles.values()) {
      t.mesh?.removeFromParent();
      t.mesh?.geometry.dispose();
    }
    this.tiles.clear();
    this.owner.clear();
    this.material.dispose();
  }
}
