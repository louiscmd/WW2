// Static collision world: terrain heightfield + yaw-rotated boxes in a spatial hash.
// Provides ray casts (bullets, line of sight), soldier movement resolution and box overlap tests.
import { Vector3 } from 'three';
import type { SurfaceMaterial } from '../sim/ballistics';
import type { TerrainDef } from '../sim/terrain';

export interface Collider {
  id: number;
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
  yaw: number;
  cos: number;
  sin: number;
  material: SurfaceMaterial;
  /** Blocks soldier/vehicle movement (false for foliage). */
  solid: boolean;
  /** Blocks AI line of sight. */
  opaque: boolean;
  /** Taken out of the world (a shattered window, a wall box replaced by the pieces round a breach). */
  removed?: boolean;
}

export interface RayHit {
  distance: number;
  point: Vector3;
  normal: Vector3;
  /** Thickness of the object along the ray (m), for penetration. */
  thickness: number;
  material: SurfaceMaterial;
  collider: Collider | null;
  terrain: boolean;
  water: boolean;
}

const HASH = 16;
/** Materials a tank can roll over or crush when they are low enough (sandbag piles, fences, timber, earth). */
const CRUSHABLE = new Set<SurfaceMaterial>(['sandbag', 'wood', 'earth', 'sand', 'foliage']);

export class CollisionWorld {
  readonly terrain: TerrainDef;
  readonly cols: number;
  readonly rows: number;
  readonly cell: number;
  readonly heights: Float32Array;
  readonly colliders: Collider[] = [];
  private readonly hash = new Map<number, number[]>();
  /**
   * Steepest rise of the height grid (m per m, over its triangles), for the terrain march of raycast: a ray this
   * far above the ground can skip ahead. Infinite (no skipping) until measureSlope() runs once the map is built.
   */
  private maxSlope = Infinity;

