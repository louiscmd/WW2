import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { CollisionWorld } from '../src/world/collision';
import type { TerrainDef } from '../src/sim/terrain';
import { Ragdoll, type DeathHit, type PoseReport } from '../src/entities/ragdoll';
import { clampHinge, clampSwing, deg, hingeAngles, limbTwist, LIMITS, swingRatio, swingTwist, clampTwist, twistAngle } from '../src/entities/jointLimits';
import { soldierRig } from './helpers/soldierRig';

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const D = 180 / Math.PI;

describe('joint limit maths', () => {
  // knee: thigh straight down (u = -Y), hinge axis -X, so the shin bends toward n x u = +Z (backward for a man facing -Z)
  const u = Y.clone().negate(), n = X.clone().negate();
  const shin = (flex: number, side = 0): Vector3 =>
    u.clone().multiplyScalar(Math.cos(flex)).addScaledVector(Z, Math.sin(flex)).multiplyScalar(Math.cos(side)).addScaledVector(n, Math.sin(side)).normalize();

  it('measures hinge flexion and sideways bend', () => {
    const a = hingeAngles(u, n, shin(deg(70), deg(3)));
    expect(a.flex * D).toBeCloseTo(70, 4);
    expect(a.side * D).toBeCloseTo(3, 4);
  });

  it('clamps a hinge: no hyperextension, no fold past the limit, no sideways bend', () => {
    const out = new Vector3();
    // inside: untouched
    expect(clampHinge(u, n, shin(deg(90)), LIMITS.knee, out)).toBe(false);
    // bent backwards (hyperextended 40 deg) -> 8 deg
    expect(clampHinge(u, n, shin(deg(-40)), LIMITS.knee, out)).toBe(true);
    expect(hingeAngles(u, n, out).flex * D).toBeCloseTo(-8, 3);
    // folded 175 deg (shin through the thigh) -> 145
    clampHinge(u, n, shin(deg(175)), LIMITS.knee, out);
    expect(hingeAngles(u, n, out).flex * D).toBeCloseTo(145, 3);
    // knocked 40 deg sideways -> 5, flexion kept
    clampHinge(u, n, shin(deg(60), deg(40)), LIMITS.knee, out);
    const a = hingeAngles(u, n, out);
    expect(a.side * D).toBeCloseTo(5, 3);
    expect(a.flex * D).toBeCloseTo(60, 3);
    expect(out.length()).toBeCloseTo(1, 6);
  });

  it('clamps a swing to an elliptical cone with its own limit each way', () => {
    // hip of the right leg: rest straight down, forward -Z... use a plain frame: ref -Y, fwd Z, out X
    const ref = Y.clone().negate(), fwd = Z, out = X;
    const dir = (a: number, heading: number): Vector3 =>
      ref.clone().multiplyScalar(Math.cos(a)).addScaledVector(fwd, Math.sin(a) * Math.cos(heading)).addScaledVector(out, Math.sin(a) * Math.sin(heading));
    const res = new Vector3();
    // flexion 100 deg: allowed (limit 120)
    expect(clampSwing(dir(deg(100), 0), ref, fwd, out, LIMITS.hip, res)).toBe(false);
    // flexion 170 deg (leg up to the head): clamped to 120
    expect(clampSwing(dir(deg(170), 0), ref, fwd, out, LIMITS.hip, res)).toBe(true);
    expect(Math.acos(res.dot(ref)) * D).toBeCloseTo(120, 3);
    expect(res.dot(out)).toBeCloseTo(0, 6);
    // extension 60 deg: clamped to 30
    clampSwing(dir(deg(60), Math.PI), ref, fwd, out, LIMITS.hip, res);
    expect(Math.acos(res.dot(ref)) * D).toBeCloseTo(30, 3);
    // abduction 80: clamped to 45; adduction 60: to 25
    clampSwing(dir(deg(80), Math.PI / 2), ref, fwd, out, LIMITS.hip, res);
    expect(Math.acos(res.dot(ref)) * D).toBeCloseTo(45, 3);
    clampSwing(dir(deg(60), -Math.PI / 2), ref, fwd, out, LIMITS.hip, res);
    expect(Math.acos(res.dot(ref)) * D).toBeCloseTo(25, 3);
    // diagonal: on the ellipse between flexion and abduction, heading kept
    clampSwing(dir(deg(150), Math.PI / 4), ref, fwd, out, LIMITS.hip, res);
    expect(swingRatio(res, ref, fwd, out, LIMITS.hip).ratio).toBeCloseTo(1, 4);
    expect(res.dot(fwd)).toBeCloseTo(res.dot(out), 6);
    // straight against the rest direction: still ends on the limit
    clampSwing(ref.clone().negate(), ref, fwd, out, LIMITS.hip, res);
    expect(swingRatio(res, ref, fwd, out, LIMITS.hip).ratio).toBeCloseTo(1, 4);
  });

  it('splits a rotation into swing and twist and clamps the twist only', () => {
    const swing = new Quaternion().setFromAxisAngle(X, deg(50));
    const twist = new Quaternion().setFromAxisAngle(Y, deg(70));
    const q = swing.clone().multiply(twist);
    const s = new Quaternion(), t = new Quaternion();
    swingTwist(q, Y, s, t);
    expect(Math.abs(s.dot(swing))).toBeCloseTo(1, 6);
    expect(Math.abs(t.dot(twist))).toBeCloseTo(1, 6);
    expect(twistAngle(q, Y) * D).toBeCloseTo(70, 4);
    const c = new Quaternion();
    expect(clampTwist(q, Y, deg(40), c)).toBe(true);
    expect(twistAngle(c, Y) * D).toBeCloseTo(40, 4);
    // the bone points the same way: twist does not move the axis
    expect(Y.clone().applyQuaternion(c).distanceTo(Y.clone().applyQuaternion(q))).toBeLessThan(1e-6);
    expect(clampTwist(q, Y, deg(80), c)).toBe(false);
  });

  it('measures a limb twist from vectors the same way as the swing-twist split', () => {
    const ref = Y.clone().negate(), side = X.clone();
    for (const [sw, tw] of [[30, 25], [100, -50], [140, 60]]) {
      const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 1).normalize(), deg(sw)).multiply(new Quaternion().setFromAxisAngle(ref, deg(tw)));
      const d = ref.clone().applyQuaternion(q), s = side.clone().applyQuaternion(q);
      expect(limbTwist(ref, side, d, s) * D).toBeCloseTo(tw, 3);
      expect(twistAngle(q, ref) * D).toBeCloseTo(tw, 3);
    }
  });
});

