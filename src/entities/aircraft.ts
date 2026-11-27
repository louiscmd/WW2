// Aircraft entity: wraps the flight model, builds a procedural model from the spec dimensions,
// fires fixed guns and bombs, runs AI gunner stations and resolves hits per zone.
import {
  BoxGeometry, CircleGeometry, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry,
  Quaternion, SphereGeometry, Vector2, Vector3,
} from 'three';
import { audio } from '../core/audio';
import { clamp, DEG, Rng } from '../core/math';
import { settings } from '../core/settings';
import { blastDamage, Faction, findMunition, Munition } from '../sim/ballistics';
import {
  aeroFor, AeroModel, AircraftControls, AircraftSpec, AircraftState, AircraftZone, applyAircraftHit, ASSISTS_ARCADE, ASSISTS_REALISTIC,
  ASSISTS_SIMULATOR, fixedGunDirection, isDestroyed, makeAirStart, makeGroundStart, neutralControls, stepAircraft,
} from '../sim/flight';
import { findWeapon, WeaponSpec } from '../sim/infantry';
import { leadPoint } from '../sim/autopilot';
import { balkenkreuzMaterial, mat, PALETTE, szachownicaMaterial } from '../world/assets';
import type { BattleContext, Combatant, EntityHit, HitResponse } from './types';
import { HitBox, rayBoxes } from './vehicleUtil';

let nextId = 10000;

interface GunnerRuntime {
  yaw: number;
  pitch: number;
  timer: number;
  ammo: number;
  burst: number;
  weapon: WeaponSpec;
  munition: Munition;
}

export class Aircraft implements Combatant {
  readonly id = nextId++;
  readonly kind = 'aircraft' as const;
  readonly spec: AircraftSpec;
  readonly aero: AeroModel;
  faction: Faction;
  name: string;
  tag?: string;
  alive = true;
  state: AircraftState;
  controls: AircraftControls = neutralControls();
  triggerGuns = false;
  readonly model = new Group();
  readonly center = new Vector3();
  readonly boundRadius: number;
  /** Seat occupied by the player: -1 none, 0 pilot, >0 gunner station index+1. */
  playerSeat = -1;
  lastAttacker: Combatant | null = null;
  lastAttackTime = -99;
  destroyedAt = -1;
  private readonly gunTimers: number[];
  private readonly gunSpecs: WeaponSpec[];
  private readonly gunMunitions: Munition[];
  readonly gunners: GunnerRuntime[];
  private readonly hitBoxes: HitBox[];
  private readonly inner: HitBox[];
  private readonly prop: Object3D[] = [];
  private readonly propDisc: Mesh[] = [];
  private readonly gear: Object3D[] = [];
  private readonly rng: Rng;
  private bombCooldown = 0;
  /** Local-space eye point for the cockpit camera. */
  readonly cockpitEye: Vector3;
  shotsFired = 0;

