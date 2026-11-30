// Physically based deaths: a verlet ragdoll on the soldier's main joints.
// - Particles sit on the joints of the skinned skeleton (pelvis, waist, chest, neck, head, shoulders,
//   elbows, wrists, hands, hips, knees, ankles, toes) plus three on the dropped weapon, with the segment
//   masses of a real man. They start in the pose he was in when hit, moving with his momentum plus the
//   bullet or blast impulse.
// - Distance constraints keep the bones their length; the torso and pelvis are rigid blocks joined at the
//   waist. Every joint keeps to an anatomical range (jointLimits.ts): knees and elbows are hinges (no
//   hyperextension, no sideways bend), hips, shoulders, spine and neck are elliptical swing cones with the
//   twist limited separately (swing-twist), wrists and ankles have their small ranges. A correction turns
//   the limb and the rest of the body against each other by their moments of inertia, so the solver never
//   pumps energy into the body (no bouncing, creeping or gymnastics).
// - Muscle tone: soft links to the pose at death fade over a fraction of a second (a man hit in the chest
//   staggers as one piece before he folds, a headshot drops at once), and the joints spring toward a
//   relaxed, slightly bent pose for 0.5-1.5 s. Joint dampers make limbs swing heavily, not whip.
// - Every particle collides with the terrain height and with the solid boxes of the collision world
//   (walls, sandbags, floors); contacts are inelastic with strong friction, so bodies settle and stay.
// - Each frame the particle positions are written back into the skeleton as bone rotations (a frame per
//   bone from its two joints and a side axis). When the body has come to rest it stops simulating.
import { Bone, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import type { Collider, CollisionWorld } from '../world/collision';
import { clampHinge, clampSwing, deg, hingeAngles, limbTwist, LIMITS, swingRatio, type HingeLimits, type SwingLimits } from './jointLimits';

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
  // segment masses of a 77 kg man (de Leva 1996): trunk ~43 %, head and neck ~8 %, each leg ~19 %, each arm ~5 %
  // radii: the back and the front of the trunk lie nearly flat across the shoulders and the hips (a ball-shaped
  // chest or seat would roll the body over by itself and twist it); limbs taper so a straight limb lying on
  // the ground is straight, not bent against its joint limit
  ['hips', 0, 0.06, 10], ['spine', 0, 0.12, 8], ['chest', 0, 0.12, 11], ['neck', 0, 0.1, 2], ['head', 0, 0.08, 2], ['head', 0.11, 0.12, 2.5],
  ['upperarmL', 0, 0.08, 2.5], ['forearmL', 0, 0.055, 1.3], ['handL', 0, 0.045, 0.7], ['handL', 0.11, 0.04, 0.4],
  ['upperarmR', 0, 0.08, 2.5], ['forearmR', 0, 0.055, 1.3], ['handR', 0, 0.045, 0.7], ['handR', 0.11, 0.04, 0.4],
  ['thighL', 0, 0.1, 7], ['shinL', 0, 0.075, 5], ['footL', 0, 0.055, 1.8], ['footL', 0.16, 0.035, 0.6],
  ['thighR', 0, 0.1, 7], ['shinR', 0, 0.075, 5], ['footR', 0, 0.055, 1.8], ['footR', 0.16, 0.035, 0.6],
];

/** Rigid links (bones and the rigid pelvis / upper-torso / hand / foot / head blocks). */
const RIGID: [number, number][] = [
  // pelvis block
  [P, W], [P, HL], [P, HR], [HL, HR], [W, HL], [W, HR], [U, P], [U, W], [U, HL], [U, HR],
  // upper torso block (waist is shared with the pelvis block: the spine bends there)
  [W, C], [C, N], [W, N], [C, SL], [C, SR], [N, SL], [N, SR], [SL, SR], [W, SL], [W, SR],
  // head on the neck
  [N, H], [H, CR], [N, CR], [C, CR],
  // arms and hands (the wrists turn within their small range, see limits())
  [SL, EL], [EL, WL], [WL, TL], [SR, ER], [ER, WR], [WR, TR],
  // legs and feet (the ankles likewise)
  [HL, KL], [KL, AL], [AL, FL], [HR, KR], [KR, AR], [AR, FR],
];
/**
 * Minimum distances (m): limbs do not pass through each other or into the torso, and the feet and knees
 * never come up to the head (no gymnastics).
 */
