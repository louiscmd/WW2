// Physical debris: aircraft parts (wings, tail, engine) torn off in crashes or in the air keep the
// momentum they had, tumble, bounce on the terrain, slide to rest and may keep burning.
// Also building rubble (RubbleSystem): roof tiles, bricks, plaster and boards knocked off houses by blasts.
import {
  BoxGeometry, BufferGeometry, Color, DynamicDrawUsage, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  Object3D, Quaternion, Scene, Vector3,
} from 'three';
import type { Effects } from './effects';
import type { CollisionWorld } from '../world/collision';
import { mergeByMaterial } from '../world/mergeParts';

interface Piece {
  obj: Object3D;
  vel: Vector3;
  spin: Vector3;
  radius: number;
  life: number;
  resting: boolean;
  burning: boolean;
  /** Aerodynamic flutter for light pieces such as wings. */
  drag: number;
}

const _q = new Quaternion();
const _ax = new Vector3();

export class DebrisSystem {
  private readonly pieces: Piece[] = [];
  /** Roof tiles, bricks and plaster knocked off buildings (see world/buildingDamage.ts). */
  readonly rubble: RubbleSystem;

  constructor(private readonly scene: Scene, private readonly effects: Effects, private readonly heightAt: (x: number, z: number) => number,
    private readonly waterLevel: number) {
    this.rubble = new RubbleSystem(scene, effects, heightAt, waterLevel);
  }

  get count(): number {
    return this.pieces.length;
  }

  /**
   * Detaches obj from its parent, keeping its world transform, and throws it with the given velocity.
   * burning: the piece trails fire and smoke (only when fuel was actually spilled).
   */
  spawn(obj: Object3D, vel: Vector3, spin: Vector3, radius: number, burning: boolean, drag = 0.02): void {
    obj.updateMatrixWorld(true);
    const wp = new Vector3(), wq = new Quaternion(), ws = new Vector3();
    obj.matrixWorld.decompose(wp, wq, ws);
    obj.removeFromParent();
    obj.position.copy(wp);
    obj.quaternion.copy(wq);
    obj.scale.copy(ws);
    this.scene.add(obj);
    const p: Piece = { obj, vel: vel.clone(), spin: spin.clone(), radius, life: 0, resting: false, burning, drag };
    this.pieces.push(p);
    if (burning) this.effects.burn(() => (p.life < 90 ? p.obj.position : null), 90, 'fire', Math.max(0.6, radius * 0.4));
  }

  /**
   * The piece has come to rest: its parts (a wing is a few dozen boxes) are merged into one mesh per
   * material, so a field of wreckage costs a few draw calls per piece instead of one per part.
   */
  private settle(p: Piece): void {
    p.resting = true;
    const o = p.obj;
    if ((o as Mesh).isMesh || o.children.length < 2) return;
    const parts = [...o.children];
    const merged = mergeByMaterial(parts, o);
    if (!merged) return;
    for (const c of parts) o.remove(c);
    for (const { geometry, material } of merged) {
      const m = new Mesh(geometry, material);
      m.castShadow = true;
      m.receiveShadow = true;
      o.add(m);
    }
  }

