// AI for aircraft (fighter, escort, bomber roles) and tanks. Both drive the vehicles through the same
// control inputs a human uses, so they obey the same physics.
import { Vector3 } from 'three';
import { clamp, DEG, GRAVITY, wrapRad } from '../core/math';
import { autopilot, headingAltitudeDir, landingAutopilot, leadPoint, Runway, takeoffAutopilot } from '../sim/autopilot';
import { aircraftMass } from '../sim/flight';
import { isBomber } from '../sim/flight';
import type { NavPoint } from '../world/nav';
import type { Aircraft } from '../entities/aircraft';
import type { Tank } from '../entities/tank';
import type { BattleContext, Combatant } from '../entities/types';

export type PilotRole = 'fighter' | 'escort' | 'bomber';

export class AircraftAI {
  readonly a: Aircraft;
  role: PilotRole;
  /** Patrol point / route for fighters and bombers. */
  route: Vector3[] = [];
  routeIndex = 0;
  bombTarget: Vector3 | null = null;
  bombsDropped = false;
  leader: Aircraft | null = null;
  formation = new Vector3();
  cruiseAlt = 2000;
  skill = 0.6;
  target: Aircraft | null = null;
  private think = 0;
  private breakOff = 0;
  /** Bombers report when they have released over the target. */
  onBombRun: (() => void) | null = null;
  /** Home airfield for take-off and landing. */
  home: Runway | null = null;
  /** Parked aircraft wait until this time before starting their engines (scramble order). */
  holdUntil = 0;
  phase: 'parked' | 'takeoff' | 'mission' | 'rtb' | 'landing' | 'landed' = 'mission';

  constructor(a: Aircraft, role: PilotRole) {
    this.a = a;
    this.role = role;
  }

  /** The pilot leaves the battle (the aircraft is removed, taken over or the battle ends): let go of his sounds. */
  dispose(): void {}

  private pickTarget(ctx: BattleContext): void {
    const me = this.a;
    const anchor = this.role === 'escort' && this.leader?.alive ? this.leader.pos : me.pos;
    const range = this.role === 'escort' ? 2000 : 5000;
    let best: Aircraft | null = null;
    let bestScore = Infinity;
    for (const c of ctx.combatants()) {
      if (c.kind !== 'aircraft' || !c.alive || c.faction === me.faction) continue;
      const o = c as Aircraft;
      const d = o.pos.distanceTo(anchor);
      if (d > range) continue;
      let score = o.pos.distanceTo(me.pos);
      // Interceptors prefer bombers; escorts prefer fighters threatening the bombers.
      if (this.role === 'fighter' && isBomber(o.spec)) score *= 0.6;
      if (this.role === 'escort' && !isBomber(o.spec)) score *= 0.6;
      if (o === this.target) score *= 0.75;
      if (score < bestScore) {
        bestScore = score;
        best = o;
      }
    }
    this.target = best;
  }