// ---- Headless deaths on the real soldier skeleton ---------------------------------------------------
const flat: TerrainDef = {
  id: 'flat', name: 'flat', minX: -60, maxX: 60, minZ: -60, maxZ: 60, cell: 2, waterLevel: -10, margin: 0, horizon: 100,
  sandyShore: false, height: () => 0, surface: () => 0 as never, forest: () => 0, farmland: () => 0, urban: () => 0,
  roads: [], typedRoads: [], rails: [], lakes: [],
};

const seeded = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

interface Case {
  name: string;
  clip: string;
  hit: (c: Vector3) => DeathHit;
  vel?: Vector3;
}

// The soldier faces -Z. Bullets: rifle ~3.3 push, MG round ~3.8, legs 0.6x, head 0.7x (soldier.ts).
const bullet = (dir: Vector3, impulse: number, zone: string, dy: number) => (c: Vector3): DeathHit =>
  ({ dir: dir.clone().normalize(), impulse, zone, point: c.clone().add(new Vector3(0, dy, 0)).addScaledVector(dir.clone().normalize(), -0.15) });
const blast = (off: Vector3, impulse: number) => (c: Vector3): DeathHit => {
  const at = c.clone().add(off).setY(0);
  return { dir: c.clone().sub(at).normalize(), impulse, zone: 'blast', point: at, blast: true };
};
const FRONT = new Vector3(0, 0, 1), BACK = new Vector3(0, 0, -1), SIDE = new Vector3(1, 0, 0);
export const CASES: Case[] = [
  { name: 'rifle chest from front', clip: 'idle', hit: bullet(FRONT, 3.3, 'torso', 1.25) },
  { name: 'rifle chest from behind', clip: 'idle', hit: bullet(BACK, 3.3, 'torso', 1.25) },
  { name: 'rifle side', clip: 'idle', hit: bullet(SIDE, 3.3, 'torso', 1.2) },
  { name: 'rifle head', clip: 'idle', hit: bullet(FRONT, 2.3, 'head', 1.65) },
  { name: 'rifle leg', clip: 'walk', hit: bullet(SIDE, 2, 'leg', 0.6) },
  { name: 'MG burst running', clip: 'run', hit: bullet(FRONT.clone().add(SIDE.clone().multiplyScalar(0.4)), 4.5, 'torso', 1.1), vel: new Vector3(0, 0, -4.5) },
  { name: 'crouched shot', clip: 'crouch_idle', hit: bullet(BACK, 3.3, 'torso', 0.9) },
  { name: 'prone shot', clip: 'prone_idle', hit: bullet(SIDE, 3.3, 'torso', 0.25) },
  { name: 'grenade 3 m', clip: 'idle', hit: blast(new Vector3(2, 0, 2.2), 5) },
  { name: 'shell 2 m', clip: 'idle', hit: blast(new Vector3(-1.5, 0, 1.3), 9) },
  { name: 'shell under crouched', clip: 'crouch_idle', hit: blast(new Vector3(0.6, 0, -0.8), 9) },
  { name: 'bled out', clip: 'idle', hit: () => ({ dir: new Vector3(0.3, 0, 1).normalize(), impulse: 0.4, zone: 'none' }) },
];