const APART: [number, number, number][] = [
  [KL, KR, 0.13], [AL, AR, 0.11], [FL, FR, 0.08], [KL, N, 0.3], [KR, N, 0.3], [KL, CR, 0.4], [KR, CR, 0.4],
  [AL, C, 0.3], [AR, C, 0.3], [AL, CR, 0.55], [AR, CR, 0.55], [FL, CR, 0.5], [FR, CR, 0.5], [AL, N, 0.4], [AR, N, 0.4],
  [KL, C, 0.2], [KR, C, 0.2],
  [EL, SR, 0.2], [ER, SL, 0.2], [WL, C, 0.18], [WR, C, 0.18], [EL, C, 0.19], [ER, C, 0.19], [EL, W, 0.16], [ER, W, 0.16],
  [WL, P, 0.15], [WR, P, 0.15], [WL, W, 0.16], [WR, W, 0.16],
  [AL, P, 0.2], [AR, P, 0.2], [HL, AL, 0.12], [HR, AR, 0.12], [SL, WL, 0.1], [SR, WR, 0.1], [WL, CR, 0.14], [WR, CR, 0.14],
];
/** Muscle tone: soft links to the pose at death that fade out; the flag marks the legs. */
const TONE: [number, number, number][] = [
  [P, KL, 1], [P, KR, 1], [HL, AL, 1], [HR, AR, 1], [P, AL, 1], [P, AR, 1], [SL, WL, 0], [SR, WR, 0], [C, EL, 0], [C, ER, 0], [P, CR, 0], [W, CR, 0],
  [HL, FL, 1], [HR, FR, 1],
];
/**
 * Joint dampers: dashpots between the bones on either side of a joint (hip to ankle damps the knee, pelvis
 * to knee the hip, ...). They resist the joint's motion with equal and opposite pushes (soft tissue and
 * joint friction), so limbs swing heavily, not like whips, without slowing the body's fall.
 */
const DAMPERS: [number, number][] = [
  [HL, AL], [HR, AR], [P, KL], [U, KL], [W, KL], [P, KR], [U, KR], [W, KR],
  [SL, WL], [SR, WR], [W, EL], [CR, EL], [W, ER], [CR, ER],
  [P, N], [HL, SR], [HR, SL], [W, CR], [C, CR],
];

/** Rest directions in the GLB rest pose relative to the anatomical frames (measured; see tests). */
const HIP_TILT = deg(0);
const SPINE_TILT = deg(0);
const NECK_TILT = deg(0);
/** Relaxed (dead, no tone) bends the tone spring pulls toward: knees and elbows a little bent. */
const KNEE_RELAX = deg(15), ELBOW_RELAX = deg(25);
/** The foot's rest direction slopes this far down from square to the shin (measured on the model). */
const FOOT_SLOPE = deg(14);

/** Angles of a pose against the joint limits (degrees; ratio 1 = on the limit of a ball joint). */
export interface PoseReport {
  hip: { ratio: number; flex: number; abd: number; twist: number }[];
  knee: { flex: number; side: number }[];
  shoulder: { ratio: number; twist: number }[];
  elbow: { flex: number; side: number }[];
  ankle: { ratio: number; flex: number }[];
  wrist: number[];
  spine: { ratio: number; flex: number; side: number; twist: number };
  neck: { ratio: number; flex: number };
  /** Nearest ankle or toe to the crown or neck (m). */
  footHead: number;
  /** Nearest knee to the crown (m). */
  kneeHead: number;
  /** Highest knee, foot, elbow or hand above the top of the torso particles (m; negative = below). */
  limbAbove: number;
  /** Torso lying (chest and pelvis low) at the time of the report. */
  lying: boolean;
  /** Pelvis travel from where he died (m, horizontal). */
  travel: number;
}

const tmpA = new Vector3(), tmpB = new Vector3(), tmpC = new Vector3(), tmpD = new Vector3();
const _q = new Quaternion(), _q2 = new Quaternion(), _m = new Matrix4();

const STEP = 1 / 60;

