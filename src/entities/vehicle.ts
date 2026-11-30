// Soft-skinned wheeled vehicle: truck, staff car or motorcycle with sidecar. Driven by the player or
// by a convoy AI, with seats, fuel, component damage (engine, tyres, fuel tank, body), fire, run-over
// and collision damage. Rifle bullets go through the thin body and can hit the people inside.
import { BoxGeometry, CylinderGeometry, Euler, Group, Mesh, MeshStandardMaterial, Object3D, Quaternion, SphereGeometry, Vector3 } from 'three';
import { audio, safeSound } from '../core/audio';
import { clamp, pointSegmentDistance, Rng } from '../core/math';
import { blastDamage, Faction, impactDamage, Munition } from '../sim/ballistics';
import { applyGenericDamage, applyHit } from '../sim/infantry';
import {
  DriveInput, GroundKind, newWheeledDamage, newWheeledDrive, repairWheeled, stepWheeled, WheeledDamage, WheeledDrive, WheeledSpec,
} from '../sim/vehicles';
import { mat, PALETTE } from '../world/assets';
import type { Soldier } from './soldier';
import type { BattleContext, Combatant, EntityHit, HitResponse } from './types';
import { HitBox, rayBoxes } from './vehicleUtil';
import { vehicleModel } from '../world/models';
import { mergeByMaterial, MergedPart } from '../world/mergeParts';

/** Beyond this distance (m) a vehicle is drawn as its merged copy (wheel spin and steering are not seen). */
const VEHICLE_MERGED_DISTANCE = 60;
/** Two-wheelers and cars/trucks are not drawn beyond these distances (m): under ~2 pixels at 1080p. */
const TWO_WHEELER_DRAW_DISTANCE = 550;
const VEHICLE_DRAW_DISTANCE = 2500;
/** Merged copies of each authored vehicle in its rest pose (shared by every vehicle of that type). */
const mergedCache = new Map<string, MergedPart[] | null>();

let nextId = 40000;

const wheelGeo = new Map<number, CylinderGeometry>();
const wheel = (r: number, w: number): CylinderGeometry => {
  const k = r * 1000 + w;
  let g = wheelGeo.get(k);
  if (!g) {
    g = new CylinderGeometry(r, r, w, 14);
    g.rotateZ(Math.PI / 2);
    wheelGeo.set(k, g);
  }
  return g;
};

export class WheeledVehicle implements Combatant {
  readonly id = nextId++;
  readonly kind = 'vehicle' as const;
  faction: Faction;
  name: string;
  tag?: string;
  alive = true;
  readonly spec: WheeledSpec;
  readonly pos = new Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  readonly quat = new Quaternion();
  readonly drive: WheeledDrive;
  readonly damage: WheeledDamage;
  readonly input: DriveInput = { throttle: 0, steer: 0, brake: true };
  /** People in the seats: the player (a Soldier) or AI crew (true = alive crewman). */
  readonly seats: (Soldier | boolean | null)[];
  /** Infantry riding in the back (AI convoys). */
  cargo = 0;
  readonly model = new Group();
  readonly center = new Vector3();
  readonly boundRadius: number;
  lastAttacker: Combatant | null = null;
  lastHitTime = -99;
  destroyedAt = -1;
  cause = '';
  private readonly boxes: HitBox[] = [];
  private readonly wheels: Object3D[] = [];
  private readonly steerWheels: Object3D[] = [];
  private readonly figures: (Object3D | null)[] = [];
  /** Online: a puppet of a vehicle driven on another machine. */
  remote = false;
  /** Bicycle cranks (turn with the rear wheel). */
  private crank: Object3D | null = null;
  private readonly rng = new Rng(Math.floor(Math.random() * 1e6));
  private burning = false;
  private engineWasOn = false;
  /** The parts in one mesh per material (see setViewDistance), and the separate parts it stands in for. */
  private merged: Group | null = null;
  private parts: Object3D[] = [];
  private showMerged = false;
  /** Wheels and steering still in the rest pose (never driven): the merged copy is then exact at any distance. */
  private pristine = true;

  constructor(spec: WheeledSpec, faction: Faction) {
    this.spec = spec;
    this.faction = faction;
    this.name = spec.name;
    this.drive = newWheeledDrive(spec);
    this.damage = newWheeledDamage();
    this.seats = spec.seats.map(() => null);
    this.boundRadius = Math.hypot(spec.length, spec.width, spec.height) / 2;
    this.build();
  }

