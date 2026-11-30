// Anti-aircraft fire control: where to lay a gun so that its shell meets an aircraft, and the ring sight the
// layer leads with. Pure arithmetic over the projectile model of src/sim/ballistics.ts (the same drag and
// gravity the shells fly with in the game), no scene objects: the gun crews (src/ai/gunnerAI.ts), the
// player's sight (src/ui/emplacedHud.ts) and the tests use it.
//
// 1939 practice: neither the Polish 40 mm Bofors wz. 36 nor the German 2 cm Flak 30 had proximity fuzes.
// The shell had to hit (a percussion fuze in the nose) or it burst by its self-destroying element at the
// end of its tracer, far beyond the target. The layer estimated the target's speed and course and laid off
// the lead with a ring sight (Bofors) or a reflector/course-and-speed sight (Flak 30); the tracer of every
// round showed him how far off he was. Hits on a fast, crossing aircraft were a matter of many rounds.
import { Vector3 } from 'three';
import { Munition, ProjectileState, stepProjectile } from './ballistics';

export interface InterceptSolution {
  /** Unit vector to lay the bore along. */
  dir: Vector3;
  /** Time of flight to the meeting point, seconds. */
  time: number;
  /** Predicted meeting point. */
  point: Vector3;
  /** Distance between the shell and the target at the closest approach of the last trial, metres. */
  miss: number;
  /** False when the target cannot be reached within the time limit (the shell would self-destruct first). */
  ok: boolean;
}

const _p = new Vector3();
const _t = new Vector3();
const _best = new Vector3();
const _bestT = new Vector3();

/**
 * Flies a shell from `origin` along `dir` and finds its closest approach to a target that moves at a
 * constant velocity. Returns the time, the shell's and the target's positions at that moment.
 */
export function closestApproach(m: Munition, muzzleVelocity: number, origin: Vector3, dir: Vector3, targetPos: Vector3, targetVel: Vector3,
  maxTime: number, dt = 0.02): { time: number; shell: Vector3; target: Vector3; miss: number } {
  const p: ProjectileState = { pos: origin.clone(), vel: dir.clone().normalize().multiplyScalar(muzzleVelocity), time: 0, distance: 0 };
  let bestD = Infinity, bestTime = 0;
  _best.copy(origin);
  _bestT.copy(targetPos);
  while (p.time < maxTime) {
    stepProjectile(p, m, dt);
    _t.copy(targetPos).addScaledVector(targetVel, p.time);
    const d = p.pos.distanceTo(_t);
    if (d < bestD) {
      bestD = d;
      bestTime = p.time;
      _best.copy(p.pos);
      _bestT.copy(_t);
    } else if (d > bestD + 50) break; // moving apart again
  }
  return { time: bestTime, shell: _best.clone(), target: _bestT.clone(), miss: bestD };
}

/**
 * The lay that puts a shell on an aircraft flying straight at constant speed: start from the straight-line
 * lead, fly the shell, and turn the bore by the angle it missed by, a few times over (the shell's drag and
 * drop are the game's own, so the answer is exact for an aircraft that holds its course).
 */
export function solveIntercept(m: Munition, muzzleVelocity: number, origin: Vector3, targetPos: Vector3, targetVel: Vector3,
  maxTime = 12, iterations = 6): InterceptSolution {
  // first guess: straight-line lead at a mean shell speed of 80 % of the muzzle velocity
  const t0 = targetPos.distanceTo(origin) / (muzzleVelocity * 0.8);
  const dir = _p.copy(targetPos).addScaledVector(targetVel, t0).sub(origin).normalize().clone();
  let r = closestApproach(m, muzzleVelocity, origin, dir, targetPos, targetVel, maxTime);
  for (let i = 0; i < iterations && r.miss > 0.05; i++) {
    const want = r.target.clone().sub(origin).normalize();
    const got = r.shell.clone().sub(origin).normalize();
    dir.add(want.sub(got)).normalize();
    r = closestApproach(m, muzzleVelocity, origin, dir, targetPos, targetVel, maxTime);
  }
  const ok = r.miss < 5 && r.time < maxTime - 0.05;
  return { dir, time: r.time, point: r.target, miss: r.miss, ok };
}

/** Time of flight (s) to a slant range (m), fired along `dir` (the drop and the drag of the real shell). */
export function timeOfFlight(m: Munition, muzzleVelocity: number, rangeM: number, elevationRad = 0.6, maxTime = 15): number {
  const p: ProjectileState = { pos: new Vector3(), vel: new Vector3(0, Math.sin(elevationRad), -Math.cos(elevationRad)).multiplyScalar(muzzleVelocity), time: 0, distance: 0 };
  while (p.time < maxTime && p.distance < rangeM) stepProjectile(p, m, 0.01);
  return p.time;
}

/**
 * Angle (radians) of a ring of a ring sight: the lead for a target crossing at `speed` (m/s) at a slant
 * range `rangeM` (the angle the target flies through while the shell is on its way).
 */
export function ringLeadAngle(m: Munition, muzzleVelocity: number, speed: number, rangeM: number): number {
  const t = timeOfFlight(m, muzzleVelocity, rangeM);
  return Math.atan2(speed * t, rangeM);
}

/** Slant range (m) a shell covers before its self-destroying element fires. */
export function selfDestructRange(m: Munition, muzzleVelocity: number, fuseS: number): number {
  const p: ProjectileState = { pos: new Vector3(), vel: new Vector3(0, Math.sin(0.6), -Math.cos(0.6)).multiplyScalar(muzzleVelocity), time: 0, distance: 0 };
  while (p.time < fuseS) stepProjectile(p, m, 0.01);
  return p.pos.length();
}
