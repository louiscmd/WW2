// Grid navigation for ground AI (soldiers and tanks): obstacles are rasterised from the collision
// world, water and steep slopes are blocked, and A* finds paths that are then string-pulled.
import { CollisionWorld } from './collision';
import { walkFloor } from '../sim/terrain';

export interface NavPoint {
  x: number;
  z: number;
}

class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  clear(): void {
    this.keys.length = 0;
    this.vals.length = 0;
  }
  push(key: number, val: number): void {
    const k = this.keys, v = this.vals;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): number {
    const k = this.keys, v = this.vals;
    const top = v[0];
    const lastK = k.pop()!;
    const lastV = v.pop()!;
    if (k.length > 0) {
      let i = 0;
      const n = k.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lastK) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lastK;
      v[i] = lastV;
    }
    return top;
  }
}

export class NavGrid {
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  readonly minX: number;
  readonly minZ: number;
  /** 0 = free, 1 = blocked. */
  readonly blocked: Uint8Array;
  private readonly g: Float32Array;
  private readonly parent: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly closed: Uint32Array;
  private gen = 1;
  /** Cells carved through a doorway, with the door axis they belong to (waypoints snap onto it). */
  private readonly portal = new Map<number, { x: number; z: number; nx: number; nz: number }>();
  private readonly heap = new MinHeap();
  private readonly col: CollisionWorld;
  private readonly agentRadius: number;
  private readonly maxSlope: number;