  constructor(spec: AircraftSpec, faction: Faction) {
    this.spec = spec;
    this.aero = aeroFor(spec);
    this.faction = faction;
    this.name = spec.name;
    this.rng = new Rng(this.id * 7919);
    this.state = makeAirStart(spec, this.aero, new Vector3(), 0, 80);
    this.boundRadius = Math.max(spec.wingSpan, spec.length) * 0.6;
    this.gunTimers = spec.guns.map(() => 0);
    this.gunSpecs = spec.guns.map((g) => findWeapon(g.weapon));
    this.gunMunitions = this.gunSpecs.map((w) => findMunition(w.munition));
    this.gunners = spec.gunners.map((g) => {
      const w = findWeapon(g.weapon);
      return { yaw: g.yawCenterDeg * DEG, pitch: 0, timer: 0, ammo: g.ammo, burst: 0, weapon: w, munition: findMunition(w.munition) };
    });
    const L = spec.length, B = spec.wingSpan, R = this.fuselageRadius();
    const wingY = this.wingY(), wingZ = -0.08 * L, chord = spec.wingArea / B;
    this.hitBoxes = [
      { zone: 'engine', c: new Vector3(0, 0, -0.43 * L), h: new Vector3(R * 1.05, R * 1.05, 0.08 * L) },
      { zone: 'fuselage', c: new Vector3(0, 0, 0.02 * L), h: new Vector3(R, R, 0.37 * L) },
      { zone: 'wingL', c: new Vector3(-B / 4 - R / 2, wingY, wingZ), h: new Vector3(B / 4 - R / 2, 0.18, chord / 2) },
      { zone: 'wingR', c: new Vector3(B / 4 + R / 2, wingY, wingZ), h: new Vector3(B / 4 - R / 2, 0.18, chord / 2) },
      { zone: 'tail', c: new Vector3(0, R * 0.8, 0.44 * L), h: new Vector3(0.18 * B, 0.18 * spec.height + 0.3, 0.07 * L) },
    ];
    if (spec.engines === 2) {
      this.hitBoxes.push({ zone: 'engine', c: new Vector3(-0.18 * B, wingY, wingZ - chord * 0.6), h: new Vector3(0.55, 0.55, 1.2) });
      this.hitBoxes.push({ zone: 'engine', c: new Vector3(0.18 * B, wingY, wingZ - chord * 0.6), h: new Vector3(0.55, 0.55, 1.2) });
      this.hitBoxes[0].zone = 'cockpit';
    }
    this.inner = [
      { zone: 'cockpit', c: new Vector3(0, R * 0.3, -0.12 * L), h: new Vector3(R * 0.6, R * 0.7, 0.07 * L) },
      { zone: 'fuel', c: new Vector3(0, 0, 0.0), h: new Vector3(R * 0.6, R * 0.6, 0.06 * L) },
    ];
    this.cockpitEye = new Vector3(0, R * (spec.gullWing ? 0.85 : 0.75), spec.engines === 2 ? -0.3 * L : -0.07 * L);
    this.buildModel();
  }

  private fuselageRadius(): number {
    return clamp(this.spec.length * 0.06 + (this.spec.engines === 2 ? 0.15 : 0.12), 0.55, 1.1);
  }

  private wingY(): number {
    const R = this.fuselageRadius();
    if (this.spec.id.startsWith('pzl_p')) return R * 1.05; // gull-winged high wing
    if (this.spec.role === 'fighter' || this.spec.role === 'diveBomber') return -R * 0.55;
    return -R * 0.2;
  }

