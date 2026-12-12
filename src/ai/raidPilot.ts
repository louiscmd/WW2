// Pilots of the air raids on the infantry battles: the Ju 87 B dive bomber's attack (a level approach at
// height, the half-roll into a 60-80 degree dive with the dive brakes out, the release at a few hundred
// metres and the pull-out) and the level or shallow attack of the light bombers (Do 17 Z, PZL.23 Karaś).
// The controller is pure (state in, controls out) so the dive can be flown headless in the tests through the
// game's own flight model; RaidPilotAI drives an Aircraft entity with it in the battle.
//
// Reaction to the ground defence (the point of putting anti-aircraft guns on the maps): flak bursting round
// an aircraft makes its pilot weave on the approach, release higher in the dive (a Stuka pilot under heavy
// light flak let go at 900-1,000 m instead of 500-700 m) and so bomb less accurately; a damaged aircraft
// jettisons its bombs and turns for home. Shot down, it falls through the game's crash model.
import { Vector3 } from 'three';
import { audio, EngineHandle, safeSound } from '../core/audio';
import { clamp, DEG } from '../core/math';
import { autopilot, headingAltitudeDir } from '../sim/autopilot';
import { findMunition, Munition, ProjectileState, stepProjectile } from '../sim/ballistics';
import type { AeroModel, AircraftControls, AircraftSpec, AircraftState } from '../sim/flight';
import type { Aircraft } from '../entities/aircraft';
import type { BattleContext } from '../entities/types';
import type { EmplacedGun } from '../entities/emplacedGun';
import { AircraftAI } from './vehicleAI';

export type RaidPhase = 'inbound' | 'dive' | 'pullout' | 'egress';

export interface RaidPlan {
  /** 'dive': the Ju 87's steep dive; 'level': a level (or shallow) run at its cruising height. */
  mode: 'dive' | 'level';
  /** Approach height above the target, metres. */
  cruiseAgl: number;
  /** Release height above the target in the dive with no flak, metres. */
  releaseAgl: number;
  /** Depression of the target below the horizon at which the dive starts, degrees. */
  rollInDeg: number;
}

export interface RaidState {
  phase: RaidPhase;
  released: boolean;
  /** Compass heading flown out after the attack. */
  egressHeading: number;
  /** Lowest height above the ground in the pull-out (for the tests and the log). */
  minAgl: number;
  /** Height above the target at the release, and the dive angle then (degrees). */
  releasedAt: number;
  diveAngle: number;
}

export const DIVE: RaidPlan = { mode: 'dive', cruiseAgl: 1800, releaseAgl: 650, rollInDeg: 62 };
export const LEVEL_LOW: RaidPlan = { mode: 'level', cruiseAgl: 500, releaseAgl: 0, rollInDeg: 0 };
export const LEVEL_MEDIUM: RaidPlan = { mode: 'level', cruiseAgl: 1200, releaseAgl: 0, rollInDeg: 0 };

export const newRaidState = (egressHeading: number): RaidState => ({ phase: 'inbound', released: false, egressHeading, minAgl: Infinity, releasedAt: 0, diveAngle: 0 });

const _p = new Vector3();
/** Where a bomb let go now would strike the ground at height groundY (the game's drag and gravity). */
export function predictImpact(m: Munition, pos: Vector3, vel: Vector3, groundY: number, out = new Vector3()): Vector3 {
  const p: ProjectileState = { pos: _p.copy(pos), vel: vel.clone(), time: 0, distance: 0 };
  let last = p.pos.clone();
  while (p.pos.y > groundY && p.time < 60) {
    last.copy(p.pos);
    stepProjectile(p, m, 0.04);
  }
  // interpolate to the ground level
  const k = last.y - p.pos.y > 1e-6 ? (last.y - groundY) / (last.y - p.pos.y) : 1;
  return out.copy(last).lerp(p.pos, clamp(k, 0, 1));
}

/** Heading (compass degrees) of a horizontal direction. */
const headingOf = (x: number, z: number): number => (Math.atan2(x, -z) * 180) / Math.PI;

/**
 * One frame of a raid pilot: controls for the aircraft and whether to let the bombs go now. `goal` is the
 * aiming point (the target plus the pilot's own error); `pressure` the flak round the aircraft (0 none,
 * 1 a gun firing at it, more for several or close bursts).
 */