  update(dt: number): void {
    this.rubble.update(dt);
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      p.life += dt;
      if (p.life > 240) {
        this.scene.remove(p.obj);
        this.pieces.splice(i, 1);
        continue;
      }
      if (p.resting) continue;
      p.vel.y -= 9.81 * dt;
      p.vel.multiplyScalar(1 - Math.min(0.5, p.drag * p.vel.length() * dt));
      p.obj.position.addScaledVector(p.vel, dt);
      const w = p.spin.length();
      if (w > 1e-4) {
        _q.setFromAxisAngle(_ax.copy(p.spin).divideScalar(w), w * dt);
        p.obj.quaternion.premultiply(_q);
      }
      const g = this.heightAt(p.obj.position.x, p.obj.position.z);
      const water = g < this.waterLevel;
      const floor = water ? this.waterLevel - p.radius : g + p.radius * 0.3;
      if (p.obj.position.y < floor) {
        p.obj.position.y = floor;
        const impact = -p.vel.y;
        if (water) {
          if (impact > 3) this.effects.splash(p.obj.position, Math.min(3, impact / 8));
          p.vel.multiplyScalar(0.3);
          p.vel.y = -0.4; // sinks
          if (p.life > 20) this.settle(p);
          continue;
        }
        if (impact > 4) {
          this.effects.dust(p.obj.position, 0x7a6a50, Math.min(3, impact / 6));
          if (impact > 10) this.effects.sparks(p.obj.position, 6);
        }
        p.vel.y = impact * 0.25;
        p.vel.x *= 0.6;
        p.vel.z *= 0.6;
        p.spin.multiplyScalar(0.5);
        if (p.vel.lengthSq() < 0.5) {
          this.settle(p);
          p.vel.set(0, 0, 0);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------
// Building rubble: roof tiles, bricks, plaster, boards and roof sheeting knocked off houses by blasts.
// Hundreds of small pieces, so they are instanced (one draw call per kind) and simulated as points with
// a contact radius: gravity, air drag, bounces on the terrain, on collider tops and on analytic roof
// slopes (tiles slide down a pitched roof and drop off the eave); walls reflect them. A resting piece
// lies flat on its broad face on what it landed on, stays a while and then sinks away. Count is capped.
// ---------------------------------------------------------------------------------------------------

/** glass: window shards (short-lived); box: shop goods, parcels and crates blown off shelves (they stay). */
export type RubbleKind = 'tile' | 'brick' | 'plaster' | 'wood' | 'sheet' | 'glass' | 'box';

/** A building's roof as a surface pieces can land on and slide down (see world/buildingDamage.ts). */
export interface RoofShape {
  x: number;
  z: number;
  cos: number;
  sin: number;
  /** Half extents along local x and z. */
  hx: number;
  hz: number;
  /** Height of the eaves and of the ridge (world y). */
  eave: number;
  peak: number;
  /** The ridge runs along local x (true) or local z. */
  ridgeX: boolean;
  /** How far the roof reaches past the walls (the walls stand this far inside hx, hz). */
  overhang: number;
}

/** Roof height at a world point inside the shape; optionally the down-slope direction there (world xz). */
export function roofAt(r: RoofShape, x: number, z: number, down?: { x: number; z: number }): number {
  const dx = x - r.x, dz = z - r.z;
  const lx = dx * r.cos - dz * r.sin, lz = dx * r.sin + dz * r.cos;
  const u = r.ridgeX ? lz : lx, half = r.ridgeX ? r.hz : r.hx;
  const t = Math.min(1, Math.abs(u) / Math.max(0.1, half));
  if (down) {
    const su = Math.sign(u) || 1;
    const nlx = r.ridgeX ? 0 : su, nlz = r.ridgeX ? su : 0;
    down.x = nlx * r.cos + nlz * r.sin;
    down.z = -nlx * r.sin + nlz * r.cos;
  }
  return r.peak - (r.peak - r.eave) * t;
}

export function insideRoof(r: RoofShape, x: number, z: number, margin = 0): boolean {
  const dx = x - r.x, dz = z - r.z;
  return Math.abs(dx * r.cos - dz * r.sin) <= r.hx + margin && Math.abs(dx * r.sin + dz * r.cos) <= r.hz + margin;
}

/** Roof slope angle (rad). */
export function roofPitch(r: RoofShape): number {
  return Math.atan2(r.peak - r.eave, Math.max(0.1, r.ridgeX ? r.hz : r.hx));
}

interface Rub {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  q: Quaternion;
  spin: Vector3;
  /** Scale of the base geometry (x, y = thickness, z). */
  sx: number; sy: number; sz: number;
  /** Contact radius while tumbling. */
  r: number;
  age: number;
  restAt: number;
  resting: boolean;
  /** Seconds a resting piece stays before it sinks away. */
  stay: number;
  drag: number;
  bounce: number;
  roof: RoofShape | null;
  sliding: boolean;
  color: number;
  /** Shuffles taken down a stepped roof collider (see sub). */
  hops: number;
  /** Thrown inside a building: a high floor is a real floor, not a stepped roof. */
  indoor: boolean;
}

const KINDS: RubbleKind[] = ['tile', 'brick', 'plaster', 'wood', 'sheet', 'glass', 'box'];
/** Per-kind instance capacity: together the cap on rubble in the world. */
const CAP: Record<RubbleKind, number> = { tile: 420, brick: 260, plaster: 300, wood: 160, sheet: 120, glass: 220, box: 160 };

function geometryFor(k: RubbleKind): BufferGeometry {
  switch (k) {
    // Polish 'karpiowka' beaver-tail clay tile, 18 x 38 cm, 1.6 cm thick
    case 'tile': return new BoxGeometry(0.18, 0.016, 0.38);
    // standard Polish brick, 25 x 12 x 6.5 cm
    case 'brick': return new BoxGeometry(0.25, 0.065, 0.12);
    // irregular lime plaster / mortar chunk
    case 'plaster': {
      const g = new IcosahedronGeometry(0.5, 0);
      g.scale(0.17, 0.05, 0.13);
      return g;
    }
    // split board or shingle
    case 'wood': return new BoxGeometry(0.1, 0.02, 0.55);
    // zinc roof sheet / tar-paper shard
    case 'sheet': return new BoxGeometry(0.42, 0.006, 0.3);
    // a shard of window glass
    case 'glass': return new BoxGeometry(0.1, 0.004, 0.13);
    // a carton, parcel or small crate of shop goods
    case 'box': return new BoxGeometry(0.3, 0.2, 0.24);
  }
}

const _m = new Matrix4();
const _p = new Vector3();
const _s = new Vector3();
const _q2 = new Quaternion();
const _up = new Vector3(0, 1, 0);
const _n = new Vector3();
const _c = new Color();
const _down = { x: 0, z: 0 };

export class RubbleSystem {
  private readonly meshes = new Map<RubbleKind, InstancedMesh>();
  private readonly halfY = new Map<RubbleKind, number>();
  private readonly halfXZ = new Map<RubbleKind, number>();
  private readonly live = new Map<RubbleKind, Rub[]>();
  /** Set by buildingDamage on the first blast: colliders to land on. */
  col: CollisionWorld | null = null;
  private readonly roofs: RoofShape[] = [];
  private dustBudget = 0;

  constructor(scene: Scene, private readonly effects: Effects, private readonly heightAt: (x: number, z: number) => number,
    private readonly waterLevel: number) {
    for (const k of KINDS) {
      const geo = geometryFor(k);
      geo.computeBoundingBox();
      const bb = geo.boundingBox!;
      this.halfY.set(k, bb.max.y);
      this.halfXZ.set(k, Math.min(bb.max.x, bb.max.z));
      const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: k === 'glass' ? 0.1 : k === 'sheet' ? 0.6 : 0.93, metalness: k === 'glass' ? 0.5 : k === 'sheet' ? 0.3 : 0 });
      const mesh = new InstancedMesh(geo, mat, CAP[k]);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, _c.set(1, 1, 1));
      mesh.instanceColor!.setUsage(DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.name = 'rubble-' + k;
      scene.add(mesh);
      this.meshes.set(k, mesh);
      this.live.set(k, []);
    }
  }

  get count(): number {
    let n = 0;
    for (const l of this.live.values()) n += l.length;
    return n;
  }

  /** Pieces of each kind, and how many are still moving (for checks). */
  stats(): Record<RubbleKind, number> & { moving: number; sliding: number } {
    const o = { moving: 0, sliding: 0 } as Record<RubbleKind, number> & { moving: number; sliding: number };
    for (const k of KINDS) {
      const l = this.live.get(k)!;
      o[k] = l.length;
      for (const p of l) {
        if (!p.resting) o.moving++;
        if (p.sliding) o.sliding++;
      }
    }
    return o;
  }

  /** Positions of resting pieces (for checks): [x, y, z, kind]. */
  restingPieces(): [number, number, number, RubbleKind][] {
    const out: [number, number, number, RubbleKind][] = [];
    for (const k of KINDS) for (const p of this.live.get(k)!) if (p.resting) out.push([p.x, p.y, p.z, k]);
    return out;
  }

  /** Remembers a roof surface for landing on (keeps the most recent 32). */
  addRoof(r: RoofShape): void {
    const i = this.roofs.findIndex((o) => Math.abs(o.x - r.x) < 0.05 && Math.abs(o.z - r.z) < 0.05);
    if (i >= 0) this.roofs.splice(i, 1);
    this.roofs.push(r);
    if (this.roofs.length > 32) this.roofs.shift();
  }

  /**
   * Throws one piece from (x, y, z) with velocity v. size scales the base geometry, color is its colour.
   * Returns false if the pool is full of pieces still in the air.
   */
  spawn(kind: RubbleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, color: number, indoor = false): boolean {
    const list = this.live.get(kind)!;
    let p: Rub;
    if (list.length < CAP[kind]) {
      p = this.blank();
      list.push(p);
    } else {
      // recycle the oldest resting piece; never one still in the air
      let best = -1, bestAge = -1;
      for (let i = 0; i < list.length; i++) if (list[i].resting && list[i].age > bestAge) { bestAge = list[i].age; best = i; }
      if (best < 0) return false;
      p = list[best];
      list.splice(best, 1);
      list.push(p);
    }
    // a clay tile or brick often breaks in two
    const broken = kind === 'tile' || kind === 'brick' ? (Math.random() < 0.45 ? 0.45 + Math.random() * 0.35 : 1) : kind === 'box' ? 0.75 + Math.random() * 0.5 : 0.55 + Math.random() * 0.9;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.q.setFromAxisAngle(_n.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), Math.random() * 6.28);
    const w = kind === 'tile' || kind === 'sheet' ? 10 : 6;
    p.spin.set((Math.random() - 0.5) * w, (Math.random() - 0.5) * w, (Math.random() - 0.5) * w);
    p.sx = size * (kind === 'tile' || kind === 'brick' ? 1 : broken);
    p.sz = size * broken;
    p.sy = kind === 'plaster' ? 0.7 + Math.random() * 0.9 : kind === 'box' ? size * (0.7 + Math.random() * 0.6) : 1;
    p.r = Math.max(0.025, this.halfXZ.get(kind)! * Math.min(p.sx, p.sz) * 0.6);
    p.age = 0; p.restAt = 0; p.resting = false; p.sliding = false; p.roof = null;
    // shards glitter a moment and are gone; goods and boards in a wrecked room stay for the battle
    p.stay = kind === 'glass' ? 1.5 + Math.random() * 2.5 : kind === 'box' || (indoor && kind === 'wood') ? 900 : 45 + Math.random() * 40;
    // light flat pieces flutter
    p.drag = kind === 'sheet' ? 0.5 : kind === 'glass' ? 0.25 : kind === 'tile' ? 0.06 : kind === 'wood' ? 0.08 : 0.03;
    p.bounce = kind === 'brick' ? 0.3 : kind === 'sheet' || kind === 'glass' ? 0.08 : kind === 'box' ? 0.15 : 0.2;
    p.indoor = indoor;
    p.color = color;
    p.hops = 0;
    return true;
  }

  private blank(): Rub {
    return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, q: new Quaternion(), spin: new Vector3(), sx: 1, sy: 1, sz: 1, r: 0.05, age: 0, restAt: 0,
      resting: false, stay: 60, drag: 0.05, bounce: 0.2, roof: null, sliding: false, color: 0xffffff, hops: 0, indoor: false };
  }