  private buildModel(): void {
    const s = this.spec;
    const L = s.length, B = s.wingSpan, R = this.fuselageRadius();
    const top = mat(s.colors.top, { roughness: 0.7, metalness: 0.15 });
    const bottom = mat(s.colors.bottom, { roughness: 0.7, metalness: 0.15 });
    const dark = mat(0x202020, { roughness: 0.6 });
    const glass = new MeshStandardMaterial({ color: 0x9fb4c0, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.3 });
    const add = (o: Object3D, m: Mesh): Mesh => {
      m.castShadow = true;
      o.add(m);
      return m;
    };
    const radial = s.id.startsWith('pzl') || s.id === 'do17z';
    const bomberNose = s.role === 'mediumBomber' && s.id !== 'do17z';
    // Fuselage by revolving a profile (tail at -L/2 ... nose at +L/2 along lathe Y, mapped to -Z).
    const nose = radial ? 1.05 : 0.75;
    const pts = [
      new Vector2(0.06, -0.5 * L), new Vector2(0.18 * R, -0.42 * L), new Vector2(0.5 * R, -0.25 * L), new Vector2(0.85 * R, -0.05 * L),
      new Vector2(R, 0.12 * L), new Vector2(R * (radial ? 1.0 : 0.9), 0.36 * L), new Vector2(R * nose * 0.95, 0.46 * L), new Vector2(0.01, 0.5 * L),
    ];
    const fus = new LatheGeometry(pts, 16).rotateX(-Math.PI / 2);
    add(this.model, new Mesh(fus, top));
    if (radial) {
      const cowl = new Mesh(new CylinderGeometry(R * 1.08, R * 1.02, 0.12 * L, 18, 1, true), dark);
      cowl.rotation.x = Math.PI / 2;
      cowl.position.z = -0.44 * L;
      add(this.model, cowl);
    }
    if (bomberNose) {
      const g = new Mesh(new SphereGeometry(R * 0.95, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass);
      g.rotation.x = -Math.PI / 2;
      g.position.z = -0.42 * L;
      this.model.add(g);
    }
    // Canopy / windscreen
    const canopy = new Mesh(new SphereGeometry(R * 0.55, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), glass);
    canopy.scale.set(1, 0.9, s.engines === 2 ? 3.2 : s.gullWing ? 0.6 : 2.4);
    canopy.position.set(0, R * 0.78, s.engines === 2 ? -0.28 * L : -0.06 * L);
    this.model.add(canopy);
    // Wings: inner and outer panels for a gentle taper.
    const wy = this.wingY(), wz = -0.08 * L, chord = s.wingArea / B;
    const thick = Math.max(0.12, chord * 0.1);
    for (const side of [-1, 1]) {
      const inner = new Mesh(new BoxGeometry(B * 0.25, thick, chord * 1.12), top);
      const outer = new Mesh(new BoxGeometry(B * 0.25, thick * 0.8, chord * 0.82), top);
      if (s.gullWing && s.id.startsWith('pzl_p')) {
        // High gull wing: short inner panel rising from the fuselage shoulder.
        inner.position.set(side * B * 0.125, wy, wz);
        const root = new Mesh(new BoxGeometry(R * 1.3, thick, chord), top);
        root.position.set(side * R * 0.55, wy - R * 0.45, wz);
        root.rotation.z = side * 0.6;
        add(this.model, root);
      } else if (s.gullWing) {
        // Inverted gull (Ju 87): inner panel slopes down.
        inner.position.set(side * B * 0.125, wy - 0.25, wz);
        inner.rotation.z = -side * 0.18;
      } else {
        inner.position.set(side * B * 0.125, wy, wz);
      }
      outer.position.set(side * B * 0.375, wy + (s.gullWing && !s.id.startsWith('pzl_p') ? -0.35 : 0.05), wz + chord * 0.05);
      outer.rotation.z = side * 0.04;
      add(this.model, inner);
      add(this.model, outer);
      // underside colour as a thin plate
      const under = new Mesh(new BoxGeometry(B * 0.5 - R, 0.02, chord * 0.9), bottom);
      under.position.set(side * (B * 0.25 + R / 2), wy - thick / 2 - 0.02, wz);
      this.model.add(under);
      // National markings
      const marking = new Mesh(new PlaneGeometry(chord * 0.7, chord * 0.7), s.side === Faction.Poland ? szachownicaMaterial() : balkenkreuzMaterial());
      marking.rotation.x = -Math.PI / 2;
      marking.position.set(side * B * 0.38, wy + thick * 0.55, wz);
      this.model.add(marking);
      const mUnder = marking.clone();
      mUnder.position.y = wy - thick * 0.6 - 0.03;
      this.model.add(mUnder);
      if (s.side === Faction.Germany) {
        const fx = new Mesh(new PlaneGeometry(R * 1.3, R * 1.3), balkenkreuzMaterial());
        fx.rotation.y = side * Math.PI / 2;
        fx.position.set(side * R * 0.62, 0, 0.2 * L);
        this.model.add(fx);
      }
      if (s.engines === 2) {
        const nac = new Mesh(new CylinderGeometry(0.5, 0.38, chord * 1.8, 12), dark);
        nac.rotation.x = Math.PI / 2;
        nac.position.set(side * 0.18 * B, wy, wz - chord * 0.35);
        add(this.model, nac);
        this.addProp(side * 0.18 * B, wy, wz - chord * 1.25, 1.6);
      }
    }
    if (s.engines === 1) this.addProp(0, 0, -0.5 * L - 0.1, Math.min(1.6, 0.16 * B));
    // Tailplane and fin
    const tail = new Mesh(new BoxGeometry(0.36 * B, 0.08, 0.12 * L), top);
    tail.position.set(0, R * 0.2, 0.43 * L);
    add(this.model, tail);
    const finH = Math.max(1.0, s.height * 0.42);
    if (s.id === 'bf110c' || s.id === 'do17z') {
      for (const side of [-1, 1]) {
        const fin = new Mesh(new BoxGeometry(0.08, finH, 0.1 * L), top);
        fin.position.set(side * 0.17 * B, R * 0.2 + finH * 0.2, 0.46 * L);
        add(this.model, fin);
      }
    } else {
      const fin = new Mesh(new BoxGeometry(0.08, finH, 0.11 * L), top);
      fin.position.set(0, R * 0.2 + finH / 2, 0.45 * L);
      add(this.model, fin);
      if (s.side === Faction.Poland) {
        const rud = new Mesh(new PlaneGeometry(0.08 * L, finH * 0.6), szachownicaMaterial());
        rud.rotation.y = Math.PI / 2;
        rud.position.set(0.05, R * 0.2 + finH * 0.5, 0.47 * L);
        this.model.add(rud);
      }
    }
    // Landing gear
    const gearY = -this.aero.mainGearL.y;
    for (const p of [this.aero.mainGearL, this.aero.mainGearR]) {
      const g = new Group();
      const strut = new Mesh(new CylinderGeometry(0.05, 0.05, gearY * 0.8, 6), dark);
      strut.position.y = -gearY * 0.4;
      g.add(strut);
      const wheel = new Mesh(new CylinderGeometry(0.33, 0.33, 0.18, 14), dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.y = -gearY + 0.33;
      g.add(wheel);
      g.position.set(p.x * 0.75, 0, p.z);
      this.model.add(g);
      this.gear.push(g);
    }
    const tw = new Mesh(new CylinderGeometry(0.14, 0.14, 0.1, 10), dark);
    tw.rotation.z = Math.PI / 2;
    tw.position.copy(this.aero.tailWheel).setY(this.aero.tailWheel.y + 0.14);
    this.model.add(tw);
    // Simple cockpit interior: instrument panel and frame (visible in cockpit view).
    const panel = new Mesh(new BoxGeometry(R * 1.2, 0.35, 0.05), mat(0x222222));
    panel.position.set(0, this.cockpitEye.y - 0.28, this.cockpitEye.z - 0.75);
    this.model.add(panel);
    for (let i = 0; i < 5; i++) {
      const dial = new Mesh(new CircleGeometry(0.05, 12), mat(0xdedad0, { side: DoubleSide }));
      dial.position.set(-0.3 + i * 0.15, this.cockpitEye.y - 0.25, this.cockpitEye.z - 0.72);
      this.model.add(dial);
    }
    const frame = new Mesh(new BoxGeometry(0.04, 0.4, 0.04), mat(PALETTE.steel));
    frame.position.set(0, this.cockpitEye.y + 0.05, this.cockpitEye.z - 0.85);
    this.model.add(frame);
  }

  private addProp(x: number, y: number, z: number, radius: number): void {
    const hub = new Group();
    hub.position.set(x, y, z);
    const blades = this.spec.engines === 2 || this.spec.id.startsWith('bf') || this.spec.id === 'ju87b1' ? 3 : 2;
    for (let i = 0; i < blades; i++) {
      const b = new Mesh(new BoxGeometry(0.16, radius, 0.05), mat(0x1b1b1b));
      b.position.y = radius / 2;
      const arm = new Object3D();
      arm.rotation.z = (i / blades) * Math.PI * 2;
      arm.add(b);
      hub.add(arm);
    }
    const spinner = new Mesh(new SphereGeometry(0.18, 10, 8), mat(this.spec.side === Faction.Germany ? 0x2f3a2e : 0x55573a));
    hub.add(spinner);
    const disc = new Mesh(new CircleGeometry(radius, 24), new MeshStandardMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0.12, side: DoubleSide, depthWrite: false }));
    hub.add(disc);
    this.model.add(hub);
    this.prop.push(hub);
    this.propDisc.push(disc);
  }