export function runDeath(c: Case, seed: number, yaw = 0): { rd: Ragdoll; rep: PoseReport; peak: PoseReport[] } {
  const { root, bones } = soldierRig(c.clip, 0.05);
  root.rotation.y = yaw;
  root.updateMatrixWorld(true);
  const col = new CollisionWorld(flat);
  const centre = bones.spine.getWorldPosition(new Vector3());
  const hit = c.hit(new Vector3(centre.x, 0, centre.z));
  hit.dir.applyAxisAngle(Y, yaw);
  if (hit.point) hit.point.sub(centre).applyAxisAngle(Y, yaw).add(centre);
  const rd = new Ragdoll(bones, null, null, col, (c.vel ?? new Vector3()).clone().applyAxisAngle(Y, yaw), hit, seeded(seed));
  // mid-fall poses too (a limit broken in the air is as visible as one on the ground)
  const peak: PoseReport[] = [];
  for (let t = 0; t < 12 && !rd.resting; t += 1 / 30) {
    rd.update(1 / 30, 0);
    if (Math.round(t * 30) % 6 === 0) peak.push(rd.report());
  }
  rd.settle();
  return { rd, rep: rd.report(), peak };
}

/** Worst excess over the limits in a report (degrees past a hinge limit, ratio past a ball joint). */
export function violations(r: PoseReport): { hinge: number; ball: number; twist: number } {
  let hinge = 0, ball = 0, twist = 0;
  for (const k of r.knee) hinge = Math.max(hinge, k.flex - LIMITS.knee.flex * D, -LIMITS.knee.hyper * D - k.flex, Math.abs(k.side) - LIMITS.knee.side * D);
  for (const e of r.elbow) hinge = Math.max(hinge, e.flex - LIMITS.elbow.flex * D, -LIMITS.elbow.hyper * D - e.flex, Math.abs(e.side) - LIMITS.elbow.side * D);
  for (const h of r.hip) {
    ball = Math.max(ball, h.ratio - 1);
    twist = Math.max(twist, Math.abs(h.twist) - LIMITS.hipTwist * D);
  }
  for (const a of r.ankle) ball = Math.max(ball, a.ratio - 1);
  for (const w of r.wrist) ball = Math.max(ball, w - 1);
  for (const s of r.shoulder) {
    ball = Math.max(ball, s.ratio - 1);
    twist = Math.max(twist, Math.abs(s.twist) - LIMITS.shoulderTwist * D);
  }
  ball = Math.max(ball, r.spine.ratio - 1, r.neck.ratio - 1);
  twist = Math.max(twist, Math.abs(r.spine.twist) - LIMITS.spineTwist * D);
  return { hinge, ball, twist };
}