  // -------------------------------------------------------------------------------------------
  // Model and hit boxes
  // -------------------------------------------------------------------------------------------
  private build(): void {
    const s = this.spec;
    const L = s.length, W = s.width, R = s.wheelR;
    const paint = mat(s.color, { roughness: 0.75 });
    const dark = mat(0x23241f, { roughness: 0.8 });
    const tyre = mat(0x1b1b19, { roughness: 0.95 });
    const glass = mat(0x2c3a40, { roughness: 0.2, metalness: 0.3 });
    const canvas = mat(this.faction === Faction.Poland ? 0x6f6a4a : 0x5d5f56, { roughness: 1 });
    const wood = mat(PALETTE.wood, { roughness: 0.9 });
    const chrome = mat(0x8c8c86, { metalness: 0.7, roughness: 0.35 });
    const box = (w: number, h: number, d: number, m: MeshStandardMaterial, x: number, y: number, z: number, parent: Object3D = this.model): Mesh => {
      const mesh = new Mesh(new BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const addWheel = (x: number, z: number, steer: boolean, width = 0.22, r = R): void => {
      const pivot = new Object3D();
      pivot.position.set(x, r, z);
      const w = new Mesh(wheel(r, width), tyre);
      w.castShadow = true;
      const hub = new Mesh(wheel(r * 0.45, width + 0.02), dark);
      w.add(hub);
      pivot.add(w);
      this.model.add(pivot);
      this.wheels.push(w);
      if (steer) this.steerWheels.push(pivot);
    };
    const zf = -s.wheelbase / 2 - (s.kind === 'truck' ? 0.45 : 0.1), zr = zf + s.wheelbase;
    if (s.kind === 'truck') {
      // Chassis, bonnet, cab, cargo bed with canvas tilt
      box(W * 0.5, 0.22, L * 0.95, dark, 0, R + 0.25, 0);
      box(0.95, 0.75, 1.25, paint, 0, R + 0.75, -L / 2 + 0.65);
      box(0.98, 0.45, 0.05, dark, 0, R + 0.62, -L / 2 + 0.02); // radiator
      box(W * 0.95, 1.05, 1.15, paint, 0, R + 1.05, -L / 2 + 1.85);
      box(W * 0.85, 0.42, 0.04, glass, 0, R + 1.3, -L / 2 + 1.27);
      box(W, 0.45, L * 0.55, wood, 0, R + 0.75, L / 2 - L * 0.29);
      const tilt = box(W * 0.98, 1.1, L * 0.53, canvas, 0, R + 1.5, L / 2 - L * 0.29);
      tilt.scale.y = 1;
      // Mudguards and running boards
      for (const sx of [-1, 1]) {
        box(0.32, 0.06, 0.9, dark, sx * (W / 2 - 0.12), R * 2 + 0.05, zf);
        box(0.25, 0.05, 1.0, dark, sx * (W / 2 - 0.05), R + 0.35, -L / 2 + 1.85);
      }
      for (const sx of [-1, 1]) {
        const hl = new Mesh(new SphereGeometry(0.09, 8, 6), chrome);
        hl.position.set(sx * 0.62, R + 0.95, -L / 2 + 0.2);
        this.model.add(hl);
      }
      addWheel(-W / 2 + 0.2, zf, true);
      addWheel(W / 2 - 0.2, zf, true);
      addWheel(-W / 2 + 0.25, zr, false, 0.4);
      addWheel(W / 2 - 0.25, zr, false, 0.4);
      this.boxes.push(
        { zone: 'engine', c: new Vector3(0, R + 0.75, -L / 2 + 0.65), h: new Vector3(0.48, 0.4, 0.62) },
        { zone: 'cab', c: new Vector3(0, R + 1.05, -L / 2 + 1.85), h: new Vector3(W / 2, 0.55, 0.58) },
        { zone: 'fuel', c: new Vector3(-W / 2 + 0.2, R + 0.45, -L / 2 + 2.0), h: new Vector3(0.2, 0.2, 0.35) },
        { zone: 'bed', c: new Vector3(0, R + 1.25, L / 2 - L * 0.29), h: new Vector3(W / 2, 0.95, L * 0.27) },
      );
    } else if (s.kind === 'car') {
      box(W * 0.9, 0.5, L * 0.92, paint, 0, R + 0.35, 0.05);
      box(0.8, 0.42, 1.15, paint, 0, R + 0.5, -L / 2 + 0.6);
      box(0.82, 0.4, 0.05, dark, 0, R + 0.45, -L / 2 + 0.02);
      box(W * 0.85, 0.36, 0.03, glass, 0, R + 0.95, -L / 2 + 1.25).rotation.x = -0.15;
      // Seats and folded hood
      box(W * 0.8, 0.35, 0.45, dark, 0, R + 0.55, -0.2);
      box(W * 0.8, 0.4, 0.45, dark, 0, R + 0.6, 0.65);
      box(W * 0.9, 0.22, 0.35, canvas, 0, R + 0.72, L / 2 - 0.25);
      // Spare wheel at the back, fenders
      const spare = new Mesh(wheel(R, 0.18), tyre);
      spare.rotation.y = Math.PI / 2;
      spare.position.set(0, R + 0.4, L / 2 + 0.05);
      this.model.add(spare);
      for (const sx of [-1, 1]) for (const z of [zf, zr]) box(0.26, 0.05, 0.75, paint, sx * (W / 2 - 0.08), R * 2 + 0.02, z);
      addWheel(-W / 2 + 0.15, zf, true, 0.2);
      addWheel(W / 2 - 0.15, zf, true, 0.2);
      addWheel(-W / 2 + 0.15, zr, false, 0.2);
      addWheel(W / 2 - 0.15, zr, false, 0.2);
      this.boxes.push(
        { zone: 'engine', c: new Vector3(0, R + 0.5, -L / 2 + 0.6), h: new Vector3(0.42, 0.25, 0.6) },
        { zone: 'cab', c: new Vector3(0, R + 0.45, 0.2), h: new Vector3(W / 2, 0.4, L / 2 - 1.2) },
        { zone: 'fuel', c: new Vector3(0, R + 0.35, L / 2 - 0.4), h: new Vector3(0.4, 0.18, 0.22) },
      );
    } else {
      // Motorcycle (left) and sidecar (right); solo motorcycles and bicycles on the centre line
      const solo = !s.sidecar;
      const bx = solo ? 0 : -0.25;
      box(0.12, 0.12, s.wheelbase * 0.9, dark, bx, R + 0.25, 0);
      box(0.22, 0.25, 0.4, dark, bx, R + 0.2, 0.0); // engine
      box(0.2, 0.16, 0.42, paint, bx, R + 0.5, -0.18); // tank
      box(0.2, 0.06, 0.3, dark, bx, R + 0.55, 0.22); // saddle
      box(0.6, 0.04, 0.04, chrome, bx, R + 0.75, -0.55); // handlebar
      box(0.05, 0.5, 0.05, chrome, bx, R + 0.45, -s.wheelbase / 2 + 0.05).rotation.x = 0.35;
      if (!solo) {
        box(0.55, 0.45, 1.45, paint, 0.5, 0.45, 0.1);
        box(0.6, 0.06, 0.25, paint, 0.5, 0.67, -0.55);
        box(0.08, 0.08, 0.9, dark, 0.2, 0.3, 0.1); // sidecar frame
      }
      const pivotF = new Object3D();
      pivotF.position.set(bx, R, -s.wheelbase / 2);
      const wf = new Mesh(wheel(R, 0.1), tyre);
      pivotF.add(wf);
      this.model.add(pivotF);
      this.wheels.push(wf);
      this.steerWheels.push(pivotF);
      const wr = new Mesh(wheel(R, 0.1), tyre);
      wr.position.set(bx, R, s.wheelbase / 2);
      this.model.add(wr);
      this.wheels.push(wr);
      if (!solo) {
        const ws = new Mesh(wheel(R * 0.95, 0.1), tyre);
        ws.position.set(0.82, R * 0.95, 0.25);
        this.model.add(ws);
        this.wheels.push(ws);
      }
      if (s.kind === 'bicycle') {
        this.boxes.push({ zone: 'cab', c: new Vector3(0, R + 0.25, 0), h: new Vector3(0.05, 0.3, 0.5) });
      } else {
        this.boxes.push(
          { zone: 'engine', c: new Vector3(bx, R + 0.2, 0), h: new Vector3(0.14, 0.15, 0.25) },
          { zone: 'fuel', c: new Vector3(bx, R + 0.5, -0.18), h: new Vector3(0.11, 0.09, 0.22) },
        );
        if (!solo) this.boxes.push({ zone: 'cab', c: new Vector3(0.5, 0.45, 0.1), h: new Vector3(0.3, 0.25, 0.75) });
      }
    }
    // Tyres as hit zones
    const tz = (i: number): number => (i < 2 ? zf : zr);
    if (s.kind === 'motorcycle' || s.kind === 'bicycle') {
      this.boxes.push({ zone: 'tyre0', c: new Vector3(-0.25, R, -s.wheelbase / 2), h: new Vector3(0.06, R, R) });
      this.boxes.push({ zone: 'tyre2', c: new Vector3(-0.25, R, s.wheelbase / 2), h: new Vector3(0.06, R, R) });
    } else {
      for (let i = 0; i < 4; i++) this.boxes.push({ zone: `tyre${i}`, c: new Vector3((i % 2 ? 1 : -1) * (W / 2 - 0.18), R, tz(i)), h: new Vector3(0.14, R, R) });
    }
    // Seated figures (shown for AI crew and for the player in third person)
    const uni = mat(this.faction === Faction.Poland ? PALETTE.plUniform : PALETTE.deUniform);
    const helmet = mat(this.faction === Faction.Poland ? PALETTE.plHelmet : PALETTE.deHelmet, { roughness: 0.6 });
    const skin = mat(PALETTE.skin);
    for (const seat of s.seats) {
      if (seat.name === 'Cargo bed') {
        this.figures.push(null);
        continue;
      }
      const f = new Group();
      box(0.4, 0.55, 0.26, uni, 0, 0.3, 0, f);
      const head = new Mesh(new SphereGeometry(0.11, 8, 6), skin);
      head.position.set(0, 0.7, 0);
      f.add(head);
      const hm = new Mesh(new SphereGeometry(0.145, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), helmet);
      hm.position.set(0, 0.73, 0);
      f.add(hm);
      box(0.12, 0.12, 0.45, uni, -0.1, 0.05, -0.22, f);
      box(0.12, 0.12, 0.45, uni, 0.1, 0.05, -0.22, f);
      f.position.set(...seat.pos);
      f.visible = false;
      this.model.add(f);
      this.figures.push(f);
    }
    this.useAuthoredModel();
  }

  /**
   * Replaces the simple box body with the Blender model when it is loaded. Hit zones, seats and
   * figures stay as defined above (they follow the specification's dimensions).
   */
  private useAuthoredModel(): void {
    const vm = vehicleModel(this.spec.id);
    if (!vm) return;
    for (const c of [...this.model.children]) if (!this.figures.includes(c)) this.model.remove(c);
    this.wheels.length = 0;
    this.steerWheels.length = 0;
    for (const o of vm.body) this.model.add(o);
    for (const w of vm.wheels) {
      if (!w.front) {
        this.model.add(w.obj);
        this.wheels.push(w.obj);
        continue;
      }
      // front wheels turn about a vertical axis through the hub; the wheel spins inside the pivot
      const pivot = new Object3D();
      pivot.position.copy(w.obj.position);
      w.obj.position.set(0, 0, 0);
      pivot.add(w.obj);
      if (vm.steer && w.obj.name === 'wheel_f') {
        vm.steer.position.set(0, 0, 0);
        pivot.add(vm.steer);
      }
      this.model.add(pivot);
      this.wheels.push(w.obj);
      this.steerWheels.push(pivot);
    }
    if (vm.crank) {
      this.model.add(vm.crank);
      this.crank = vm.crank;
    }
    this.buildMerged();
  }

  /** The merged copy of the authored parts (built once per vehicle type, geometry shared). */
  private buildMerged(): void {
    const parts = this.model.children.filter((c) => !this.figures.includes(c));
    let cached = mergedCache.get(this.spec.id);
    if (cached === undefined) {
      cached = mergeByMaterial(parts, this.model);
      mergedCache.set(this.spec.id, cached);
    }
    if (!cached) return;
    const g = new Group();
    g.name = 'merged';
    for (const p of cached) {
      const m = new Mesh(p.geometry, p.material);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
    g.visible = false;
    g.userData.markRoot = this.model; // bullet marks on it stay with the vehicle when the parts are shown
    this.parts = parts;
    this.merged = g;
    this.model.add(g);
  }

  /** The wheels or steering moved: the separate parts are shown until the next distance check. */
  private leaveRest(): void {
    this.pristine = false;
    if (!this.showMerged || !this.merged) return;
    this.showMerged = false;
    this.merged.visible = false;
    for (const p of this.parts) p.visible = true;
  }

  /**
   * Detail by distance from the camera: the separate parts close up or while someone is aboard, the merged
   * copy (a few draw calls instead of a few dozen) beyond VEHICLE_MERGED_DISTANCE or while the vehicle has
   * never been driven, and nothing at all once it would be a speck.
   */
  setViewDistance(d: number): void {
    const two = this.spec.kind === 'motorcycle' || this.spec.kind === 'bicycle';
    this.model.visible = d < (two ? TWO_WHEELER_DRAW_DISTANCE : VEHICLE_DRAW_DISTANCE);
    if (!this.merged) return;
    const aboard = this.seats.some((o) => o !== null && o !== false);
    const merged = !aboard && (d > VEHICLE_MERGED_DISTANCE || this.pristine);
    if (merged === this.showMerged) return;
    this.showMerged = merged;
    this.merged.visible = merged;
    for (const p of this.parts) p.visible = !merged;
  }

  // -------------------------------------------------------------------------------------------
  place(x: number, z: number, yaw: number, ctx: { world: { col: { heightAt(x: number, z: number): number } } }): void {
    this.pos.set(x, ctx.world.col.heightAt(x, z), z);
    this.yaw = yaw;
    this.syncModel();
  }

  forward(out = new Vector3()): Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** World position of a seat (occupant's hips). */
  seatWorld(i: number, out = new Vector3()): Vector3 {
    return out.set(...this.spec.seats[i].pos).applyQuaternion(this.quat).add(this.pos);
  }

  get driverSeat(): number {
    return this.spec.seats.findIndex((s) => s.driver);
  }

  /** Someone (player or AI crew) sits at the wheel. */
  get hasDriver(): boolean {
    const d = this.seats[this.driverSeat];
    return d === true || (d !== null && d !== false && d.alive);
  }

  freeSeat(preferDriver: boolean): number {
    if (this.remote) return this.seats.findIndex((s, i) => (s === null || s === false) && i !== this.driverSeat); // ride along only
    if (preferDriver && this.seats[this.driverSeat] === null) return this.driverSeat;
    return this.seats.findIndex((s, i) => (s === null || s === false) && (i !== this.driverSeat || preferDriver));
  }

  get fuelFraction(): number {
    return this.spec.fuelL > 0 ? this.drive.fuel / this.spec.fuelL : 1;
  }

  // -------------------------------------------------------------------------------------------
  update(dt: number, ctx: BattleContext): void {
    const col = ctx.world.col;
    if (!this.alive || this.remote) {
      if (this.remote) {
        const spin = (this.drive.speed * dt) / this.spec.wheelR;
        if (this.pristine && (spin !== 0 || this.drive.wheel !== 0)) this.leaveRest();
        for (const w of this.wheels) w.rotation.x -= spin;
        for (const p of this.steerWheels) p.rotation.y = this.drive.wheel;
        if (this.crank) this.crank.rotation.x -= spin / 2.6;
      }
      this.syncModel();
      return;
    }
    const d = this.damage;
    // Fire: burns the body down; occupants must get out.
    if (d.onFire) {
      d.body -= dt / 22;
      d.engine = Math.max(0, d.engine - dt / 30);
      this.drive.fuel = Math.max(0, this.drive.fuel - dt * 0.3);
      if (!this.burning) {
        this.burning = true;
        ctx.effects.burn(() => (this.alive ? this.center : null), 60, 'fire', this.spec.kind === 'truck' ? 1.2 : 0.8);
      }
      for (let i = 0; i < this.seats.length; i++) {
        const o = this.seats[i];
        if (o && o !== true && o.alive) {
          applyGenericDamage(o.injury, dt * 6);
          if (o.injury.dead) o.die(this.lastAttacker, 'burned', ctx);
        }
      }
    }
    if (d.body <= 0) {
      this.destroy(this.lastAttacker, ctx, d.onFire ? 'burned out' : 'destroyed');
      return;
    }
    // Parked and empty: skip the physics.
    const moving = Math.abs(this.drive.speed) > 0.01 || (this.input.throttle !== 0 && this.hasDriver);
    if (!this.hasDriver) {
      this.input.throttle = 0;
      this.input.brake = true;
    }
    // Recorded before the sound: a sound error must never leave the start pending (it would retry every frame).
    const started = this.drive.engineOn && !this.engineWasOn;
    this.engineWasOn = this.drive.engineOn;
    if (started) safeSound(() => audio.engineStart(this.pos));
    if (this.drive.engineOn && (d.engine <= 0 || this.drive.fuel <= 0)) this.drive.engineOn = false;
    if (moving || this.drive.engineOn) {
      const fwd = this.forward();
      const half = this.spec.length * 0.4;
      const hF = col.groundAt(this.pos.x + fwd.x * half, this.pos.z + fwd.z * half, this.pos.y + 1.5, 0.3);
      const hB = col.groundAt(this.pos.x - fwd.x * half, this.pos.z - fwd.z * half, this.pos.y + 1.5, 0.3);
      const slope = clamp((hF - hB) / (2 * half), -0.6, 0.6);
      const t = ctx.world.terrain;
      const surf = t.surface(this.pos.x, this.pos.z, this.pos.y);
      const ground: GroundKind = surf === 'road' || surf === 'concrete' ? 'road' : surf === 'sand' ? 'sand' : surf === 'forest' ? 'forest' : surf === 'mud' ? 'mud' : 'field';
      const prevSpeed = this.drive.speed;
      stepWheeled(this.spec, this.drive, d, this.input, ground, slope, dt);
      const newYaw = this.yaw + this.drive.yawRate * dt;
      const nx = this.pos.x - Math.sin(newYaw) * this.drive.speed * dt;
      const nz = this.pos.z - Math.cos(newYaw) * this.drive.speed * dt;
      const blocked = col.overlapsFootprint(nx, nz, this.spec.width / 2, this.spec.length / 2, newYaw, this.pos.y + 0.3, this.pos.y + this.spec.height, true)
        || this.blockedByVehicle(nx, nz, ctx);
      if (blocked) {
        this.crash(Math.abs(prevSpeed), ctx);
        this.drive.speed *= -0.15;
      } else {
        this.pos.x = nx;
        this.pos.z = nz;
        this.yaw = newYaw;
      }
      this.pos.x = clamp(this.pos.x, t.minX + 8, t.maxX - 8);
      this.pos.z = clamp(this.pos.z, t.minZ + 8, t.maxZ - 8);
      // Deep water drowns the engine.
      if (col.groundAt(this.pos.x, this.pos.z, this.pos.y + 1.2) < t.waterLevel - 0.7) { // a bridge deck is not water
        d.engine = 0;
        this.drive.speed *= 0.9;
      }
      // Terrain following
      const f2 = this.forward();
      const r2 = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const g = (x: number, z: number): number => col.groundAt(x, z, this.pos.y + 1.2, 0.3);
      const gF = g(this.pos.x + f2.x * half, this.pos.z + f2.z * half);
      const gB = g(this.pos.x - f2.x * half, this.pos.z - f2.z * half);
      const w2 = this.spec.width * 0.4;
      const gL = g(this.pos.x - r2.x * w2, this.pos.z - r2.z * w2);
      const gR = g(this.pos.x + r2.x * w2, this.pos.z + r2.z * w2);
      const targetY = Math.max((gF + gB + gL + gR) / 4, t.waterLevel - 1.2);
      this.pos.y += (targetY - this.pos.y) * Math.min(1, dt * 10);
      this.pitch += (Math.atan2(gF - gB, 2 * half) - this.pitch) * Math.min(1, dt * 8);
      this.roll += (Math.atan2(gR - gL, 2 * w2) - this.roll) * Math.min(1, dt * 8);
      this.runOver(ctx);
    }
    // Wheels
    const spin = (this.drive.speed * dt) / this.spec.wheelR;
    if (this.pristine && (spin !== 0 || this.drive.wheel !== 0)) this.leaveRest();
    for (const w of this.wheels) w.rotation.x -= spin;
    if (this.crank) this.crank.rotation.x -= spin / 2.6; // chain ring about 2.6 times the rear sprocket
    for (const p of this.steerWheels) p.rotation.y = this.drive.wheel;
    this.syncModel();
  }

  private blockedByVehicle(nx: number, nz: number, ctx: BattleContext): boolean {
    for (const c of ctx.combatants()) {
      if (c === this || (c.kind !== 'tank' && c.kind !== 'vehicle')) continue;
      const o = c as unknown as { pos: Vector3; spec: { length: number } };
      const d = Math.hypot(o.pos.x - nx, o.pos.z - nz);
      if (d < (this.spec.length + o.spec.length) * 0.4 && d < Math.hypot(o.pos.x - this.pos.x, o.pos.z - this.pos.z)) return true;
    }
    return false;
  }

  /** Hitting a wall, tree or vehicle: damage from the speed of impact. */
  private crash(speed: number, ctx: BattleContext): void {
    if (speed < 4) return;
    const e = (speed - 4) / 10;
    this.damage.body -= e * 0.35;
    this.damage.engine = Math.max(0, this.damage.engine - e * 0.5);
    if (speed > 9) this.damage.tyres[this.rng.int(0, 1)] = 0;
    ctx.effects.sparks(this.center.clone().addScaledVector(this.forward(), this.spec.length / 2), 8 + Math.round(e * 10));
    safeSound(() => audio.impact(this.center, true));
    for (let i = 0; i < this.seats.length; i++) {
      const o = this.seats[i];
      if (o && o !== true && o.alive && speed > 7) {
        applyGenericDamage(o.injury, (speed - 7) * 6);
        if (o.injury.dead) o.die(null, 'vehicle crash', ctx);
      }
    }
  }

  /** Soldiers in the vehicle's path are knocked down. */
  private runOver(ctx: BattleContext): void {
    const v = Math.abs(this.drive.speed);
    if (v < 1) return;
    const inv = this.quat.clone().invert();
    for (const c of ctx.combatants()) {
      if (c.kind !== 'soldier' || !c.alive) continue;
      const s = c as Soldier;
      const l = s.pos.clone().sub(this.pos).applyQuaternion(inv);
      if (Math.abs(l.x) > this.spec.width / 2 + 0.3 || Math.abs(l.z) > this.spec.length / 2 + 0.3 || l.y > 1.5) continue;
      // Pushed to the side
      const side = new Vector3(Math.sign(l.x || 1) * (this.spec.width / 2 + 0.5 - Math.abs(l.x)), 0, 0).applyQuaternion(this.quat);
      s.pos.add(side);
      if (v > 3) {
        applyGenericDamage(s.injury, v * v * 1.5);
        if (s.injury.dead && s.alive) s.die(this.driverCombatant(), 'run over', ctx);
      }
    }
  }

  private driverCombatant(): Combatant {
    const d = this.seats[this.driverSeat];
    return d && d !== true ? d : this;
  }

  private syncModel(): void {
    this.quat.setFromEuler(new Euler(this.pitch, this.yaw, this.roll, 'YXZ'));
    this.model.position.copy(this.pos);
    this.model.quaternion.copy(this.quat);
    this.center.copy(this.pos).setY(this.pos.y + this.spec.height * 0.45);
  }

  /** Shows the seated figures: AI crew always, the player only in third person. */
  showFigures(playerVisible: boolean): void {
    this.seats.forEach((o, i) => {
      const f = this.figures[i];
      if (!f) return;
      f.visible = this.alive && (o === true || (o !== null && o !== false && o.alive && (playerVisible || !o.isPlayer)));
    });
  }

  repair(amount: number): boolean {
    return repairWheeled(this.damage, amount);
  }

  // -------------------------------------------------------------------------------------------
  // Damage
  // -------------------------------------------------------------------------------------------
  raycast(origin: Vector3, dir: Vector3, maxDist: number): EntityHit | null {
    const hits = rayBoxes(this.boxes, this.pos, this.quat, origin, dir, maxDist);
    if (!hits.length) return null;
    const h = hits[0];
    return { t: h.t, point: origin.clone().addScaledVector(dir, h.t), normal: h.nLocal.clone().applyQuaternion(this.quat), zone: h.zone };
  }

  onProjectile(hit: EntityHit, m: Munition, velocity: Vector3, source: Combatant | null, ctx: BattleContext): HitResponse {
    if (!this.alive) return { stop: true };
    if (source && source !== this) this.lastAttacker = source;
    this.lastHitTime = ctx.time;
    const speed = velocity.length();
    const energy = 0.5 * m.massKg * speed * speed; // J
    const cannon = m.diameterMm >= 20;
    const d = this.damage;
    const zone = hit.zone;
    ctx.effects.sparks(hit.point, cannon ? 10 : 3);
    safeSound(() => audio.impact(hit.point, true));
    if (zone.startsWith('tyre')) {
      d.tyres[Number(zone.slice(4))] = 0;
    } else if (zone === 'engine') {
      d.engine = Math.max(0, d.engine - energy / 5000 - (cannon ? 0.6 : 0));
      if (cannon && this.rng.next() < 0.25) d.onFire = true;
    } else if (zone === 'fuel') {
      d.fuelTank = Math.max(0, d.fuelTank - 0.35);
      d.fuelLeak += 0.12;
      if (this.drive.fuel > 1 && this.rng.next() < (cannon ? 0.6 : m.kind === 'apBullet' ? 0.12 : 0.04)) d.onFire = true;
    } else {
      d.body -= energy / (cannon ? 4000 : 60000);
    }
    if (cannon && m.explosiveKg > 0) d.body -= m.explosiveKg * 8;
    // The bullet carries on through thin sheet metal and can hit the people inside.
    const dir = velocity.clone().normalize();
    const end = hit.point.clone().addScaledVector(dir, this.spec.width + 1);
    for (let i = 0; i < this.seats.length; i++) {
      const o = this.seats[i];
      if (!o) continue;
      const seat = this.seatWorld(i);
      const torso = seat.clone().add(new Vector3(0, 0.35, 0).applyQuaternion(this.quat));
      const head = seat.clone().add(new Vector3(0, 0.72, 0).applyQuaternion(this.quat));
      const dHead = pointSegmentDistance(head, hit.point, end), dTorso = pointSegmentDistance(torso, hit.point, end);
      if (dHead > 0.16 && dTorso > 0.3) continue;
      const zoneHit = dHead <= 0.16 ? 'head' : 'torso';
      if (o === true) {
        this.seats[i] = false;
        if (this.figures[i]) this.figures[i]!.visible = false;
        if (i === this.driverSeat) this.input.throttle = 0;
        ctx.effects.blood(zoneHit === 'head' ? head : torso);
      } else if (o.alive) {
        applyHit(o.injury, zoneHit, impactDamage(m, speed * 0.8) * (source && source.faction === o.faction && ctx.realism === 'arcade' ? 0 : 1));
        o.lastHitTime = ctx.time;
        o.lastDamageDir.copy(dir).negate();
        ctx.effects.blood(zoneHit === 'head' ? head : torso);
        if (o.injury.dead) o.die(source, zoneHit === 'head' ? 'headshot' : 'shot', ctx);
      }
      break;
    }
    if (d.body <= 0) {
      this.destroy(source, ctx, d.onFire ? 'burned out' : 'destroyed');
      return { stop: true, feedback: 'Destroyed' };
    }
    if (!cannon && m.diameterMm < 15 && !zone.startsWith('tyre') && zone !== 'engine') {
      return { stop: false, velocity: velocity.clone().multiplyScalar(0.65), feedback: zone === 'fuel' ? 'Fuel tank hit' : undefined };
    }
    return { stop: true, feedback: zone === 'engine' ? 'Engine hit' : zone.startsWith('tyre') ? 'Tyre hit' : zone === 'fuel' ? 'Fuel tank hit' : undefined };
  }

  onBlast(center: Vector3, explosiveKg: number, source: Combatant | null, ctx: BattleContext): void {
    if (!this.alive) return;
    const dist = Math.max(0, center.distanceTo(this.center) - this.spec.width * 0.4);
    const dmg = blastDamage(explosiveKg, dist);
    if (dmg <= 0) return;
    if (source && source !== this) this.lastAttacker = source;
    this.lastHitTime = ctx.time;
    const d = this.damage;
    d.body -= dmg / 160;
    d.engine = Math.max(0, d.engine - dmg / 220);
    if (dmg > 40) d.tyres[this.rng.int(0, 3)] = 0;
    if (dmg > 60) {
      d.fuelLeak += 0.2;
      if (this.drive.fuel > 1 && this.rng.next() < 0.4) d.onFire = true;
    }
    for (let i = 0; i < this.seats.length; i++) {
      const o = this.seats[i];
      if (o === true && dmg > 50 + this.rng.next() * 60) {
        this.seats[i] = false;
        if (this.figures[i]) this.figures[i]!.visible = false;
      } else if (o && o !== true && o.alive) {
        applyGenericDamage(o.injury, dmg * 0.7);
        if (o.injury.dead) o.die(source, 'explosion', ctx);
      }
    }
    if (d.body <= 0) this.destroy(source, ctx, 'destroyed');
  }

  destroy(killer: Combatant | null, ctx: BattleContext, cause: string): void {
    if (!this.alive) return;
    this.alive = false;
    this.cause = cause;
    this.destroyedAt = ctx.time;
    this.drive.speed = 0;
    this.drive.engineOn = false;
    this.damage.destroyed = true;
    const by = killer ?? this.lastAttacker;
    ctx.reportKill(this, by, cause);
    if (this.drive.fuel > 2) ctx.effects.burn(() => this.center, 120, 'fire', this.spec.kind === 'truck' ? 1.3 : 0.9);
    else ctx.effects.burn(() => this.center, 60, 'smoke');
    this.model.traverse((o) => {
      if (o instanceof Mesh && !Array.isArray(o.material)) {
        const m = o.material.clone();
        if ('color' in m) (m as { color: { multiplyScalar(n: number): void } }).color.multiplyScalar(0.3);
        o.material = m;
      }
    });
    for (let i = 0; i < this.seats.length; i++) {
      const o = this.seats[i];
      if (o === true) this.seats[i] = false;
      else if (o && o.alive && cause !== 'burned out') o.die(by, 'vehicle destroyed', ctx);
    }
    this.showFigures(false);
  }
}