  // -------------------------------------------------------------------------------------------
  placeInAir(pos: Vector3, headingDeg: number, speed: number): void {
    this.state = makeAirStart(this.spec, this.aero, pos, headingDeg, speed);
    this.syncModel(0);
  }

  placeOnGround(ground: Vector3, headingDeg: number): void {
    this.state = makeGroundStart(this.spec, this.aero, ground, headingDeg);
    this.controls.throttle = 0;
    this.syncModel(0);
  }

  get pos(): Vector3 {
    return this.state.pos;
  }

  get quat(): Quaternion {
    return this.state.quat;
  }

  forward(out = new Vector3()): Vector3 {
    return out.set(0, 0, -1).applyQuaternion(this.state.quat);
  }

  update(dt: number, ctx: BattleContext): void {
    const s = this.state;
    const col = ctx.world.col;
    if (!s.crashed) {
      const gh = col.groundAt(s.pos.x, s.pos.z, s.pos.y + 1);
      const ground = { height: gh, normal: col.normalAt(s.pos.x, s.pos.z), friction: 0.06 };
      const assists = !this.isPlayerPiloted() ? ASSISTS_REALISTIC : settings.realism === 'arcade' ? ASSISTS_ARCADE : settings.realism === 'simulator' ? ASSISTS_SIMULATOR : ASSISTS_REALISTIC;
      const prev = s.pos.clone();
      stepAircraft(this.spec, this.aero, s, this.controls, ground, assists, dt);
      // Collisions with buildings and trees.
      const d = s.pos.clone().sub(prev);
      const len = d.length();
      if (len > 0.01 && s.vel.length() > 15) {
        const hit = col.raycast(prev, d.normalize(), len + this.spec.length * 0.3, { opaqueOnly: true });
        if (hit && !hit.terrain) {
          s.crashed = true;
          s.damage.structure = 0;
        }
      }
      if (s.pos.y < ctx.world.terrain.waterLevel + 0.5 && col.heightAt(s.pos.x, s.pos.z) < ctx.world.terrain.waterLevel) {
        s.crashed = true;
        ctx.effects.splash(s.pos, 5);
      }
    }
    if (this.alive && isDestroyed(s)) this.destroy(ctx);
    if (!this.alive && s.crashed && !this.crashExploded) {
      this.crashExploded = true;
      this.crashFx(ctx);
    }
    if (!s.crashed && this.alive) {
      this.fireGuns(dt, ctx);
      this.runGunners(dt, ctx);
    }
    this.bombCooldown = Math.max(0, this.bombCooldown - dt);
    this.syncModel(dt);
  }