  private findRoof(x: number, z: number): RoofShape | null {
    for (const r of this.roofs) if (insideRoof(r, x, z)) return r;
    return null;
  }

  /**
   * Floor under (x, y, z): the terrain or the highest solid collider top below the piece; wall is set when
   * the piece moved into the side of a box (with the outward normal of the face it crossed).
   */
  private probe(x: number, y: number, z: number, px: number, py: number, pz: number, r: number): { floor: number; wall: boolean; nx: number; nz: number } {
    const res = { floor: this.heightAt(x, z), wall: false, nx: 0, nz: 0 };
    const col = this.col;
    if (!col) return res;
    col.forEachNear(x - 0.3, x + 0.3, z - 0.3, z + 0.3, (c) => {
      if (!c.solid || c.material === 'foliage' || c.material === 'glass' || res.wall) return;
      const dx = x - c.cx, dz = z - c.cz;
      const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos;
      if (Math.abs(lx) > c.hx || Math.abs(lz) > c.hz) return;
      const top = c.cy + c.hy, bot = c.cy - c.hy;
      if (y + r < bot) return; // passing under it
      if (y - r >= top || py - r >= top - 0.12) {
        // above it, or came down onto it: its top is a floor
        if (top > res.floor) res.floor = top;
        return;
      }
      // came in from the side: the face it crossed
      const pdx = px - c.cx, pdz = pz - c.cz;
      const plx = pdx * c.cos - pdz * c.sin, plz = pdx * c.sin + pdz * c.cos;
      const ax = Math.abs(plx) - c.hx > Math.abs(plz) - c.hz;
      const nlx = ax ? Math.sign(plx) || 1 : 0, nlz = ax ? 0 : Math.sign(plz) || 1;
      res.wall = true;
      res.nx = nlx * c.cos + nlz * c.sin;
      res.nz = -nlx * c.sin + nlz * c.cos;
    });
    return res;
  }