describe('ragdoll deaths on the soldier skeleton', () => {
  it('stands within the joint limits in the rest and live poses', () => {
    for (const clip of ['idle', 'crouch_idle', 'prone_idle', 'run']) {
      const { root, bones } = soldierRig(clip, 0.05);
      root.updateMatrixWorld(true);
      const rd = new Ragdoll(bones, null, null, new CollisionWorld(flat), new Vector3(), { dir: Z.clone(), impulse: 0, zone: 'none' }, seeded(1));
      const r = rd.report();
      if (clip === 'idle') {
        // the anatomical frames match the model: standing straight is near the middle of every range
        expect(Math.abs(r.spine.flex)).toBeLessThan(15);
        for (const h of r.hip) expect(h.ratio).toBeLessThan(0.5);
        for (const k of r.knee) expect(k.flex).toBeLessThan(30);
      }
      const v = violations(r);
      expect(v.hinge, clip).toBeLessThan(2);
      expect(v.ball, clip).toBeLessThan(0.03);
    }
  });

  it('ends every death in a natural lying pose within the joint limits', () => {
    const rows: Record<string, string | number>[] = [];
    const checks: (() => void)[] = [];
    for (const c of CASES) {
      for (let seed = 1; seed <= 4; seed++) {
        const { rd, rep, peak } = runDeath(c, seed * 7919, seed * 1.3);
        const v = violations(rep);
        const air = peak.map(violations).reduce((m, x) => ({ hinge: Math.max(m.hinge, x.hinge), ball: Math.max(m.ball, x.ball), twist: Math.max(m.twist, x.twist) }), { hinge: 0, ball: 0, twist: 0 });
        rows.push({
          case: c.name, seed, knee: Math.round(Math.max(...rep.knee.map((k) => k.flex))), hips: rep.hip.map((h) => `${Math.round(h.flex)}/${Math.round(h.abd)}/${Math.round(h.twist)}`).join(' '), spine: Math.round(rep.spine.flex), footHead: +rep.footHead.toFixed(2),
          kneeHead: +rep.kneeHead.toFixed(2), above: +rep.limbAbove.toFixed(2), travel: +rep.travel.toFixed(2), lying: rep.lying ? 1 : 0,
          vH: +v.hinge.toFixed(1), vB: +v.ball.toFixed(3), vT: +v.twist.toFixed(1), spTw: Math.round(rep.spine.twist), t: +rd.diagnostics().t.toFixed(1), airH: +air.hinge.toFixed(1), airB: +air.ball.toFixed(3), airT: +air.twist.toFixed(1), clear: +rd.diagnostics().minClear.toFixed(3),
        });
        checks.push(() => {
          expect(rep.lying, `${c.name} ${seed}`).toBe(true);
          expect(v.hinge, `${c.name} ${seed} hinge`).toBeLessThan(3);
          expect(v.ball, `${c.name} ${seed} ball`).toBeLessThan(0.05);
          expect(v.twist, `${c.name} ${seed} twist`).toBeLessThan(3);
          // (a hinge may overshoot a little for a frame when the body slams down, never more)
          expect(air.hinge, `${c.name} ${seed} hinge in the fall`).toBeLessThan(16);
          expect(air.ball, `${c.name} ${seed} ball in the fall`).toBeLessThan(0.12);
          // no gymnastics: feet and knees stay away from the head, limbs do not stick up off a lying body
          expect(rep.footHead, `${c.name} ${seed} foot to head`).toBeGreaterThan(0.8);
          expect(rep.kneeHead, `${c.name} ${seed} knee to head`).toBeGreaterThan(0.8);
          expect(Math.max(...rep.knee.map((k) => k.flex)), `${c.name} ${seed} knee folded`).toBeLessThan(125);
          expect(rep.limbAbove, `${c.name} ${seed} limb above`).toBeLessThan(0.3);
          // a blast throws him a few metres at most, a bullet barely moves him
          expect(rep.travel, `${c.name} ${seed} travel`).toBeLessThan(c.name.includes('shell') || c.name.includes('grenade') || c.vel ? 4.5 : 2.5);
        });
      }
    }
    if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.RAGDOLL_TABLE) console.table(rows);
    for (const ch of checks) ch();
  });
});