  update(dt: number, ctx: BattleContext): void {
    const me = this.a;
    const s = me.state;
    if (!me.alive || s.crashed) {
      me.triggerGuns = false;
      return;
    }
    const ground = ctx.world.heightAt(s.pos.x, s.pos.z);
    const mass = aircraftMass(me.spec, me.aero, s);
    // ---- Ground phases: parked, take-off run, landed ----
    if (this.phase === 'parked' || (this.phase === 'mission' && s.onGround && s.vel.length() < 5 && ctx.time < 1)) {
      this.phase = 'parked';
      me.controls = { ...me.controls, throttle: 0, brakes: 1, engineOn: ctx.time > this.holdUntil - 4 };
      if (ctx.time >= this.holdUntil && s.engineRunning) this.phase = 'takeoff';
      return;
    }
    if (this.phase === 'takeoff') {
      const hdg = this.home ? this.home.headingDeg : 0;
      me.controls = takeoffAutopilot(me.spec, me.aero, s, hdg, mass);
      if (!s.onGround && s.pos.y - ground > 120) this.phase = 'mission';
      return;
    }
    if (this.phase === 'landed') {
      me.controls = { ...me.controls, throttle: 0, brakes: 1, engineOn: false };
      return;
    }
    // ---- Return to base when out of ammunition, low on fuel or damaged ----
    if (this.phase === 'mission' && this.home && this.role !== 'bomber') {
      const ammoOut = me.spec.guns.length > 0 && me.gunAmmoLeft() < me.spec.guns.reduce((a, g) => a + g.ammo, 0) * 0.08;
      if (ammoOut || s.fuelKg < me.spec.fuelKg * 0.2 || s.damage.structure < 0.45 || s.damage.engine < 0.4) this.phase = 'rtb';
    }
    if (this.phase === 'rtb' || this.phase === 'landing') {
      me.triggerGuns = false;
      const h = this.home!;
      const dHome = Math.hypot(h.x - s.pos.x, h.z - s.pos.z);
      if (dHome < 9000 || this.phase === 'landing') {
        this.phase = 'landing';
        const r = landingAutopilot(me.spec, me.aero, s, h, mass);
        me.controls = r.c;
        if (r.phase === 'stopped') this.phase = 'landed';
      } else {
        const hd = (h.headingDeg * Math.PI) / 180;
        const entry = new Vector3(h.x - Math.sin(hd) * 7000, h.y + 600, h.z + Math.cos(hd) * 7000);
        me.controls = autopilot(me.spec, me.aero, s, entry.sub(s.pos).normalize(), ground, { speed: 85, minAgl: 200, aggression: 0.4 });
      }
      return;
    }
    this.think -= dt;
    if (this.think <= 0) {
      this.think = 0.5 + Math.random() * 0.3;
      if (this.role !== 'bomber') this.pickTarget(ctx);
    }
    let desired: Vector3;
    let speed = 110;
    me.triggerGuns = false;

    if (s.onGround && s.vel.length() < 45) {
      // Take-off run.
      me.controls = { ...me.controls, throttle: 1, pitch: s.vel.length() < 30 ? -0.25 : 0.35, roll: 0, yaw: 0, brakes: 0, gearDown: true, flaps: 1 };
      return;
    }

    if (this.role === 'bomber') {
      desired = this.bomberDir(ctx);
      speed = 95;
    } else if (this.target && this.target.alive) {
      const t = this.target;
      const muzzle = me.spec.guns.length ? 800 : 600;
      const lead = leadPoint(s.pos, s.vel, t.pos, t.state.vel, muzzle);
      const to = lead.clone().sub(s.pos);
      const dist = to.length();
      this.breakOff -= dt;
      if (dist < 70 && this.breakOff <= 0) this.breakOff = 2.5;
      if (this.breakOff > 0) {
        desired = new Vector3(to.z, 0.6, -to.x).normalize(); // climbing break turn
      } else {
        desired = to.normalize();
      }
      const fwd = me.forward();
      const angle = Math.acos(clamp(fwd.dot(to.clone().normalize()), -1, 1));
      if (dist < 520 && angle < (2.5 + (1 - this.skill) * 2) * DEG && this.breakOff <= 0) me.triggerGuns = true;
      speed = 200;
    } else if (this.role === 'escort' && this.leader?.alive) {
      const slot = this.formation.clone().applyQuaternion(this.leader.quat).add(this.leader.pos);
      desired = slot.sub(s.pos);
      speed = this.leader.state.vel.length() + clamp(desired.length() / 20, -15, 30);
      desired.normalize();
    } else {
      desired = this.routeDir();
    }
    me.controls = autopilot(me.spec, me.aero, s, desired, ground, { speed, minAgl: 180, aggression: this.skill });
  }

  private routeDir(): Vector3 {
    const s = this.a.state;
    if (!this.route.length) return headingAltitudeDir(s.pos.x > 0 ? 270 : 90, s.pos.y, this.cruiseAlt);
    const wp = this.route[this.routeIndex % this.route.length];
    if (Math.hypot(wp.x - s.pos.x, wp.z - s.pos.z) < 400) this.routeIndex++;
    const d = wp.clone().sub(s.pos);
    d.y = clamp((this.cruiseAlt - s.pos.y) / 400, -0.3, 0.3) * Math.hypot(d.x, d.z);
    return d.normalize();
  }

  private releasing = false;

  private bomberDir(ctx: BattleContext): Vector3 {
    const me = this.a;
    const s = me.state;
    if (this.releasing && !this.bombsDropped) this.release(ctx);
    if (this.leader && this.leader.alive && this.leader !== me) {
      const slot = this.formation.clone().applyQuaternion(this.leader.quat).add(this.leader.pos);
      const d = slot.sub(s.pos);
      if (this.leader.bombsLeft() < me.bombsLeft() && this.bombTarget && !this.bombsDropped && this.overTarget()) this.release(ctx);
      return d.lengthSq() > 1 ? d.normalize() : me.forward();
    }
    if (this.bombTarget && !this.bombsDropped) {
      const to = this.bombTarget.clone().sub(s.pos);
      to.y = 0;
      if (this.overTarget()) this.release(ctx);
      const d = to.normalize();
      d.y = clamp((this.cruiseAlt - s.pos.y) / 500, -0.2, 0.2);
      return d.normalize();
    }
    return this.routeDir();
  }