  update(dt: number): void {
    this.dustBudget = Math.min(14, this.dustBudget + dt * 30);
    for (const kind of KINDS) {
      const list = this.live.get(kind)!;
      const mesh = this.meshes.get(kind)!;
      if (!list.length && mesh.count === 0) continue;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.age += dt;
        if (p.resting && p.age - p.restAt > p.stay + 4) {
          list.splice(i, 1);
          continue;
        }
        if (!p.resting) this.step(kind, p, dt);
      }
      const hy = this.halfY.get(kind)!;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        let f = 1, sink = 0;
        if (p.resting) {
          const t = (p.age - p.restAt - p.stay) / 4;
          if (t > 0) {
            // crumbles and settles into the ground
            f = Math.max(0.01, 1 - t * 0.7);
            sink = t * hy * p.sy * 2.5;
          }
        }
        _p.set(p.x, p.y - sink, p.z);
        _s.set(p.sx * f, p.sy * f, p.sz * f);
        _m.compose(_p, p.q, _s);
        mesh.setMatrixAt(i, _m);
        mesh.setColorAt(i, _c.setHex(p.color));
      }
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private step(kind: RubbleKind, p: Rub, dt: number): void {
    // sub-steps keep fast pieces from passing through thin walls
    const speed = Math.hypot(p.vx, p.vy, p.vz);
    const n = Math.min(8, Math.max(1, Math.ceil((speed * dt) / 0.1)));
    const h = dt / n;
    for (let s = 0; s < n && !p.resting; s++) this.sub(kind, p, h);
    const w = p.spin.length();
    if (w > 1e-3 && !p.resting && !p.sliding) {
      _q2.setFromAxisAngle(_n.copy(p.spin).divideScalar(w), w * dt);
      p.q.premultiply(_q2);
    }
    // a lost piece (fell through the world) is dropped quietly
    if (p.y < this.heightAt(p.x, p.z) - 2 || p.age > 30) this.rest(kind, p, null, true);
  }