export function raidControls(a: AircraftSpec, aero: AeroModel, s: AircraftState, plan: RaidPlan, st: RaidState, goal: Vector3, ground: number,
  bomb: Munition, pressure: number, time: number): { c: AircraftControls; release: boolean } {
  const agl = s.pos.y - ground;
  st.minAgl = st.released ? Math.min(st.minAgl, agl) : st.minAgl;
  const tgtAgl = s.pos.y - goal.y;
  const dx = goal.x - s.pos.x, dz = goal.z - s.pos.z;
  const dh = Math.hypot(dx, dz);
  const weave = Math.min(1.5, pressure);
  let release = false;
  if (st.phase === 'inbound') {
    if (plan.mode === 'dive' && Math.atan2(tgtAgl, dh) >= plan.rollInDeg * DEG) st.phase = 'dive';
    else {
      // straight at the target at the approach height; weaving and changing height under flak
      const hdg = headingOf(dx, dz) + Math.sin(time * 0.8) * 22 * weave * (dh > 600 ? 1 : 0.3);
      const alt = goal.y + plan.cruiseAgl + Math.sin(time * 0.5) * 120 * weave;
      const c = autopilot(a, aero, s, headingAltitudeDir(hdg, s.pos.y, alt), ground, { speed: plan.mode === 'dive' ? 85 : 95, minAgl: 120, aggression: 0.6 });
      if (plan.mode === 'level' && !st.released) {
        // level bombing: let go when the bomb's fall carries it onto the target
        const hit = predictImpact(bomb, s.pos, s.vel, goal.y);
        const along = (hit.x - goal.x) * s.vel.x + (hit.z - goal.z) * s.vel.z;
        if (Math.hypot(hit.x - goal.x, hit.z - goal.z) < 60 && along >= 0) release = true;
        else if (dh < 120 && Math.hypot(hit.x - goal.x, hit.z - goal.z) > 400) {
          // overshot without a solution (a weave too many): bomb anyway on the way past
          release = true;
        }
      }
      if (release) {
        st.released = true;
        st.releasedAt = tgtAgl;
        st.phase = 'egress';
      }
      return { c, release };
    }
  }
  if (st.phase === 'dive') {
    // aim the flight path so that the bomb's predicted strike lies on the goal: the bomb falls short of
    // where the nose points (gravity bends its path down), so the pilot holds his aim beyond the target
    const hit = predictImpact(bomb, s.pos, s.vel, goal.y);
    const cx = clamp(goal.x - hit.x, -250, 250), cz = clamp(goal.z - hit.z, -250, 250);
    const aim = new Vector3(goal.x + cx, goal.y, goal.z + cz).sub(s.pos).normalize();
    const c = autopilot(a, aero, s, aim, ground, { speed: 150, minAgl: 0, aggression: 0.9 });
    c.diveBrakes = true;
    c.throttle = 0.15;
    const v = s.vel.length();
    st.diveAngle = Math.asin(clamp(-s.vel.y / Math.max(v, 1), -1, 1)) / DEG;
    // flak makes him let go higher; a dive gone too shallow is given up low
    const relAgl = plan.releaseAgl + 300 * Math.min(1, pressure);
    if (tgtAgl <= relAgl || agl < 450 || (st.diveAngle < 30 && tgtAgl < plan.releaseAgl + 500)) {
      release = true;
      st.released = true;
      st.releasedAt = tgtAgl;
      st.phase = 'pullout';
    }
    return { c, release };
  }
  if (st.phase === 'pullout') {
    // full back stick (the Ju 87's automatic pull-out) until the nose is above the horizon
    const fwd = new Vector3(s.vel.x, 0, s.vel.z);
    if (fwd.lengthSq() < 1) fwd.set(Math.sin(st.egressHeading * DEG), 0, -Math.cos(st.egressHeading * DEG));
    fwd.normalize().setY(1.4).normalize();
    const c = autopilot(a, aero, s, fwd, ground, { speed: 140, minAgl: 0, aggression: 1 });
    c.diveBrakes = s.vel.y < -40;
    c.throttle = 1;
    if (s.vel.y > 2) st.phase = 'egress';
    return { c, release };
  }
  // egress: away low and fast, then climbing, weaving while the flak is on him
  const hdg = st.egressHeading + Math.sin(time * 0.9) * 25 * weave;
  const c = autopilot(a, aero, s, headingAltitudeDir(hdg, s.pos.y, ground + 700), ground, { speed: 120, minAgl: 150, aggression: 0.7 });
  c.throttle = 1;
  return { c, release };
}

// ---------------------------------------------------------------------------------------------
// The battle's AI pilot
// ---------------------------------------------------------------------------------------------
interface FlakHost {
  emplaced?: readonly EmplacedGun[];
}

/** How hard the anti-aircraft guns are firing at an aircraft now (0 none). */
export function flakPressure(a: Aircraft, guns: readonly EmplacedGun[]): number {
  let p = 0;
  const to = new Vector3();
  const bore = new Vector3();
  for (const g of guns) {
    if (!g.spec.antiAircraft || g.destroyed || !g.gunner || g.faction === a.faction || g.mech.sinceShot > 1.2) continue;
    const d = to.copy(a.center).sub(g.muzzle()).length();
    if (d > g.spec.aiRange * 1.2) continue;
    // a gun laid on (or leading) this aircraft: within 15 degrees of it
    if (g.boreDir(bore).dot(to.normalize()) < Math.cos(15 * DEG)) continue;
    p += (g.munition.diameterMm >= 30 ? 1.2 : 0.9) * (d < 1200 ? 1.3 : 1);
  }
  return p;
}