interface Drive {
  bone: Bone;
  a: number;
  b: number;
  /** side axis: 0 pelvis, 1 shoulders, 2 left arm hinge, 3 right arm hinge, 4 left knee hinge, 5 right knee hinge */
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
  private readonly tone: [number, number, number, number][] = [];
  private readonly apart: [number, number, number][] = [];
  private readonly drives: Drive[] = [];
  /** Rigid bones (shoulders): keep their local rotation. Order of application is the drive list's. */
  private readonly order: { bone: Bone; drive: Drive | null; local: Quaternion }[] = [];
  private readonly nArm = [new Vector3(), new Vector3()];
  private readonly nLeg = [new Vector3(), new Vector3()];
  private readonly hingeAxes = [...this.nArm, ...this.nLeg];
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
  private relaxT: number;
  private legTone: number;
  /** Where he died (pelvis), for the report. */
  private readonly start = new Vector3();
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
      this.set(P, hp.clone().addScaledVector(back, 0.05));
      this.set(U, hp.clone().addScaledVector(back, -0.07).addScaledVector(up, 0.04));
      this.r[U] = 0.06;
      this.w[U] = 1 / 3;
      this.hipsAt.copy(hp);
      this.start.copy(this.get(P, tmpA));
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
    for (const [a, b, legs] of TONE) this.tone.push([a, b, link(a, b), legs]);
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

    // knee hinge axes: from the bend at death, or the pelvis side axis when the leg is (nearly) straight
    {
      const fu = new Vector3(), fr = new Vector3(), ff = new Vector3();
      this.pelvisFrame(fu, fr, ff);
      for (const [k, h, kn, an] of [[0, HL, KL, AL], [1, HR, KR, AR]]) {
        const u = this.get(kn, tmpA).sub(this.get(h, tmpB)).normalize();
        const f = this.get(an, tmpC).sub(this.get(kn, tmpD)).normalize();
        const nn = u.clone().cross(f);
        if (nn.length() < 0.3 || nn.dot(fr) > 0) nn.copy(fr).negate();
        this.nLeg[k].copy(nn.addScaledVector(u, -nn.dot(u))).normalize();
      }
    }

