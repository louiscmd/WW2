// Physically based deaths: a verlet ragdoll on the soldier's main joints.
// - Particles sit on the joints of the skinned skeleton (pelvis, waist, chest, neck, head, shoulders,
//   elbows, wrists, hands, hips, knees, ankles, toes) plus three on the dropped weapon. They start in the
//   pose the man was in when he was hit, moving with his momentum plus the bullet or blast impulse.
// - Distance constraints keep the bones their length; the torso and pelvis are rigid blocks joined at the
//   waist; range constraints and cones keep the spine, hips and neck inside a human range of motion;
//   knees and elbows are hinges that cannot bend backwards.
// - "Muscle tone" (soft constraints to the pose at death) fades over a fraction of a second, so a man
//   hit in the chest staggers as one piece before he folds, while a headshot drops at once.
// - Every particle collides with the terrain height and with the solid boxes of the collision world
//   (walls, sandbags, floors); contacts are inelastic with strong friction, so bodies settle.
// - Each frame the particle positions are written back into the skeleton as bone rotations (a frame per
//   bone from its two joints and a side axis). When the body has come to rest it stops simulating.
import { Bone, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import type { Collider, CollisionWorld } from '../world/collision';

/** What killed the soldier, as far as the body is concerned. */
export interface DeathHit {
  /** Direction of the push (bullet travel; away from a blast). Unit vector. */
  dir: Vector3;
  /** Speed change at the hit point, m/s. */
  impulse: number;
  /** 'head' | 'torso' | 'arm' | 'leg' | 'blast' | 'none' */
  zone: string;
  /** Hit point (bullets) or blast centre (explosions). */
  point?: Vector3;
  blast?: boolean;
}

// ---- Particles -------------------------------------------------------------------------------
const P = 0, W = 1, C = 2, N = 3, H = 4, CR = 5;
const SL = 6, EL = 7, WL = 8, TL = 9, SR = 10, ER = 11, WR = 12, TR = 13;
const HL = 14, KL = 15, AL = 16, FL = 17, HR = 18, KR = 19, AR = 20, FR = 21;
/** Front of the pelvis (with the seat P it gives the pelvis a definite tilt and bounds the hips). */
const U = 22;
const G0 = 23, G1 = 24, G2 = 25;
const BODY = 23, COUNT = 26;

/** Bone the particle sits on, how far along the bone's +Y (its length axis), radius, mass (kg). */
const PDEF: [string, number, number, number][] = [
  ['hips', 0, 0.1, 11], ['spine', 0, 0.12, 8], ['chest', 0, 0.15, 12], ['neck', 0, 0.1, 3], ['head', 0, 0.08, 2], ['head', 0.11, 0.12, 3],
  ['upperarmL', 0, 0.07, 2.5], ['forearmL', 0, 0.055, 1.5], ['handL', 0, 0.045, 0.7], ['handL', 0.11, 0.04, 0.4],
  ['upperarmR', 0, 0.07, 2.5], ['forearmR', 0, 0.055, 1.5], ['handR', 0, 0.045, 0.7], ['handR', 0.11, 0.04, 0.4],
  ['thighL', 0, 0.09, 6], ['shinL', 0, 0.07, 3.5], ['footL', 0, 0.06, 1.2], ['footL', 0.16, 0.035, 0.5],
  ['thighR', 0, 0.09, 6], ['shinR', 0, 0.07, 3.5], ['footR', 0, 0.06, 1.2], ['footR', 0.16, 0.035, 0.5],
];

/** Rigid links (bones and the rigid pelvis / upper-torso / hand / foot / head blocks). */
const RIGID: [number, number][] = [
  // pelvis block
  [P, W], [P, HL], [P, HR], [HL, HR], [W, HL], [W, HR], [U, P], [U, W], [U, HL], [U, HR],
  // upper torso block (waist is shared with the pelvis block: the spine bends there)
  [W, C], [C, N], [W, N], [C, SL], [C, SR], [N, SL], [N, SR], [SL, SR], [W, SL], [W, SR],
  // head on the neck
  [N, H], [H, CR], [N, CR], [C, CR],
  // arms, hands rigid with the forearm
  [SL, EL], [EL, WL], [WL, TL], [EL, TL], [SR, ER], [ER, WR], [WR, TR], [ER, TR],
  // legs, feet rigid with the shin
  [HL, KL], [KL, AL], [AL, FL], [KL, FL], [HR, KR], [KR, AR], [AR, FR], [KR, FR],
];
/** Range links [a, b, min, max] as fractions of the length at death: spine bend and twist. */
const RANGE: [number, number, number, number][] = [
  [P, C, 0.8, 1.03], [P, N, 0.78, 1.03], [HL, SL, 0.78, 1.06], [HR, SR, 0.78, 1.06], [HL, SR, 0.88, 1.06], [HR, SL, 0.88, 1.06],
];
/** Minimum distances (m): limbs do not pass through each other or into the torso. */
const APART: [number, number, number][] = [
  [KL, KR, 0.13], [AL, AR, 0.11], [FL, FR, 0.08], [KL, N, 0.25], [KR, N, 0.25],
  [EL, SR, 0.2], [ER, SL, 0.2], [WL, C, 0.12], [WR, C, 0.12], [EL, W, 0.13], [ER, W, 0.13], [WL, P, 0.12], [WR, P, 0.12],
  [AL, P, 0.2], [AR, P, 0.2], [HL, AL, 0.12], [HR, AR, 0.12], [SL, WL, 0.1], [SR, WR, 0.1],
];
/** Muscle tone: soft links to the pose at death that fade out. */
const TONE: [number, number][] = [
  [P, KL], [P, KR], [HL, AL], [HR, AR], [P, AL], [P, AR], [SL, WL], [SR, WR], [C, EL], [C, ER], [P, CR], [W, CR], [HL, FL], [HR, FR],
];

const tmpA = new Vector3(), tmpB = new Vector3(), tmpC = new Vector3(), tmpD = new Vector3();
const _q = new Quaternion(), _q2 = new Quaternion(), _m = new Matrix4();

const STEP = 1 / 60;

interface Drive {
  bone: Bone;
  a: number;
  b: number;
  /** side axis: 0 pelvis, 1 shoulders, 2 left arm hinge, 3 right arm hinge */
  side: number;
  /** F0^-1 * Q0: bone rotation relative to its particle frame. */
  off: Quaternion;
  last: Vector3;
}

export class Ragdoll {
  private readonly p = new Float64Array(COUNT * 3);
  private readonly o = new Float64Array(COUNT * 3);
  private readonly r = new Float64Array(COUNT);
  private readonly w = new Float64Array(COUNT); // inverse mass
  private readonly contact = new Uint8Array(COUNT);
  private readonly rigid: [number, number, number][] = [];
  private readonly range: [number, number, number, number][] = [];
  private readonly tone: [number, number, number][] = [];
  private readonly apart: [number, number, number][] = [];
  private readonly drives: Drive[] = [];
  /** Rigid bones (shoulders): keep their local rotation. Order of application is the drive list's. */
  private readonly order: { bone: Bone; drive: Drive | null; local: Quaternion }[] = [];
  private readonly nArm = [new Vector3(), new Vector3()];
  private readonly nLeg = [new Vector3(), new Vector3()];
  private readonly gunOff = new Quaternion();
  /** Hips bone position at death; afterwards its offset from the pelvis particle in the pelvis frame. */
  private readonly hipsAt = new Vector3();
  private readonly gunGrip = new Vector3();
  private readonly hasGun: boolean;
  private boxes: Collider[] = [];
  private readonly boxAt = new Vector3(1e9, 0, 0);
  private acc = 0;
  private t = 0;
  private still = 0;
  private toneK: number;
  private toneT: number;
  /** True once the body has stopped moving: nothing more to do. */
  resting = false;
  /** Writes to the skeleton since the last step (LOD 2 writes less often). */
  private steps = 0;

  constructor(
    private readonly bones: Record<string, Bone>,
    private readonly gun: Object3D | null,
    gunPoints: { muzzle: Vector3; length: number } | null,
    private readonly col: CollisionWorld,
    vel: Vector3,
    hit: DeathHit,
    rng: () => number = Math.random,
  ) {
    const B = bones;
    for (const b of Object.values(B)) b.updateMatrixWorld(true);
    // particles on the joints of the current pose
    for (let i = 0; i < PDEF.length; i++) {
      const [name, along, rad, mass] = PDEF[i];
      const bone = B[name];
      bone.getWorldPosition(tmpA);
      if (along) tmpA.add(tmpB.set(0, along, 0).applyQuaternion(bone.getWorldQuaternion(_q)));
      this.set(i, tmpA);
      this.r[i] = rad;
      this.w[i] = 1 / mass;
    }
    // The pelvis particle sits behind the hip line (the seat), not on it: on the line the pelvis could
    // spin freely about the hips and nothing would hold its tilt.
    {
      const hp = B.hips.getWorldPosition(new Vector3());
      const up = B.spine.getWorldPosition(new Vector3()).sub(hp).normalize();
      const right = B.thighR.getWorldPosition(new Vector3()).sub(B.thighL.getWorldPosition(tmpB));
      const back = new Vector3().crossVectors(right, up).normalize(); // -(up x right)
      this.set(P, hp.clone().addScaledVector(back, 0.08));
      this.set(U, hp.clone().addScaledVector(back, -0.1).addScaledVector(up, 0.04));
      this.r[U] = 0.1;
      this.w[U] = 1 / 3;
      this.hipsAt.copy(hp);
    }
    // the weapon: muzzle, butt and a point above the receiver (a rigid triangle that lies on its side)
    this.hasGun = !!(gun && gunPoints && gun.visible !== false);
    if (this.hasGun && gun && gunPoints) {
      gun.updateMatrixWorld(true);
      const m = gunPoints.muzzle;
      const butt = new Vector3(0, m.y - 0.02, m.z + gunPoints.length);
      const top = new Vector3(0, m.y + 0.07, m.z + gunPoints.length * 0.5);
      this.set(G0, gun.localToWorld(m.clone()));
      this.set(G1, gun.localToWorld(butt));
      this.set(G2, gun.localToWorld(top));
      for (const i of [G0, G1, G2]) {
        this.r[i] = 0.03;
        this.w[i] = 1 / 1.4;
      }
      this.gunFrame(_m);
      _q.setFromRotationMatrix(_m);
      gun.getWorldQuaternion(_q2);
      this.gunOff.copy(_q.clone().invert().multiply(_q2));
      // grip (the gun's origin) in the frame
      gun.getWorldPosition(tmpA).sub(this.get(G1, tmpB));
      this.gunGrip.copy(tmpA).applyMatrix4(_m.clone().transpose());
    }
    const n = this.hasGun ? COUNT : BODY;
    const link = (a: number, b: number): number => this.dist(a, b);
    for (const [a, b] of RIGID) this.rigid.push([a, b, link(a, b)]);
    if (this.hasGun) for (const [a, b] of [[G0, G1], [G1, G2], [G0, G2]] as [number, number][]) this.rigid.push([a, b, link(a, b)]);
    for (const [a, b, lo, hi] of RANGE) {
      const d = link(a, b);
      this.range.push([a, b, d * lo, d * hi]);
    }
    for (const [a, b] of TONE) this.tone.push([a, b, link(a, b)]);
    // Hip range of motion as distances from the knee to three points of the pelvis (seat, front, waist):
    // sampled over flexion -25..125 deg and abduction -10..45 deg. Distance limits are mass-weighted
    // like the bones, so they cannot fight the ground the way a hard angle limit does.
    {
      const fu = new Vector3(), fr = new Vector3(), ff = new Vector3();
      this.pelvisFrame(fu, fr, ff);
      for (const [h, k, side] of [[HL, KL, -1], [HR, KR, 1]]) {
        const hp = this.get(h, new Vector3());
        const len = this.dist(h, k);
        const lo = [1e9, 1e9, 1e9], hi = [0, 0, 0];
        const refs = [P, U, W].map((i) => this.get(i, new Vector3()));
        const kp = new Vector3();
        for (let a = -0.44; a <= 2.19; a += 0.08) {
          for (let b = -0.17; b <= 0.79; b += 0.08) {
            kp.copy(hp).addScaledVector(fu, -Math.cos(a) * Math.cos(b) * len).addScaledVector(ff, Math.sin(a) * Math.cos(b) * len).addScaledVector(fr, side * Math.sin(b) * len);
            refs.forEach((r, j) => {
              const d = kp.distanceTo(r);
              lo[j] = Math.min(lo[j], d);
              hi[j] = Math.max(hi[j], d);
            });
          }
        }
        [P, U, W].forEach((r, j) => {
          const now = this.dist(k, r);
          this.range.push([k, r, Math.min(lo[j], now * 0.98), Math.max(hi[j], now * 1.02)]);
        });
      }
    }
    // (never closer than the pose of the moment already was: a limit the body starts inside of would
    // fight the joint limits and the ground)
    for (const [a, b, d] of APART) this.apart.push([a, b, Math.min(d, 0.9 * link(a, b))]);
    // elbow hinge axes: the bend plane of the arm at death
    for (const [k, s, e, wr] of [[0, SL, EL, WL], [1, SR, ER, WR]]) {
      const u = this.get(e, tmpA).sub(this.get(s, tmpB));
      const f = this.get(wr, tmpC).sub(this.get(e, tmpD));
      const nn = u.clone().cross(f);
      if (nn.length() < 0.02 * u.length() * f.length()) nn.copy(this.get(SR, tmpC).sub(this.get(SL, tmpD)));
      this.nArm[k].copy(nn.addScaledVector(u.clone().normalize(), -nn.dot(u.clone().normalize()))).normalize();
    }

    // knee hinge axes: from the bend at death, or the pelvis side axis when the leg is straight
    for (const [k, h, kn, an] of [[0, HL, KL, AL], [1, HR, KR, AR]]) {
      const u = this.get(kn, tmpA).sub(this.get(h, tmpB)).normalize();
      const f = this.get(an, tmpC).sub(this.get(kn, tmpD)).normalize();
      const nn = u.clone().cross(f);
      if (nn.length() < 0.15) nn.copy(this.get(HL, tmpC).sub(this.get(HR, tmpD)));
      this.nLeg[k].copy(nn.addScaledVector(u, -nn.dot(u))).normalize();
    }

    // ---- How he dies: tone, momentum and the impulse -------------------------------------------
    const head = hit.zone === 'head', blast = !!hit.blast;
    this.toneK = head || blast ? 0.04 : hit.zone === 'none' ? 0.35 : hit.zone === 'leg' ? 0.15 : 0.3;
    this.toneT = head ? 0.12 : blast ? 0.15 : hit.zone === 'none' ? 0.9 : 0.4;
    const v0 = new Vector3(vel.x, Math.max(-2, Math.min(2, vel.y)), vel.z);
    const dv = new Vector3();
    // the struck particle: nearest to the hit point (bullets), else by zone
    let struck = C;
    if (hit.point && !blast) {
      let best = 1e9;
      for (let i = 0; i < BODY; i++) {
        const d = this.get(i, tmpA).distanceToSquared(hit.point);
        if (d < best) {
          best = d;
          struck = i;
        }
      }
    } else if (head) struck = CR;
    // A blow above or beside the centre of mass also turns the body: a chest shot from the front tips
    // him backwards (his feet stay where they are), a shot in the shoulder twists him round.
    const com = new Vector3();
    let mass = 0;
    for (let i = 0; i < BODY; i++) {
      com.addScaledVector(this.get(i, tmpA), 1 / this.w[i]);
      mass += 1 / this.w[i];
    }
    com.divideScalar(mass);
    const spin = new Vector3();
    if (!blast) {
      const arm = (hit.point ? tmpA.copy(hit.point) : this.get(struck, tmpA)).sub(com);
      spin.crossVectors(arm, hit.dir).multiplyScalar(hit.impulse * (head ? 1.2 : 2.4));
    }
    for (let i = 0; i < n; i++) {
      dv.copy(v0);
      // a little randomness so no two men fall alike and no balance is perfect
      dv.x += (rng() - 0.5) * 0.25;
      dv.z += (rng() - 0.5) * 0.25;
      if (blast && hit.point) {
        const away = this.get(i, tmpA).sub(hit.point);
        away.y = Math.max(away.y, 0) + 0.6 * away.length();
        away.normalize();
        // lower parts nearer a ground burst take more; the whole body is thrown
        dv.addScaledVector(away, hit.impulse * (0.75 + 0.5 * rng()));
      } else if (i < BODY) {
        const d = this.get(i, tmpA).distanceTo(this.get(struck, tmpB));
        const fall = i === struck ? 0.8 : 0.2 + 0.4 * Math.exp(-d / 0.35);
        dv.addScaledVector(hit.dir, hit.impulse * fall);
        dv.add(tmpC.crossVectors(spin, this.get(i, tmpB).sub(com)));
      }
      if (i >= BODY) {
        // the weapon leaves the hands: a toss forward/down and a spin
        dv.multiplyScalar(0.8);
        dv.x += (rng() - 0.5) * 0.6;
        dv.z += (rng() - 0.5) * 0.6;
        dv.y += i === G0 ? -0.4 : 0.3;
      }
      const s = Math.min(dv.length(), 11);
      if (s > 0) dv.setLength(s);
      // verlet: previous position = position - v * dt
      this.o[i * 3] = this.p[i * 3] - dv.x * STEP;
      this.o[i * 3 + 1] = this.p[i * 3 + 1] - dv.y * STEP;
      this.o[i * 3 + 2] = this.p[i * 3 + 2] - dv.z * STEP;
    }

    // ---- Bones driven by the particles -----------------------------------------------------------
    const drive = (bone: string, a: number, b: number, side: number): void => {
      const bn = B[bone];
      if (!bn) return;
      const d: Drive = { bone: bn, a, b, side, off: new Quaternion(), last: new Vector3() };
      this.frame(d, _m, true);
      _q.setFromRotationMatrix(_m);
      bn.getWorldQuaternion(_q2);
      d.off.copy(_q.invert().multiply(_q2));
      this.drives.push(d);
      this.order.push({ bone: bn, drive: d, local: bn.quaternion.clone() });
    };
    const rigidBone = (bone: string): void => {
      if (B[bone]) this.order.push({ bone: B[bone], drive: null, local: B[bone].quaternion.clone() });
    };
    drive('hips', P, W, 0);
    this.frame(this.drives[0], _m, true);
    this.hipsAt.sub(this.get(P, tmpA)).applyMatrix4(_m.clone().transpose());
    drive('spine', W, C, 1);
    drive('chest', C, N, 1);
    drive('neck', N, CR, 1);
    drive('head', H, CR, 1);
    rigidBone('shoulderL');
    rigidBone('shoulderR');
    drive('upperarmL', SL, EL, 2);
    drive('forearmL', EL, WL, 2);
    drive('handL', WL, TL, 2);
    drive('upperarmR', SR, ER, 3);
    drive('forearmR', ER, WR, 3);
    drive('handR', WR, TR, 3);
    drive('thighL', HL, KL, 0);
    drive('shinL', KL, AL, 0);
    drive('footL', AL, FL, 0);
    drive('thighR', HR, KR, 0);
    drive('shinR', KR, AR, 0);
    drive('footR', AR, FR, 0);
    this.gather();
    // The pose of the moment may sit a little outside the joint limits or inside a wall (a rifle barrel
    // in the sandbags): settle it into a valid pose first, keeping every particle's velocity.
    const before = Float64Array.from(this.p);
    this.solve(10, 0);
    for (let i = 0; i < n * 3; i++) this.o[i] += this.p[i] - before[i];
  }

  // ---- small helpers --------------------------------------------------------------------------
  private set(i: number, v: Vector3): void {
    this.p[i * 3] = this.o[i * 3] = v.x;
    this.p[i * 3 + 1] = this.o[i * 3 + 1] = v.y;
    this.p[i * 3 + 2] = this.o[i * 3 + 2] = v.z;
  }

  get(i: number, out: Vector3): Vector3 {
    return out.set(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]);
  }

  private put(i: number, v: Vector3): void {
    this.p[i * 3] = v.x;
    this.p[i * 3 + 1] = v.y;
    this.p[i * 3 + 2] = v.z;
  }

  private dist(a: number, b: number): number {
    const p = this.p;
    return Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
  }

  /** Lowest point of the body (particle bottoms), and the pelvis, for tests and the owner. */
  pelvis(out: Vector3): Vector3 {
    return this.get(P, out);
  }

  /** Solid boxes near the body (refreshed when it moves away from where they were gathered). */
  private gather(): void {
    const x = this.p[0], y = this.p[1], z = this.p[2];
    this.boxAt.set(x, 0, z);
    const list: Collider[] = [];
    // within reach of the body (a thrown body is re-gathered when it has moved 2 m)
    this.col.forEachNear(x - 3, x + 3, z - 3, z + 3, (c) => {
      if (c.solid && c.cy - c.hy < y + 2.5 && c.cy + c.hy > y - 3) list.push(c);
    });
    this.boxes = list;
  }

  /**
   * Distance constraint between a and b (mass-weighted); k is the stiffness. lo/hi: the allowed range.
   */
  private solveDist(a: number, b: number, lo: number, hi: number, k: number): void {
    const p = this.p, ia = a * 3, ib = b * 3;
    const dx = p[ib] - p[ia], dy = p[ib + 1] - p[ia + 1], dz = p[ib + 2] - p[ia + 2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-9) return;
    let target: number;
    if (d < lo) target = lo;
    else if (d > hi) target = hi;
    else return;
    const wa = this.w[a], wb = this.w[b], ws = wa + wb;
    if (ws <= 0) return;
    const s = ((d - target) / d) * k / ws;
    p[ia] += dx * s * wa;
    p[ia + 1] += dy * s * wa;
    p[ia + 2] += dz * s * wa;
    p[ib] -= dx * s * wb;
    p[ib + 1] -= dy * s * wb;
    p[ib + 2] -= dz * s * wb;
  }

  /** Rotates particles `ids` about `pivot` by q. */
  private rotateAbout(pivot: number, q: Quaternion, ids: number[]): void {
    const c = this.get(pivot, tmpD);
    for (const i of ids) {
      this.get(i, tmpC).sub(c).applyQuaternion(q).add(c);
      this.put(i, tmpC);
    }
  }

  /**
   * Keeps the direction pivot->tip within `maxAngle` of `axis` by turning the chain about the pivot.
   */
  private cone(pivot: number, tip: number, axis: Vector3, cosMax: number, chain: number[], k = 0.6): void {
    const d = this.get(tip, tmpA).sub(this.get(pivot, tmpB));
    const len = d.length();
    if (len < 1e-6) return;
    d.divideScalar(len);
    const c = d.dot(axis);
    if (c >= cosMax) return;
    const perp = tmpC.copy(d).addScaledVector(axis, -c);
    if (perp.lengthSq() < 1e-8) perp.set(axis.y, axis.z, axis.x).cross(axis);
    perp.normalize();
    const sinMax = Math.sqrt(1 - cosMax * cosMax);
    const to = perp.multiplyScalar(sinMax).addScaledVector(axis, cosMax);
    _q.setFromUnitVectors(d, to.normalize());
    this.rotateAbout(pivot, _q2.identity().slerp(_q, k), chain);
  }

  /**
   * Hinge at `joint` (knee, elbow): the child segment stays (mostly) in the plane normal to `n` and bends
   * only toward n x parent, never backwards. Turns the child chain about the joint.
   */
  private hinge(root: number, joint: number, tip: number, n: Vector3, chain: number[], maxBend: number): void {
    const u = this.get(joint, tmpA).sub(this.get(root, tmpB)).normalize();
    const f0 = this.get(tip, tmpB).sub(this.get(joint, tmpC));
    const len = f0.length();
    if (len < 1e-6) return;
    const f = f0.divideScalar(len);
    const b = tmpC.crossVectors(n, u);
    if (b.lengthSq() < 0.04) return;
    b.normalize();
    const g = tmpD.copy(f);
    // in the hinge plane (a little give)
    g.addScaledVector(n, -0.35 * g.dot(n));
    // not backwards past straight
    const fb = g.dot(b);
    if (fb < 0) g.addScaledVector(b, -fb);
    // not folded further than maxBend
    const fu = g.dot(u);
    const gl = g.length();
    if (gl < 1e-6) g.copy(u);
    else if (fu / gl < Math.cos(maxBend)) {
      const side = g.addScaledVector(u, -fu);
      if (side.lengthSq() < 1e-8) side.copy(b);
      side.normalize().multiplyScalar(Math.sin(maxBend)).addScaledVector(u, Math.cos(maxBend));
    }
    g.normalize();
    if (g.dot(f) > 0.99999) return;
    _q.setFromUnitVectors(f, g);
    this.rotateAbout(joint, _q2.identity().slerp(_q, 0.45), chain);
  }

  /** Pushes particle i out of the terrain and the solid boxes; marks contacts. */
  private collide(i: number): void {
    const p = this.p, k = i * 3, r = this.r[i];
    const x = p[k], z = p[k + 2];
    const ground = this.col.heightAt(x, z) + r;
    if (p[k + 1] < ground) {
      p[k + 1] = ground;
      this.contact[i] = 1;
    }
    for (const c of this.boxes) {
      const dx = p[k] - c.cx, dz = p[k + 2] - c.cz;
      const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos, ly = p[k + 1] - c.cy;
      if (Math.abs(lx) > c.hx + r || Math.abs(ly) > c.hy + r || Math.abs(lz) > c.hz + r) continue;
      const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qy = Math.max(-c.hy, Math.min(c.hy, ly)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
      const ex = lx - qx, ey = ly - qy, ez = lz - qz;
      const d2 = ex * ex + ey * ey + ez * ez;
      let px: number, py: number, pz: number;
      if (d2 > 1e-12) {
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        const s = (r - d) / d;
        px = ex * s;
        py = ey * s;
        pz = ez * s;
      } else {
        // centre inside the box: out through the nearest face, preferring the top (floors, sandbag tops)
        const ox = c.hx - Math.abs(lx), oy = c.hy - Math.abs(ly), oz = c.hz - Math.abs(lz);
        const up = c.hy - ly; // to the top face
        if (up <= Math.min(ox, oz) + 0.15 || (oy <= ox && oy <= oz)) {
          px = 0;
          pz = 0;
          py = ly > 0 || up <= Math.min(ox, oz) + 0.15 ? up + r : -(c.hy + ly) - r;
        } else if (ox < oz) {
          px = Math.sign(lx || 1) * (ox + r);
          py = 0;
          pz = 0;
        } else {
          px = 0;
          py = 0;
          pz = Math.sign(lz || 1) * (oz + r);
        }
      }
      const wx = px * c.cos + pz * c.sin, wz = -px * c.sin + pz * c.cos;
      p[k] += wx;
      p[k + 1] += py;
      p[k + 2] += wz;
      if (d2 <= 1e-12) {
        // was inside the box: moved out without gaining speed from it
        this.o[k] += wx;
        this.o[k + 1] += py;
        this.o[k + 2] += wz;
      }
      this.contact[i] = py > 0.3 * Math.hypot(px, pz) ? 1 : Math.max(this.contact[i], 2);
    }
  }

  private pelvisFrame(up: Vector3, right: Vector3, fwd: Vector3): void {
    // up from the middle of the hip joints to the waist
    this.get(W, up).sub(this.get(HL, tmpA).add(this.get(HR, tmpB)).multiplyScalar(0.5)).normalize();
    this.get(HR, right).sub(this.get(HL, tmpA));
    right.addScaledVector(up, -right.dot(up)).normalize();
    fwd.crossVectors(up, right);
  }

  private chestFrame(up: Vector3, right: Vector3, fwd: Vector3): void {
    this.get(N, up).sub(this.get(W, tmpA)).normalize();
    this.get(SR, right).sub(this.get(SL, tmpA));
    right.addScaledVector(up, -right.dot(up)).normalize();
    fwd.crossVectors(up, right);
  }

  private readonly fu = new Vector3();
  private readonly fr = new Vector3();
  private readonly ff = new Vector3();
  private readonly cu = new Vector3();
  private readonly cr = new Vector3();
  private readonly cf = new Vector3();
  private readonly axis = new Vector3();
  private static readonly UPPER = [C, N, H, CR, SL, SR, EL, WL, TL, ER, WR, TR];

  /** Constraint projection: bones, ranges, muscle tone, joint limits and collisions. */
  private solve(iterations: number, tone: number): void {
    const n = this.hasGun ? COUNT : BODY;
    for (let it = 0; it < iterations; it++) {
      for (const [a, b, d] of this.rigid) this.solveDist(a, b, d, d, 1);
      for (const [a, b, lo, hi] of this.range) this.solveDist(a, b, lo, hi, 0.6);
      for (const [a, b, d] of this.apart) this.solveDist(a, b, d, 1e9, 0.3);
      if (tone > 0) for (const [a, b, d] of this.tone) this.solveDist(a, b, d, d, tone);
      // joint limits
      this.pelvisFrame(this.fu, this.fr, this.ff);
      // spine: upper body within ~20 deg back, 85 forward, 45 to the side of the pelvis axis
      this.axis.copy(this.fu).multiplyScalar(Math.cos(0.5)).addScaledVector(this.ff, Math.sin(0.5)).normalize();
      this.cone(W, N, this.axis, Math.cos(1.0), Ragdoll.UPPER);
      // knees: hinges whose axis turns with the thigh, drawn gently toward the pelvis side axis
      for (const [k, h, kn, an, toe] of [[0, HL, KL, AL, FL], [1, HR, KR, AR, FR]]) {
        const u = this.get(kn, tmpA).sub(this.get(h, tmpB)).normalize();
        const nl = this.nLeg[k];
        nl.addScaledVector(this.fr, -0.03);
        nl.addScaledVector(u, -nl.dot(u));
        if (nl.lengthSq() < 1e-6) nl.copy(this.fr).negate().addScaledVector(u, this.fr.dot(u));
        nl.normalize();
        this.hinge(h, kn, an, nl, [an, toe], 2.75);
      }
      // neck: head within ~55 deg of the chest axis
      this.chestFrame(this.cu, this.cr, this.cf);
      this.axis.copy(this.cu).multiplyScalar(Math.cos(0.2)).addScaledVector(this.cf, Math.sin(0.2)).normalize();
      this.cone(N, CR, this.axis, Math.cos(0.95), [H, CR]);
      // elbows: hinge axes carried with the upper arm
      for (const [k, s, e, wr, t] of [[0, SL, EL, WL, TL], [1, SR, ER, WR, TR]]) {
        const u = this.get(e, tmpA).sub(this.get(s, tmpB)).normalize();
        const na = this.nArm[k];
        na.addScaledVector(u, -na.dot(u));
        if (na.lengthSq() < 1e-6) na.copy(this.cr).addScaledVector(u, -this.cr.dot(u));
        na.normalize();
        this.hinge(s, e, wr, na, [wr, t], 2.6);
      }
      for (let i = 0; i < n; i++) this.collide(i);
    }
  }

  /** One fixed step of the simulation. */
  private step(iterations: number): void {
    const p = this.p, o = this.o, n = this.hasGun ? COUNT : BODY;
    // integrate; once the fall is over, damping rises so the body settles instead of twitching
    const damp = this.t < 1.2 ? 0.997 : this.t < 2.5 ? 0.96 : 0.85;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      for (let a = 0; a < 3; a++) {
        const cur = p[k + a];
        const v = (cur - o[k + a]) * damp;
        o[k + a] = cur;
        p[k + a] = cur + v + (a === 1 ? -9.81 * STEP * STEP : 0);
      }
      this.contact[i] = 0;
    }
    if (Math.hypot(p[0] - this.boxAt.x, p[2] - this.boxAt.z) > 1.5) this.gather();
    const tone = this.t < this.toneT ? this.toneK * (1 - this.t / this.toneT) : 0;
    this.solve(iterations, tone);
    // friction and inelastic contacts
    let maxMove = 0;
    // safety net: no particle moves faster than a blast could throw it (a solver fight cannot explode)
    const cap = (this.t < 0.5 ? 12 : 7) * STEP;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      if (this.contact[i] === 1) {
        // on the ground or on top of something: no bounce, strong friction
        o[k + 1] = p[k + 1];
        o[k] = p[k] - (p[k] - o[k]) * 0.55;
        o[k + 2] = p[k + 2] - (p[k + 2] - o[k + 2]) * 0.55;
      } else if (this.contact[i] === 2) {
        // against a wall: lose most of the speed
        for (let a = 0; a < 3; a++) o[k + a] = p[k + a] - (p[k + a] - o[k + a]) * 0.4;
      }
      let mv = Math.hypot(p[k] - o[k], p[k + 1] - o[k + 1], p[k + 2] - o[k + 2]);
      if (mv > cap) {
        const f = cap / mv;
        for (let a = 0; a < 3; a++) o[k + a] = p[k + a] - (p[k + a] - o[k + a]) * f;
        mv = cap;
      }
      if (mv > maxMove) maxMove = mv;
    }
    this.t += STEP;
    this.still = maxMove < 0.002 ? this.still + STEP : 0;
    if ((this.t > 1 && this.still > 0.35) || this.t > 6) this.resting = true;
  }

  /** Advances the body by dt (fixed steps) and writes it into the skeleton. lod 2: cheaper. */
  update(dt: number, lod: number): void {
    if (this.resting) return;
    this.acc += Math.min(dt, 0.1);
    let n = 0;
    while (this.acc >= STEP && !this.resting && n < 6) {
      this.step(lod >= 2 ? 4 : 8);
      this.acc -= STEP;
      n++;
    }
    if (n === 6) this.acc = 0;
    this.steps += n;
    if (this.resting || lod < 2 || this.steps >= 3) {
      this.steps = 0;
      this.apply();
    }
  }

  /** Runs the simulation to rest at once (tests, far bodies). */
  settle(maxSeconds = 12): void {
    for (let t = 0; t < maxSeconds && !this.resting; t += STEP) this.step(8);
    this.apply();
  }

  // ---- Writing back to the skeleton -------------------------------------------------------------
  /** Particle frame of a driven bone: x side, y along the bone (a->b), z = x * y. */
  private frame(d: Drive, out: Matrix4, init: boolean): boolean {
    const y = this.get(d.b, tmpA).sub(this.get(d.a, tmpB));
    if (y.lengthSq() < 1e-10) return false;
    y.normalize();
    const x = tmpB;
    if (d.side === 0) this.get(HR, x).sub(this.get(HL, tmpC));
    else if (d.side === 1) this.get(SR, x).sub(this.get(SL, tmpC));
    else x.copy(this.nArm[d.side - 2]);
    x.addScaledVector(y, -x.dot(y));
    if (x.lengthSq() < 0.09 * 0.09 && !init) {
      x.copy(d.last).addScaledVector(y, -d.last.dot(y));
      if (x.lengthSq() < 1e-8) return false;
    }
    x.normalize();
    d.last.copy(x);
    const z = tmpC.crossVectors(x, y);
    out.makeBasis(x, y, z);
    return true;
  }

  private gunFrame(out: Matrix4): void {
    const y = this.get(G0, tmpA).sub(this.get(G1, tmpB)).normalize();
    const mid = this.get(G0, tmpC).add(this.get(G1, tmpD)).multiplyScalar(0.5);
    const x = this.get(G2, tmpB).sub(mid);
    x.addScaledVector(y, -x.dot(y)).normalize();
    const z = tmpC.crossVectors(x, y);
    out.makeBasis(x, y, z);
  }

  private readonly wq = new Map<Bone, Quaternion>();

  /** Bone rotations (and the pelvis position) from the particles; the weapon from its triangle. */
  apply(): void {
    const B = this.bones;
    const hips = B.hips;
    if (!hips?.parent) return;
    hips.parent.updateMatrixWorld(true);
    const parentQ = (b: Bone): Quaternion => {
      const pq = b.parent ? this.wq.get(b.parent as Bone) : undefined;
      if (pq) return _q2.copy(pq);
      return b.parent ? b.parent.getWorldQuaternion(_q2) : _q2.identity();
    };
    this.wq.clear();
    for (const e of this.order) {
      const b = e.bone;
      const pq = parentQ(b);
      let world: Quaternion;
      if (e.drive && this.frame(e.drive, _m, false)) {
        world = new Quaternion().setFromRotationMatrix(_m).multiply(e.drive.off);
        b.quaternion.copy(pq.invert().multiply(world));
      } else {
        if (!e.drive) b.quaternion.copy(e.local);
        world = pq.multiply(b.quaternion).clone();
      }
      this.wq.set(b, world);
    }
    // the pelvis bone sits on the pelvis particle
    if (this.frame(this.drives[0], _m, false)) {
      const at = this.hipsAt.clone().applyMatrix4(_m).add(this.get(P, tmpA));
      hips.position.copy(hips.parent.worldToLocal(at));
    }
    if (this.hasGun && this.gun?.parent) {
      const g = this.gun;
      this.gunFrame(_m);
      const q = new Quaternion().setFromRotationMatrix(_m).multiply(this.gunOff);
      const grip = this.gunGrip.clone().applyMatrix4(_m).add(this.get(G1, tmpA));
      g.parent!.updateMatrixWorld(true);
      g.position.copy(g.parent!.worldToLocal(grip));
      g.quaternion.copy(g.parent!.getWorldQuaternion(_q).invert().multiply(q));
    }
  }

  /** For checks: lowest particle bottom above the terrain / floor under it, and the largest bone stretch. */
  diagnostics(): { minClear: number; maxStretch: number; pelvisY: number; headY: number; ground: number; resting: boolean; t: number } {
    let minClear = 1e9, maxStretch = 0;
    const n = this.hasGun ? COUNT : BODY;
    for (let i = 0; i < n; i++) {
      const v = this.get(i, tmpA);
      const g = this.col.groundAt(v.x, v.z, v.y + 0.05, 0.02);
      minClear = Math.min(minClear, v.y - this.r[i] - g);
    }
    for (const [a, b, d] of this.rigid) maxStretch = Math.max(maxStretch, Math.abs(this.dist(a, b) - d) / d);
    const pv = this.get(P, tmpA);
    return {
      minClear, maxStretch, pelvisY: pv.y, headY: this.p[CR * 3 + 1], ground: this.col.groundAt(pv.x, pv.z, pv.y + 0.2), resting: this.resting, t: this.t,
    };
  }
}