  isPlayerPiloted(): boolean {
    return this.playerSeat === 0;
  }

  private destroy(ctx: BattleContext): void {
    this.alive = false;
    this.destroyedAt = ctx.time;
    const killer = ctx.time - this.lastAttackTime < 45 ? this.lastAttacker : null;
    ctx.reportKill(this, killer, this.state.crashed ? 'crashed' : this.state.damage.pilot <= 0 ? 'pilot killed' : 'shot down');
    this.state.damage.onFire = true;
    ctx.effects.burn(() => (this.state.crashed && ctx.time - this.destroyedAt > 90 ? null : this.state.pos), 120, 'fire');
  }

  private crashFx(ctx: BattleContext): void {
    ctx.explode(this.state.pos.clone(), 30 + this.spec.maxTakeoffMass * 0.01, null);
  }

  private crashExploded = false;

  private syncModel(dt: number): void {
    const s = this.state;
    this.model.position.copy(s.pos);
    this.model.quaternion.copy(s.quat);
    this.center.copy(s.pos);
    const spin = s.engineRunning && !s.crashed ? 20 + 70 * s.throttleActual : 0;
    for (const p of this.prop) p.rotation.z += spin * dt;
    for (const d of this.propDisc) d.visible = spin > 30;
    const show = s.gearFraction > 0.5;
    for (const g of this.gear) g.visible = show;
  }

