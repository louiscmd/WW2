// A landing craft (LCVP, "Higgins boat"): floats and pitches on the swell, runs in to the beach under its coxswain,
// grounds on the sandbar, drops its steel bow ramp and the men run out down it into the surf. The men stand in the
// well (pinned to their places, like riders to their saddles), visible and exposed above the gunwale; the steel ramp
// and sides stop rifle and machine-gun fire, the plywood stern does not, and a shell on the boat sinks it with most of
// the men in it. On the beach the hull, its floor and the lowered ramp are collision boxes, so a player walks out.
// Rules of the run (phases, ramp timing) in src/sim/boats.ts; the boat waves in src/game/landing.ts.
import { BoxGeometry, Euler, Group, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three';
import { audio, safeSound } from '../core/audio';
import { clamp, Rng } from '../core/math';
import { blastDamage, Faction, Munition, penetrationAt } from '../sim/ballistics';
import { applyGenericDamage } from '../sim/infantry';
import {
  BoatRun, LCVP, lcvpSeats, newBoatRun, rampAngle, rampRestAngle, RAMP_OPEN_S, RAMP_WALKABLE, stepBoatRun,
} from '../sim/boats';
import type { Collider } from '../world/collision';
import { boatScene } from '../world/models';
import { mat } from '../world/assets';
import type { Soldier } from './soldier';
import type { BattleContext, BoatRide, Combatant, EntityHit, HitResponse } from './types';
import { HitBox, rayBoxes } from './vehicleUtil';

let nextId = 60000;

/** What a boat needs of the battle besides the shared context. */
export interface BoatWorld extends BattleContext {
  readonly boats: readonly LandingCraft[];
  readonly soldiers: readonly Soldier[];
}

/** Collision and hit boxes of the hull (boat frame) and of the ramp (ramp frame: hinge at the origin, the closed ramp
 *  rising along +Y, its outer face toward -Z). Same numbers as the COL_ empties of tools/blender/boats.py. */
const HULL_BOXES: { zone: string; steel: boolean; c: [number, number, number]; h: [number, number, number] }[] = [
  { zone: 'side', steel: true, c: [-1.56, 0.92, -2.26], h: [0.1, 0.56, 3.11] },
  { zone: 'side', steel: true, c: [1.56, 0.92, -2.26], h: [0.1, 0.56, 3.11] },
  { zone: 'floor', steel: false, c: [0, 0.3, -2.26], h: [1.4, 0.12, 3.11] },
  { zone: 'stern', steel: false, c: [0, 0.675, 3.215], h: [1.6, 0.575, 2.365] },
  { zone: 'cox', steel: true, c: [0.92, 1.85, 2.35], h: [0.48, 0.6, 0.46] },
];
const RAMP_BOX = { c: [0, 1.05, -0.04] as [number, number, number], h: [1.51, 1.07, 0.06] as [number, number, number] };
const UP = new Vector3(0, 1, 0);
const RIGHT = new Vector3(1, 0, 0);
const _v = new Vector3();
const _q = new Quaternion();

interface Exit {
  s: Soldier;
  /** Path in the boat frame (the last point is on the sand in front of the ramp). */
  pts: Vector3[];
  d: number;
  len: number;
}

/** Metres a second a boat comes down in the davit falls. */
const LOWER_MS = 1.4;
/** The compressed run across the transport area (see LandingCraft.transitBeyond). */
const TRANSIT_X = 3.2;

export class LandingCraft implements Combatant, BoatRide {
  readonly id = nextId++;
  readonly kind = 'boat' as const;
  faction: Faction;
  name = LCVP.name;
  /** The lane (landing beach) it runs in to. */
  tag?: string;
  alive = true;
  readonly pos = new Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  readonly quat = new Quaternion();
  readonly center = new Vector3();
  readonly boundRadius = 6.2;
  readonly run: BoatRun;
  /** Online: a puppet of a boat the host simulates (it follows the host's state). */
  remote = false;
  /** The landing point (the boat grounds short of it) and where it came from. */
  readonly target = { x: 0, z: 0 };
  readonly home = { x: 0, z: 0 };
  /** The men in their places in the well (index = seat). */
  readonly seats: (Soldier | null)[];
  readonly seatPos: Vector3[];
  /** Men on their way out down the ramp. */
  readonly exiting: Exit[] = [];
  /** 0..1 hull; 0 = sunk. */
  hull = 1;
  speed = 0;
  readonly model = new Group();
  lastAttacker: Combatant | null = null;
  destroyedAt = -1;
  /** The ramp's angle where it rests on the bottom (set on grounding). */
  restAngle = Math.PI / 2;
  /** Someone at the ramp asked for it to go down (honoured once grounded). */
  openRequested = false;
  /** Men to wait for before setting off (a later wave; LandingDirector), see BoatInputs.minLoad. */
  minLoad = 1;
  /** Lowered from a transport's davits: the keel this far above the water still (it comes down at LOWER_MS). */
  lower = 0;
  /**
   * Out in the transport area: the boat covers open water further than `transitBeyond` m from its landing point at
   * TRANSIT_X times its speed (the run-in of hours, compressed), and goes back to `home` (its transport) at it.
   */
  transitBeyond = 0;
  /** Places kept empty round the local player's (so his first-person view is not inside the next man's helmet). */
  private readonly reserved = new Set<number>();
  private rampPivot: Object3D;
  private prop: Object3D | null = null;
  private lod0: Object3D[] = [];
  private lod1: Object3D[] = [];
  private readonly hits: HitBox[];
  private readonly rampHit: HitBox[];
  private colliders: Collider[] = [];
  private rampCols: Collider[] = [];
  private rampColsOpen = false;
  private readonly rng: Rng;
  private readonly phase = [Math.random() * 7, Math.random() * 7, Math.random() * 7, Math.random() * 7];
  private time = 0;
  private exitTimer = 0;
  private groundY = 0;

  constructor(faction: Faction, wait?: number, seed = Math.floor(Math.random() * 1e6)) {
    this.faction = faction;
    this.rng = new Rng(seed);
    this.run = newBoatRun(wait);
    this.seatPos = lcvpSeats().map(([x, y, z]) => new Vector3(x, y, z));
    this.seats = this.seatPos.map(() => null);
    this.hits = HULL_BOXES.map((b) => ({ zone: b.zone, c: new Vector3(...b.c), h: new Vector3(...b.h) }));
    this.rampHit = [{ zone: 'ramp', c: new Vector3(...RAMP_BOX.c), h: new Vector3(...RAMP_BOX.h) }];
    this.rampPivot = new Object3D();
    this.build();
  }

  // ------------------------------------------------------------------------------------------- model
  private build(): void {
    const scene = boatScene(LCVP.id);
    if (scene) {
      let pivot: Object3D | null = null;
      scene.traverse((o) => {
        if (o.name === 'RAMP_PIVOT') pivot = o;
        if (o.name === 'PROP') this.prop = o;
        if (o.name.startsWith('SEAT_')) {
          const i = Number(o.name.slice(5)) - 1;
          if (i >= 0 && i < this.seatPos.length) this.seatPos[i].copy(o.position);
        }
        if ((o as Mesh).isMesh) (/_lod1(_\d+)?$/.test(o.name) ? this.lod1 : this.lod0).push(o);
      });
      if (pivot) this.rampPivot = pivot;
      for (const o of this.lod1) o.visible = false;
      this.model.add(scene);
      return;
    }
    // stand-in until the model exists: the hull, the well and the ramp as boxes
    const paint = mat(0x3b4038, { roughness: 0.85 });
    const deck = mat(0x4a3f30, { roughness: 0.9 });
    const box = (w: number, h: number, d: number, m: MeshStandardMaterial, x: number, y: number, z: number, parent: Object3D = this.model): void => {
      const mesh = new Mesh(new BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
    };
    for (const b of HULL_BOXES) box(b.h[0] * 2, b.h[1] * 2, b.h[2] * 2, b.zone === 'floor' ? deck : paint, ...b.c);
    box(3.2, 0.3, 11, paint, 0, 0.15, 0);
    this.rampPivot.position.set(...LCVP.hinge);
    box(RAMP_BOX.h[0] * 2, RAMP_BOX.h[1] * 2, RAMP_BOX.h[2] * 2, paint, ...RAMP_BOX.c, this.rampPivot);
    this.model.add(this.rampPivot);
  }

  /** Detail by distance: the decimated hull beyond 90 m, nothing beyond 3 km. */
  setViewDistance(d: number): void {
    this.model.visible = d < 3000;
    const far = d > 90 && this.lod1.length > 0;
    for (const o of this.lod0) o.visible = !far;
    for (const o of this.lod1) o.visible = far;
  }

  // ------------------------------------------------------------------------------------------- frame
  place(x: number, z: number, yaw: number, waterLevel: number): void {
    this.pos.set(x, waterLevel - LCVP.draft, z);
    this.home.x = x;
    this.home.z = z;
    this.yaw = yaw;
    this.sync();
  }

  forward(out = new Vector3()): Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** A point of the boat frame in the world. */
  toWorld(local: Vector3, out = new Vector3()): Vector3 {
    return out.copy(local).applyQuaternion(this.quat).add(this.pos);
  }

  /** The ramp's edge (boat frame) at its current angle. */
  rampTip(out = new Vector3()): Vector3 {
    const a = this.rampAngleNow();
    const [hx, hy, hz] = LCVP.hinge;
    return out.set(hx, hy + LCVP.rampLength * Math.cos(a), hz - LCVP.rampLength * Math.sin(a));
  }

  rampAngleNow(): number {
    return rampAngle(this.run.ramp, this.restAngle);
  }

  get grounded(): boolean {
    const p = this.run.phase;
    return p === 'grounded' || p === 'opening' || p === 'open';
  }

  /** The ramp is down far enough to walk out. */
  get rampDown(): boolean {
    return this.run.ramp >= RAMP_WALKABLE && (this.run.phase === 'opening' || this.run.phase === 'open');
  }

  get occupants(): number {
    let n = 0;
    for (const s of this.seats) if (s && s.alive) n++;
    return n;
  }

  /** The dry well (for cutting it out of the sea), world centre, yaw and half sizes; null once it sinks. */
  wellHole(): { x: number; z: number; yaw: number; hx: number; hz: number } | null {
    if (!this.alive || this.run.phase === 'gone') return null;
    // the front edge stays behind the hinge: the lowered ramp lies in the water
    const front = LCVP.wellFrontZ + 0.18;
    const c = this.toWorld(_v.set(0, 0, (front + LCVP.wellAftZ) / 2));
    return { x: c.x, z: c.z, yaw: this.yaw, hx: LCVP.wellHalfX + 0.05, hz: (LCVP.wellAftZ - front) / 2 + 0.05 };
  }

  // ------------------------------------------------------------------------------------------- men
  /** A free place in the well: the first from the front, or from the back (players joining online take those). */
  freeSeat(fromBack = false): number {
    if (!this.alive || this.run.phase !== 'loading') return -1;
    if (fromBack) {
      for (let i = this.seats.length - 1; i >= 0; i--) if (!this.seats[i] && !this.reserved.has(i)) return i;
      return -1;
    }
    return this.seats.findIndex((s, i) => !s && !this.reserved.has(i));
  }

  /** The places beside and right behind a seat (rows of three): kept clear round the local player. */
  private static around(i: number, n: number): number[] {
    const col = i % 3;
    const out = [i + 3];
    if (col > 0) out.push(i - 1);
    if (col < 2) out.push(i + 1);
    return out.filter((j) => j >= 0 && j < n);
  }

  /** Keeps the places round the local player's clear, moving anyone sitting there to a free place. */
  private clearAround(i: number): void {
    this.reserved.clear();
    for (const j of LandingCraft.around(i, this.seats.length)) this.reserved.add(j);
    for (const j of this.reserved) {
      const s = this.seats[j];
      if (!s || s.isPlayer) continue;
      this.seats[j] = null;
      const k = this.seats.findIndex((x, n) => !x && !this.reserved.has(n));
      if (k >= 0) {
        this.seats[k] = s;
        this.pin(s, k);
      } else {
        this.seats[j] = s; // full: he stays
      }
    }
  }

  /** Puts a man in a place in the well (seat -1: the first free one). Returns the place, or -1 if there is none. */
  board(s: Soldier, seat = -1): number {
    const i = seat >= 0 && seat < this.seats.length && !this.seats[seat] ? seat : this.freeSeat();
    if (i < 0) return -1;
    const old = this.seats.indexOf(s);
    if (old >= 0) this.seats[old] = null;
    this.seats[i] = s;
    s.boat = this;
    s.vel.set(0, 0, 0);
    s.mount = null;
    if (s.isPlayer && !s.remote) this.clearAround(i);
    // most of them crouch below the gunwale; a few stand to look over the ramp
    if (!s.isPlayer) s.setStance(this.rng.next() < 0.75 ? 'crouch' : 'stand');
    if (!s.isPlayer) s.yaw = this.yaw;
    this.pin(s, i);
    return i;
  }

  /** Lets a man go (he walks on his own from where he stands). */
  unboard(s: Soldier): void {
    const i = this.seats.indexOf(s);
    if (i >= 0) this.seats[i] = null;
    if (s.isPlayer && !s.remote) this.reserved.clear();
    const e = this.exiting.findIndex((x) => x.s === s);
    if (e >= 0) this.exiting.splice(e, 1);
    if (s.boat === this) s.boat = null;
  }

  seatOf(s: Soldier): number {
    return this.seats.indexOf(s);
  }

  /** Online: a man another machine has put in a place of this boat (or null to empty it). */
  setSeat(i: number, s: Soldier | null): void {
    const cur = this.seats[i];
    if (cur === s) return;
    if (cur && cur.boat === this) cur.boat = null;
    if (s) {
      const old = this.seats.indexOf(s);
      if (old >= 0) this.seats[old] = null;
      s.boat = this;
      s.vel.set(0, 0, 0);
    }
    this.seats[i] = s;
  }

  private pin(s: Soldier, i: number): void {
    this.toWorld(this.seatPos[i], s.pos);
    s.vel.set(0, 0, 0);
    s.onGround = true;
  }

  // ------------------------------------------------------------------------------------------- blast shielding
  shield(point: Vector3): number {
    const l = _v.copy(point).sub(this.pos).applyQuaternion(_q.copy(this.quat).invert());
    const inside = Math.abs(l.x) < LCVP.beam / 2 + 0.3 && l.z > LCVP.wellFrontZ - 0.3 && l.z < LCVP.length / 2;
    if (inside) return 1;
    // below the gunwale the steel sides and the ramp take the fragments; a burst above it rains into the well
    return l.y < LCVP.sideTop + 0.6 ? 0.22 : 0.7;
  }

  // ------------------------------------------------------------------------------------------- update
  update(dt: number, ctx: BoatWorld): void {
    this.time += dt;
    const wl = ctx.world.terrain.waterLevel;
    if (!this.remote) this.simulate(dt, ctx, wl);
    else this.puppet(dt, ctx);
    // passengers: dead men drop out of their places; the rest stand where the boat carries them
    for (let i = 0; i < this.seats.length; i++) {
      const s = this.seats[i];
      if (!s) continue;
      if (!s.alive || s.boat !== this) {
        this.seats[i] = null;
        if (s.isPlayer && !s.remote) this.reserved.clear();
        if (s.boat === this) s.boat = null;
        continue;
      }
      this.pin(s, i);
    }
    this.walkOut(dt, ctx);
    // the ramp, the propeller
    this.rampPivot.rotation.x = -this.rampAngleNow();
    if (this.prop) this.prop.rotation.z += this.speed * dt * 4;
    this.sync();
  }

  /** The host's boat: the run, the coxswain's driving, the swell, grounding, the ramp and the men going out. */
  private simulate(dt: number, ctx: BoatWorld, wl: number): void {
    const aboard = this.occupants + this.exiting.length + (this.run.phase === 'open' ? this.standingInWell(ctx) : 0);
    const was = this.run.phase;
    if (this.lower > 0) this.lower = Math.max(0, this.lower - LOWER_MS * dt);
    const entered = stepBoatRun(this.run, {
      // still in the falls: she does not set off before she is in the water
      aboard: this.lower > 0 ? 0 : aboard, capacity: this.seats.length, grounded: this.touchesBottom(ctx), openNow: this.openRequested, destroyed: !this.alive,
      minLoad: this.minLoad,
    }, dt);
    if (entered) this.onPhase(entered, was, ctx);
    const p = this.run.phase;
    // the coxswain's driving
    let want = 0;
    if (p === 'underway') {
      const dx = this.target.x - this.pos.x, dz = this.target.z - this.pos.z;
      this.steerTo(Math.atan2(-dx, -dz), dt);
      const far = this.transitBeyond > 0 && Math.hypot(dx, dz) > this.transitBeyond;
      want = LCVP.speed * (this.boatAhead(ctx) ? 0.25 : far ? TRANSIT_X : 1);
    } else if (p === 'retracting') want = -LCVP.reverseSpeed;
    else if (p === 'leaving') {
      this.steerTo(Math.atan2(-(this.home.x - this.pos.x), -(this.home.z - this.pos.z)), dt * 1.4);
      const out = this.transitBeyond > 0 && Math.hypot(this.target.x - this.pos.x, this.target.z - this.pos.z) > this.transitBeyond;
      want = LCVP.speed * (out ? TRANSIT_X : 1);
      // back alongside her transport: hoisted in (gone)
      if (this.transitBeyond > 0 && Math.hypot(this.home.x - this.pos.x, this.home.z - this.pos.z) < 40) this.run.t = Math.max(this.run.t, 1e3);
    }
    const acc = p === 'sunk' ? 0.8 : 0.55;
    this.speed += clamp(want - this.speed, -acc * dt * 1.6, acc * dt);
    if (this.grounded) this.speed = 0;
    if (this.speed !== 0) {
      const f = this.forward(_v);
      this.pos.x += f.x * this.speed * dt;
      this.pos.z += f.z * this.speed * dt;
    }
    // afloat: heave, pitch and roll on the swell; aground: settled on the sand; sunk: going down by the bow
    const t = this.time, ph = this.phase;
    if (p === 'sunk') {
      this.pos.y -= dt * 0.12;
      this.pitch += (-0.16 - this.pitch) * Math.min(1, dt * 0.4);
      this.roll += (0.12 - this.roll) * Math.min(1, dt * 0.3);
    } else if (this.grounded) {
      this.pos.y += (this.groundY - this.pos.y) * Math.min(1, dt * 4);
      this.pitch *= Math.max(0, 1 - dt * 4);
      this.roll *= Math.max(0, 1 - dt * 4);
    } else {
      const heave = this.lower > 0 ? 0 : 0.06 * Math.sin(1.4 * t + ph[0]) + 0.035 * Math.sin(2.3 * t + ph[1]);
      this.pos.y = wl - LCVP.draft + heave + this.lower;
      const trim = 0.026 * clamp(this.speed / LCVP.speed, 0, 1);
      this.pitch = trim + 0.022 * Math.sin(1.1 * t + ph[2]) + 0.012 * Math.sin(2.7 * t + ph[3]);
      this.roll = 0.028 * Math.sin(0.83 * t + ph[3]) + 0.01 * Math.sin(1.9 * t + ph[0]);
    }
    if (p === 'opening' || p === 'open') this.updateRampColliders(ctx);
    if (p === 'open' && this.rampDown) this.sendOut(dt, ctx);
  }

  /** A puppet (online): the host's state arrives in setState; here only what follows from it. */
  private puppet(_dt: number, ctx: BoatWorld): void {
    const p = this.run.phase;
    if ((p === 'grounded' || p === 'opening' || p === 'open') && !this.colliders.length) this.addColliders(ctx);
    if ((p === 'retracting' || p === 'leaving' || p === 'sunk' || p === 'gone') && this.colliders.length) this.removeColliders(ctx);
    if (p === 'opening' || p === 'open') this.updateRampColliders(ctx);
    // our own player in a puppet boat goes out when the ramp is down (his machine owns him)
    if (this.rampDown) for (const s of this.seats) if (s && s.isPlayer && !s.remote && s.alive) this.unboard(s);
  }

  /** Online: the host's state for a puppet. */
  setState(phase: BoatRun['phase'], ramp: number, rest: number, alive: boolean, ctx: BoatWorld): void {
    const was = this.run.phase;
    this.run.phase = phase;
    this.run.ramp = ramp;
    this.restAngle = rest;
    if (phase !== was) this.onPhase(phase, was, ctx);
    if (!alive && this.alive) this.sink(null, ctx, 'destroyed');
  }

  private steerTo(want: number, dt: number): void {
    const d = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
    this.yaw += clamp(d, -LCVP.turnRate * dt, LCVP.turnRate * dt);
  }

  /** Another boat close ahead (the coxswain throttles back rather than ram it). */
  private boatAhead(ctx: BoatWorld): boolean {
    const f = this.forward(_v);
    for (const b of ctx.boats) {
      if (b === this || b.run.phase === 'gone') continue;
      const dx = b.pos.x - this.pos.x, dz = b.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 15 && (dx * f.x + dz * f.z) / Math.max(d, 1e-3) > 0.75) return true;
    }
    return false;
  }

  /** The bottom under the bow has come up to the hull (it touches the sand), or the boat has arrived. */
  private touchesBottom(ctx: BoatWorld): boolean {
    if (this.run.phase !== 'underway') return false;
    const bow = this.toWorld(_v.set(0, LCVP.bowRise - 0.04, LCVP.wellFrontZ + 0.1));
    const g = ctx.world.col.heightAt(bow.x, bow.z);
    if (g >= bow.y) return true;
    return Math.hypot(this.target.x - this.pos.x, this.target.z - this.pos.z) < 1.5;
  }

  private onPhase(p: BoatRun['phase'], _was: BoatRun['phase'], ctx: BoatWorld): void {
    if (p === 'grounded') {
      this.speed = 0;
      this.groundY = this.pos.y;
      this.pitch = 0;
      this.roll = 0;
      this.sync();
      // where the ramp will rest: on the bottom in front of the bow
      const hinge = this.toWorld(_v.set(...LCVP.hinge));
      const tip = this.toWorld(new Vector3(LCVP.hinge[0], LCVP.hinge[1], LCVP.hinge[2] - LCVP.rampLength));
      const g = ctx.world.col.heightAt(tip.x, tip.z);
      this.restAngle = rampRestAngle(hinge.y - g);
      if (!this.remote) safeSound(() => audio.impact(hinge, false));
      this.addColliders(ctx);
    } else if (p === 'opening') {
      const hinge = this.toWorld(_v.set(...LCVP.hinge));
      safeSound(() => audio.rampChain(hinge.clone().setY(hinge.y + 1), RAMP_OPEN_S));
      this.slammed = false;
    } else if (p === 'retracting') {
      // anyone still aboard is put out on the sand in front of the ramp; the hull leaves the beach
      for (const s of [...this.seats]) if (s && s.alive && !s.remote) this.putAshore(s, ctx);
      for (const e of [...this.exiting]) this.putAshore(e.s, ctx);
      for (const s of ctx.soldiers) if (s.alive && !s.remote && !s.boat && this.inWell(s.pos)) this.putAshore(s, ctx);
      this.removeColliders(ctx);
    } else if (p === 'sunk' || p === 'gone') {
      this.removeColliders(ctx);
    }
  }

  /** The ramp has come down this time (its splash is made). */
  private slammed = true;

  // ------------------------------------------------------------------------------------------- the men go out
  /** A man still in the well footprint (released players who have not walked out yet). */
  private inWell(p: Vector3): boolean {
    const l = _v.copy(p).sub(this.pos).applyQuaternion(_q.copy(this.quat).invert());
    return Math.abs(l.x) < LCVP.wellHalfX + 0.1 && l.z > LCVP.wellFrontZ - 0.2 && l.z < LCVP.wellAftZ + 0.2 && l.y > -0.3 && l.y < 2.5;
  }

  private standingInWell(ctx: BoatWorld): number {
    let n = 0;
    for (const s of ctx.soldiers) if (s.alive && !s.boat && !s.inVehicle && this.inWell(s.pos)) n++;
    return n;
  }

  /** Ramp down: the players are free at once, the others go out one after another down the ramp, front rows first. */
  private sendOut(dt: number, _ctx: BoatWorld): void {
    for (const s of this.seats) if (s && s.isPlayer && !s.remote && s.alive) this.unboard(s);
    this.exitTimer -= dt;
    if (this.exitTimer > 0) return;
    const i = this.seats.findIndex((s) => s && s.alive && !s.remote && !s.isPlayer);
    if (i < 0) return;
    const s = this.seats[i]!;
    this.seats[i] = null;
    this.exitTimer = 0.28 + this.rng.next() * 0.2;
    const seat = this.seatPos[i];
    const tip = this.rampTip(new Vector3());
    const [hx, hy, hz] = LCVP.hinge;
    const lane = (this.rng.next() - 0.5) * 1.6;
    const pts = [
      seat.clone(),
      new Vector3(seat.x * 0.4 + lane * 0.3, LCVP.floorY, hz + 0.35),
      new Vector3(hx + lane * 0.6, hy, hz - 0.1),
      new Vector3(lane * 0.8, tip.y, tip.z + 0.3),
      new Vector3(lane * 1.4, tip.y - 0.1, tip.z - 2.2 - this.rng.next() * 2),
    ];
    let len = 0;
    for (let k = 1; k < pts.length; k++) len += pts[k].distanceTo(pts[k - 1]);
    s.setStance('stand');
    this.exiting.push({ s, pts, d: 0, len });
  }

  /** Moves the men going out along their paths; at the end of it each is on his own feet in the water. */
  private walkOut(dt: number, ctx: BoatWorld): void {
    if (!this.slammed && this.run.ramp >= 1) {
      this.slammed = true;
      const tip = this.toWorld(this.rampTip(new Vector3()));
      ctx.effects.splash(tip.setY(ctx.world.terrain.waterLevel), 1.6);
    }
    for (let k = this.exiting.length - 1; k >= 0; k--) {
      const e = this.exiting[k];
      if (!e.s.alive) {
        this.exiting.splice(k, 1);
        if (e.s.boat === this) e.s.boat = null;
        continue;
      }
      const v = 3.3;
      e.d += v * dt;
      let d = e.d, a = e.pts[0], b = e.pts[1], seg = 0;
      for (let j = 1; j < e.pts.length; j++) {
        a = e.pts[j - 1];
        b = e.pts[j];
        seg = a.distanceTo(b);
        if (d <= seg || j === e.pts.length - 1) break;
        d -= seg;
      }
      const t = seg > 0 ? Math.min(1, d / seg) : 1;
      const local = _v.copy(a).lerp(b, t);
      const prev = e.s.pos.clone();
      this.toWorld(local, e.s.pos);
      // off the ramp: feet on the bottom
      if (e.d > e.len - 2.4) e.s.pos.y = Math.max(e.s.pos.y, ctx.world.col.groundAt(e.s.pos.x, e.s.pos.z, e.s.pos.y + 0.6));
      e.s.vel.copy(e.s.pos).sub(prev).divideScalar(Math.max(dt, 1e-3)).setY(0);
      if (e.s.vel.lengthSq() > 1e-4) e.s.yaw = Math.atan2(-e.s.vel.x, -e.s.vel.z);
      if (e.d >= e.len) {
        this.exiting.splice(k, 1);
        if (e.s.boat === this) e.s.boat = null;
        e.s.vel.multiplyScalar(0.8);
      }
    }
  }

  private putAshore(s: Soldier, ctx: BoatWorld): void {
    this.unboard(s);
    const tip = this.toWorld(this.rampTip(new Vector3()).add(new Vector3((this.rng.next() - 0.5) * 2, 0, -1.5)));
    s.pos.set(tip.x, ctx.world.col.heightAt(tip.x, tip.z), tip.z);
    s.vel.set(0, 0, 0);
  }

  // ------------------------------------------------------------------------------------------- collision on the beach
  private addColliders(ctx: BoatWorld): void {
    if (this.colliders.length) return;
    const col = ctx.world.col;
    for (const b of HULL_BOXES) {
      const c = this.toWorld(_v.set(...b.c));
      this.colliders.push(col.addBox(c.x, c.y, c.z, b.h[0], b.h[1], b.h[2], this.yaw, b.steel ? 'steel' : 'wood'));
    }
    this.rampColsOpen = false;
    this.setRampColliders(ctx, false);
  }

  private removeColliders(ctx: BoatWorld): void {
    for (const c of this.colliders) ctx.world.col.removeBox(c);
    for (const c of this.rampCols) ctx.world.col.removeBox(c);
    this.colliders = [];
    this.rampCols = [];
  }

  private updateRampColliders(ctx: BoatWorld): void {
    if (!this.colliders.length) return;
    const open = this.rampDown;
    if (open !== this.rampColsOpen || (!open && this.run.ramp > 0.3 && this.rampCols.length)) {
      this.rampColsOpen = open;
      this.setRampColliders(ctx, open);
    }
  }

  /** The closed ramp is a steel wall; the lowered ramp a few treads from the well floor down to the sand. */
  private setRampColliders(ctx: BoatWorld, open: boolean): void {
    const col = ctx.world.col;
    for (const c of this.rampCols) col.removeBox(c);
    this.rampCols = [];
    if (!open && this.run.ramp > 0.3) return; // swinging down: nothing to stand on or hide behind
    if (!open) {
      const [hx, hy, hz] = LCVP.hinge;
      const c = this.toWorld(_v.set(hx, hy + RAMP_BOX.c[1], hz + RAMP_BOX.c[2]));
      this.rampCols.push(col.addBox(c.x, c.y, c.z, RAMP_BOX.h[0], RAMP_BOX.h[1], RAMP_BOX.h[2], this.yaw, 'steel'));
      return;
    }
    const tip = this.rampTip(new Vector3());
    const [, hy, hz] = LCVP.hinge;
    const n = 3;
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n;
      const z = hz + (tip.z - hz) * f;
      const top = hy + (tip.y - hy) * f + 0.06;
      const c = this.toWorld(_v.set(0, top - 0.08, z));
      this.rampCols.push(col.addBox(c.x, c.y, c.z, LCVP.rampWidth / 2, 0.08, Math.abs(tip.z - hz) / (2 * n) + 0.02, this.yaw, 'steel'));
    }
  }

  // ------------------------------------------------------------------------------------------- damage
  raycast(origin: Vector3, dir: Vector3, maxDist: number): EntityHit | null {
    if (!this.alive) return null;
    let best: EntityHit | null = null;
    const hull = rayBoxes(this.hits, this.pos, this.quat, origin, dir, maxDist);
    if (hull.length) {
      const h = hull[0];
      best = { t: h.t, point: origin.clone().addScaledVector(dir, h.t), normal: h.nLocal.clone().applyQuaternion(this.quat), zone: h.zone };
    }
    const rq = this.quat.clone().multiply(_q.setFromAxisAngle(RIGHT, -this.rampAngleNow()));
    const rp = this.toWorld(new Vector3(...LCVP.hinge));
    const ramp = rayBoxes(this.rampHit, rp, rq, origin, dir, best ? best.t : maxDist);
    if (ramp.length && (!best || ramp[0].t < best.t)) {
      const h = ramp[0];
      best = { t: h.t, point: origin.clone().addScaledVector(dir, h.t), normal: h.nLocal.clone().applyQuaternion(rq), zone: 'ramp' };
    }
    return best;
  }

  onProjectile(hit: EntityHit, m: Munition, velocity: Vector3, source: Combatant | null, ctx: BattleContext): HitResponse {
    if (!this.alive) return { stop: true };
    if (source && source !== this) this.lastAttacker = source;
    const speed = velocity.length();
    const steel = hit.zone === 'ramp' || hit.zone === 'side' || hit.zone === 'cox';
    const cannon = m.diameterMm >= 20;
    ctx.effects.sparks(hit.point, cannon ? 10 : steel ? 4 : 1);
    if (cannon) {
      this.hull -= m.explosiveKg > 0 ? 0.08 + m.explosiveKg * 0.5 : 0.06;
      if (this.hull <= 0) this.sink(source, ctx, 'sunk');
      return { stop: m.explosiveKg > 0, velocity: velocity.clone().multiplyScalar(0.7) };
    }
    if (steel) {
      // 6 mm of hard plate: rifle and machine-gun ball rings off it; armour-piercing rounds get through close in
      const pen = penetrationAt(m, speed) > LCVP.plateMm * 1.5;
      if (!pen) {
        if (this.rng.next() < 0.3) safeSound(() => audio.ricochet(hit.point));
        return { stop: true };
      }
      return { stop: false, velocity: velocity.clone().multiplyScalar(0.55) };
    }
    // plywood: straight through, splinters
    this.hull -= 0.002;
    return { stop: false, velocity: velocity.clone().multiplyScalar(0.85) };
  }

  onBlast(center: Vector3, explosiveKg: number, source: Combatant | null, ctx: BattleContext): void {
    if (!this.alive) return;
    // distance from the burst to the hull (a box round the whole boat)
    const l = _v.copy(center).sub(this.pos).applyQuaternion(_q.copy(this.quat).invert());
    const dx = Math.max(0, Math.abs(l.x) - LCVP.beam / 2), dy = Math.max(0, l.y - 1.6, -l.y), dz = Math.max(0, Math.abs(l.z) - LCVP.length / 2);
    const d = Math.hypot(dx, dy, dz);
    if (source && source !== this) this.lastAttacker = source;
    if (explosiveKg >= 1.5 && d < 1.0) {
      // a direct hit: the boat breaks up and goes down with most of the men in it
      this.hull = 0;
      this.sink(source, ctx, 'direct hit');
      return;
    }
    const dmg = blastDamage(explosiveKg, d);
    if (dmg <= 0) return;
    this.hull -= dmg / 500;
    if (this.hull <= 0) this.sink(source, ctx, 'sunk');
  }

  /** Destroyed: the men in it killed or thrown into the sea; the hull settles by the bow and goes under. */
  sink(killer: Combatant | null, ctx: BattleContext, cause: string): void {
    if (!this.alive) return;
    this.alive = false;
    this.destroyedAt = ctx.time;
    this.hull = 0;
    if (!this.remote) ctx.reportKill(this, killer ?? this.lastAttacker, cause);
    ctx.effects.burn(() => (this.run.phase === 'gone' ? null : this.center), 25, 'smoke', 1.4);
    const owns = (s: Soldier): boolean => !s.remote && (!ctx.ownsDamage || ctx.ownsDamage(s));
    for (const s of [...this.seats, ...this.exiting.map((e) => e.s)]) {
      if (!s || !s.alive) continue;
      this.unboard(s);
      if (!owns(s)) continue;
      if (cause === 'direct hit' && this.rng.next() < 0.8) {
        applyGenericDamage(s.injury, 400);
        s.die(killer, 'killed in his landing craft', ctx);
      } else {
        // thrown into the sea beside the boat: he swims for the shallows
        const side = this.rng.next() < 0.5 ? -1 : 1;
        const p = this.toWorld(_v.set(side * (LCVP.beam / 2 + 0.6), 0, (this.rng.next() - 0.5) * 6));
        s.pos.set(p.x, Math.max(ctx.world.col.heightAt(p.x, p.z), ctx.world.terrain.waterLevel - 1.0), p.z);
        applyGenericDamage(s.injury, 15 + this.rng.next() * 40);
        if (s.injury.dead) s.die(killer, 'explosion', ctx);
      }
    }
    this.model.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh && !Array.isArray(mesh.material)) {
        const m = (mesh.material as MeshStandardMaterial).clone();
        m.color.multiplyScalar(0.35);
        mesh.material = m;
      }
    });
  }

  // ------------------------------------------------------------------------------------------- frame sync
  private sync(): void {
    this.quat.setFromEuler(new Euler(this.pitch, this.yaw, this.roll, 'YXZ'));
    this.model.position.copy(this.pos);
    this.model.quaternion.copy(this.quat);
    this.center.copy(this.pos).addScaledVector(UP, 1.1);
  }

  /** The puppet's swell (online): the host sends where it is; the bob is added here. */
  bob(t: number): { heave: number; pitch: number; roll: number } {
    const ph = this.phase;
    if (this.grounded || !this.alive) return { heave: 0, pitch: 0, roll: 0 };
    return {
      heave: 0.06 * Math.sin(1.4 * t + ph[0]) + 0.035 * Math.sin(2.3 * t + ph[1]),
      pitch: 0.022 * Math.sin(1.1 * t + ph[2]),
      roll: 0.028 * Math.sin(0.83 * t + ph[3]),
    };
  }
}