/** The Ju 87 B's siren (the "Jericho trumpet" on the undercarriage legs): wind-driven, rising with speed. */
function sirenSound(): EngineHandle | null {
  return audio.siren();
}

export class RaidPilotAI extends AircraftAI {
  readonly plan: RaidPlan;
  readonly raid: RaidState;
  /** The pilot's own error round his aiming point (metres). */
  private readonly err = new Vector3();
  private pressure = 0;
  private pressureT = 0;
  private siren: EngineHandle | null = null;
  private readonly bomb: Munition;
  /** The attack was broken off (damage); the bombs were jettisoned. */
  aborted = false;
  /** Called once when the bombs go (for the radio). */
  onRelease: ((a: Aircraft, pressure: number) => void) | null = null;

  constructor(a: Aircraft, plan: RaidPlan, target: Vector3, egressHeading: number, errM: number, rnd: () => number) {
    super(a, 'bomber');
    this.plan = plan;
    this.raid = newRaidState(egressHeading);
    this.bombTarget = target.clone();
    const r = errM * Math.sqrt(-2 * Math.log(Math.max(1e-6, rnd())));
    const ang = rnd() * Math.PI * 2;
    this.err.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
    const bay = a.spec.bombs[0];
    this.bomb = findMunition(bay ? bay.munition : 'bomb_sc50');
  }

  override update(dt: number, ctx: BattleContext): void {
    const me = this.a;
    const s = me.state;
    if (!me.alive || s.crashed) {
      me.triggerGuns = false;
      this.stopSiren();
      return;
    }
    this.pressureT -= dt;
    if (this.pressureT <= 0) {
      this.pressureT = 0.25;
      const guns = (ctx as unknown as FlakHost).emplaced ?? [];
      const now = flakPressure(me, guns);
      this.pressure = Math.max(now, this.pressure * Math.exp(-0.25 / 3));
    }
    const ground = ctx.world.heightAt(s.pos.x, s.pos.z);
    const target = this.bombTarget ?? s.pos.clone().setY(ground);
    // hit hard: jettison the load and make for home
    if (!this.raid.released && (s.damage.structure < 0.5 || s.damage.engine < 0.45 || s.damage.pilot < 0.5)) {
      this.aborted = true;
      this.salvo(ctx);
      this.raid.released = true;
      this.raid.phase = this.raid.phase === 'dive' ? 'pullout' : 'egress';
    }
    // flak spoils his aim: the more of it, the wider he drops
    const goal = target.clone().addScaledVector(this.err, 1 + 1.5 * Math.min(1.5, this.pressure));
    const r = raidControls(me.spec, me.aero, s, this.plan, this.raid, goal, ground, this.bomb, this.pressure, ctx.time);
    me.controls = r.c;
    me.triggerGuns = false;
    if (r.release) {
      this.salvo(ctx);
      this.bombsDropped = true;
      this.onRelease?.(me, this.pressure);
      this.onBombRun?.();
    }
    // the siren howls in the dive
    const diving = this.raid.phase === 'dive' || (this.raid.phase === 'pullout' && s.vel.y < -30);
    if (diving && me.spec.role === 'diveBomber') {
      if (!this.siren) this.siren = sirenSound();
      const v = s.vel.length();
      this.siren?.set(s.pos, clamp((v - 60) / 100, 0, 1), 1);
    } else this.stopSiren();
  }

  /** All bombs at once (the Ju 87's crutch swings the centre bomb clear of the propeller; wing racks either side). */
  private salvo(ctx: BattleContext): void {
    const me = this.a;
    const s = me.state;
    const right = new Vector3(1, 0, 0).applyQuaternion(s.quat);
    const down = new Vector3(0, -1, 0).applyQuaternion(s.quat);
    me.spec.bombs.forEach((bay, i) => {
      const m = findMunition(bay.munition);
      for (let k = 0; k < s.bombsRemaining[i]; k++) {
        const side = bay.count === 1 ? 0 : (k % 2 ? 1 : -1) * (1.6 + Math.floor(k / 2) * 0.9);
        const origin = s.pos.clone().addScaledVector(down, 1.2).addScaledVector(right, side);
        ctx.fire({ origin, velocity: s.vel.clone().addScaledVector(down, 2), munition: m, source: me, tracer: false });
      }
      s.bombsRemaining[i] = 0;
    });
  }

  override dispose(): void {
    this.stopSiren();
  }

  private stopSiren(): void {
    if (this.siren) safeSound(() => this.siren?.stop());
    this.siren = null;
  }
}
