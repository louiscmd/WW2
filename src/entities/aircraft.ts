// Aircraft entity: wraps the flight model, builds a procedural model from the spec dimensions,
// fires fixed guns and bombs, runs AI gunner stations and resolves hits per zone.
import {
  BoxGeometry, CircleGeometry, Color, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry,
  Quaternion, SphereGeometry, Vector2, Vector3,
} from 'three';
import { audio } from '../core/audio';
import { clamp, DEG, Rng } from '../core/math';
import { customization, settings } from '../core/settings';
import { blastDamage, Faction, findMunition, Munition } from '../sim/ballistics';
import {
  aeroFor, AeroModel, AircraftControls, AircraftSpec, AircraftState, AircraftZone, applyAircraftHit, ASSISTS_ARCADE, ASSISTS_REALISTIC,
  ASSISTS_SIMULATOR, fixedGunDirection, isDestroyed, isLiquidCooled as isLiquidCooledSpec, makeAirStart, makeGroundStart, neutralControls, stepAircraft,
} from '../sim/flight';
import { findWeapon, WeaponSpec } from '../sim/infantry';
import { leadPoint } from '../sim/autopilot';
import { balkenkreuzMaterial, mat, PALETTE, szachownicaMaterial } from '../world/assets';
import type { BattleContext, Combatant, EntityHit, HitResponse } from './types';
import { HitBox, rayBoxes } from './vehicleUtil';
import type { DebrisSystem } from './debris';
import { paintScheme } from '../world/liveries';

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

  readonly paint: number;

  constructor(spec: AircraftSpec, faction: Faction, paint?: number) {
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
    this.paint = paint ?? customization.aircraftPaint[spec.id] ?? 0;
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

  /** Model parts that can separate in a crash. */
  readonly parts: { wingL: Group; wingR: Group; tail: Group; nose: Group; fuselage: Group; gearL: Group; gearR: Group; gearTail: Group } = {
    wingL: new Group(), wingR: new Group(), tail: new Group(), nose: new Group(), fuselage: new Group(), gearL: new Group(), gearR: new Group(), gearTail: new Group(),
  };

  private buildModel(): void {
    const s = this.spec;
    const L = s.length, B = s.wingSpan, R = this.fuselageRadius();
    const scheme = paintScheme(s, this.paint);
    const top = scheme.material;
    const bottom = mat(scheme.bottom, { roughness: 0.7, metalness: 0.15 });
    const dark = mat(0x202020, { roughness: 0.6 });
    const glass = new MeshStandardMaterial({ color: 0x9fb4c0, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.3 });
    const P = this.parts;
    for (const g of Object.values(P)) this.model.add(g);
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
    add(P.fuselage, new Mesh(new LatheGeometry(pts, 16).rotateX(-Math.PI / 2), top));
    // Light underside panel along the belly.
    const belly = new Mesh(new BoxGeometry(R * 1.1, 0.04, L * 0.55), bottom);
    belly.position.set(0, -R * 0.93, 0.02 * L);
    P.fuselage.add(belly);
    if (radial) {
      const cowl = new Mesh(new CylinderGeometry(R * 1.08, R * 1.02, 0.12 * L, 18, 1, true), dark);
      cowl.rotation.x = Math.PI / 2;
      cowl.position.z = -0.44 * L;
      add(P.nose, cowl);
    } else if (s.engines === 1) {
      // Inline engine: exhaust stubs along the nose.
      for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
        const ex = new Mesh(new BoxGeometry(0.06, 0.06, 0.12), dark);
        ex.position.set(side * R * 0.62, R * 0.05, -0.43 * L + i * 0.16);
        P.nose.add(ex);
      }
    }
    if (bomberNose) {
      const g = new Mesh(new SphereGeometry(R * 0.95, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass);
      g.rotation.x = -Math.PI / 2;
      g.position.z = -0.42 * L;
      P.fuselage.add(g);
    }
    const canopy = new Mesh(new SphereGeometry(R * 0.55, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), glass);
    canopy.scale.set(1, 0.9, s.engines === 2 ? 3.2 : s.gullWing ? 0.6 : 2.4);
    canopy.position.set(0, R * 0.78, s.engines === 2 ? -0.28 * L : -0.06 * L);
    P.fuselage.add(canopy);
    // Wings: inner and outer panels per side, each side in its own group so it can separate.
    const wy = this.wingY(), wz = -0.08 * L, chord = s.wingArea / B;
    const thick = Math.max(0.12, chord * 0.1);
    for (const side of [-1, 1]) {
      const W = side < 0 ? P.wingL : P.wingR;
      const inner = new Mesh(new BoxGeometry(B * 0.25, thick, chord * 1.12), top);
      const outer = new Mesh(new BoxGeometry(B * 0.25, thick * 0.8, chord * 0.82), top);
      if (s.gullWing && s.id.startsWith('pzl_p')) {
        inner.position.set(side * B * 0.125, wy, wz);
        const root = new Mesh(new BoxGeometry(R * 1.3, thick, chord), top);
        root.position.set(side * R * 0.55, wy - R * 0.45, wz);
        root.rotation.z = side * 0.6;
        add(P.fuselage, root);
      } else if (s.gullWing) {
        inner.position.set(side * B * 0.125, wy - 0.25, wz);
        inner.rotation.z = -side * 0.18;
      } else {
        inner.position.set(side * B * 0.125, wy, wz);
      }
      outer.position.set(side * B * 0.375, wy + (s.gullWing && !s.id.startsWith('pzl_p') ? -0.35 : 0.05), wz + chord * 0.05);
      outer.rotation.z = side * 0.04;
      add(W, inner);
      add(W, outer);
      const under = new Mesh(new BoxGeometry(B * 0.5 - R, 0.02, chord * 0.9), bottom);
      under.position.set(side * (B * 0.25 + R / 2), wy - thick / 2 - 0.02, wz);
      W.add(under);
      // Aileron hinge line (darker strip) for inspection in the hangar.
      const ail = new Mesh(new BoxGeometry(B * 0.2, thick * 0.85, chord * 0.18), mat(new Color(scheme.top).multiplyScalar(0.8).getHex(), { roughness: 0.75 }));
      ail.position.set(side * B * 0.38, wy + 0.01, wz + chord * 0.42);
      W.add(ail);
      if (scheme.insignia) {
        const marking = new Mesh(new PlaneGeometry(chord * 0.7, chord * 0.7), s.side === Faction.Poland ? szachownicaMaterial() : balkenkreuzMaterial());
        marking.rotation.x = -Math.PI / 2;
        marking.position.set(side * B * 0.38, wy + thick * 0.55, wz);
        W.add(marking);
        const mUnder = marking.clone();
        mUnder.position.y = wy - thick * 0.6 - 0.03;
        W.add(mUnder);
      }
      if (s.side === Faction.Germany && scheme.insignia) {
        const fx = new Mesh(new PlaneGeometry(R * 1.3, R * 1.3), balkenkreuzMaterial());
        fx.rotation.y = side * Math.PI / 2;
        fx.position.set(side * R * 0.62, 0, 0.2 * L);
        P.fuselage.add(fx);
      }
      if (s.engines === 2) {
        const nac = new Mesh(new CylinderGeometry(0.5, 0.38, chord * 1.8, 12), dark);
        nac.rotation.x = Math.PI / 2;
        nac.position.set(side * 0.18 * B, wy, wz - chord * 0.35);
        add(W, nac);
        this.addProp(W, side * 0.18 * B, wy, wz - chord * 1.25, 1.6);
      }
    }
    if (s.engines === 1) this.addProp(P.nose, 0, 0, -0.5 * L - 0.1, Math.min(1.6, 0.16 * B));
    // Tailplane and fin
    const tail = new Mesh(new BoxGeometry(0.36 * B, 0.08, 0.12 * L), top);
    tail.position.set(0, R * 0.2, 0.43 * L);
    add(P.tail, tail);
    const finH = Math.max(1.0, s.height * 0.42);
    if (s.id === 'bf110c' || s.id === 'do17z') {
      for (const side of [-1, 1]) {
        const fin = new Mesh(new BoxGeometry(0.08, finH, 0.1 * L), top);
        fin.position.set(side * 0.17 * B, R * 0.2 + finH * 0.2, 0.46 * L);
        add(P.tail, fin);
      }
    } else {
      const fin = new Mesh(new BoxGeometry(0.08, finH, 0.11 * L), top);
      fin.position.set(0, R * 0.2 + finH / 2, 0.45 * L);
      add(P.tail, fin);
      if (s.side === Faction.Poland && scheme.insignia) {
        const rud = new Mesh(new PlaneGeometry(0.08 * L, finH * 0.6), szachownicaMaterial());
        rud.rotation.y = Math.PI / 2;
        rud.position.set(0.05, R * 0.2 + finH * 0.5, 0.47 * L);
        P.tail.add(rud);
      }
    }
    // Landing gear (one group per leg so each can collapse)
    const gearY = -this.aero.mainGearL.y;
    [[this.aero.mainGearL, P.gearL], [this.aero.mainGearR, P.gearR]].forEach(([p, g]) => {
      const pos = p as Vector3, grp = g as Group;
      const strut = new Mesh(new CylinderGeometry(0.05, 0.05, gearY * 0.8, 6), dark);
      strut.position.y = -gearY * 0.4;
      grp.add(strut);
      const wheel = new Mesh(new CylinderGeometry(0.33, 0.33, 0.18, 14), dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.y = -gearY + 0.33;
      grp.add(wheel);
      grp.position.set(pos.x * 0.75, 0, pos.z);
      this.gear.push(grp);
    });
    const tw = new Mesh(new CylinderGeometry(0.14, 0.14, 0.1, 10), dark);
    tw.rotation.z = Math.PI / 2;
    tw.position.copy(this.aero.tailWheel).setY(this.aero.tailWheel.y + 0.14);
    P.gearTail.add(tw);
    // Cockpit interior: instrument panel and frame (visible in cockpit view).
    const panel = new Mesh(new BoxGeometry(R * 1.2, 0.35, 0.05), mat(0x222222));
    panel.position.set(0, this.cockpitEye.y - 0.28, this.cockpitEye.z - 0.75);
    P.fuselage.add(panel);
    for (let i = 0; i < 5; i++) {
      const dial = new Mesh(new CircleGeometry(0.05, 12), mat(0xdedad0, { side: DoubleSide }));
      dial.position.set(-0.3 + i * 0.15, this.cockpitEye.y - 0.25, this.cockpitEye.z - 0.72);
      P.fuselage.add(dial);
    }
    const frame = new Mesh(new BoxGeometry(0.04, 0.4, 0.04), mat(PALETTE.steel));
    frame.position.set(0, this.cockpitEye.y + 0.05, this.cockpitEye.z - 0.85);
    P.fuselage.add(frame);
    // External bombs (visible while loaded)
    if (s.bombs.length) {
      const bombMat = mat(0x3c3f38, { roughness: 0.6, metalness: 0.3 });
      const n = Math.min(4, s.bombs.reduce((a, b) => a + b.count, 0));
      for (let i = 0; i < n; i++) {
        const bomb = new Mesh(new CylinderGeometry(0.12, 0.08, 1.1, 8), bombMat);
        bomb.rotation.x = Math.PI / 2;
        bomb.position.set(s.engines === 2 ? (i - 1.5) * 0.3 : (i - 1.5) * 0.45, -R * 1.05, -0.05 * L);
        P.fuselage.add(bomb);
        this.bombMeshes.push(bomb);
      }
    }
  }

  private readonly bombMeshes: Mesh[] = [];

  /** Loadout chosen in the hangar: fuel fraction and bombs (mass changes the flight model). */
  applyLoadout(fuel: number, bombs: boolean): void {
    this.state.fuelKg = this.spec.fuelKg * Math.max(0.3, Math.min(1, fuel));
    if (!bombs) {
      this.state.bombsRemaining = this.state.bombsRemaining.map(() => 0);
      for (const m of this.bombMeshes) m.visible = false;
    }
  }

  private addProp(parent: Object3D, x: number, y: number, z: number, radius: number): void {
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
    parent.add(hub);
    this.prop.push(hub);
    this.propDisc.push(disc);
  }

  /** Bends the propeller blades after a prop strike. */
  private bendProp(): void {
    for (const hub of this.prop) {
      hub.children.forEach((arm, i) => {
        if (arm.children.length) arm.rotation.x = (i % 2 ? 1 : -1) * (0.5 + this.rng.next() * 0.5);
      });
    }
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

  /** Set by the battle: debris system for parts torn off in crashes. */
  debris: DebrisSystem | null = null;
  /** The crew survived the loss of the aircraft (belly landing, ditching, low-speed accident). */
  crewSurvived = false;
  private trails = new Set<string>();
  private sliding = 0;

  update(dt: number, ctx: BattleContext): void {
    const s = this.state;
    const col = ctx.world.col;
    const wl = ctx.world.terrain.waterLevel;
    if (!s.crashed && !s.crashLanded) {
      const terrainH = ctx.world.heightAt(s.pos.x, s.pos.z);
      const water = terrainH < wl;
      const gh = water ? wl : col.groundAt(s.pos.x, s.pos.z, s.pos.y + 1);
      const ground = { height: gh, normal: water ? new Vector3(0, 1, 0) : col.normalAt(s.pos.x, s.pos.z), friction: 0.06, water };
      const assists = !this.isPlayerPiloted() ? ASSISTS_REALISTIC : settings.realismOptions.flightAssists === 'full' ? ASSISTS_ARCADE
        : settings.realismOptions.flightAssists === 'none' ? ASSISTS_SIMULATOR : ASSISTS_REALISTIC;
      const prev = s.pos.clone();
      stepAircraft(this.spec, this.aero, s, this.controls, ground, assists, dt);
      this.obstacleCollisions(prev, ctx);
      this.treeStrikes(dt, ctx);
    } else if (s.crashLanded) {
      // Stopped on its belly or in the water. A ditched aircraft slowly sinks.
      s.vel.set(0, 0, 0);
      if (s.ditched) s.pos.y -= 0.05 * dt;
    }
    this.handleEvents(ctx);
    this.updateTrails(ctx);
    if (this.alive && isDestroyed(s)) this.destroy(ctx);
    if (!s.crashed && !s.crashLanded && this.alive) {
      this.fireGuns(dt, ctx);
      this.runGunners(dt, ctx);
    }
    if (this.sliding > 0) {
      this.sliding -= dt;
      if (s.vel.length() > 4 && s.onGround) {
        ctx.effects.slideDust(s.pos, Math.min(2, s.vel.length() / 20));
        if (Math.random() < 0.5) ctx.effects.sparks(s.pos.clone().setY(s.pos.y - 0.6), 3);
      }
    }
    this.bombCooldown = Math.max(0, this.bombCooldown - dt);
    this.syncModel(dt);
  }

  /** Buildings and solid objects: the component that hit decides the outcome. */
  private obstacleCollisions(prev: Vector3, ctx: BattleContext): void {
    const s = this.state;
    const d = s.pos.clone().sub(prev);
    const len = d.length();
    if (len < 0.01) return;
    d.normalize();
    const R = this.fuselageRadius();
    // Probe from the nose and both wing tips.
    const right = new Vector3(1, 0, 0).applyQuaternion(s.quat);
    const probes: [string, Vector3][] = [['nose', prev]];
    if (!s.damage.wingLDetached) probes.push(['tipL', prev.clone().addScaledVector(right, -this.spec.wingSpan * 0.45)]);
    if (!s.damage.wingRDetached) probes.push(['tipR', prev.clone().addScaledVector(right, this.spec.wingSpan * 0.45)]);
    for (const [part, origin] of probes) {
      const hit = ctx.world.col.raycast(origin, d, len + (part === 'nose' ? this.spec.length * 0.5 : 0.5), { opaqueOnly: true });
      if (!hit || hit.terrain) continue;
      const speed = s.vel.length();
      if (part === 'nose') {
        if (speed > 25) {
          s.crashed = true;
          s.breakupSpeed = speed;
          s.damage.structure = 0;
          s.events.push('breakup');
        } else {
          s.damage.propeller = 0;
          s.vel.multiplyScalar(0.2);
          s.events.push('propStrike');
        }
      } else {
        const left = part === 'tipL';
        if (speed > 25) {
          if (left) s.damage.wingLDetached = true;
          else s.damage.wingRDetached = true;
          s.damage.fuelLeak += 0.6;
          s.events.push(left ? 'wingDetachL' : 'wingDetachR');
        } else if (left) s.damage.wingL = Math.max(0, s.damage.wingL - 0.3);
        else s.damage.wingR = Math.max(0, s.damage.wingR - 0.3);
      }
      ctx.effects.sparks(hit.point, 10);
      ctx.effects.dust(hit.point, 0x8a4a35, 2);
      void R;
      return;
    }
  }

  /** Flying into a forest canopy: branches damage wings and propeller; at speed it is fatal. */
  private treeStrikes(dt: number, ctx: BattleContext): void {
    const s = this.state;
    const agl = s.pos.y - ctx.world.heightAt(s.pos.x, s.pos.z);
    if (agl > 20 || s.onGround) return;
    const dens = ctx.world.terrain.forest(s.pos.x, s.pos.z);
    if (dens < 0.35 || ctx.world.col.cols > 2000) return;
    if (this.rng.next() > dens * 6 * dt) return;
    const speed = s.vel.length();
    s.events.push('treeStrike');
    const which = this.rng.next();
    if (which < 0.4) s.damage.wingL = Math.max(0, s.damage.wingL - 0.25);
    else if (which < 0.8) s.damage.wingR = Math.max(0, s.damage.wingR - 0.25);
    else s.damage.propeller = Math.max(0, s.damage.propeller - 0.5);
    s.vel.multiplyScalar(0.92);
    if (agl < 8 && speed > 40 && this.rng.next() < 0.5) {
      s.crashed = true;
      s.breakupSpeed = speed;
      s.damage.structure = 0;
      s.events.push('breakup');
    }
    ctx.effects.dust(s.pos, 0x3e5126, 2);
  }

  private handleEvents(ctx: BattleContext): void {
    const s = this.state;
    if (!s.events.length) return;
    const vel = s.vel.clone();
    const right = new Vector3(1, 0, 0).applyQuaternion(s.quat);
    const spin = (): Vector3 => new Vector3(this.rng.range(-3, 3), this.rng.range(-3, 3), this.rng.range(-3, 3));
    for (const e of s.events) {
      switch (e) {
        case 'engineStarted':
          audio.engineStart(s.pos);
          ctx.effects.burn(() => (this.trails.has('startup') ? null : s.pos), 2, 'smoke', 0.4);
          break;
        case 'engineSeized':
          audio.impact(s.pos, true);
          this.trails.add('seized');
          break;
        case 'gearCollapseL':
          this.parts.gearL.visible = false;
          ctx.effects.sparks(s.pos, 12);
          this.sliding = 6;
          break;
        case 'gearCollapseR':
          this.parts.gearR.visible = false;
          ctx.effects.sparks(s.pos, 12);
          this.sliding = 6;
          break;
        case 'gearCollapseTail':
          this.parts.gearTail.visible = false;
          break;
        case 'propStrike':
          this.bendProp();
          ctx.effects.sparks(this.forward().multiplyScalar(this.spec.length * 0.5).add(s.pos), 16);
          ctx.effects.dust(s.pos, 0x7a6a50, 2);
          audio.impact(s.pos, true);
          break;
        case 'bellyLanding':
          this.sliding = 12;
          break;
        case 'touchdown':
          ctx.effects.dust(s.pos.clone().setY(s.pos.y - 1.2), 0x8a7b60, 0.8);
          break;
        case 'wingDetachL':
        case 'wingDetachR': {
          const left = e === 'wingDetachL';
          const part = left ? this.parts.wingL : this.parts.wingR;
          if (part.parent === this.model && this.debris) {
            const burning = s.fuelKg > 30 && this.rng.next() < 0.45;
            this.debris.spawn(part, vel.clone().multiplyScalar(0.85).addScaledVector(right, left ? -6 : 6).add(new Vector3(0, 4, 0)), spin(), this.spec.wingSpan * 0.25, burning, 0.04);
            if (burning) this.state.damage.onFire = true;
          }
          ctx.effects.sparks(s.pos, 14);
          audio.impact(s.pos, true);
          break;
        }
        case 'tailDetach':
          if (this.parts.tail.parent === this.model && this.debris) this.debris.spawn(this.parts.tail, vel.clone().multiplyScalar(0.7), spin(), 2, false, 0.05);
          break;
        case 'ditched':
          ctx.effects.splash(s.pos, 3);
          this.crewSurvived = true;
          break;
        case 'breakup':
          this.breakUp(ctx);
          break;
        default:
          break;
      }
    }
    if (s.crashLanded && !s.crashed) this.crewSurvived = s.damage.pilot > 0;
    s.events.length = 0;
  }

  /**
   * Break-up on impact: outcome depends on speed, angle, fuel and bombs aboard. Parts keep their
   * momentum as debris; fire only when fuel is spilled at sufficient energy, explosion only with bombs.
   */
  private breakUp(ctx: BattleContext): void {
    const s = this.state;
    const speed = s.breakupSpeed;
    const vel = this.lastVel.clone();
    const pos = s.pos.clone();
    const bombsKg = this.spec.bombs.reduce((acc, b, i) => acc + findMunition(b.munition).explosiveKg * (s.bombsRemaining[i] ?? 0), 0);
    const fuelFire = s.fuelKg > 20 && (speed > 45 || this.rng.next() < 0.35 + speed / 120);
    this.crewSurvived = speed < 22 && s.damage.pilot > 0;
    if (this.debris) {
      const throwPart = (part: Group, r: number, extra: Vector3, burning: boolean): void => {
        if (part.parent !== this.model) return;
        this.debris!.spawn(part, vel.clone().multiplyScalar(0.35 + this.rng.next() * 0.3).add(extra).setY(Math.abs(vel.y) * 0.2 + this.rng.range(2, 8)),
          new Vector3(this.rng.range(-6, 6), this.rng.range(-6, 6), this.rng.range(-6, 6)), r, burning, 0.03);
      };
      const right = new Vector3(1, 0, 0).applyQuaternion(s.quat);
      if (speed > 30) {
        throwPart(this.parts.wingL, this.spec.wingSpan * 0.25, right.clone().multiplyScalar(-8), fuelFire && this.rng.next() < 0.5);
        throwPart(this.parts.wingR, this.spec.wingSpan * 0.25, right.clone().multiplyScalar(8), fuelFire && this.rng.next() < 0.5);
        throwPart(this.parts.tail, 2, new Vector3(), false);
      }
      if (speed > 45) throwPart(this.parts.nose, 1.2, this.forward().multiplyScalar(6), fuelFire);
    }
    // Fuselage wreck stays where it hit, tipped over.
    this.model.rotateZ(this.rng.range(-0.6, 0.6));
    if (bombsKg > 0) ctx.explode(pos, bombsKg * 0.7, this.lastAttacker, { walls: true });
    if (fuelFire) {
      ctx.effects.fireball(pos, Math.min(2.5, 0.8 + s.fuelKg / 600));
      ctx.effects.burn(() => (ctx.time - this.destroyedAt < 150 ? this.state.pos : null), 150, 'fire', 1.2);
    } else {
      ctx.effects.slideDust(pos, 2);
      ctx.effects.sparks(pos, 20);
      ctx.effects.burn(() => (ctx.time - this.destroyedAt < 40 ? this.state.pos : null), 40, 'smoke', 0.8);
    }
    audio.explosion(pos, bombsKg > 0 ? bombsKg : fuelFire ? 15 : 3);
    // Scorch the ground where a fire burns.
    if (fuelFire) ctx.effects.dust(pos, 0x1d1b18, 3);
  }

  /** Visible smoke trails: oil (dark), coolant (white vapour), fuel (thin mist), fire. */
  private updateTrails(ctx: BattleContext): void {
    const d = this.state.damage;
    const alive = (): Vector3 | null => (this.state.crashed || this.state.crashLanded ? null : this.state.pos);
    const add = (k: string, kind: 'oil' | 'coolant' | 'fuel' | 'fire' | 'smoke', scale: number): void => {
      if (this.trails.has(k)) return;
      this.trails.add(k);
      ctx.effects.burn(kind === 'fire' ? () => this.state.pos : alive, 600, kind, scale);
    };
    if (d.oilLeak > 0 || this.trails.has('seized')) add('oil', 'oil', 1.2);
    if (d.coolantLeak > 0 && isLiquidCooledSpec(this.spec)) add('coolant', 'coolant', 1);
    if (d.fuelLeak > 0) add('fuel', 'fuel', 1);
    if (d.onFire) add('fire', 'fire', 1);
    else if (d.engine < 0.45) add('engineSmoke', 'smoke', 0.7);
  }

  private readonly lastVel = new Vector3();

  isPlayerPiloted(): boolean {
    return this.playerSeat === 0;
  }

  private destroy(ctx: BattleContext): void {
    this.alive = false;
    this.destroyedAt = ctx.time;
    const killer = ctx.time - this.lastAttackTime < 45 ? this.lastAttacker : null;
    const s = this.state;
    const how = s.crashLanded ? (s.ditched ? 'ditched' : 'crash-landed') : s.crashed ? 'crashed' : s.damage.pilot <= 0 ? 'pilot killed' : 'shot down';
    ctx.reportKill(this, killer, how);
  }

  private syncModel(dt: number): void {
    const s = this.state;
    if (!s.crashed) this.lastVel.copy(s.vel);
    if (!s.crashed || !this.crashPlaced) {
      this.model.position.copy(s.pos);
      this.model.quaternion.copy(s.quat);
      if (s.crashed) this.crashPlaced = true;
    }
    this.center.copy(s.pos);
    const spin = s.engineRunning && !s.crashed && this.state.damage.propeller > 0 ? 20 + 70 * s.throttleActual : s.engineStarting > 0 ? 6 : 0;
    for (const p of this.prop) p.rotation.z += spin * dt;
    for (const d of this.propDisc) d.visible = spin > 30;
    const show = s.gearFraction > 0.5;
    this.parts.gearL.visible = show && s.damage.gearL > 0;
    this.parts.gearR.visible = show && s.damage.gearR > 0;
    this.parts.gearTail.visible = s.damage.gearTail > 0;
    const left = this.bombsLeft();
    this.bombMeshes.forEach((m, i) => (m.visible = i < left));
  }

  private crashPlaced = false;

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
      if (i === 0 || this.rng.next() < 0.5) audio.shot(w.munition.startsWith('20') ? 'cannon' : 'aircraftGun', origin, { own: ctx.isPlayer(this) });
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