  private fireGuns(dt: number, ctx: BattleContext): void {
    if (!this.triggerGuns) return;
    const s = this.state;
    this.spec.guns.forEach((g, i) => {
      this.gunTimers[i] -= dt;
      if (this.gunTimers[i] > 0 || s.gunAmmo[i] <= 0) return;
      const w = this.gunSpecs[i];
      this.gunTimers[i] += 60 / w.rpm * (0.95 + this.rng.next() * 0.1);
      if (this.gunTimers[i] < 0) this.gunTimers[i] = 0;
      s.gunAmmo[i]--;
      this.shotsFired++;
      const origin = new Vector3(...g.pos).applyQuaternion(s.quat).add(s.pos);
      const dir = fixedGunDirection(this.spec, g).applyQuaternion(s.quat);
      const sp = w.hipSpreadDeg * DEG;
      dir.x += (this.rng.next() - 0.5) * sp;
      dir.y += (this.rng.next() - 0.5) * sp;
      dir.z += (this.rng.next() - 0.5) * sp;
      dir.normalize();
      const vel = dir.clone().multiplyScalar(w.muzzleVelocity).add(s.vel);
      ctx.fire({ origin, velocity: vel, munition: this.gunMunitions[i], source: this, tracer: s.gunAmmo[i] % Math.max(1, w.tracerEvery) === 0 });
      if (i === 0 || this.rng.next() < 0.5) audio.shot(w.munition.startsWith('20') ? 'cannon' : 'aircraftGun', origin);
      if (this.rng.next() < 0.3) ctx.effects.muzzleFlash(origin, dir, 0.8);
    });
  }

  /** Releases the next bomb. Returns false when none are left. */
  dropBomb(ctx: BattleContext): boolean {
    if (this.bombCooldown > 0 || !this.alive) return false;
    const s = this.state;
    const bay = s.bombsRemaining.findIndex((n) => n > 0);
    if (bay < 0) return false;
    s.bombsRemaining[bay]--;
    this.bombCooldown = this.spec.role === 'mediumBomber' ? 0.35 : 0.6;
    const m = findMunition(this.spec.bombs[bay].munition);
    const origin = new Vector3(0, -this.fuselageRadius() - 0.4, 0).applyQuaternion(s.quat).add(s.pos);
    ctx.fire({ origin, velocity: s.vel.clone(), munition: m, source: this, tracer: false });
    return true;
  }

  bombsLeft(): number {
    return this.state.bombsRemaining.reduce((a, b) => a + b, 0);
  }

  gunAmmoLeft(): number {
    return this.state.gunAmmo.reduce((a, b) => a + b, 0);
  }