  /** Level bombing: release when the bomb's fall time times ground speed equals the distance left. */
  private overTarget(): boolean {
    if (!this.bombTarget) return false;
    const s = this.a.state;
    const h = Math.max(50, s.pos.y - this.bombTarget.y);
    const tFall = Math.sqrt((2 * h) / GRAVITY) * 1.05;
    const vH = new Vector3(s.vel.x, 0, s.vel.z);
    const impact = s.pos.clone().addScaledVector(vH, tFall);
    return Math.hypot(impact.x - this.bombTarget.x, impact.z - this.bombTarget.z) < 120;
  }

  private release(ctx: BattleContext): void {
    // One bomb per call; the release interval in dropBomb() spaces them into a stick.
    this.releasing = true;
    this.a.dropBomb(ctx);
    if (this.a.bombsLeft() === 0 && !this.bombsDropped) {
      this.bombsDropped = true;
      this.onBombRun?.();
      this.routeIndex = 0;
      this.route = [this.a.pos.clone().add(new Vector3(-6000, 0, 2000))];
      if (this.home) this.phase = 'rtb';
    }
  }
}

// ---------------------------------------------------------------------------------------------
export class TankAI {
  readonly t: Tank;
  objective: NavPoint | null = null;
  holdRadius = 25;
  private path: NavPoint[] = [];
  private repath = 0;
  private think = Math.random() * 0.4;
  target: Combatant | null = null;
  private stuck = 0;
  private reverse = 0;
  private lastPos = new Vector3();
  private lastYaw = 0;
  /** Seconds of full throttle left: the driver opens up when the tank labours on a climb. */
  private boost = 0;
  /** Seconds spent in the current short halt; a halt that brings no shot (no clear line) is given up for a while. */
  private halted = 0;
  private fireDelay = 0;

  constructor(t: Tank) {
    this.t = t;
  }

  private perceive(ctx: BattleContext): void {
    const me = this.t;
    const eye = me.turretPivot();
    let best: Combatant | null = null;
    let bestScore = Infinity;
    for (const c of ctx.combatants()) {
      if (!c.alive || c.faction === me.faction || c.kind === 'aircraft' || c.kind === 'horse') continue;
      // a parked, empty lorry or motorcycle is not worth a shell while there are tanks and men about
      if (c.kind === 'vehicle' && !(c as { seats?: unknown[] }).seats?.some(Boolean)) continue;
      const d = c.center.distanceTo(eye);
      if (d > (c.kind === 'tank' ? 1100 : 450)) continue;
      if (!ctx.world.col.lineOfSight(eye, c.center)) continue;
      const score = c.kind === 'tank' ? d * 0.4 : d;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best !== this.target) this.fireDelay = 1.2 + Math.random();
    this.target = best;
  }

