// Anatomical joint limits for the ragdoll (pure vector maths, unit tested in tests/ragdoll.test.ts).
// - Ball joints (hip, shoulder, spine, neck): the limb direction's swing away from its rest direction is
//   kept inside an elliptical cone, with its own limit forward, backward, outward and inward (a hip flexes
//   120 deg but extends only 20). The twist about the limb is limited separately (swing-twist).
// - Hinges (knee, elbow): flexion between a few degrees of hyperextension and ~145 deg, almost no bend
//   sideways out of the hinge plane.
import { Quaternion, Vector3 } from 'three';

/** Swing limits of a ball joint (radians, each below pi). */
export interface SwingLimits {
  fwd: number;
  back: number;
  out: number;
  in: number;
}

/** Hinge limits (radians): flexion, hyperextension (the other way), sideways out of the plane. */
export interface HingeLimits {
  flex: number;
  hyper: number;
  side: number;
}

export const deg = (d: number): number => (d * Math.PI) / 180;

/** Joint ranges of an adult man (passive, slightly beyond the active range textbooks give). */
export const LIMITS = {
  /** Thigh about the pelvis: flexion 120 (85 with the knee straight: hamstrings), extension 30 (passive). */
  hip: { fwd: deg(120), back: deg(30), out: deg(45), in: deg(25) } as SwingLimits,
  hipFlexKneeStraight: deg(85),
  hipTwist: deg(40),
  knee: { flex: deg(145), hyper: deg(8), side: deg(5) } as HingeLimits,
  shoulder: { fwd: deg(165), back: deg(50), out: deg(165), in: deg(50) } as SwingLimits,
  shoulderTwist: deg(75),
  elbow: { flex: deg(145), hyper: deg(10), side: deg(7) } as HingeLimits,
  /** Lumbar and thoracic spine together (the ragdoll has one joint between pelvis and chest). */
  spine: { fwd: deg(55), back: deg(25), out: deg(30), in: deg(30) } as SwingLimits,
  spineTwist: deg(30),
  /**
   * Foot about the shin: plantarflexion 45 (toes down), dorsiflexion 45 (passive, knee bent, as in a deep crouch); sideways 35
   * (inversion and eversion with the foot's natural toe-out, which the two-point foot cannot tell apart).
   */
  ankle: { fwd: deg(45), back: deg(45), out: deg(35), in: deg(35) } as SwingLimits,
  /** Hand about the forearm: flexion 75, extension 70, radial and ulnar deviation 30 (passive). */
  wrist: { fwd: deg(75), back: deg(70), out: deg(30), in: deg(30) } as SwingLimits,
  /** Beyond these bends the calf meets the thigh (the forearm the upper arm): soft tissue pushes back. */
  kneeSoft: deg(115),
  elbowSoft: deg(120),
  neck: { fwd: deg(50), back: deg(60), out: deg(35), in: deg(35) } as SwingLimits,
};

const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);

/**
 * Swing of direction d from the rest direction `ref`, in the joint frame (ref, fwd, out): the total angle,
 * and how far it is out to the elliptical limit along its own heading (1 = on the limit).
 */
export function swingRatio(d: Vector3, ref: Vector3, fwd: Vector3, out: Vector3, lim: SwingLimits): { angle: number; ratio: number; a: number; b: number } {
  const angle = Math.acos(clamp(d.dot(ref), -1, 1));
  const tx = d.dot(fwd), tz = d.dot(out);
  const m = Math.hypot(tx, tz);
  if (m < 1e-9) return { angle, ratio: angle < 1e-6 ? 0 : angle / Math.min(lim.fwd, lim.back, lim.out, lim.in), a: 0, b: 0 };
  const cx = tx / m, cz = tz / m;
  const A = cx > 0 ? lim.fwd : lim.back, Bz = cz > 0 ? lim.out : lim.in;
  const max = 1 / Math.sqrt((cx / A) ** 2 + (cz / Bz) ** 2);
  return { angle, ratio: angle / max, a: angle * cx, b: angle * cz };
}

/**
 * Clamps direction d (unit) into the swing cone; `result` gets the nearest allowed direction on the same
 * heading. Returns true when d was outside.
 */