  constructor(terrain: TerrainDef) {
    this.terrain = terrain;
    this.cell = terrain.cell;
    this.cols = Math.round((terrain.maxX - terrain.minX) / this.cell) + 1;
    this.rows = Math.round((terrain.maxZ - terrain.minZ) / this.cell) + 1;
    this.heights = new Float32Array(this.cols * this.rows);
    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        this.heights[j * this.cols + i] = terrain.height(terrain.minX + i * this.cell, terrain.minZ + j * this.cell);
      }
    }
  }

  /** Measures the steepest slope of the height grid (call when the ground is built; craters keep it up to date). */
  measureSlope(): void {
    this.maxSlope = 0;
    this.slopeIn(0, this.cols - 1, 0, this.rows - 1);
  }

  /** Raises maxSlope to the steepest triangle of the cells i0..i1, j0..j1. */
  private slopeIn(i0: number, i1: number, j0: number, j1: number): void {
    const H = this.heights, C = this.cols;
    let m = this.maxSlope;
    for (let j = Math.max(0, j0); j < Math.min(this.rows - 1, j1 + 1); j++) {
      for (let i = Math.max(0, i0); i < Math.min(C - 1, i1 + 1); i++) {
        const h00 = H[j * C + i], h10 = H[j * C + i + 1], h01 = H[(j + 1) * C + i], h11 = H[(j + 1) * C + i + 1];
        // the two triangles of the cell (split 00-11, as heightAt): their gradients
        const a = Math.hypot(h10 - h00, h11 - h10), b = Math.hypot(h11 - h01, h01 - h00);
        if (a > m) m = a;
        if (b > m) m = b;
      }
    }
    this.maxSlope = Math.max(this.maxSlope, m / this.cell);
  }

  /**
   * A shell crater in the height grid: a bowl `depth` deep and `radius` across with a low rim of thrown-up earth.
   * Ground above the sea stays above it (a bowl dug below the water plane would show the flat sea through the sand),
   * so on the low wet flat the crater is only as deep as the ground allows. Returns the radius it changed.
   */
  crater(x: number, z: number, radius: number, depth: number): number {
    const rim = radius * 1.5;
    const floor = this.terrain.waterLevel + 0.12;
    this.modifyHeight(x, z, rim, (h, d) => {
      if (d < radius) {
        const dug = h - depth * (1 - (d / radius) ** 2);
        return h > floor ? Math.max(dug, floor) : h;
      }
      return h + depth * 0.25 * (1 - (d - radius) / (rim - radius));
    });
    return rim;
  }

  /** Lowers or raises the heightfield in a disc (craters, flattened building pads). */
  modifyHeight(x: number, z: number, radius: number, fn: (h: number, d: number) => number): void {
    const t = this.terrain;
    const i0 = Math.max(0, Math.floor((x - radius - t.minX) / this.cell));
    const i1 = Math.min(this.cols - 1, Math.ceil((x + radius - t.minX) / this.cell));
    const j0 = Math.max(0, Math.floor((z - radius - t.minZ) / this.cell));
    const j1 = Math.min(this.rows - 1, Math.ceil((z + radius - t.minZ) / this.cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(t.minX + i * this.cell - x, t.minZ + j * this.cell - z);
        if (d <= radius) this.heights[j * this.cols + i] = fn(this.heights[j * this.cols + i], d);
      }
    }
    if (Number.isFinite(this.maxSlope)) this.slopeIn(i0 - 1, i1, j0 - 1, j1);
  }

  heightAt(x: number, z: number): number {
    const t = this.terrain;
    const fx = (x - t.minX) / this.cell;
    const fz = (z - t.minZ) / this.cell;
    const i = Math.max(0, Math.min(this.cols - 2, Math.floor(fx)));
    const j = Math.max(0, Math.min(this.rows - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - i));
    const tz = Math.max(0, Math.min(1, fz - j));
    const h00 = this.heights[j * this.cols + i];
    const h10 = this.heights[j * this.cols + i + 1];
    const h01 = this.heights[(j + 1) * this.cols + i];
    const h11 = this.heights[(j + 1) * this.cols + i + 1];
    // Match the render mesh triangulation (diagonal from 00 to 11).
    if (tx >= tz) return h00 + (h10 - h00) * tx + (h11 - h10) * tz;
    return h00 + (h11 - h01) * tx + (h01 - h00) * tz;
  }

  normalAt(x: number, z: number, out = new Vector3()): Vector3 {
    const e = this.cell * 0.5;
    const hl = this.heightAt(x - e, z), hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e), hu = this.heightAt(x, z + e);
    return out.set(hl - hr, 2 * e, hd - hu).normalize();
  }

  /** Ground height including walkable box tops below `maxY` (for standing on bunkers, crates, bridges). */
  groundAt(x: number, z: number, maxY: number, radius = 0.3): number {
    let g = this.heightAt(x, z);
    this.forEachNear(x - radius, x + radius, z - radius, z + radius, (c) => {
      if (!c.solid) return;
      const top = c.cy + c.hy;
      if (top > g && top <= maxY && this.pointInBoxXZ(c, x, z, radius * 0.5)) g = top;
    });
    return g;
  }

  isWater(x: number, z: number): boolean {
    return this.heightAt(x, z) < this.terrain.waterLevel - 0.3;
  }

  addBox(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, yaw: number, material: SurfaceMaterial,
    solid = true, opaque = true): Collider {
    const c: Collider = { id: this.colliders.length, cx, cy, cz, hx, hy, hz, yaw, cos: Math.cos(yaw), sin: Math.sin(yaw), material, solid, opaque };
    this.colliders.push(c);
    const r = Math.hypot(hx, hz);
    const i0 = Math.floor((cx - r) / HASH), i1 = Math.floor((cx + r) / HASH);
    const j0 = Math.floor((cz - r) / HASH), j1 = Math.floor((cz + r) / HASH);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = this.key(i, j);
        let list = this.hash.get(k);
        if (!list) this.hash.set(k, (list = []));
        list.push(c.id);
      }
    }
    return c;
  }

  /** Takes a box out of the world: nothing meets it any more (its entry in `colliders` stays, marked removed). */
  removeBox(c: Collider): void {
    if (c.removed) return;
    c.removed = true;
    c.solid = false;
    c.opaque = false;
    const r = Math.hypot(c.hx, c.hz);
    const i0 = Math.floor((c.cx - r) / HASH), i1 = Math.floor((c.cx + r) / HASH);
    const j0 = Math.floor((c.cz - r) / HASH), j1 = Math.floor((c.cz + r) / HASH);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const list = this.hash.get(this.key(i, j));
        const k = list ? list.indexOf(c.id) : -1;
        if (k >= 0) list!.splice(k, 1);
      }
    }
  }

  private key(i: number, j: number): number {
    return (i + 4096) * 8192 + (j + 4096);
  }

  private stamp = 1;
  private readonly visited: number[] = [];

  forEachNear(minX: number, maxX: number, minZ: number, maxZ: number, fn: (c: Collider) => void): void {
    const stamp = ++this.stamp;
    const i0 = Math.floor(minX / HASH), i1 = Math.floor(maxX / HASH);
    const j0 = Math.floor(minZ / HASH), j1 = Math.floor(maxZ / HASH);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const list = this.hash.get(this.key(i, j));
        if (!list) continue;
        for (const id of list) {
          if (this.visited[id] === stamp) continue;
          this.visited[id] = stamp;
          fn(this.colliders[id]);
        }
      }
    }
  }

  /** Local box coordinates of a world point. */
  private toLocal(c: Collider, x: number, z: number): [number, number] {
    const dx = x - c.cx, dz = z - c.cz;
    return [dx * c.cos - dz * c.sin, dx * c.sin + dz * c.cos];
  }

  pointInBoxXZ(c: Collider, x: number, z: number, margin = 0): boolean {
    const [lx, lz] = this.toLocal(c, x, z);
    return Math.abs(lx) <= c.hx + margin && Math.abs(lz) <= c.hz + margin;
  }

  /**
   * Ray against one oriented box. Returns entry distance, exit distance and entry normal (world).
   * Box rotation: local = R(yaw) * (world - centre), with R rotating about +Y.
   */
  rayBox(c: Collider, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number):
    { tmin: number; tmax: number; nx: number; ny: number; nz: number } | null {
    const lox = (ox - c.cx) * c.cos - (oz - c.cz) * c.sin;
    const loz = (ox - c.cx) * c.sin + (oz - c.cz) * c.cos;
    const loy = oy - c.cy;
    const ldx = dx * c.cos - dz * c.sin;
    const ldz = dx * c.sin + dz * c.cos;
    const ldy = dy;
    let tmin = -Infinity, tmax = Infinity;
    let axis = 0, sign = 0;
    const slab = (o: number, d: number, h: number, ax: number): boolean => {
      if (Math.abs(d) < 1e-9) return o >= -h && o <= h;
      let t1 = (-h - o) / d, t2 = (h - o) / d;
      let s = -1;
      if (t1 > t2) {
        const tt = t1;
        t1 = t2;
        t2 = tt;
        s = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        axis = ax;
        sign = s;
      }
      if (t2 < tmax) tmax = t2;
      return tmin <= tmax;
    };
    if (!slab(lox, ldx, c.hx, 0) || !slab(loy, ldy, c.hy, 1) || !slab(loz, ldz, c.hz, 2)) return null;
    if (tmax < 0) return null;
    // local normal
    let lnx = 0, lny = 0, lnz = 0;
    if (axis === 0) lnx = sign;
    else if (axis === 1) lny = sign;
    else lnz = sign;
    // rotate back: world = R(-yaw) * local
    const nx = lnx * c.cos + lnz * c.sin;
    const nz = -lnx * c.sin + lnz * c.cos;
    return { tmin, tmax, nx, ny: lny, nz };
  }

  /** Ray cast against boxes, terrain and (optionally) the water surface. dir must be normalised. */
  raycast(origin: Vector3, dir: Vector3, maxDist: number, opts: { opaqueOnly?: boolean; water?: boolean } = {}): RayHit | null {
    let best: RayHit | null = null;
    let bestT = maxDist;
    // Boxes: sample the hash cells along the ray.
    const stamp = ++this.stamp;
    const step = HASH * 0.5;
    const n = Math.ceil(maxDist / step) + 1;
    let lastKey = NaN, lastI = NaN, lastJ = NaN;
    for (let s = 0; s <= n; s++) {
      const t = Math.min(s * step, maxDist);
      if (t > bestT + HASH) break;
      const px = origin.x + dir.x * t, pz = origin.z + dir.z * t;
      const ci = Math.floor(px / HASH), cj = Math.floor(pz / HASH);
      // the samples are half a cell apart: a sample in the same cell as the last has the same neighbourhood
      if (ci === lastI && cj === lastJ) continue;
      lastI = ci;
      lastJ = cj;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const k = this.key(ci + di, cj + dj);
          if (k === lastKey) continue;
          const list = this.hash.get(k);
          if (!list) continue;
          for (const id of list) {
            if (this.visited[id] === stamp) continue;
            this.visited[id] = stamp;
            const c = this.colliders[id];
            if (opts.opaqueOnly && !c.opaque) continue;
            const r = this.rayBox(c, origin.x, origin.y, origin.z, dir.x, dir.y, dir.z);
            if (!r) continue;
            const tEnter = Math.max(0, r.tmin);
            if (tEnter < bestT) {
              bestT = tEnter;
              best = {
                distance: tEnter,
                point: new Vector3(origin.x + dir.x * tEnter, origin.y + dir.y * tEnter, origin.z + dir.z * tEnter),
                normal: new Vector3(r.nx, r.ny, r.nz),
                thickness: r.tmax - tEnter,
                material: c.material,
                collider: c,
                terrain: false,
                water: false,
              };
            }
          }
        }
      }
      lastKey = this.key(ci, cj);
    }
    // Terrain: march then refine.
    const tStep = Math.max(0.5, this.cell * 0.5);
    let prevT = 0;
    let prevAbove = origin.y - this.heightAt(origin.x, origin.z);
    const water = opts.water ?? false;
    const wl = this.terrain.waterLevel;
    // (steps grow with the height above the ground: the ground cannot rise faster than maxSlope, so a ray well
    // clear of it skips ahead; a ray skimming the ground still goes in steps of half a cell)
    const climb = (this.maxSlope * 1.05 + 0.05) * Math.hypot(dir.x, dir.z) + Math.max(0, -dir.y);
    let skip = 0;
    for (let t = tStep; t <= bestT + tStep; t += Math.max(tStep, skip)) {
      const tt = Math.min(t, bestT);
      const x = origin.x + dir.x * tt, y = origin.y + dir.y * tt, z = origin.z + dir.z * tt;
      const ground = this.heightAt(x, z);
      const surface = water ? Math.max(ground, wl) : ground;
      const above = y - surface;
      if (above < 0) {
        let lo = prevT, hi = tt;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) * 0.5;
          const mx = origin.x + dir.x * mid, mz = origin.z + dir.z * mid;
          const g = water ? Math.max(this.heightAt(mx, mz), wl) : this.heightAt(mx, mz);
          if (origin.y + dir.y * mid - g < 0) hi = mid;
          else lo = mid;
        }
        if (hi < bestT) {
          const p = new Vector3(origin.x + dir.x * hi, origin.y + dir.y * hi, origin.z + dir.z * hi);
          const isWater = water && wl > this.heightAt(p.x, p.z);
          best = {
            distance: hi, point: p, normal: isWater ? new Vector3(0, 1, 0) : this.normalAt(p.x, p.z),
            thickness: 999, material: isWater ? 'water' : 'earth', collider: null, terrain: !isWater, water: isWater,
          };
        }
        break;
      }
      prevAbove = above;
      prevT = tt;
      skip = climb > 1e-3 && above > 0 ? (above * 0.9) / climb : 0;
      if (tt >= bestT) break;
    }
    void prevAbove;
    return best;
  }

  /** True if nothing opaque blocks the segment a->b. */
  lineOfSight(a: Vector3, b: Vector3): boolean {
    const d = b.clone().sub(a);
    const len = d.length();
    if (len < 0.01) return true;
    d.multiplyScalar(1 / len);
    const hit = this.raycast(a, d, len - 0.3, { opaqueOnly: true });
    return hit === null;
  }

  /**
   * Pushes a vertical cylinder (soldier) out of solid boxes. Mutates pos (feet position).
   * Boxes whose top is within stepHeight of the feet are stepped onto instead.
   */
  resolveCylinder(pos: Vector3, radius: number, height: number, stepHeight: number): void {
    this.forEachNear(pos.x - radius - 1, pos.x + radius + 1, pos.z - radius - 1, pos.z + radius + 1, (c) => {
      if (!c.solid) return;
      const bottom = c.cy - c.hy, top = c.cy + c.hy;
      if (top <= pos.y + stepHeight || bottom >= pos.y + height) return;
      const [lx, lz] = this.toLocal(c, pos.x, pos.z);
      const qx = Math.max(-c.hx, Math.min(c.hx, lx));
      const qz = Math.max(-c.hz, Math.min(c.hz, lz));
      let ddx = lx - qx, ddz = lz - qz;
      let d2 = ddx * ddx + ddz * ddz;
      if (d2 >= radius * radius) return;
      let pushX: number, pushZ: number;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pushX = (ddx / d) * (radius - d);
        pushZ = (ddz / d) * (radius - d);
      } else {
        // Centre inside the box: push out along the shallowest axis.
        const ex = c.hx - Math.abs(lx), ez = c.hz - Math.abs(lz);
        if (ex < ez) {
          pushX = Math.sign(lx || 1) * (ex + radius);
          pushZ = 0;
        } else {
          pushX = 0;
          pushZ = Math.sign(lz || 1) * (ez + radius);
        }
        ddx = pushX;
        ddz = pushZ;
        d2 = 1;
      }
      // local -> world
      pos.x += pushX * c.cos + pushZ * c.sin;
      pos.z += -pushX * c.sin + pushZ * c.cos;
    });
  }

  /**
   * Oriented rectangle (vehicle footprint) overlap test against solid boxes in its height range.
   * `climbTop`: soft obstacles (sandbags, timber, fences, earth) whose top is at or below this height do
   * not block: a tank rolls over them like terrain (groundAt lifts the hull onto them).
   */
  overlapsFootprint(cx: number, cz: number, hx: number, hz: number, yaw: number, y0: number, y1: number, ignoreThin = false,
    climbTop = -Infinity): Collider | null {
    const r = Math.hypot(hx, hz);
    let found: Collider | null = null;
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    const axesA: [number, number][] = [[ca, -sa], [sa, ca]];
    this.forEachNear(cx - r, cx + r, cz - r, cz + r, (c) => {
      if (found || !c.solid) return;
      if (ignoreThin && ((c.hx < 0.45 && c.hz < 0.45) || c.material === 'foliage')) return; // trees, posts, wire
      if (c.cy + c.hy < y0 + 0.5 || c.cy - c.hy > y1) return;
      if (c.cy + c.hy <= climbTop && CRUSHABLE.has(c.material)) return;
      const axesB: [number, number][] = [[c.cos, -c.sin], [c.sin, c.cos]];
      const dx = c.cx - cx, dz = c.cz - cz;
      for (const [ax, az] of [...axesA, ...axesB]) {
        const projA = Math.abs(hx * (axesA[0][0] * ax + axesA[0][1] * az)) + Math.abs(hz * (axesA[1][0] * ax + axesA[1][1] * az));
        const projB = Math.abs(c.hx * (axesB[0][0] * ax + axesB[0][1] * az)) + Math.abs(c.hz * (axesB[1][0] * ax + axesB[1][1] * az));
        if (Math.abs(dx * ax + dz * az) > projA + projB) return;
      }
      found = c;
    });
    return found;
  }
}