  /** Whether a friendly soldier or vehicle stands within a few metres of the line of fire (or of the burst). */
  private friendlyInLine(ctx: BattleContext, from: Vector3, to: Vector3): boolean {
    const dx = to.x - from.x, dz = to.z - from.z;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1) return false;
    for (const c of ctx.combatants()) {
      if (!c.alive || c === this.t || c.faction !== this.t.faction || c.kind === 'aircraft') continue;
      const px = c.center.x - from.x, pz = c.center.z - from.z;
      const u = (px * dx + pz * dz) / len2;
      if (u < 0 || u > 1.05) continue;
      const ox = px - u * dx, oz = pz - u * dz;
      const clear = c.kind === 'soldier' || c.kind === 'horse' ? 3 : 4.5;
      if (ox * ox + oz * oz < clear * clear) return true;
    }
    return false;
  }

  update(dt: number, ctx: BattleContext): void {
    const me = this.t;
    if (!me.alive) return;
    this.think -= dt;
    this.repath -= dt;
    this.fireDelay -= dt;
    if (this.think <= 0) {
      this.think = 0.4 + Math.random() * 0.2;
      this.perceive(ctx);
    }
    // Weapons
    me.mgTrigger = false;
    let shortHalt = false;
    if (this.target) {
      const tgt = this.target;
      const aim = tgt.center.clone();
      if (tgt.kind === 'tank') aim.y -= 0.2;
      me.aimPoint.copy(aim);
      me.hasAim = true;
      me.autoRange = true;
      const wantHE = tgt.kind === 'soldier';
      const idx = me.munitions.findIndex((m, i) => me.ammo[i] > 0 && (wantHE ? m.kind === 'shellHE' : m.kind !== 'shellHE'));
      if (idx >= 0 && idx !== me.ammoIndex && me.reloadTimer <= 0) me.selectAmmo(idx);
      const { pos, dir } = me.muzzle();
      const want = aim.clone().sub(pos).normalize();
      const err = Math.acos(clamp(dir.dot(want), -1, 1));
      const dist = aim.distanceTo(pos);
      // a short halt to fire at a tank once the gun is nearly on it (nobody hit anything on the move in 1939)
      // below a crest the commander may see what the gun can not: no halt and no shot into the slope
      const clearShot = err < 5 * DEG && ctx.world.col.lineOfSight(pos, aim);
      shortHalt = tgt.kind === 'tank' && clearShot && me.reloadTimer <= 0 && this.fireDelay <= 0.6 && this.halted >= 0;
      this.halted = shortHalt ? this.halted + dt : Math.min(0, this.halted + dt);
      if (this.halted > 4) this.halted = -6; // drive on for six seconds and find another angle
      if (err < 1.5 * DEG && clearShot && this.fireDelay <= 0 && Math.abs(me.drive.speed) < 3) {
        if (this.friendlyInLine(ctx, pos, aim)) this.fireDelay = 0.6;
        else if (me.fireMain(ctx)) {
          this.fireDelay = 0.5 + Math.random();
          this.halted = 0;
        }
      }
      if (tgt.kind === 'soldier' && dist < 350 && err < 4 * DEG) me.mgTrigger = Math.random() < 0.85 && !this.friendlyInLine(ctx, pos, aim);
    } else {
      me.hasAim = false;
    }
    // Movement
    let throttle = 0, steer = 0;
    if (this.reverse > 0) {
      this.reverse -= dt;
      throttle = -0.8;
      steer = 0.6;
    } else if (this.objective) {
      const d = Math.hypot(this.objective.x - me.pos.x, this.objective.z - me.pos.z);
      const engagingTank = this.target?.kind === 'tank' && this.target.center.distanceTo(me.pos) > 150;
      if (d > this.holdRadius && !engagingTank) {
        if (this.repath <= 0 || !this.path.length) {
          this.repath = 8;
          this.path = (ctx.world.navVehicle ?? ctx.world.nav)?.findPath({ x: me.pos.x, z: me.pos.z }, this.objective, 40000) ?? [this.objective];
        }
        while (this.path.length > 1 && Math.hypot(this.path[0].x - me.pos.x, this.path[0].z - me.pos.z) < 8) this.path.shift();
        const wp = this.path[0] ?? this.objective;
        const want = Math.atan2(-(wp.x - me.pos.x), -(wp.z - me.pos.z));
        const diff = wrapRad(want - me.yaw);
        steer = clamp(-diff * 2, -1, 1);
        throttle = Math.abs(diff) > 0.8 ? 0.15 : clamp(Math.cos(diff), 0.3, 1) * (this.target ? 0.6 : 1);
        const moved = me.pos.distanceTo(this.lastPos);
        // crawling on an upgrade at part throttle (a 7TP at 0.6 can not climb a 1-in-4 field): open up for a while
        this.boost -= dt;
        if (throttle > 0.3 && moved < 1 * dt && this.boost < -1) this.boost = 4;
        if (this.boost > 0 && throttle > 0.3) throttle = 1;
        if (shortHalt) {
          throttle = 0;
          steer = 0;
        }
        // a blocked pivot (turning on the spot against a wall or a ditch side) counts as stuck too
        const turned = Math.abs(wrapRad(me.yaw - this.lastYaw));
        const pivotBlocked = !shortHalt && throttle > 0 && throttle <= 0.3 && Math.abs(steer) > 0.5 && turned < 0.05 * dt;
        if (moved < 0.4 * dt && (throttle > 0.3 || pivotBlocked)) this.stuck += dt;
        else this.stuck = Math.max(0, this.stuck - dt);
        if (this.stuck > 3) {
          this.stuck = 0;
          this.reverse = 2;
          this.path = [];
        }
      } else if (this.target && this.target.kind === 'tank') {
        // Angle the hull about 30 degrees to the threat to increase effective armour.
        const tt = this.target.center;
        const want = Math.atan2(-(tt.x - me.pos.x), -(tt.z - me.pos.z)) + 30 * DEG;
        steer = clamp(-wrapRad(want - me.yaw) * 2, -1, 1);
      }
    }
    this.lastPos.copy(me.pos);
    this.lastYaw = me.yaw;
    me.throttle = throttle;
    me.steer = steer;
  }
}