export function clampSwing(d: Vector3, ref: Vector3, fwd: Vector3, out: Vector3, lim: SwingLimits, result: Vector3): boolean {
  const angle = Math.acos(clamp(d.dot(ref), -1, 1));
  let tx = d.dot(fwd), tz = d.dot(out);
  let m = Math.hypot(tx, tz);
  if (m < 1e-9) {
    if (angle < 1e-6) {
      result.copy(d);
      return false;
    }
    // straight against the rest direction: leave along the widest heading
    tx = lim.fwd >= Math.max(lim.back, lim.out, lim.in) ? 1 : lim.back >= Math.max(lim.out, lim.in) ? -1 : 0;
    tz = tx === 0 ? (lim.out >= lim.in ? 1 : -1) : 0;
    m = 1;
  }
  const cx = tx / m, cz = tz / m;
  const A = cx > 0 ? lim.fwd : lim.back, Bz = cz > 0 ? lim.out : lim.in;
  const max = 1 / Math.sqrt((cx / A) ** 2 + (cz / Bz) ** 2);
  if (angle <= max) {
    result.copy(d);
    return false;
  }
  const s = Math.sin(max);
  result.copy(ref).multiplyScalar(Math.cos(max)).addScaledVector(fwd, cx * s).addScaledVector(out, cz * s).normalize();
  return true;
}

const _b = new Vector3(), _pl = new Vector3();

/**
 * Hinge angles of child direction f about a joint whose parent bone points along u, hinge axis n (unit,
 * perpendicular to u). Flexion is positive toward n x u.
 */
export function hingeAngles(u: Vector3, n: Vector3, f: Vector3): { flex: number; side: number } {
  const b = _b.crossVectors(n, u);
  const side = Math.asin(clamp(f.dot(n), -1, 1));
  _pl.copy(f).addScaledVector(n, -f.dot(n));
  return { flex: Math.atan2(_pl.dot(b), _pl.dot(u)), side };
}

/** Clamps child direction f to the hinge limits (result: the allowed direction). True when clamped. */
export function clampHinge(u: Vector3, n: Vector3, f: Vector3, lim: HingeLimits, result: Vector3): boolean {
  const { flex, side } = hingeAngles(u, n, f);
  const fl = clamp(flex, -lim.hyper, lim.flex), sd = clamp(side, -lim.side, lim.side);
  if (fl === flex && sd === side) {
    result.copy(f);
    return false;
  }
  const b = _b.crossVectors(n, u);
  result.copy(u).multiplyScalar(Math.cos(fl)).addScaledVector(b, Math.sin(fl)).multiplyScalar(Math.cos(sd)).addScaledVector(n, Math.sin(sd)).normalize();
  return true;
}

/** Swing-twist decomposition: q = swing * twist, with twist a rotation about `axis` (unit). */
export function swingTwist(q: Quaternion, axis: Vector3, swing: Quaternion, twist: Quaternion): void {
  const p = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  twist.set(axis.x * p, axis.y * p, axis.z * p, q.w);
  if (twist.lengthSq() < 1e-12) twist.identity();
  else twist.normalize();
  swing.copy(q).multiply(_tq.copy(twist).invert());
}
const _tq = new Quaternion(), _sw = new Quaternion(), _tw = new Quaternion();

/** Signed angle of the twist part of q about axis (-pi..pi). */
export function twistAngle(q: Quaternion, axis: Vector3): number {
  swingTwist(q, axis, _sw, _tw);
  const s = _tw.x * axis.x + _tw.y * axis.y + _tw.z * axis.z;
  let a = 2 * Math.atan2(s, _tw.w);
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/** q with its twist about axis clamped to [-max, max] (swing kept). True when clamped. `out` may be q. */
export function clampTwist(q: Quaternion, axis: Vector3, max: number, out: Quaternion): boolean {
  const a = twistAngle(q, axis);
  if (Math.abs(a) <= max) {
    out.copy(q);
    return false;
  }
  swingTwist(q, axis, _sw, _tw);
  out.copy(_sw).multiply(_tw.setFromAxisAngle(axis, Math.sign(a) * max));
  return true;
}

const _q = new Quaternion(), _r = new Vector3(), _c = new Vector3();

/**
 * Twist of a limb, from vectors: the limb's rest direction `ref` with a side vector `refSide` (perpendicular),
 * and its current direction d with side vector `side`. The twist is the turn about d left over after the
 * shortest swing from ref to d has carried refSide along (signed, right-handed about d).
 */
export function limbTwist(ref: Vector3, refSide: Vector3, d: Vector3, side: Vector3): number {
  _q.setFromUnitVectors(ref, d);
  _r.copy(refSide).applyQuaternion(_q);
  _r.addScaledVector(d, -_r.dot(d));
  const s = _c.copy(side).addScaledVector(d, -side.dot(d));
  return Math.atan2(_b.crossVectors(_r, s).dot(d), _r.dot(s));
}