    // ---- How he dies: tone, momentum and the impulse -------------------------------------------
    const head = hit.zone === 'head', blast = !!hit.blast;
    this.toneK = head || blast ? 0.04 : hit.zone === 'none' ? 0.35 : hit.zone === 'leg' ? 0.15 : 0.3;
    this.toneT = head ? 0.12 : blast ? 0.15 : hit.zone === 'none' ? 0.9 : 0.4;
    // The relaxed-pose tone (joints springing toward a slightly bent rest) is lost over 0.5-1.5 s.
    this.relaxT = head || blast ? 0.5 + 0.3 * rng() : 0.9 + 0.6 * rng();
    // How the legs go: most men shot dead drop where they stand (the knees buckle and the body folds
    // down onto them before it falls), others go over stiff-legged in the push's direction.
    this.legTone = head ? 0.25 : hit.zone === 'leg' ? 0.1 : hit.zone === 'none' ? 0.2 : blast ? 0.6 : rng() < 0.55 ? 0.25 : 1;
    // (a running man's last stride is not completed: his legs stop driving and brake him a little)
    const v0 = new Vector3(vel.x * 0.8, Math.max(-2, Math.min(2, vel.y)), vel.z * 0.8);
    // A running man's momentum dwarfs a bullet's: the push hardly checks him, and his feet, braking on
    // the ground, lag behind the trunk, so he pitches forward instead of being swept backwards feet first.
    const runV = Math.hypot(v0.x, v0.z);
    const runPush = 1 - 0.55 * Math.min(1, runV / 5);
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
      spin.crossVectors(arm, hit.dir).multiplyScalar(hit.impulse * runPush * (head ? 1.2 : 2));
    }
    // A blast throws a man a plausible distance (a metre or three, rolling), not across the street:
    // the push the explosion code gives (2..9) is mapped to 1.8..4.5 m/s.
    const blastV = Math.min(4.5, 1 + 0.4 * hit.impulse);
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
        dv.addScaledVector(away, blastV * (0.8 + 0.35 * rng()));
      } else if (i < BODY) {
        const d = this.get(i, tmpA).distanceTo(this.get(struck, tmpB));
        // (a bullet's real momentum moves nobody; this is the visible flinch and stagger, kept modest)
        const fall = i === struck ? 0.55 : 0.15 + 0.3 * Math.exp(-d / 0.35);
        dv.addScaledVector(hit.dir, hit.impulse * runPush * fall);
        dv.add(tmpC.crossVectors(spin, this.get(i, tmpB).sub(com)));
      }
      if (i >= HL && i <= FR) {
        dv.x -= v0.x * 0.3;
        dv.z -= v0.z * 0.3;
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
    drive('thighL', HL, KL, 4);
    drive('shinL', KL, AL, 4);
    drive('footL', AL, FL, 4);
    drive('thighR', HR, KR, 5);
    drive('shinR', KR, AR, 5);
    drive('footR', AR, FR, 5);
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
  private readonly jRef = new Vector3();
  private readonly jFwd = new Vector3();
  private readonly jOut = new Vector3();
  private readonly jSide = new Vector3();
  private readonly jAxis = new Vector3();
  private readonly vd = new Vector3();
  private readonly vu = new Vector3();
  private readonly vf = new Vector3();
  private readonly vt = new Vector3();
  private readonly vs = new Vector3();
  private readonly qa = new Quaternion();
  private readonly qb = new Quaternion();
  private readonly hipLim: SwingLimits = { ...LIMITS.hip };
  private static readonly UPPER = [C, N, H, CR, SL, SR, EL, WL, TL, ER, WR, TR];
  private static readonly LEG: number[][] = [[KL, AL, FL], [KR, AR, FR]];
  private static readonly ARM: number[][] = [[EL, WL, TL], [ER, WR, TR]];

  /** Unit direction a->b. */
  private dir(a: number, b: number, out: Vector3): Vector3 {
    return this.get(b, out).sub(this.get(a, tmpA)).normalize();
  }

  /**
   * Turns `chain` about `pivot` so direction `from` goes `k` of the way to `to` (unit vectors); the hinge
   * axes in `axes` turn with it.
   */
  private turn(pivot: number, from: Vector3, to: Vector3, chain: number[], k: number, axes?: Vector3[]): void {
    this.qa.setFromUnitVectors(from, to);
    this.split(pivot, chain, k, axes);
  }

  private readonly mark = new Uint8Array(COUNT);

  /** Moment of inertia of particle i about particle `pivot` (kg m^2). */
  private inertia(pivot: number, i: number): number {
    const p = this.p, a = pivot * 3, b = i * 3;
    return ((p[b] - p[a]) ** 2 + (p[b + 1] - p[a + 1]) ** 2 + (p[b + 2] - p[a + 2]) ** 2) / this.w[i];
  }
  private readonly qc = new Quaternion();

  /**
   * Applies the relative rotation qa (k of it) at a joint the way the body's own inertia would share it:
   * the chain beyond the joint turns one way and the rest of the body the other, in inverse proportion to
   * their moments of inertia about the joint. A hand or foot just turns; a trunk and a leg share the
   * turn; a limb pinned under the body makes the body give instead of the solver pumping energy into it.
   */
  private split(pivot: number, chain: number[], k: number, axes?: Vector3[]): void {
    let ic = 0, ir = 0;
    for (const i of chain) {
      ic += this.inertia(pivot, i);
      this.mark[i] = 1;
    }
    this.mark[pivot] = 1;
    for (let i = 0; i < BODY; i++) if (!this.mark[i]) ir += this.inertia(pivot, i);
    const share = ic + ir > 1e-9 ? ir / (ic + ir) : 1;
    const q1 = this.qb.identity().slerp(this.qa, k * share);
    this.rotateAbout(pivot, q1, chain);
    if (axes) for (const a of axes) a.applyQuaternion(q1);
    const q2 = this.qc.identity().slerp(this.qa.invert(), k * (1 - share));
    const c = this.get(pivot, tmpD);
    for (let i = 0; i < BODY; i++) {
      // (what lies on the ground stays: friction holds it, so the body cannot creep along the ground)
      if (this.mark[i] || this.contact[i] === 1) continue;
      this.get(i, tmpC).sub(c).applyQuaternion(q2).add(c);
      this.put(i, tmpC);
    }
    for (const a of this.hingeAxes) if (!axes || !axes.includes(a)) a.applyQuaternion(q2);
    for (const i of chain) this.mark[i] = 0;
    this.mark[pivot] = 0;
  }

  /** Rest frame of a hip (s = -1 left, 1 right): rest direction down the thigh, forward, outward. */
  private hipFrame(s: number): void {
    const c = Math.cos(HIP_TILT), n = Math.sin(HIP_TILT);
    this.jRef.copy(this.fu).multiplyScalar(-c).addScaledVector(this.ff, n);
    this.jFwd.copy(this.ff).multiplyScalar(c).addScaledVector(this.fu, n);
    this.jOut.copy(this.fr).multiplyScalar(s);
  }

  private shoulderFrame(s: number): void {
    this.jRef.copy(this.cu).negate();
    this.jFwd.copy(this.cf);
    this.jOut.copy(this.cr).multiplyScalar(s);
  }

  /** Ankle frame from the shin (u, unit) and the knee hinge axis n: rest = the foot forward. */
  private ankleFrame(u: Vector3, n: Vector3): void {
    const b = this.vs.crossVectors(n, u).normalize();
    const c = Math.cos(FOOT_SLOPE), sn = Math.sin(FOOT_SLOPE);
    this.jRef.copy(b).multiplyScalar(-c).addScaledVector(u, sn);
    this.jFwd.copy(u).multiplyScalar(c).addScaledVector(b, sn);
    this.jOut.copy(n);
  }

  /** Wrist frame: rest = along the forearm (u), flexion toward the elbow's bend side. */
  private wristFrame(u: Vector3, n: Vector3): void {
    this.jRef.copy(u);
    this.jOut.copy(n).addScaledVector(u, -n.dot(u)).normalize();
    this.jFwd.crossVectors(this.jOut, u);
  }

  /**
   * Shoulder twist reference: the arm forward and out with the elbow's hinge axis carried there from the
   * hanging arm. Twist measured from the hanging arm would be undefined with the arm overhead (180 deg of
   * swing), as when a prone rifleman's arms reach forward; from here the whole range stays well inside.
   */
  private shoulderTwistFrame(s: number): void {
    this.shoulderFrame(s);
    this.vt.copy(this.jFwd).add(this.jOut).addScaledVector(this.jRef, 0.3).normalize();
    this.qa.setFromUnitVectors(this.jRef, this.vt);
    this.jSide.copy(this.cr).applyQuaternion(this.qa);
    this.jRef.copy(this.vt);
  }

  private spineFrame(): void {
    const c = Math.cos(SPINE_TILT), n = Math.sin(SPINE_TILT);
    this.jRef.copy(this.fu).multiplyScalar(c).addScaledVector(this.ff, n);
    this.jFwd.copy(this.ff).multiplyScalar(c).addScaledVector(this.fu, -n);
    this.jOut.copy(this.fr);
  }

  private neckFrame(): void {
    const c = Math.cos(NECK_TILT), n = Math.sin(NECK_TILT);
    this.jRef.copy(this.cu).multiplyScalar(c).addScaledVector(this.cf, n);
    this.jFwd.copy(this.cf).multiplyScalar(c).addScaledVector(this.cu, -n);
    this.jOut.copy(this.cr);
  }

  /**
   * Ball joint: the direction pivot->tip kept inside the swing cone of the current joint frame (jRef,
   * jFwd, jOut); tone > 0 also pulls it toward the rest direction.
   */
  private ball(pivot: number, tip: number, lim: SwingLimits, chain: number[], k: number, tone: number, axes?: Vector3[]): void {
    const d = this.dir(pivot, tip, this.vd);
    if (clampSwing(d, this.jRef, this.jFwd, this.jOut, lim, this.vt)) this.turn(pivot, d, this.vt, chain, k, axes);
    else if (tone > 0) this.turn(pivot, d, this.jRef, chain, tone, axes);
  }

  /**
   * Twist of a limb about its own axis d (from jRef's swing): its side vector `side` measured from the rest
   * side vector `refSide` carried along by the swing; clamped to +-max by turning `side` itself (a hinge
   * axis), or the trunk `chain` about the pivot.
   */
  private twist(d: Vector3, refSide: Vector3, side: Vector3, max: number, pivot = -1, chain?: number[], axes?: Vector3[]): void {
    const tw = limbTwist(this.jRef, refSide, d, side);
    if (Math.abs(tw) <= max) return;
    this.qa.setFromAxisAngle(d, Math.sign(tw) * max - tw);
    if (chain) this.split(pivot, chain, 0.6, axes);
    else side.applyQuaternion(this.qa);
  }

  /**
   * Knee or elbow: the hinge axis n follows the limb (a bend out of the plane turns the upper bone, within
   * its twist limit); the lower bone stays within the hinge range; tone pulls it toward a relaxed bend.
   */
  private hingeJoint(root: number, joint: number, tip: number, n: Vector3, lim: HingeLimits, chain: number[], tone: number, relax: number, soft: number, leg: boolean, k: number): void {
    const u = this.dir(root, joint, this.vu);
    n.addScaledVector(u, -n.dot(u));
    if (n.lengthSq() < 1e-8) return;
    n.normalize();
    const f = this.dir(joint, tip, this.vf);
    const a = hingeAngles(u, n, f);
    if (a.flex > 0.3) {
      // the bend defines the plane: the hinge axis comes round toward it (the bone above turns) ...
      this.vs.crossVectors(u, f).normalize();
      n.lerp(this.vs, 0.25).addScaledVector(u, -n.dot(u)).normalize();
    }
    // ... as far as the bone above may twist (hip or shoulder rotation); then the lower bone keeps to the
    // hinge plane. In this order nothing is left to ratchet the limb round from one pass to the next.
    if (leg) {
      this.hipFrame(k ? 1 : -1);
      this.jSide.copy(this.fr).negate();
      this.twist(u, this.jSide, n, LIMITS.hipTwist);
    } else {
      this.shoulderTwistFrame(k ? 1 : -1);
      this.twist(u, this.jSide, n, LIMITS.shoulderTwist);
    }
    if (clampHinge(u, n, f, lim, this.vt)) this.turn(joint, f, this.vt, chain, 0.7);
    else if (tone > 0 || a.flex > soft) {
      // muscle tone toward the relaxed bend; past `soft` the calf and thigh (forearm and upper arm) press
      // together and push the joint back open, tone or not
      const fl = a.flex > soft ? a.flex - (a.flex - soft) * 0.1 : a.flex + (relax - a.flex) * tone;
      const b = this.vs.crossVectors(n, u);
      this.vt.copy(u).multiplyScalar(Math.cos(fl)).addScaledVector(b, Math.sin(fl)).normalize();
      this.turn(joint, f, this.vt, chain, 1);
    }
  }

  /** Joint limits of the whole body (anatomical ranges, swing-twist), with the relaxed-pose tone. */
  private limits(tone: number): void {
    const legT = tone * this.legTone;
    this.pelvisFrame(this.fu, this.fr, this.ff);
    // spine (pelvis -> chest): swing, then twist of the shoulders against the hips
    this.spineFrame();
    this.ball(W, N, LIMITS.spine, Ragdoll.UPPER, 0.6, tone * 0.5, this.nArm);
    this.dir(W, N, this.jAxis);
    this.get(SR, this.jSide).sub(this.get(SL, tmpB));
    this.twist(this.jAxis, this.fr, this.jSide, LIMITS.spineTwist, W, Ragdoll.UPPER, this.nArm);
    // neck
    this.chestFrame(this.cu, this.cr, this.cf);
    this.neckFrame();
    this.ball(N, CR, LIMITS.neck, [H, CR], 0.6, tone * 0.5);
    // shoulders and elbows
    for (let k = 0; k < 2; k++) {
      const s = k ? SR : SL, e = k ? ER : EL, w = k ? WR : WL;
      this.shoulderFrame(k ? 1 : -1);
      this.ball(s, e, LIMITS.shoulder, Ragdoll.ARM[k], 0.6, 0, [this.nArm[k]]);
      this.hingeJoint(s, e, w, this.nArm[k], LIMITS.elbow, [w, k ? TR : TL], tone, ELBOW_RELAX, LIMITS.elbowSoft, false, k);
      this.wristFrame(this.dir(e, w, this.jAxis), this.nArm[k]);
      this.ball(w, k ? TR : TL, LIMITS.wrist, [k ? TR : TL], 1, tone * 0.5);
    }
    // hips and knees (the hamstrings stop a straight leg coming up as far as a bent one)
    for (let k = 0; k < 2; k++) {
      const h = k ? HR : HL, kn = k ? KR : KL, an = k ? AR : AL;
      this.hipFrame(k ? 1 : -1);
      const knee = hingeAngles(this.dir(h, kn, this.vu), this.nLeg[k], this.dir(kn, an, this.vf)).flex;
      const bent = Math.min(1, Math.max(0, knee / deg(60)));
      this.hipLim.fwd = LIMITS.hipFlexKneeStraight + (LIMITS.hip.fwd - LIMITS.hipFlexKneeStraight) * bent;
      this.ball(h, kn, this.hipLim, Ragdoll.LEG[k], 0.7, legT * 0.5, [this.nLeg[k]]);
      this.hingeJoint(h, kn, an, this.nLeg[k], LIMITS.knee, [an, k ? FR : FL], legT, KNEE_RELAX, LIMITS.kneeSoft, true, k);
      this.ankleFrame(this.dir(kn, an, this.jAxis), this.nLeg[k]);
      this.ball(an, k ? FR : FL, LIMITS.ankle, [k ? FR : FL], 1, legT * 0.5);
    }
  }

  /** Constraint projection: bones, muscle tone, joint limits, self-contact and collisions. */
  private solve(iterations: number, tone: number, relax = 0): void {
    const n = this.hasGun ? COUNT : BODY;
    for (let it = 0; it < iterations; it++) {
      for (const [a, b, d] of this.rigid) this.solveDist(a, b, d, d, 1);
      if (tone > 0) for (const [a, b, d, legs] of this.tone) this.solveDist(a, b, d, d, legs ? tone * this.legTone : tone);
      for (const [a, b, d] of this.apart) this.solveDist(a, b, d, 1e9, 0.5);
      for (let i = 0; i < n; i++) this.collide(i);
      // the joint limits last: a body lying on its own limb never ends a step with the joint broken
      // (a centimetre into the ground, which the next pass takes back, does not show)
      this.limits(relax);
    }
  }

  /** Damps the joints' motion (k: fraction of the closing speed taken out per step). */
  private dampJoints(k: number): void {
    const p = this.p, o = this.o, w = this.w;
    for (const [a, b] of DAMPERS) {
      const ia = a * 3, ib = b * 3;
      const ex = p[ib] - p[ia], ey = p[ib + 1] - p[ia + 1], ez = p[ib + 2] - p[ia + 2];
      const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (d < 1e-6) continue;
      const rv = ((p[ib] - o[ib] - p[ia] + o[ia]) * ex + (p[ib + 1] - o[ib + 1] - p[ia + 1] + o[ia + 1]) * ey + (p[ib + 2] - o[ib + 2] - p[ia + 2] + o[ia + 2]) * ez) / d;
      const j = (k * rv) / (d * (w[a] + w[b]));
      // velocity is p - o: raising o lowers the velocity
      o[ia] -= ex * j * w[a];
      o[ia + 1] -= ey * j * w[a];
      o[ia + 2] -= ez * j * w[a];
      o[ib] += ex * j * w[b];
      o[ib + 1] += ey * j * w[b];
      o[ib + 2] += ez * j * w[b];
    }
  }

  /** The pose measured against the joint limits (tests, the in-game check). */
  report(): PoseReport {
    const D = 180 / Math.PI;
    const rep: PoseReport = {
      hip: [], knee: [], shoulder: [], elbow: [], ankle: [], wrist: [], spine: { ratio: 0, flex: 0, side: 0, twist: 0 }, neck: { ratio: 0, flex: 0 },
      footHead: 0, kneeHead: 0, limbAbove: 0, lying: false, travel: 0,
    };
    this.pelvisFrame(this.fu, this.fr, this.ff);
    this.chestFrame(this.cu, this.cr, this.cf);
    this.spineFrame();
    const sd = this.dir(W, N, new Vector3());
    const sp = swingRatio(sd, this.jRef, this.jFwd, this.jOut, LIMITS.spine);
    const sh = this.get(SR, new Vector3()).sub(this.get(SL, tmpB));
    rep.spine = { ratio: sp.ratio, flex: sp.a * D, side: sp.b * D, twist: limbTwist(this.jRef, this.fr, sd, sh) * D };
    this.neckFrame();
    const nk = swingRatio(this.dir(N, CR, new Vector3()), this.jRef, this.jFwd, this.jOut, LIMITS.neck);
    rep.neck = { ratio: nk.ratio, flex: nk.a * D };
    for (let k = 0; k < 2; k++) {
      const h = k ? HR : HL, kn = k ? KR : KL, an = k ? AR : AL;
      this.hipFrame(k ? 1 : -1);
      const u = this.dir(h, kn, new Vector3()), f = this.dir(kn, an, new Vector3());
      const n = this.nLeg[k].clone().addScaledVector(u, -this.nLeg[k].dot(u)).normalize();
      const ka = hingeAngles(u, n, f);
      const lim = { ...LIMITS.hip };
      lim.fwd = LIMITS.hipFlexKneeStraight + (LIMITS.hip.fwd - LIMITS.hipFlexKneeStraight) * Math.min(1, Math.max(0, ka.flex / deg(60)));
      const hs = swingRatio(u, this.jRef, this.jFwd, this.jOut, lim);
      rep.hip.push({ ratio: hs.ratio, flex: hs.a * D, abd: hs.b * D, twist: limbTwist(this.jRef, this.fr.clone().negate(), u, n) * D });
      rep.knee.push({ flex: ka.flex * D, side: ka.side * D });
      this.ankleFrame(f, n);
      const ak = swingRatio(this.dir(an, k ? FR : FL, new Vector3()), this.jRef, this.jFwd, this.jOut, LIMITS.ankle);
      rep.ankle.push({ ratio: ak.ratio, flex: ak.a * D });
      const s = k ? SR : SL, e = k ? ER : EL, w = k ? WR : WL;
      this.shoulderFrame(k ? 1 : -1);
      const ua = this.dir(s, e, new Vector3()), fa = this.dir(e, w, new Vector3());
      const na = this.nArm[k].clone().addScaledVector(ua, -this.nArm[k].dot(ua)).normalize();
      const shr = swingRatio(ua, this.jRef, this.jFwd, this.jOut, LIMITS.shoulder).ratio;
      this.shoulderTwistFrame(k ? 1 : -1);
      rep.shoulder.push({ ratio: shr, twist: limbTwist(this.jRef, this.jSide, ua, na) * D });
      const ea = hingeAngles(ua, na, fa);
      rep.elbow.push({ flex: ea.flex * D, side: ea.side * D });
      this.wristFrame(fa, na);
      rep.wrist.push(swingRatio(this.dir(w, k ? TR : TL, new Vector3()), this.jRef, this.jFwd, this.jOut, LIMITS.wrist).ratio);
    }
    let fh = 1e9, kh = 1e9;
    for (const f of [AL, AR, FL, FR]) for (const t of [CR, H, N]) fh = Math.min(fh, this.dist(f, t));
    for (const kn of [KL, KR]) kh = Math.min(kh, this.dist(kn, CR));
    rep.footHead = fh;
    rep.kneeHead = kh;
    const top = Math.max(this.p[C * 3 + 1] + this.r[C], this.p[P * 3 + 1] + this.r[P], this.p[W * 3 + 1] + this.r[W]);
    let above = -1e9;
    for (const i of [KL, KR, AL, AR, FL, FR, EL, ER, WL, WR, TL, TR]) above = Math.max(above, this.p[i * 3 + 1] + this.r[i] - top);
    rep.limbAbove = above;
    const g = this.col.groundAt(this.p[P * 3], this.p[P * 3 + 2], this.p[P * 3 + 1] + 0.2);
    rep.lying = this.p[C * 3 + 1] - g < 0.45 && this.p[P * 3 + 1] - g < 0.45;
    rep.travel = Math.hypot(this.p[P * 3] - this.start.x, this.p[P * 3 + 2] - this.start.z);
    return rep;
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
    // relaxed-pose tone per iteration (fewer iterations at LOD 2 take bigger bites)
    const relax = this.t < this.relaxT ? (0.025 / iterations) * (1 - this.t / this.relaxT) : 0;
    this.solve(iterations, tone, relax);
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
    // joint damping: strong while he falls, stronger once he is down
    this.dampJoints(this.t < 0.6 ? 0.12 : 0.25);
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
    else if (d.side >= 4) x.copy(this.nLeg[d.side - 4]);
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
