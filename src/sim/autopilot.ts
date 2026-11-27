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
  if (!s.onGround && (agl < opts.minAgl || timeToImpact < 8)) {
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
