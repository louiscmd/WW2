// The drawn surfaces of the static world (houses, walls, props), indexed for short ray casts.
//
// Collision boxes are a simplified copy of what is drawn: a facade box can sit a few centimetres (or a
// few decimetres, under a painted panel or behind a cylinder's curve) behind the visible surface, and a
// window's glass box covers the frame as well as the pane. A bullet mark placed on the box would then be
// hidden inside the drawn wall, or show a glass crack on a wooden frame. Decals ask this index where the
// bullet's line really meets the drawn geometry, within a few decimetres of the box hit.
//
// The builder registers every merged triangle range (and the instanced kit buildings) once, when the map
// is finished. Triangles are kept as references into the merged meshes' own position arrays (no copy),
// grouped in runs of up to 32 with a bounding box, binned in a 4 m grid on the ground plane. A query
// looks at the one to four cells round a short segment, so it costs a few dozen box tests and a few
// hundred triangle tests at most, whatever the size of the map.
import { BufferGeometry, Matrix4, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import type { ImpactMaterial } from './decals';

const CELL = 4;
const RUN = 32;

/** What a drawn material looks like it is made of (for the mark), or null when the name does not say. */
export function surfaceOf(m: MeshStandardMaterial | null | undefined, glassHex?: number): ImpactMaterial | null {
  if (!m) return null;
  const n = (m.name ?? '').toLowerCase();
  if (n.includes('glass') || n.includes('window_pane') || (glassHex !== undefined && !m.map && m.color.getHex() === glassHex)) return 'glass';
  if (m.transparent && m.opacity < 0.9) return 'glass';
  if (!n) return null;
  if (n.includes('wood') || n.includes('timber') || n.includes('plank') || n.includes('board') || n.includes('log') || n.includes('shingle')
    || n.includes('door') || n.includes('shutter') || n.includes('frame') || n.includes('thatch')) return 'wood';
  if (n.includes('textile') || n.includes('canvas') || n.includes('cloth')) return 'sandbag';
  if (n.includes('metal') || n.includes('iron') || n.includes('steel') || n.includes('zinc') || n.includes('tin') || n.includes('gutter')) return 'steel';
  if (n.includes('concrete') || n.includes('stone') || n.includes('granite') || n.includes('cement')) return 'concrete';
  if (n.includes('stove')) return 'concrete';
  if (n.includes('brick') || n.includes('plaster') || n.includes('render') || n.includes('stucco') || n.includes('tile') || n.includes('rubble')) return 'brick';
  if (n.includes('sandbag')) return 'sandbag';
  return null;
}

const SURF_CODES: (ImpactMaterial | null)[] = [null, 'glass', 'wood', 'steel', 'concrete', 'brick', 'sandbag'];
const codeOf = (s: ImpactMaterial | null): number => Math.max(0, SURF_CODES.indexOf(s));

interface Run {
  pos: ArrayLike<number>;
  index: ArrayLike<number> | null;
  /** First triangle and count. */
  t0: number;
  tn: number;
  /** Optional transform (instanced kit buildings: local part to world). */
  m: Matrix4 | null;
  surf: number;
  min: [number, number, number];
  max: [number, number, number];
  stamp: number;
}

export interface SurfaceHit {
  /** Distance along the segment from its start. */
  t: number;
  point: Vector3;
  /** Face normal, turned to face the segment's start. */
  normal: Vector3;
  /** What the drawn material is (null: not known from its name). */
  surface: ImpactMaterial | null;
}

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _e1 = new Vector3(), _e2 = new Vector3();
const _pv = new Vector3(), _tv = new Vector3(), _qv = new Vector3(), _n = new Vector3();

export class SurfaceIndex {
  private readonly runs: Run[] = [];
  private readonly grid = new Map<number, number[]>();
  private stampN = 0;
  /** Triangles indexed (for checks). */
  triangles = 0;

  /** The index of a scene (created on first use). */
  static of(scene: Object3D): SurfaceIndex {
    let s = scene.userData.surfaceIndex as SurfaceIndex | undefined;
    if (!s) scene.userData.surfaceIndex = s = new SurfaceIndex();
    return s;
  }

  static find(scene: Object3D): SurfaceIndex | null {
    return (scene.userData.surfaceIndex as SurfaceIndex | undefined) ?? null;
  }

  /**
   * Registers triangles [t0, t0 + tn) of a geometry already in world space (m null) or placed by m.
   * The arrays are referenced, not copied: they must not be replaced afterwards.
   */
  add(geom: BufferGeometry, t0: number, tn: number, surface: ImpactMaterial | null, m: Matrix4 | null = null): void {
    const pos = geom.getAttribute('position');
    if (!pos || tn <= 0) return;
    const index = geom.index ? geom.index.array : null;
    const arr = pos.array as ArrayLike<number>;
    const stride = (pos as unknown as { data?: { stride: number } }).data ? -1 : pos.itemSize;
    if (stride !== 3) return; // interleaved or unusual layouts are not indexed (none in the world kit)
    const surf = codeOf(surface);
    for (let s = t0; s < t0 + tn; s += RUN) {
      const n = Math.min(RUN, t0 + tn - s);
      const r: Run = { pos: arr, index, t0: s, tn: n, m, surf, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], stamp: 0 };
      for (let k = 0; k < n * 3; k++) {
        const vi = index ? index[(s * 3) + k] : s * 3 + k;
        _a.set(arr[vi * 3], arr[vi * 3 + 1], arr[vi * 3 + 2]);
        if (m) _a.applyMatrix4(m);
        r.min[0] = Math.min(r.min[0], _a.x); r.min[1] = Math.min(r.min[1], _a.y); r.min[2] = Math.min(r.min[2], _a.z);
        r.max[0] = Math.max(r.max[0], _a.x); r.max[1] = Math.max(r.max[1], _a.y); r.max[2] = Math.max(r.max[2], _a.z);
      }
      if (!Number.isFinite(r.min[0])) continue;
      const x0 = Math.floor(r.min[0] / CELL), x1 = Math.floor(r.max[0] / CELL);
      const z0 = Math.floor(r.min[2] / CELL), z1 = Math.floor(r.max[2] / CELL);
      // a run spread over a huge area (a long paving slab) goes in every cell it covers, up to a limit
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 4096) continue;
      const id = this.runs.length;
      this.runs.push(r);
      for (let x = x0; x <= x1; x++) {
        for (let z = z0; z <= z1; z++) {
          const key = (x + 32768) * 65536 + (z + 32768);
          let list = this.grid.get(key);
          if (!list) this.grid.set(key, (list = []));
          list.push(id);
        }
      }
      this.triangles += n;
    }
  }

  /**
   * First drawn triangle met by the segment from `from` along unit `dir` for `len` metres. frontOnly:
   * only faces turned towards the segment's start (their winding), else either side.
   */
  cast(from: Vector3, dir: Vector3, len: number, out: SurfaceHit, frontOnly = false): SurfaceHit | null {
    const stamp = ++this.stampN;
    const ex = from.x + dir.x * len, ez = from.z + dir.z * len;
    const x0 = Math.floor(Math.min(from.x, ex) / CELL), x1 = Math.floor(Math.max(from.x, ex) / CELL);
    const z0 = Math.floor(Math.min(from.z, ez) / CELL), z1 = Math.floor(Math.max(from.z, ez) / CELL);
    let best = len, found = false, surf = 0;
    const inv = [1 / dir.x, 1 / dir.y, 1 / dir.z], o = [from.x, from.y, from.z];
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const list = this.grid.get((x + 32768) * 65536 + (z + 32768));
        if (!list) continue;
        for (const id of list) {
          const r = this.runs[id];
          if (r.stamp === stamp) continue;
          r.stamp = stamp;
          // slab test against the run's box (padded a millimetre)
          let tmin = 0, tmax = best;
          let miss = false;
          for (let k = 0; k < 3 && !miss; k++) {
            let t1 = (r.min[k] - 0.001 - o[k]) * inv[k], t2 = (r.max[k] + 0.001 - o[k]) * inv[k];
            if (Number.isNaN(t1) || Number.isNaN(t2)) {
              if (o[k] < r.min[k] - 0.001 || o[k] > r.max[k] + 0.001) miss = true;
              continue;
            }
            if (t1 > t2) [t1, t2] = [t2, t1];
            tmin = Math.max(tmin, t1);
            tmax = Math.min(tmax, t2);
            if (tmin > tmax) miss = true;
          }
          if (miss) continue;
          for (let t = r.t0; t < r.t0 + r.tn; t++) {
            const ia = r.index ? r.index[t * 3] : t * 3, ib = r.index ? r.index[t * 3 + 1] : t * 3 + 1, ic = r.index ? r.index[t * 3 + 2] : t * 3 + 2;
            const p = r.pos;
            _a.set(p[ia * 3], p[ia * 3 + 1], p[ia * 3 + 2]);
            _b.set(p[ib * 3], p[ib * 3 + 1], p[ib * 3 + 2]);
            _c.set(p[ic * 3], p[ic * 3 + 1], p[ic * 3 + 2]);
            if (r.m) {
              _a.applyMatrix4(r.m);
              _b.applyMatrix4(r.m);
              _c.applyMatrix4(r.m);
            }
            // Moller-Trumbore, both sides
            _e1.subVectors(_b, _a);
            _e2.subVectors(_c, _a);
            _pv.crossVectors(dir, _e2);
            const det = _e1.dot(_pv);
            if (Math.abs(det) < 1e-12 || (frontOnly && det < 0)) continue;
            const id2 = 1 / det;
            _tv.subVectors(from, _a);
            const u = _tv.dot(_pv) * id2;
            if (u < 0 || u > 1) continue;
            _qv.crossVectors(_tv, _e1);
            const v = dir.dot(_qv) * id2;
            if (v < 0 || u + v > 1) continue;
            const d = _e2.dot(_qv) * id2;
            if (d < 0 || d >= best) continue;
            best = d;
            found = true;
            surf = r.surf;
            _n.crossVectors(_e1, _e2);
          }
        }
      }
    }
    if (!found) return null;
    const nl = _n.length();
    if (nl < 1e-12) return null;
    out.t = best;
    out.point.copy(from).addScaledVector(dir, best);
    out.normal.copy(_n).multiplyScalar(1 / nl);
    if (out.normal.dot(dir) > 0) out.normal.negate();
    out.surface = SURF_CODES[surf];
    return out;
  }

  /**
   * Whether the drawn surface through p (unit normal n, facing the viewer) carries on for radius r all
   * round: four probes at r along the face, each looking for a drawn face within `tol`
   * of the plane. A mark that passes does not hang over a window reveal, a board's edge or a roof's eave.
   */
  covers(p: Vector3, n: Vector3, r: number, tol = 0.04): boolean {
    tangents(n, _t1, _t2);
    for (let k = 0; k < 4; k++) {
      // right, up, left, down along the face
      const u = k === 0 ? r : k === 2 ? -r : 0, v = k === 1 ? r : k === 3 ? -r : 0;
      _probe.copy(p).addScaledVector(_t1, u).addScaledVector(_t2, v).addScaledVector(n, tol);
      _back.copy(n).negate();
      if (!this.cast(_probe, _back, tol * 2, _probeHit, false)) return false;
    }
    return true;
  }
}

const _t1 = new Vector3(), _t2 = new Vector3(), _probe = new Vector3(), _back = new Vector3();
const _probeHit: SurfaceHit = { t: 0, point: new Vector3(), normal: new Vector3(), surface: null };

/** Two unit vectors spanning the plane with normal n (t1 horizontal on walls). */
export function tangents(n: Vector3, t1: Vector3, t2: Vector3): void {
  if (Math.abs(n.y) > 0.9) t1.set(1, 0, 0);
  else t1.set(0, 1, 0);
  t1.cross(n).normalize();
  t2.crossVectors(n, t1);
}
