// Autopilot used by AI pilots (and by tests). Converts a desired flight direction into stick inputs,
// using the same controls a human has, so AI aircraft obey the same flight model.
import { Quaternion, Vector3 } from 'three';
import { bankDeg, clamp, DEG, lerp, RAD, smoothstep } from '../core/math';
import { AeroModel, AircraftControls, AircraftSpec, AircraftState, neutralControls } from './flight';

export interface AutopilotOptions {
  /** Desired true airspeed in m/s. */
  speed: number;
  /** Minimum height above ground before the terrain-avoidance pull-up overrides everything. */
  minAgl: number;
  /** 0..1, how hard the AI is willing to manoeuvre. */
  aggression: number;
}

export const DEFAULT_AUTOPILOT: AutopilotOptions = { speed: 90, minAgl: 150, aggression: 0.7 };

const _qInv = new Quaternion();

export function autopilot(_a: AircraftSpec, aero: AeroModel, s: AircraftState, desiredDir: Vector3, groundHeight: number,
  opts: AutopilotOptions = DEFAULT_AUTOPILOT): AircraftControls {
  const c = neutralControls();
  const dir = desiredDir.clone().normalize();
  const agl = s.pos.y - groundHeight;
  const timeToImpact = s.vel.y < -1 ? agl / -s.vel.y : Infinity;
  if (!s.onGround && opts.minAgl > 0 && (agl < opts.minAgl || timeToImpact < 8)) {
    dir.y = Math.max(dir.y, agl < opts.minAgl * 0.5 || timeToImpact < 4 ? 0.7 : 0.35);
    dir.normalize();
  }

  _qInv.copy(s.quat).invert();
  const local = dir.clone().applyQuaternion(_qInv);
  const fwd = -local.z, right = local.x, up = local.y;
  const angleOff = Math.acos(clamp(fwd, -1, 1));
  const bank = bankDeg(s.quat) * DEG;

  const w = smoothstep(3 * DEG, 15 * DEG, angleOff);
  const levelBank = clamp(right * 4, -0.5, 0.5) * (0.5 + opts.aggression);
  const rollErr = lerp(levelBank - bank, Math.atan2(right, up), w);
  const p = -s.omega.z;
  c.roll = clamp(2.2 * rollErr - 0.35 * p, -1, 1);

  const q = s.omega.x;
  const pitchErr = Math.atan2(up, Math.max(fwd, 0.05));
  let pitch = clamp(3 * pitchErr - 0.8 * q, -0.6, 0.4 + 0.6 * opts.aggression);
  if (Math.abs(rollErr) > 60 * DEG && w > 0.5) pitch = Math.min(pitch, 0.25);
  if (s.alphaDeg > aero.alphaStall * RAD * 0.8) pitch = Math.min(pitch, 0);
  c.pitch = pitch;
  c.yaw = clamp(right * 2 * (1 - w), -0.5, 0.5);

  const v = s.vel.length();
  c.throttle = clamp(0.75 + 0.03 * (opts.speed - v), 0.25, 1);
  c.gearDown = s.onGround || agl < 40;
  c.flaps = 0;
  return c;
}

/** Direction that holds a compass heading and steers toward an altitude. */
export function headingAltitudeDir(headingDeg: number, currentAlt: number, targetAlt: number): Vector3 {
  const climb = clamp((targetAlt - currentAlt) / 400, -0.35, 0.35);
  const h = headingDeg * DEG;
  return new Vector3(Math.sin(h), climb, -Math.cos(h)).normalize();
}

/**
 * Lead-pursuit aim point for guns with a given muzzle velocity. Bullets inherit the shooter's velocity,
 * so the lead depends on the target's velocity relative to the shooter.
 */
export function leadPoint(shooter: Vector3, shooterVel: Vector3, target: Vector3, targetVel: Vector3, muzzleVelocity: number): Vector3 {
  const rel = target.clone().sub(shooter);
  const t = rel.length() / Math.max(100, muzzleVelocity * 0.85);
  const relVel = targetVel.clone().sub(shooterVel);
  return shooter.clone().add(rel).addScaledVector(relVel, t);
}

// ---------------------------------------------------------------------------------------------
// Take-off and landing (AI pilots and tests). Runways are described by their centre, heading and length.
// ---------------------------------------------------------------------------------------------
export interface Runway {
  x: number;
  z: number;
  y: number;
  /** Compass heading of the landing/take-off direction. */
  headingDeg: number;
  length: number;
}

const stallSpeed = (a: AircraftSpec, aero: AeroModel, flapsFrac: number, mass: number): number =>
  Math.sqrt((2 * mass * 9.81) / (1.225 * a.wingArea * (aero.clMax + 0.55 * flapsFrac)));