  /** `area`: only this part of the map (a local battle on a very large map); default the whole terrain. */
  constructor(col: CollisionWorld, cell: number, agentRadius: number, maxSlope = 0.6, doorways: { x: number; z: number; nx: number; nz: number }[] = [],
    area?: { minX: number; maxX: number; minZ: number; maxZ: number }) {
    const t = area ?? col.terrain;
    this.col = col;
    this.agentRadius = agentRadius;
    this.maxSlope = maxSlope;
    this.cell = cell;
    this.minX = t.minX;
    this.minZ = t.minZ;
    this.cols = Math.floor((t.maxX - t.minX) / cell);
    this.rows = Math.floor((t.maxZ - t.minZ) / cell);
    const n = this.cols * this.rows;
    this.blocked = new Uint8Array(n);
    this.g = new Float32Array(n);
    this.parent = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        const x = this.minX + (i + 0.5) * cell, z = this.minZ + (j + 0.5) * cell;
        const h = col.heightAt(x, z);
        if (h < walkFloor(col.terrain, 0.15)) {
          // water, unless a deck (bridge, jetty) lies just above it to walk on
          const deck = col.groundAt(x, z, col.terrain.waterLevel + 2.5, 0);
          if (deck < col.terrain.waterLevel + 0.5) this.blocked[j * this.cols + i] = 1;
          continue;
        }
        const nrm = col.normalAt(x, z);
        if (nrm.y < 1 - maxSlope * 0.5) this.blocked[j * this.cols + i] = 1;
      }
    }
    for (const c of col.colliders) {
      if (!c.solid) continue;
      const ground = col.heightAt(c.cx, c.cz);
      if (c.cy + c.hy < ground + 0.45) continue; // low enough to step over
      if (c.cy - c.hy > ground + 1.85) continue; // overhead: roofs, lintels (a soldier is 1.75 m tall)
      const r = Math.hypot(c.hx, c.hz) + agentRadius + cell * 0.3;
      const i0 = Math.max(0, Math.floor((c.cx - r - this.minX) / cell)), i1 = Math.min(this.cols - 1, Math.floor((c.cx + r - this.minX) / cell));
      const j0 = Math.max(0, Math.floor((c.cz - r - this.minZ) / cell)), j1 = Math.min(this.rows - 1, Math.floor((c.cz + r - this.minZ) / cell));
      // 3 x 3 samples per cell (spacing <= 0.4 cell): a thin wall between cell centres still blocks.
      const o = cell * 0.3;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * this.cols + i;
          if (this.blocked[k]) continue;
          const x = this.minX + (i + 0.5) * cell, z = this.minZ + (j + 0.5) * cell;
          hit: for (let sz = -1; sz <= 1; sz++) {
            for (let sx = -1; sx <= 1; sx++) {
              if (col.pointInBoxXZ(c, x + sx * o, z + sz * o, agentRadius)) {
                this.blocked[k] = 1;
                break hit;
              }
            }
          }
        }
      }
    }
    this.carve(doorways);
  }

  /**
   * Works the cells of a rectangle out again after the colliders there changed (a wall blown away): water and slope
   * as at the start, then every solid collider near each cell (removed ones are gone from the collision hash).
   */
  reopen(minX: number, maxX: number, minZ: number, maxZ: number): void {
    const col = this.col, cell = this.cell, o = cell * 0.3;
    const i0 = Math.max(0, Math.floor((minX - this.minX) / cell)), i1 = Math.min(this.cols - 1, Math.floor((maxX - this.minX) / cell));
    const j0 = Math.max(0, Math.floor((minZ - this.minZ) / cell)), j1 = Math.min(this.rows - 1, Math.floor((maxZ - this.minZ) / cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * this.cols + i;
        const x = this.minX + (i + 0.5) * cell, z = this.minZ + (j + 0.5) * cell;
        let blocked = 0;
        const h = col.heightAt(x, z);
        if (h < walkFloor(col.terrain, 0.15)) blocked = col.groundAt(x, z, col.terrain.waterLevel + 2.5, 0) < col.terrain.waterLevel + 0.5 ? 1 : 0;
        else if (col.normalAt(x, z).y < 1 - this.maxSlope * 0.5) blocked = 1;
        if (!blocked) {
          const r = this.agentRadius + cell;
          col.forEachNear(x - r - 8, x + r + 8, z - r - 8, z + r + 8, (c) => {
            if (blocked || !c.solid) return;
            const ground = col.heightAt(c.cx, c.cz);
            if (c.cy + c.hy < ground + 0.45 || c.cy - c.hy > ground + 1.85) return;
            for (let sz = -1; sz <= 1 && !blocked; sz++) {
              for (let sx = -1; sx <= 1; sx++) {
                if (col.pointInBoxXZ(c, x + sx * o, z + sz * o, this.agentRadius)) {
                  blocked = 1;
                  break;
                }
              }
            }
          });
        }
        this.blocked[k] = blocked;
      }
    }
  }

  /** Keeps a corridor open through each doorway, from 3 m inside to 3 m outside. */
  private carve(doorways: { x: number; z: number; nx: number; nz: number }[]): void {
    for (const d of doorways) {
      for (let t = -3; t <= 3; t += this.cell * 0.25) {
        const k = this.idx(d.x + d.nx * t, d.z + d.nz * t);
        if (k < 0) continue;
        this.blocked[k] = 0;
        this.portal.set(k, d);
      }
    }
  }

  idx(x: number, z: number): number {
    const i = Math.floor((x - this.minX) / this.cell), j = Math.floor((z - this.minZ) / this.cell);
    if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) return -1;
    return j * this.cols + i;
  }

  isFree(x: number, z: number): boolean {
    const k = this.idx(x, z);
    return k >= 0 && this.blocked[k] === 0;
  }

  /** Like isFree, but inside a doorway cell only the narrow lane along the door axis counts. */
  private passable(x: number, z: number): boolean {
    const k = this.idx(x, z);
    if (k < 0 || this.blocked[k] !== 0) return false;
    const d = this.portal.get(k);
    if (!d) return true;
    return Math.abs((x - d.x) * d.nz - (z - d.z) * d.nx) < 0.3;
  }

  /** Nearest free cell centre within a search radius (in cells). */
  nearestFree(x: number, z: number, radius = 8): NavPoint | null {
    if (this.isFree(x, z)) return { x, z };
    for (let r = 1; r <= radius; r++) {
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const px = x + di * this.cell, pz = z + dj * this.cell;
          if (this.isFree(px, pz)) return { x: px, z: pz };
        }
      }
    }
    return null;
  }

  private center(k: number): NavPoint {
    const i = k % this.cols, j = Math.floor(k / this.cols);
    const x = this.minX + (i + 0.5) * this.cell, z = this.minZ + (j + 0.5) * this.cell;
    const d = this.portal.get(k);
    if (!d) return { x, z };
    // project onto the door axis so the waypoint lies in the opening, not in the wall beside it
    const t = Math.max(-3, Math.min(3, (x - d.x) * d.nx + (z - d.z) * d.nz));
    return { x: d.x + d.nx * t, z: d.z + d.nz * t };
  }

  /** True if a straight walk between two points crosses only free cells. */
  walkable(a: NavPoint, b: NavPoint): boolean {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.ceil(d / (this.cell * 0.4));
    for (let s = 0; s <= steps; s++) {
      const t = s / Math.max(1, steps);
      if (!this.passable(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
    }
    return true;
  }

  /** A* search; returns a string-pulled list of waypoints (excluding the start) or null. */
  findPath(from: NavPoint, to: NavPoint, maxExpand = 60000): NavPoint[] | null {
    const s0 = this.nearestFree(from.x, from.z);
    const t0 = this.nearestFree(to.x, to.z);
    if (!s0 || !t0) return null;
    const start = this.idx(s0.x, s0.z), goal = this.idx(t0.x, t0.z);
    if (start < 0 || goal < 0) return null;
    const gen = ++this.gen;
    const cols = this.cols;
    const gi = goal % cols, gj = Math.floor(goal / cols);
    const h = (k: number): number => {
      const dx = Math.abs((k % cols) - gi), dz = Math.abs(Math.floor(k / cols) - gj);
      return (Math.max(dx, dz) + 0.414 * Math.min(dx, dz)) * 1.2;
    };
    this.heap.clear();
    this.g[start] = 0;
    this.stamp[start] = gen;
    this.parent[start] = -1;
    this.heap.push(h(start), start);
    let expanded = 0;
    let best = start, bestH = h(start);
    while (this.heap.size > 0 && expanded < maxExpand) {
      const cur = this.heap.pop();
      if (this.closed[cur] === gen) continue;
      this.closed[cur] = gen;
      expanded++;
      const hc = h(cur);
      if (hc < bestH) {
        bestH = hc;
        best = cur;
      }
      if (cur === goal) break;
      const ci = cur % cols, cj = Math.floor(cur / cols);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (di === 0 && dj === 0) continue;
          const ni = ci + di, nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= cols || nj >= this.rows) continue;
          const nk = nj * cols + ni;
          if (this.blocked[nk]) continue;
          if (di !== 0 && dj !== 0 && (this.blocked[cj * cols + ni] || this.blocked[nj * cols + ci])) continue;
          const ng = this.g[cur] + (di !== 0 && dj !== 0 ? 1.414 : 1);
          if (this.stamp[nk] === gen && ng >= this.g[nk]) continue;
          this.stamp[nk] = gen;
          this.g[nk] = ng;
          this.parent[nk] = cur;
          this.heap.push(ng + h(nk), nk);
        }
      }
    }
    const end = this.closed[goal] === gen ? goal : best;
    const raw: NavPoint[] = [];
    for (let k = end; k !== -1 && raw.length < 20000; k = this.parent[k]) raw.push(this.center(k));
    raw.reverse();
    // the exact point asked for when a man can stand there, else the nearest free spot the search went to
    // (a goal inside a wall or a minefield must not become the last waypoint)
    if (end === goal) raw[raw.length - 1] = { x: t0.x, z: t0.z };
    // String pulling (greedy, linear in path length).
    const out: NavPoint[] = [];
    let anchor: NavPoint = { x: from.x, z: from.z };
    for (let j = 1; j < raw.length; j++) {
      if (!this.walkable(anchor, raw[j])) {
        anchor = raw[j - 1];
        out.push(anchor);
      }
    }
    if (raw.length) out.push(raw[raw.length - 1]);
    return out;
  }
}