  /** AI-operated defensive positions (any station not occupied by the player). */
  private runGunners(dt: number, ctx: BattleContext): void {
    if (this.gunners.length === 0) return;
    const s = this.state;
    const inv = s.quat.clone().invert();
    this.spec.gunners.forEach((st, i) => {
      const g = this.gunners[i];
      if (this.playerSeat === i + 1) return;
      g.timer -= dt;
      const origin = new Vector3(...st.pos).applyQuaternion(s.quat).add(s.pos);
      // Choose the nearest enemy aircraft inside the arc.
      let best: Aircraft | null = null;
      let bestD = 700;
      for (const c of ctx.combatants()) {
        if (c.kind !== 'aircraft' || !c.alive || c.faction === this.faction) continue;
        const d = c.center.distanceTo(origin);
        if (d >= bestD) continue;
        const local = c.center.clone().sub(origin).applyQuaternion(inv);
        const yaw = Math.atan2(local.x, -local.z) / DEG;
        const pitch = Math.atan2(local.y, Math.hypot(local.x, local.z)) / DEG;
        const dy = Math.abs(((yaw - st.yawCenterDeg + 540) % 360) - 180);
        if (dy > st.yawHalfArcDeg || pitch < st.pitchMinDeg || pitch > st.pitchMaxDeg) continue;
        best = c as Aircraft;
        bestD = d;
      }
      if (!best || g.ammo <= 0) return;
      const aim = leadPoint(origin, s.vel, best.center, best.state.vel, g.weapon.muzzleVelocity).sub(origin).normalize();
      if (g.timer > 0) return;
      if (g.burst <= 0) {
        g.burst = 6 + Math.floor(this.rng.next() * 10);
        g.timer = 0.6 + this.rng.next() * 1.4;
        return;
      }
      g.burst--;
      g.ammo--;
      g.timer = 60 / g.weapon.rpm;
      const spread = (2.2 + bestD / 250) * DEG;
      aim.x += (this.rng.next() - 0.5) * spread;
      aim.y += (this.rng.next() - 0.5) * spread;
      aim.z += (this.rng.next() - 0.5) * spread;
      aim.normalize();
      ctx.fire({ origin, velocity: aim.multiplyScalar(g.weapon.muzzleVelocity).add(s.vel), munition: g.munition, source: this, tracer: g.ammo % 3 === 0 });
      if (this.rng.next() < 0.4) audio.shot('mg', origin);
    });
  }

  // -------------------------------------------------------------------------------------------
  raycast(origin: Vector3, dir: Vector3, maxDist: number): EntityHit | null {
    if (this.state.crashed) return null;
    const hits = rayBoxes(this.hitBoxes, this.state.pos, this.state.quat, origin, dir, maxDist);
    if (!hits.length) return null;
    const h = hits[0];
    let zone = h.zone;
    if (zone === 'fuselage') {
      const inner = rayBoxes(this.inner, this.state.pos, this.state.quat, origin, dir, maxDist);
      if (inner.length) zone = inner[0].zone;
    }
    const point = origin.clone().addScaledVector(dir, h.t);
    return { t: h.t, point, normal: h.nLocal.clone().applyQuaternion(this.state.quat), zone };
  }

  onProjectile(hit: EntityHit, m: Munition, velocity: Vector3, source: Combatant | null, ctx: BattleContext): HitResponse {
    if (source && source.faction === this.faction && ctx.realism === 'arcade') return { stop: true };
    const rel = velocity.clone().sub(this.state.vel).length();
    applyAircraftHit(this.state.damage, hit.zone as AircraftZone, m, rel, this.rng);
    if (source) {
      this.lastAttacker = source;
      this.lastAttackTime = ctx.time;
    }
    ctx.effects.sparks(hit.point);
    if (this.state.damage.onFire && this.alive) ctx.effects.burn(() => (this.alive ? this.state.pos : null), 60, 'smoke');
    return { stop: true, feedback: hit.zone };
  }

  onBlast(center: Vector3, explosiveKg: number, source: Combatant | null, ctx: BattleContext): void {
    const d = center.distanceTo(this.center);
    const dmg = blastDamage(explosiveKg, Math.max(0, d - this.spec.wingSpan * 0.3));
    if (dmg <= 0) return;
    this.state.damage.structure = Math.max(0, this.state.damage.structure - dmg / 250);
    if (source) {
      this.lastAttacker = source;
      this.lastAttackTime = ctx.time;
    }
  }
}