/** Full-throttle take-off run along the current heading, rotating near 1.15 x stall speed. */
export function takeoffAutopilot(a: AircraftSpec, aero: AeroModel, s: AircraftState, headingDeg: number, mass: number): AircraftControls {
  const c = neutralControls();
  c.engineOn = true;
  c.throttle = s.engineRunning ? 1 : 0;
  c.flaps = a.flaps ? 1 : 0;
  c.gearDown = true;
  const v = s.vel.length();
  const vr = stallSpeed(a, aero, a.flaps ? 0.4 : 0, mass) * 1.12;
  const fwd = new Vector3(0, 0, -1).applyQuaternion(s.quat);
  const hdgErr = ((headingDeg - (Math.atan2(fwd.x, -fwd.z) * 180) / Math.PI + 540) % 360) - 180;
  c.yaw = clamp(hdgErr * 0.08, -1, 1);
  const pitchDeg = Math.asin(clamp(fwd.y, -1, 1)) * RAD;
  if (s.onGround) {
    // Fighters raise the tail early, heavy twins keep a near three-point attitude, then rotate.
    const target = v < vr * 0.85 ? (a.engines === 1 ? 4 : 5) : 10;
    c.pitch = clamp((target - pitchDeg) * 0.3 - s.omega.x * 0.6, -0.5, 1);
    c.roll = clamp(-bankDeg(s.quat) * 0.05, -0.5, 0.5);
  } else {
    // Positive climb: gear up to cut drag.
    c.gearDown = s.vel.y < 1.5;
    c.pitch = clamp((8 - pitchDeg) * 0.08 - s.omega.x * 0.6, -0.5, 0.7);
    c.roll = clamp(-bankDeg(s.quat) * 0.04 - (-s.omega.z) * 0.3, -1, 1);
  }
  return c;
}

export type LandingPhase = 'approach' | 'final' | 'flare' | 'rollout' | 'stopped';

/** 3.5-degree glide path to a touchdown point 120 m past the threshold, flare, then brake to a stop. */
export function landingAutopilot(a: AircraftSpec, aero: AeroModel, s: AircraftState, rw: Runway, mass: number): { c: AircraftControls; phase: LandingPhase } {
  const c = neutralControls();
  c.engineOn = true;
  const h = (rw.headingDeg * Math.PI) / 180;
  const d = new Vector3(Math.sin(h), 0, -Math.cos(h));
  const n = new Vector3(-d.z, 0, d.x);
  const td = new Vector3(rw.x, rw.y, rw.z).addScaledVector(d, -rw.length / 2 + 120);
  const rel = s.pos.clone().sub(td);
  const along = rel.dot(d);
  const cross = rel.dot(n);
  const agl = s.pos.y - rw.y;
  const v = s.vel.length();
  const vs = stallSpeed(a, aero, a.flaps ? 1 : 0, mass);
  const vApp = vs * 1.35;
  c.gearDown = true;
  c.flaps = a.flaps ? (along > -3500 ? 2 : 1) : 0;
  if (s.onGround) {
    const fwd = new Vector3(0, 0, -1).applyQuaternion(s.quat);
    const hdgErr = ((rw.headingDeg - (Math.atan2(fwd.x, -fwd.z) * 180) / Math.PI + 540) % 360) - 180;
    c.throttle = 0;
    c.yaw = clamp(hdgErr * 0.1 - cross * 0.02, -1, 1);
    c.pitch = 0.4; // keep the tail down
    c.brakes = v < 32 ? clamp((32 - v) / 10, 0.2, 0.8) : 0;
    if (v < 1) c.engineOn = false;
    return { c, phase: v < 1 ? 'stopped' : 'rollout' };
  }
  if (agl < 8) {
    // Flare: hold the attitude and arrest the sink rate.
    const fwd = new Vector3(0, 0, -1).applyQuaternion(s.quat);
    const pitchDeg = Math.asin(clamp(fwd.y, -1, 1)) * RAD;
    const wantPitch = clamp(4 + (1.2 + s.vel.y) * -3, 2, 11);
    c.pitch = clamp((wantPitch - pitchDeg) * 0.12 - s.omega.x * 0.5, -0.4, 0.8);
    c.roll = clamp(-bankDeg(s.quat) * 0.05, -0.6, 0.6);
    c.throttle = 0;
    return { c, phase: 'flare' };
  }
  // Glide path: aim at a point ahead on the extended centreline at the glide-path altitude.
  const aheadAlong = Math.min(-40, along + Math.max(250, v * 6));
  const glideAlt = Math.max(0, -aheadAlong) * Math.tan(3.5 * DEG);
  const aim = td.clone().addScaledVector(d, aheadAlong).setY(rw.y + Math.max(glideAlt, 4));
  if (along < -6000) aim.setY(Math.max(aim.y, rw.y + 300));
  const dir = aim.sub(s.pos).normalize();
  c.roll = 0;
  const ap = autopilot(a, aero, s, dir, rw.y, { speed: vApp, minAgl: 0, aggression: 0.35 });
  ap.throttle = clamp(0.35 + 0.06 * (vApp - v) - (s.vel.y + 3) * 0.02, 0, 1);
  ap.gearDown = true;
  ap.flaps = c.flaps;
  ap.engineOn = true;
  return { c: ap, phase: along > -1500 ? 'final' : 'approach' };
}