  private sub(kind: RubbleKind, p: Rub, dt: number): void {
    const px = p.x, py = p.y, pz = p.z;
    if (p.sliding && p.roof) {
      // sliding down a pitched roof: gravity along the slope against friction
      const r = p.roof;
      const pitch = roofPitch(r);
      roofAt(r, p.x, p.z, _down);
      const a = 9.81 * (Math.sin(pitch) - 0.5 * Math.cos(pitch));
      const v = Math.max(0, p.vx * _down.x + p.vz * _down.z + a * dt);
      p.vx = _down.x * v;
      p.vz = _down.z * v;
      p.x += p.vx * dt * Math.cos(pitch);
      p.z += p.vz * dt * Math.cos(pitch);
      if (!insideRoof(r, p.x, p.z)) {
        // over the eave: falls free with the speed it had down the slope
        p.sliding = false;
        p.vx *= Math.cos(pitch);
        p.vz *= Math.cos(pitch);
        p.vy = -v * Math.sin(pitch);
        p.spin.set((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 7);
        return;
      }
      p.y = roofAt(r, p.x, p.z) + this.halfY.get(kind)! * p.sy + 0.004;
      if (v < 0.02 && a <= 0) this.rest(kind, p, r);
      return;
    }
    p.vy -= 9.81 * dt;
    const k = 1 - Math.min(0.6, p.drag * Math.hypot(p.vx, p.vy, p.vz) * dt);
    p.vx *= k; p.vy *= k; p.vz *= k;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;

    // roofs
    const roof = this.findRoof(p.x, p.z);
    if (roof) {
      const ry = roofAt(roof, p.x, p.z);
      if (p.y - p.r < ry) {
        if (py - p.r >= roofAt(roof, px, pz) - 0.3) {
          this.landOnRoof(kind, p, roof, ry);
          return;
        }
        if (insideRoof(roof, p.x, p.z, -roof.overhang)) {
          // under the eaves and into the wall: bounces off it
          const dx = px - roof.x, dz = pz - roof.z;
          const lx = dx * roof.cos - dz * roof.sin, lz = dx * roof.sin + dz * roof.cos;
          const ax = Math.abs(lx) - roof.hx > Math.abs(lz) - roof.hz;
          const nlx = ax ? Math.sign(lx) || 1 : 0, nlz = ax ? 0 : Math.sign(lz) || 1;
          this.reflect(p, px, pz, nlx * roof.cos + nlz * roof.sin, -nlx * roof.sin + nlz * roof.cos);
          return;
        }
        // under the overhang, outside the wall: falls on as usual
      } else {
        return; // above its own roof: no collider below matters
      }
    }

    const g = this.probe(p.x, p.y, p.z, px, py, pz, p.r);
    if (g.wall) {
      this.reflect(p, px, pz, g.nx, g.nz);
      return;
    }
    const terrain = this.heightAt(p.x, p.z);
    const water = terrain < this.waterLevel && g.floor <= terrain + 0.01;
    const floor = water ? this.waterLevel : g.floor;
    if (p.y - p.r > floor) return;
    const impact = -p.vy;
    if (water) {
      if (impact > 3 && this.dustBudget >= 1) {
        this.dustBudget -= 1;
        this.effects.splash(_p.set(p.x, this.waterLevel, p.z), 0.2);
      }
      this.rest(kind, p, null, true); // sinks out of sight
      return;
    }
    p.y = floor + p.r;
    if (impact > 3.5 && this.dustBudget >= 1 && kind !== 'sheet' && kind !== 'glass') {
      this.dustBudget -= 1;
      this.effects.rubbleImpact(_p.set(p.x, floor + 0.05, p.z), kind === 'wood' ? 0x6e604c : kind === 'plaster' ? 0xb3a994 : 0x8a6452,
        Math.min(1, impact / 12));
    }
    // brittle clay and plaster barely bounce; bricks tumble
    p.vy = impact * p.bounce;
    p.vx *= 0.5;
    p.vz *= 0.5;
    p.spin.multiplyScalar(0.45);
    if (impact < 1.8 && p.vx * p.vx + p.vz * p.vz < 0.6) {
      if (floor > this.heightAt(p.x, p.z) + 2.5 && !p.indoor) {
        // high on a building whose roof is only known as stepped colliders (no fitted slope): the steps sit
        // above and below the tiled surface, so nothing may lie there. It skitters on and drops off the
        // steps (walls turn it back); one that cannot get off within a few seconds crumbles away.
        if (++p.hops > 40) {
          this.rest(kind, p, null, true);
          return;
        }
        const a = Math.random() * Math.PI * 2;
        p.vx = Math.cos(a) * 2;
        p.vz = Math.sin(a) * 2;
        p.vy = 0.6;
        return;
      }
      this.rest(kind, p, null);
    }
  }

  private reflect(p: Rub, px: number, pz: number, nx: number, nz: number): void {
    p.x = px + nx * 0.02;
    p.z = pz + nz * 0.02;
    const vn = p.vx * nx + p.vz * nz;
    if (vn < 0) {
      p.vx -= 1.3 * vn * nx;
      p.vz -= 1.3 * vn * nz;
    }
    p.vx *= 0.6; p.vz *= 0.6;
    p.spin.multiplyScalar(0.6);
  }

  private landOnRoof(kind: RubbleKind, p: Rub, roof: RoofShape, ry: number): void {
    const pitch = roofPitch(roof);
    p.y = ry + p.r;
    const impact = -p.vy;
    if (pitch < 0.2) {
      // flat or nearly flat roof: an ordinary floor
      p.vy = impact * p.bounce;
      p.vx *= 0.5; p.vz *= 0.5;
      if (impact < 1.8 && p.vx * p.vx + p.vz * p.vz < 0.6) this.rest(kind, p, roof);
      return;
    }
    if (impact > 4 && Math.random() < 0.5) {
      // clatters and skips once
      p.vy = impact * p.bounce;
      p.vx *= 0.6; p.vz *= 0.6;
      return;
    }
    p.sliding = true;
    p.roof = roof;
    roofAt(roof, p.x, p.z, _down);
    const along = Math.max(0, p.vx * _down.x + p.vz * _down.z) * 0.5 + impact * Math.sin(pitch) * 0.25;
    p.vx = _down.x * along;
    p.vz = _down.z * along;
    p.vy = 0;
    // lies on the slope while it slides
    this.orientFlat(p, roofNormal(roof, p.x, p.z, _n));
    p.y = ry + this.halfY.get(kind)! * p.sy + 0.004;
  }

  private rest(kind: RubbleKind, p: Rub, roof: RoofShape | null, gone = false): void {
    p.resting = true;
    p.sliding = false;
    p.restAt = p.age;
    p.vx = p.vy = p.vz = 0;
    if (gone) {
      p.stay = 0;
      p.restAt = p.age - 4;
      return;
    }
    const under = roof ? roofAt(roof, p.x, p.z) : p.y - p.r;
    const nrm = roof ? roofNormal(roof, p.x, p.z, _n) : this.groundNormal(p.x, p.z, under);
    this.orientFlat(p, nrm);
    // lies on its broad face, just touching what is under it
    p.y = under + this.halfY.get(kind)! * p.sy * 0.92;
  }

  private groundNormal(x: number, z: number, y: number): Vector3 {
    // on a collider top the surface is level; on the terrain it follows the slope
    if (y - this.heightAt(x, z) > 0.15) return _n.set(0, 1, 0);
    const e = 0.4;
    return _n.set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize();
  }

  /** Random heading, tilted so the broad face lies on a surface with normal nrm. */
  private orientFlat(p: Rub, nrm: Vector3): void {
    p.q.setFromAxisAngle(_up, Math.random() * Math.PI * 2);
    _q2.setFromUnitVectors(_up, nrm);
    p.q.premultiply(_q2);
    p.spin.set(0, 0, 0);
  }
}

function roofNormal(r: RoofShape, x: number, z: number, out: Vector3): Vector3 {
  const pitch = roofPitch(r);
  roofAt(r, x, z, _down);
  return out.set(_down.x * Math.sin(pitch), Math.cos(pitch), _down.z * Math.sin(pitch)).normalize();
}
