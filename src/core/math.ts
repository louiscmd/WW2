// Shared math helpers. Pure functions, no DOM / WebGL, safe to use from tests or a future server.
//
// World axes (Three.js): X = east, Y = up, Z = south (so north is -Z). Units: metres, seconds, kg.
// Vehicle body frame: forward = -Z, up = +Y, right = +X.
import { Quaternion, Vector3, Euler } from 'three';

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const GRAVITY = 9.80665;
export const SEA_LEVEL_DENSITY = 1.225;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number): number => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const sq = (v: number): number => v * v;

export function moveToward(current: number, target: number, maxDelta: number): number {
  const d = target - current;
  if (Math.abs(d) <= maxDelta) return target;
  return current + Math.sign(d) * maxDelta;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** Wraps degrees to (-180, 180]. */
export function wrapDeg(a: number): number {
  let r = (a + 180) % 360;
  if (r < 0) r += 360;
  return r - 180;
}

/** Wraps radians to (-PI, PI]. */
export function wrapRad(a: number): number {
  let r = (a + Math.PI) % (2 * Math.PI);
  if (r < 0) r += 2 * Math.PI;
  return r - Math.PI;
}

// ---------------------------------------------------------------------------------------------
// Atmosphere (ISA troposphere)
// ---------------------------------------------------------------------------------------------
export const airTemperatureK = (alt: number): number => 288.15 - 0.0065 * clamp(alt, -500, 11000);
export const airDensity = (alt: number): number => SEA_LEVEL_DENSITY * Math.pow(airTemperatureK(alt) / 288.15, 4.2559);
export const speedOfSound = (alt: number): number => Math.sqrt(1.4 * 287.05 * airTemperatureK(alt));

// ---------------------------------------------------------------------------------------------
// Orientation helpers
// ---------------------------------------------------------------------------------------------
export const FORWARD = Object.freeze(new Vector3(0, 0, -1));
export const UP = Object.freeze(new Vector3(0, 1, 0));
export const RIGHT = Object.freeze(new Vector3(1, 0, 0));

/** Heading in degrees clockwise from north (north = -Z, east = +X). */
export function compassHeadingDeg(forward: Vector3): number {
  let h = Math.atan2(forward.x, -forward.z) * RAD;
  if (h < 0) h += 360;
  return h;
}

/** Builds an orientation from compass heading, pitch (nose up +) and bank (right wing down +), degrees. */
export function quatFromHeading(headingDeg: number, pitchDeg = 0, bankDeg = 0): Quaternion {
  return new Quaternion().setFromEuler(new Euler(pitchDeg * DEG, -headingDeg * DEG, -bankDeg * DEG, 'YXZ'));
}

/** Bank angle in degrees, positive = right wing down. */
export function bankDeg(q: Quaternion): number {
  const r = new Vector3(1, 0, 0).applyQuaternion(q);
  const u = new Vector3(0, 1, 0).applyQuaternion(q);
  return Math.atan2(-r.y, u.y) * RAD;
}

export function pitchDeg(forward: Vector3): number {
  return Math.asin(clamp(forward.y, -1, 1)) * RAD;
}

/** Integrates a body-frame angular velocity (rad/s, right-hand rule) into an orientation. */
export function integrateBody(q: Quaternion, omegaBody: Vector3, dt: number): void {
  const angle = omegaBody.length() * dt;
  if (angle < 1e-12) return;
  const axis = omegaBody.clone().normalize();
  const dq = new Quaternion().setFromAxisAngle(axis, angle);
  q.multiply(dq).normalize();
}

export function pointSegmentDistance(p: Vector3, a: Vector3, b: Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  if (len2 < 1e-12) return p.distanceTo(a);
  const t = clamp01(((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / len2);
  const dx = a.x + abx * t - p.x, dy = a.y + aby * t - p.y, dz = a.z + abz * t - p.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// ---------------------------------------------------------------------------------------------
// Deterministic random numbers (mulberry32) and noise
// ---------------------------------------------------------------------------------------------
export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 0x9e3779b9;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }
  int(lo: number, hiInclusive: number): number {
    return Math.floor(this.range(lo, hiInclusive + 1));
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length) % arr.length];
  }
  gaussian(): number {
    const u1 = Math.max(this.next(), 1e-12);
    const u2 = this.next();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
}

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}

/** Smooth value noise in [-1, 1]. */
export function valueNoise(x: number, y: number, seed: number): number {
  const fx = Math.floor(x), fy = Math.floor(y);
  const tx = x - fx, ty = y - fy;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = lerp(hash2(fx, fy, seed), hash2(fx + 1, fy, seed), sx);
  const b = lerp(hash2(fx, fy + 1, seed), hash2(fx + 1, fy + 1, seed), sx);
  return lerp(a, b, sy);
}

/** Fractal noise, roughly [-1, 1]. */
export function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0, amp = 1, norm = 0, freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, y * freq, seed + i * 1013) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}
