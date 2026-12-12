// Skinned, animated soldier built from public/models/soldier.glb (tools/blender/soldier.py).
// - Locomotion: idle, walk, run, sprint and the crouch clips are blended by speed and kept in phase. The
//   cycle advances by the distance actually covered (each clip knows how far one cycle travels), so the
//   feet do not slide at any speed.
// - Arms: two-bone IK puts the right hand on the weapon's grip and the left hand on its fore-end; the
//   weapon follows the chest and the aim pitch.
// - Country: uniform, legwear, leather, helmet and kit meshes are chosen and tinted per soldier.
import {
  AnimationAction, AnimationClip, AnimationMixer, Bone, BufferGeometry, Group, LoopOnce, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion,
  Skeleton, SkinnedMesh, Sphere, Vector3,
} from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { clamp } from '../core/math';
import type { SoldierLook } from '../core/settings';
import { Faction } from '../sim/ballistics';
import { FACES, headgearFor, pickIndex, uniformsFor } from '../sim/uniforms';
import { soldierVariant, type SoldierVariant } from '../sim/nations';
import { PALETTE } from '../world/assets';
import { SHADOW_LAYER } from '../world/lod';
import type { CollisionWorld } from '../world/collision';
import { soldierAsset, weaponModel, WeaponModel } from '../world/models';
import { DeathHit, Ragdoll } from './ragdoll';
import { bakeFigure } from './bodyBatch';

/** Metres travelled per second by each clip at its natural rate (printed by the Blender script). */
const NATURAL: Record<string, number> = { walk: 1.009, run: 2.343, sprint: 3.288, crouch_walk: 0.774, prone_crawl: 0.443 };

/**
 * Default colours of each soldier variant's tinted materials (the uniform comes from the look). Kept in step with
 * LOD_TINT in tools/blender/soldier_bake.py, which bakes them into the distant versions.
 */
const VARIANT_COLOURS: Record<SoldierVariant, Record<string, number>> = {
  pl: { legwear: 0x5d5a3c, boots: 0x3a2414, helmet: PALETTE.plHelmet, leather: 0x4a2e1a, canvas: 0x6b6547, metal_paint: 0x58593f },
  de: { legwear: 0x17130f, boots: 0x15110d, helmet: PALETTE.deHelmet, leather: 0x17140f, canvas: 0x5d5c4b, metal_paint: 0x4b5148 },
  // US 1944: wool trousers (OD shade 33) darker than the jacket, khaki M1938 leggings and web gear, russet shoes
  us: { trousers: 0x5a5540, legwear: 0x9a8f6a, boots: 0x5a3520, helmet: 0x4a4c34, leather: 0x5a3520, canvas: 0x8f8462, metal_paint: 0x4a4c34 },
  // Germany 1944: canvas gaiters, black ankle boots, M42 in field grey
  de44: { legwear: 0x6a6550, boots: 0x15110d, helmet: 0x50544a, leather: 0x17140f, canvas: 0x5d5c4b, metal_paint: 0x4b5148 },
  // Red Army 1942: black kirza boots, brown leather belt and pouches, khaki canvas, the SSh-40 in dark green paint
  su: { legwear: 0x1a1612, boots: 0x1a1612, helmet: 0x4b5236, leather: 0x4a301c, canvas: 0x6f6a4c, metal_paint: 0x4b5236 },
  // Japan 1943 (Special Naval Landing Force): khaki wool puttees, brown leather, the Type 90 in a green-brown paint
  jp: { legwear: 0x6e6448, boots: 0x3e2a1a, helmet: 0x4f5034, leather: 0x4a3020, canvas: 0x7a7050, metal_paint: 0x4f5034 },
  // US Marines 1943: khaki canvas leggings, rough-out brown "boondockers", khaki web gear, the M1 in olive drab
  usmc: { legwear: 0x9a8f6a, boots: 0x6a4a30, helmet: 0x4c4f36, leather: 0x5a3a22, canvas: 0x7f7a58, metal_paint: 0x4c4f36 },
  // Eighth Army 1942: 37 pattern webbing and anklets scrubbed pale, brown ammunition boots, the Mk II painted sand-khaki
  uk: { legwear: 0xb3a27a, boots: 0x2e2015, helmet: 0x7f7254, leather: 0x3a2a1a, canvas: 0xb3a27a, metal_paint: 0x76694a },
  // Afrikakorps 1942: canvas-and-leather tropical boots, olive web equipment, the M35 painted sand
  dak: { legwear: 0x7a6446, boots: 0x7a6446, helmet: 0xa59269, leather: 0x6b5a3b, canvas: 0x8a7d58, metal_paint: 0x6e6a50 },
};

/** A glTF mesh or one of its primitives ('name', 'name_1', 'name_2' ...). */
const isPart = (n: string, base: string): boolean => n === base || (n.startsWith(base + '_') && /^\d+$/.test(n.slice(base.length + 1)));

const matCache = new Map<string, MeshStandardMaterial>();
function tinted(src: MeshStandardMaterial, hex: number): MeshStandardMaterial {
  const key = `${src.name}|${hex}`;
  let m = matCache.get(key);
  if (!m) {
    m = src.clone();
    m.color.setHex(hex);
    matCache.set(key, m);
  }
  return m;
}

const _a = new Vector3(), _b = new Vector3(), _t = new Vector3();
const _q = new Quaternion(), _q2 = new Quaternion(), _pq = new Quaternion();

/** Rotates `bone` (in world space) so that the direction from it to `child` points at `target`. */
function aimBone(bone: Object3D, child: Object3D, target: Vector3): void {
  bone.getWorldPosition(_a);
  child.getWorldPosition(_b);
  const from = _b.sub(_a).normalize();
  const to = _t.copy(target).sub(_a).normalize();
  _q.setFromUnitVectors(from, to);
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(_q);
  bone.parent!.getWorldQuaternion(_pq).invert();
  bone.quaternion.copy(_pq.multiply(_q2));
  bone.updateMatrixWorld(true);
}

// ---- Hands -----------------------------------------------------------------------------------
// The model's hands are closed round a ~35 mm handle in the rest pose (tools/blender/soldier_body.py,
// grip()). d runs from the wrist toward the fingertips and n is the palm normal, both measured on the
// mesh by the build script (it prints them as HAND ... d ... n). Holding something means: wrist behind
// the handle, palm against it, knuckle line along it.
interface HandFrame { d: Vector3; n: Vector3 }
let handFrames: Record<'L' | 'R', HandFrame> | null = null;

/** d and n of each hand in its bone's local frame, from the bind pose of the skinned body. */
function computeHandFrames(inner: Object3D): Record<'L' | 'R', HandFrame> | null {
  let mesh: SkinnedMesh | null = null;
  inner.traverse((o) => {
    const m = o as SkinnedMesh;
    if (!mesh && m.isSkinnedMesh && m.skeleton.bones.some((b) => b.name === 'handL')) mesh = m;
  });
  if (!mesh) return null;
  const sm = mesh as SkinnedMesh;
  const out = {} as Record<'L' | 'R', HandFrame>;
  for (const side of ['L', 'R'] as const) {
    const x = side === 'L' ? 1 : -1;
    // Hand frame in Blender coordinates (printed by tools/blender/soldier.py); glTF = (x, z, -y)
    const dBl = new Vector3(x * 0.3903, -0.2818, -0.8765).normalize();
    const nBl = new Vector3(-x * 0.8947, 0.1086, -0.4333);
    nBl.addScaledVector(dBl, -nBl.dot(dBl)).normalize();
    const toGl = (v: Vector3): Vector3 => new Vector3(v.x, v.z, -v.y);
    const i = sm.skeleton.bones.findIndex((b) => b.name === `hand${side}`);
    const rot = new Matrix4().extractRotation(sm.skeleton.boneInverses[i]).multiply(new Matrix4().extractRotation(sm.bindMatrix));
    const d = toGl(dBl).applyMatrix4(rot).normalize();
    const n = toGl(nBl).applyMatrix4(rot);
    n.addScaledVector(d, -n.dot(d)).normalize();
    out[side] = { d, n };
  }
  return out;
}

const _m1 = new Matrix4(), _m2 = new Matrix4(), _bx = new Vector3(), _by = new Vector3(), _bz = new Vector3(), _lz = new Vector3();
/** Turns a bone so that its local d and n point along the world directions dT and nT. */
function orientBone(bone: Bone, f: HandFrame, dT: Vector3, nT: Vector3): void {
  _bx.copy(dT).normalize();
  _by.copy(nT).addScaledVector(_bx, -nT.dot(_bx)).normalize();
  _bz.crossVectors(_bx, _by);
  _m2.makeBasis(_bx, _by, _bz);
  _lz.crossVectors(f.d, f.n);
  _m1.makeBasis(f.d, f.n, _lz).transpose();
  _q.setFromRotationMatrix(_m2.multiply(_m1));
  bone.parent!.getWorldQuaternion(_pq).invert();
  bone.quaternion.copy(_pq.multiply(_q));
  bone.updateMatrixWorld(true);
}

/** How each hand holds a weapon, in the weapon frame (bore -Z, up +Y, right +X). */
const HOLD = {
  rifleR: { d: new Vector3(0, -0.5, -0.85), n: new Vector3(-1, 0, 0) }, // pistol grip / wrist of the stock
  rifleL: { d: new Vector3(1, -0.35, 0), n: new Vector3(0.35, 1, 0) }, // fore-end from below
  pistolR: { d: new Vector3(0, -0.35, -0.94), n: new Vector3(-1, 0, 0) },
  pistolL: { d: new Vector3(0.2, -0.3, -0.93), n: new Vector3(1, 0.3, 0) }, // cupping the shooting hand
};
/** Handle centre relative to the wrist, along d and n (from the fist's shape). */
const HANDLE_D = 0.085, HANDLE_N = 0.03;
/** How far the hand's knuckle direction leans toward the forearm (0 = ideal grip, 1 = straight wrist). */
const WRIST_STRAIGHT = 0.5;

// scratch for twoBoneIK (run for every near soldier's arms each time he is animated): never passed in as target or pole
const _ikA = new Vector3(), _ikB = new Vector3(), _ikC = new Vector3(), _ikDir = new Vector3(), _ikN = new Vector3();
const _ikElbow = new Vector3(), _ikHand = new Vector3(), _ikT = new Vector3();

/** Analytic two-bone IK: shoulder-elbow-wrist reach `target`, elbow bending toward `pole`. */
function twoBoneIK(upper: Bone, lower: Bone, hand: Bone, target: Vector3, pole: Vector3): void {
  const a = upper.getWorldPosition(_ikA);
  const b = lower.getWorldPosition(_ikB);
  const c = hand.getWorldPosition(_ikC);
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
  const dir = _ikDir.copy(target).sub(a);
  const d = clamp(dir.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  dir.normalize();
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const n = _ikN.copy(pole).sub(a);
  n.addScaledVector(dir, -n.dot(dir)).normalize();
  const elbow = _ikElbow.copy(a).addScaledVector(dir, cosA * l1).addScaledVector(n, sinA * l1);
  aimBone(upper, lower, elbow);
  const hand2 = _ikHand.copy(elbow).addScaledVector(_ikT.copy(a).addScaledVector(dir, d).sub(elbow).normalize(), l2);
  aimBone(lower, hand, hand2);
}

/** Shoulder-fired launchers (the bazooka); the Panzerfaust is fired from under the arm like a rifle hold. */
const SHOULDER_FIRED = new Set(['bazooka']);
/** Trigger grip of a shoulder-fired tube relative to the chest bone (soldier frame, metres; set by eye in game). */
const SHOULDER_TUBE = new Vector3(0.17, 0.17, -0.2);

/** The left hand cupping a pistol's grip, from the grip (weapon frame). */
const PISTOL_SUPPORT = new Vector3(-0.03, -0.01, 0);

/** Hand motions on top of holding the weapon. */
export type HandAction = 'none' | 'reload' | 'bolt' | 'throw';

const smooth01 = (x: number): number => {
  const c = clamp(x, 0, 1);
  return c * c * (3 - 2 * c);
};

export class RiggedSoldier {
  readonly root = new Group();
  /** Holds the weapon; positioned from the chest each frame. */
  readonly gun = new Group();
  readonly upper: Object3D;
  private readonly mixer: AnimationMixer;
  private readonly actions: Record<string, AnimationAction> = {};
  private readonly bones: Record<string, Bone> = {};
  private weapon: WeaponModel | null = null;
  /** Weapon carried on top of the right shoulder (the bazooka), not tucked in front of the chest. */
  private shoulderFired = false;
  private phase = 0;
  private idleT = Math.random() * 2;
  private dead = false;
  /** The body after death (null while alive, or before the owner starts it). */
  ragdoll: Ragdoll | null = null;
  /** Local bone transforms when the ragdoll took over, restored if the soldier comes back (online respawn). */
  private saved: { b: Bone; p: Vector3; q: Quaternion }[] = [];
  /** Set by the owner: false skips IK (distant soldiers). */
  ik = true;
  /**
   * Riding: world positions of the stirrups, set by the owner each frame before animate() (null on foot). The
   * owner puts the root so the hips sit on the saddle; the legs reach down to the stirrups by IK, knees out
   * round the horse's barrel.
   */
  ride: { footL: Vector3; footR: Vector3 } | null = null;
  /** What the hands are doing besides holding the weapon (third person), and how far through it (0..1). */
  private act: { kind: HandAction; t: number; bolt: boolean } = { kind: 'none', t: 0, bolt: false };

  /** fp: first-person arms only (the viewmodel). */
  /** cls: the soldier's InfantryClass (rank insignia), -1 when unknown. */
  constructor(faction: Faction, look: SoldierLook, private readonly fp = false, cls = -1) {
    // the Tarawa variants come from their own file (soldier_pacific.glb), the rest from soldier.glb
    const src = soldierAsset(soldierVariant(faction)) ?? soldierAsset()!;
    const inner = cloneSkinned(src.scene) as Group;
    inner.rotation.y = Math.PI; // the glTF faces +Z; the game's soldier faces -Z
    this.root.add(inner);
    this.root.add(this.gun);
    inner.traverse((o) => {
      if ((o as Bone).isBone) this.bones[o.name] = o as Bone;
    });
    this.upper = this.bones.chest ?? inner;
    if (!handFrames) handFrames = computeHandFrames(inner);
    this.mixer = new AnimationMixer(inner);
    for (const clip of src.animations as AnimationClip[]) {
      const a = this.mixer.clipAction(clip);
      if (clip.name === 'death') {
        a.setLoop(LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      a.play();
      a.setEffectiveWeight(0);
      this.actions[clip.name] = a;
    }
    this.dress(inner, faction, look, cls);
    // One skeleton for all the soldier's skinned parts (body, kit, helmet, pack): the loader gives each
    // part its own copy, which means one bone texture and one bone-matrix update per part per frame.
    let shared: Skeleton | null = null;
    inner.traverse((o) => {
      const m = o as SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      if (!shared) {
        shared = m.skeleton;
        return;
      }
      const a = m.skeleton.bones, b = (shared as Skeleton).bones;
      if (a.length === b.length && a.every((bone, i) => bone === b[i]) && m.skeleton.boneInverses.every((inv, i) => inv.equals((shared as Skeleton).boneInverses[i]))) {
        m.skeleton = shared;
      }
    });
    if (!fp) {
      // Every man a little different: a mix of the face shape keys (tools/blender/soldier.py face_shapes)
      // and +-2 % in height (within the head hit sphere, so aiming is unaffected).
      const r = (a: number, b: number): number => a + Math.random() * (b - a);
      const face: Record<string, number> = {
        jaw_wide: r(-0.7, 1), face_long: r(-0.7, 1), nose_big: r(-0.6, 1), brow_heavy: r(0, 1), cheeks_full: r(-0.8, 1), ears_out: r(0, 1),
      };
      inner.traverse((o) => {
        const m = o as SkinnedMesh;
        if (!m.morphTargetDictionary || !m.morphTargetInfluences) return;
        for (const [k, i] of Object.entries(m.morphTargetDictionary)) m.morphTargetInfluences[i] = face[k] ?? 0;
      });
      this.root.scale.setScalar(r(0.98, 1.02));
    }
    if (fp) {
      this.actions.idle?.setEffectiveWeight(1);
      this.mixer.update(0);
      // A rifleman stands bladed: chest turned so the left shoulder leads, left shoulder pushed forward.
      // Without it the fore-end is 0.70 m from the left shoulder and the arm (0.54 m to the wrist) falls
      // short, leaving the hand beside the rifle. With it the support hand closes round the fore-end.
      this.turnAboutUp(this.bones.chest, -0.45);
      this.turnAboutUp(this.bones.shoulderL, -0.4);
    }
  }

  /** Turns a bone about the soldier's vertical axis (in its parent's frame). */
  private turnAboutUp(bone: Bone | undefined, angle: number): void {
    if (!bone?.parent) return;
    this.root.updateMatrixWorld(true);
    const inv = bone.parent.getWorldQuaternion(new Quaternion()).invert();
    const up = new Vector3(0, 1, 0).applyQuaternion(this.root.getWorldQuaternion(new Quaternion())).applyQuaternion(inv);
    bone.quaternion.premultiply(new Quaternion().setFromAxisAngle(up, angle));
    bone.updateMatrixWorld(true);
  }

  /**
   * First-person arms: hands to the given handle points. With `gunQuat` (the weapon's world rotation)
   * the hands close round the grip and fore-end; without it (items) only the wrists are placed.
   */
  fpReach(right: Vector3, left: Vector3 | null, gunQuat?: Quaternion, pistol = false): void {
    this.root.updateMatrixWorld(true);
    const pole = (x: number): Vector3 => this.root.localToWorld(new Vector3(x, 1.0, 0.25));
    this.hold(right, left, gunQuat ?? null, pistol, pole(0.7), pole(-0.7));
  }

  // scratch for hold() and placeWeapon(), reused every time the soldier is animated
  private readonly _dT = new Vector3();
  private readonly _nT = new Vector3();
  private readonly _wrist = new Vector3();
  private readonly _fore = new Vector3();
  private readonly _elbowPos = new Vector3();
  private readonly _chest = new Vector3();
  private readonly _grip = new Vector3();
  private readonly _support = new Vector3();
  private readonly _poleR = new Vector3();
  private readonly _poleL = new Vector3();
  private readonly _gunQ = new Quaternion();

  /** Two-bone IK for both arms, then the hands closed round their handles. */
  private hold(right: Vector3, left: Vector3 | null, gunQuat: Quaternion | null, pistol: boolean, poleR: Vector3, poleL: Vector3): void {
    const B = this.bones;
    const arm = (side: 'L' | 'R', target: Vector3, pole: Vector3): void => {
      const up = B[`upperarm${side}`], lo = B[`forearm${side}`], hand = B[`hand${side}`];
      if (!up || !lo || !hand) return;
      const f = handFrames?.[side];
      if (!gunQuat || !f) {
        twoBoneIK(up, lo, hand, target, pole);
        return;
      }
      const h = HOLD[`${pistol ? 'pistol' : 'rifle'}${side}`];
      const dT = this._dT.copy(h.d).normalize().applyQuaternion(gunQuat), nT = this._nT.copy(h.n).normalize().applyQuaternion(gunQuat);
      const wrist = this._wrist.copy(target).addScaledVector(dT, -HANDLE_D).addScaledVector(nT, -HANDLE_N);
      twoBoneIK(up, lo, hand, wrist, pole);
      // Keep the wrist close to straight: a hand turned far from its forearm twists the skin. The
      // knuckle direction leans toward the forearm's, then the arm is solved again for that hand.
      const fore = hand.getWorldPosition(this._fore).sub(lo.getWorldPosition(this._elbowPos)).normalize();
      dT.lerp(fore, WRIST_STRAIGHT).normalize();
      nT.addScaledVector(dT, -nT.dot(dT)).normalize();
      wrist.copy(target).addScaledVector(dT, -HANDLE_D).addScaledVector(nT, -HANDLE_N);
      twoBoneIK(up, lo, hand, wrist, pole);
      orientBone(hand, f, dT, nT);
    };
    arm('R', right, poleR);
    if (left) arm('L', left, poleL);
  }

  /** Country uniform colours, kit, headgear and insignia (division patch, rank by infantry class). */
  private dress(inner: Group, faction: Faction, look: SoldierLook, cls: number): void {
    // the soldier variant of the team in this battle (sim/nations.ts): pl, de (1939), us, de44 (1944), jp, usmc (1943)
    const v = soldierVariant(faction);
    const uni = pickIndex(uniformsFor(faction), look.uniform).color;
    const hg = pickIndex(headgearFor(faction), look.headgear);
    const colours: Record<string, number> = { uniform: uni, skin: pickIndex(FACES, look.face).skin, ...VARIANT_COLOURS[v] };
    const helmet = { pl: 'helmet_wz31', de: 'helmet_m35', us: 'helmet_m1', de44: 'helmet_m42', su: 'helmet_ssh40', jp: 'helmet_t90', usmc: 'helmet_m1', uk: 'helmet_brodie', dak: hg.kind === 'pithDAK' ? 'helmet_tropen' : 'helmet_dak' }[v];
    const helmetOn = hg.kind.startsWith('helmet') || hg.kind === 'pithDAK';
    const net = helmetOn && !!hg.foliage && (v === 'us' || v === 'de44' || v === 'jp' || v === 'usmc' || v === 'uk' || v === 'dak');
    const cover = helmetOn && !!hg.cover && v === 'usmc';
    const usPack = v === 'us' || v === 'usmc';
    // rank by class (InfantryClass: 1-3 PFC / Gefreiter, 3 Obergefreiter for Germany, 6 squad leader); the 29th Division's patch, and its
    // NCOs' horizontal stripe on the back of the helmet
    const nco = cls === 6;
    const shown = new Set<string>([
      'body', `${v}_kit`,
      ...(helmetOn ? [helmet] : []),
      ...(net ? [`${helmet}_net`] : []),
      ...(cover ? ['helmet_m1_cover'] : []),
      ...(v === 'pl' && hg.kind === 'capPL' ? ['cap_pl'] : []),
      ...(v === 'de' && hg.kind === 'capDE' ? ['cap_de'] : []),
      ...(v === 'su' && hg.kind === 'capSU' ? ['cap_su'] : []),
      // the tropical side cap is the M34's cut in olive cotton: the same mesh, tinted with the tunic
      ...(v === 'dak' && hg.kind === 'capDAK' ? ['cap_de'] : []),
      // the Red Army man's veshchmeshok and rolled greatcoat (pack_su); his canteen hangs on the belt (su_kit)
      ...(look.equipment.pack ? [usPack ? 'pack_us' : v === 'su' ? 'pack_su' : v === 'uk' ? 'pack_uk' : 'pack'] : []),
      ...(look.equipment.breadBag && !usPack && v !== 'su' && v !== 'uk' ? ['breadbag'] : []),
      ...(v === 'us' ? ['us_patch29', ...(nco ? ['us_rank_ssgt', 'helmet_m1_nco'] : cls >= 1 && cls <= 3 ? ['us_rank_pfc'] : [])] : []),
      ...(v === 'de44' ? (nco ? ['de44_rank_uffz'] : cls === 3 ? ['de44_rank_ogefr'] : cls >= 1 && cls <= 2 ? ['de44_rank_gefr'] : []) : []),
      ...(v === 'dak' ? (nco ? ['dak_rank_uffz'] : cls === 3 ? ['dak_rank_ogefr'] : cls >= 1 && cls <= 2 ? ['dak_rank_gefr'] : []) : []),
      // the 51st (Highland) Division's sign on both sleeves; the Bren No. 1 a lance corporal, the section commander a corporal
      ...(v === 'uk' ? ['uk_patch_hd', ...(nco ? ['uk_rank_cpl'] : cls === 2 ? ['uk_rank_lcpl'] : [])] : []),
      // Marines: sergeant's three chevrons, PFC's one; SNLF: the petty officer's and the senior seaman's sleeve patches
      ...(v === 'usmc' ? (nco ? ['usmc_rank_sgt'] : cls >= 2 && cls <= 3 ? ['usmc_rank_pfc'] : []) : []),
      ...(v === 'jp' ? (nco ? ['jp_rank_po'] : cls >= 2 && cls <= 3 ? ['jp_rank_sea'] : []) : []),
    ]);
    // The soldier file holds every nation's kit, headgear and levels of detail; the parts this man never shows
    // leave his figure (below), or each would still have its matrices updated every frame he is animated.
    const drop: Mesh[] = [];
    const paint = (m: Mesh): void => {
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const out = mats.map((mm) => {
        const std = mm as MeshStandardMaterial;
        // 'uniform.de', 'uniform.pl': per-nation textured variants of the same tintable material
        const base = std.name.split('.')[0];
        return colours[base] !== undefined ? tinted(std, colours[base]) : std;
      });
      m.material = Array.isArray(m.material) ? out : out[0];
    };
    inner.traverse((o) => {
      const m = o as SkinnedMesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.frustumCulled = false;
      const n = m.name;
      if (this.fp) {
        m.visible = n.startsWith('fp_arms');
        m.castShadow = false;
        if (m.visible) paint(m);
        else drop.push(m);
        return;
      }
      const lod = /^lod([12])_([a-z0-9]+)(?:_\d+)?$/.exec(n);
      if (lod) {
        m.visible = false;
        if (lod[2] === v) this.detail[Number(lod[1])].push(m);
      } else {
        let on = false;
        for (const b of shown) if (isPart(n, b)) on = true;
        m.visible = on;
        if (on && (isPart(n, 'body') || isPart(n, `${v}_kit`))) this.detail[0].push(m);
      }
      // straps, badges and the canteen: sub-pixel beyond the far detail distance
      const part = /^(helmet|cap|breadbag).*_(\d+)$/.exec(n);
      const small = /^(us_patch|us_rank|de44_rank|usmc_rank|jp_rank|dak_rank|uk_patch|uk_rank|helmet_m1_nco|helmet_m1_off)/.test(n);
      if (m.visible && ((part && Number(part[2]) > 1) || small)) this.accessories.push(m);
      // the figure's shadow: the far body and the larger kit (see setShadows)
      const big = (part && Number(part[2]) === 1) || n === 'pack' || isPart(n, 'pack_us') || isPart(n, 'pack_su') || isPart(n, 'pack_uk');
      if ((lod && lod[1] === '2' && lod[2] === v) || (m.visible && big && !small)) this.shadowCasters.add(m);
      // kept: shown now, or one of his own levels of detail (switched by setDetail; lod2 also casts his shadow)
      if (m.visible || (lod && lod[2] === v)) paint(m);
      else drop.push(m);
    });
    for (const m of drop) m.removeFromParent();
    // A living figure is culled with a sphere round its middle (2.2 m: any pose, prone included) instead of
    // being drawn behind the camera too; the skinned geometry's own bounds do not follow the bones. The
    // ragdoll turns culling off (the body can slide away from the root) until the body is frozen.
    this.root.updateMatrixWorld(true);
    const mid = this.root.localToWorld(new Vector3(0, 0.9, 0));
    const scale = new Vector3();
    inner.traverse((o) => {
      const sm = o as SkinnedMesh;
      if (this.fp || !sm.isSkinnedMesh) return;
      sm.getWorldScale(scale);
      sm.boundingSphere = new Sphere(sm.worldToLocal(mid.clone()), 2.2 / Math.max(1e-3, Math.min(scale.x, scale.y, scale.z)));
      sm.frustumCulled = true;
      this.culled.push(sm);
    });
  }

  /** Meshes that cast the figure's shadow once setShadows is used (with the weapon). */
  private readonly shadowCasters = new Set<Mesh>();
  /** setShadows has been called: the far body stands in for the figure in the shadow map. */
  private proxied = false;
  private shadowOn = true;

  /**
   * Shadows on or off. The shadow is cast by the far body (lod2, 2 400 triangles in one draw call) with the
   * helmet, pack and weapon, whatever level is shown: the same silhouette on the ground as the full figure's
   * (40 000 triangles in 19 calls). Below level 2 the far body is drawn only into the shadow map (SHADOW_LAYER).
   */
  setShadows(on: boolean): void {
    if (this.fp) return;
    this.proxied = true;
    this.shadowOn = on;
    const gun = new Set<Object3D>();
    this.gun.traverse((o) => gun.add(o));
    this.root.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh) m.castShadow = on && (this.shadowCasters.has(m) || gun.has(m));
    });
    this.placeProxy();
  }

  private placeProxy(): void {
    if (!this.proxied) return;
    const far = this.level >= 2;
    for (const m of this.detail[2]) {
      m.visible = far || this.shadowOn;
      if (far) m.layers.set(0);
      else m.layers.set(SHADOW_LAYER);
    }
  }

  /** Small kit parts hidden at the farthest level of detail. */
  private readonly accessories: Mesh[] = [];
  /** Skinned meshes culled by their sphere while the man is alive. */
  private readonly culled: SkinnedMesh[] = [];

  /** Meshes of each level of detail: 0 full (body and the nation's uniform and kit), 1 and 2 simplified. */
  private readonly detail: Mesh[][] = [[], [], []];
  private level = 0;

  /** Switches the level of detail (0 near, 1 middle distance, 2 far). Helmets and packs stay as they are. */
  setDetail(level: number): void {
    if (this.fp || level === this.level || !this.detail[1].length) return;
    this.level = level;
    const body = Math.min(level, 2);
    this.detail.forEach((list, i) => {
      for (const m of list) m.visible = i === body;
    });
    // level 3 (far): level 2 without the small kit parts and the weapon's sights
    for (const m of this.accessories) m.visible = level < 3;
    this.showSights();
    this.placeProxy();
  }

  private showSights(): void {
    this.weapon?.low.traverse((o) => {
      if ((o as Mesh).isMesh && o.name.startsWith('sights')) o.visible = this.level < 3;
    });
  }

  /** The skinned figure and its bones (and the marks on them); the weapon is apart, in `gun`. */
  get figure(): Object3D {
    return this.root.children[0];
  }

  /**
   * The figure in its current pose at the far level of detail, baked to one static world-space geometry
   * (for bodies at rest, see bodyBatch.ts). The level of detail shown is left as it was.
   */
  bakeFar(): BufferGeometry | null {
    if (this.fp) return null;
    const prev = this.level;
    this.setDetail(2);
    const shown = this.figure.visible;
    this.figure.visible = true;
    const g = bakeFigure(this.figure);
    this.figure.visible = shown;
    this.setDetail(prev);
    return g;
  }

  setWeapon(id: string, _len: number): void {
    this.shoulderFired = SHOULDER_FIRED.has(id);
    if (this.weapon) this.gun.remove(this.weapon.low);
    this.weapon = weaponModel(id);
    if (this.weapon) this.gun.add(this.weapon.low);
    this.showSights();
  }

  /** Standing at ease with the weapon at the low ready (menus). */
  restPose(): void {
    this.animate(0.016, 0, 'stand', -0.35, true, 0, false);
  }

  /**
   * Starts the ragdoll from the pose of the moment: the body falls under the hit's impulse and its own
   * momentum, collides with the terrain and the collision boxes, and the weapon drops from the hands.
   */
  startRagdoll(hit: DeathHit, vel: Vector3, col: CollisionWorld): void {
    if (this.ragdoll || this.fp) return;
    this.dead = true;
    for (const sm of this.culled) sm.frustumCulled = false;
    this.root.updateMatrixWorld(true);
    this.saved = Object.values(this.bones).map((b) => ({ b, p: b.position.clone(), q: b.quaternion.clone() }));
    const wm = this.weapon;
    this.ragdoll = new Ragdoll(this.bones, wm ? this.gun : null, wm ? { muzzle: wm.points.muzzle, length: wm.length } : null, col, vel, hit);
  }

  /** Advances the body after death (does nothing once it has come to rest). */
  stepRagdoll(dt: number, lod: number): void {
    this.ragdoll?.update(dt, lod);
  }

  get ragdolling(): boolean {
    return this.ragdoll !== null;
  }

  animate(dt: number, speed: number, stance: 'stand' | 'crouch' | 'prone', aimPitch: number, alive: boolean, _deathT: number, sprint: boolean): void {
    const A = this.actions;
    const set = (name: string, w: number): void => {
      const a = A[name];
      if (a) a.setEffectiveWeight(w);
    };
    if (!alive && this.ragdoll) return; // the ragdoll owns the skeleton
    if (alive && this.ragdoll) {
      // back from the dead (online respawn of a puppet): the animation takes the skeleton back
      for (const s of this.saved) {
        s.b.position.copy(s.p);
        s.b.quaternion.copy(s.q);
      }
      this.ragdoll = null;
      this.saved = [];
    }
    if (!alive) {
      if (!this.dead) {
        this.dead = true;
        for (const k in A) set(k, 0);
        A.death?.reset().play();
        set('death', 1);
      }
      A.death && (A.death.paused = false);
      this.mixer.update(dt);
      this.placeWeapon(aimPitch, false, true);
      return;
    }
    this.dead = false;
    const s = speed;
    const crouch = stance === 'crouch';
    const w: Record<string, number> = { idle: 0, walk: 0, run: 0, sprint: 0, crouch_idle: 0, crouch_walk: 0, prone_idle: 0, prone_crawl: 0 };
    if (stance === 'prone' && A.prone_idle) {
      w.prone_idle = clamp(1 - s / 0.15, 0, 1);
      w.prone_crawl = 1 - w.prone_idle;
    } else if (crouch) {
      w.crouch_idle = clamp(1 - s / 0.4, 0, 1);
      w.crouch_walk = 1 - w.crouch_idle;
    } else {
      w.idle = clamp(1 - s / 0.6, 0, 1);
      const mv = 1 - w.idle;
      const tri = (x: number, a: number, b: number, c: number): number => (x <= a || x >= c ? 0 : x < b ? (x - a) / (b - a) : (c - x) / (c - b));
      const N = NATURAL;
      let walk = s < N.walk ? 1 : tri(s, 0, N.walk, N.run);
      let run = tri(s, N.walk, N.run, N.sprint);
      let spr = s >= N.sprint || sprint ? 1 : clamp((s - N.run) / (N.sprint - N.run), 0, 1);
      if (sprint) {
        walk = 0;
        run *= 0.3;
      }
      const sum = walk + run + spr || 1;
      w.walk = (mv * walk) / sum;
      w.run = (mv * run) / sum;
      w.sprint = (mv * spr) / sum;
    }
    // Phase-synchronised locomotion: one cycle per distance the blended clips cover.
    let dist = 0, wsum = 0;
    for (const k of ['walk', 'run', 'sprint', 'crouch_walk', 'prone_crawl']) {
      const a = A[k];
      if (!a || w[k] <= 0) continue;
      dist += w[k] * NATURAL[k] * a.getClip().duration;
      wsum += w[k];
    }
    if (wsum > 0) this.phase = (this.phase + (dt * s) / (dist / wsum)) % 1;
    this.idleT += dt;
    for (const k in w) {
      const a = A[k];
      if (!a) continue;
      a.paused = true;
      a.time = k.endsWith('idle') ? this.idleT % a.getClip().duration : this.phase * a.getClip().duration;
      set(k, w[k]);
    }
    set('death', 0);
    this.mixer.update(0);
    if (this.ride) this.seat(this.ride.footL, this.ride.footR);
    this.placeWeapon(aimPitch, sprint, false);
  }

  /** Astride a horse: each leg from the hip to its stirrup, the knee forward and out over the saddle flap. */
  private seat(footL: Vector3, footR: Vector3): void {
    const B = this.bones;
    this.root.updateMatrixWorld(true);
    for (const [side, foot, x] of [['L', footL, -1], ['R', footR, 1]] as const) {
      const th = B[`thigh${side}`], sh = B[`shin${side}`], ft = B[`foot${side}`];
      if (!th || !sh || !ft) continue;
      const hip = th.getWorldPosition(new Vector3());
      const pole = this.root.localToWorld(new Vector3(x * 0.55, this.root.worldToLocal(hip.clone()).y + 0.05, -0.9));
      twoBoneIK(th, sh, ft, foot, pole);
    }
  }

  /** Reloading, working the bolt or throwing a grenade: set each frame by the owner before animate(). */
  setAction(kind: HandAction, t: number, bolt: boolean): void {
    this.act.kind = kind;
    this.act.t = clamp(t, 0, 1);
    this.act.bolt = bolt;
  }

  /** Weapon in front of the chest, pitched with the aim; hands on it by IK. */
  private placeWeapon(aimPitch: number, sprint: boolean, dead: boolean): void {
    const chest = this.bones.chest;
    const wm = this.weapon;
    if (!chest || !wm) return;
    this.root.updateMatrixWorld(true);
    const p = chest.getWorldPosition(this._chest);
    this.root.worldToLocal(p);
    if (dead) {
      this.gun.position.set(p.x + 0.25, Math.max(0.05, p.y - 0.2), p.z);
      this.gun.rotation.set(0, 0.9, Math.PI / 2);
      return;
    }
    const pistol = wm.length < 0.6;
    if (this.shoulderFired) {
      // The tube lies on top of the right shoulder beside the head (bore about 0.085 m above the trigger grip),
      // most of it sticking out behind; carried there too on the move, muzzle a little up.
      this.gun.position.set(p.x + SHOULDER_TUBE.x, p.y + SHOULDER_TUBE.y + Math.sin(aimPitch) * 0.06, p.z + SHOULDER_TUBE.z);
      this.gun.rotation.set(sprint ? 0.25 : aimPitch, 0, 0);
    } else if (sprint) {
      this.gun.position.set(p.x + 0.05, p.y - 0.05, p.z - 0.25);
      this.gun.rotation.set(0.5, 0.9, 0.2);
    } else {
      this.gun.position.set(p.x + 0.11, p.y + 0.05 + Math.sin(aimPitch) * 0.1, p.z - (pistol ? 0.38 : 0.22));
      this.gun.rotation.set(aimPitch, 0, 0);
    }
    const act: HandAction = sprint ? 'none' : this.act.kind, t = this.act.t;
    // The weapon comes down and cants while the right hand reloads; it drops to the left hand for a throw.
    const env = act === 'reload' ? smooth01(Math.min(t, 1 - t) / 0.12) : act === 'throw' ? smooth01(Math.min(t, 1 - t) / 0.15) : 0;
    if (env > 0) {
      const down = act === 'throw' ? 0.9 : 0.4;
      this.gun.rotation.set(aimPitch * (1 - env) - down * env, act === 'throw' ? -0.3 * env : 0.2 * env, act === 'throw' ? 0 : -0.5 * env);
      this.gun.position.y -= (act === 'throw' ? 0.12 : 0.07) * env;
      this.gun.position.z += 0.06 * env;
    }
    if (!this.ik) return;
    this.gun.updateMatrixWorld(true);
    const grip = this.gun.localToWorld(this._grip.copy(wm.points.grip));
    const support = this.gun.localToWorld(pistol ? this._support.copy(wm.points.grip).add(PISTOL_SUPPORT) : this._support.copy(wm.points.support));
    const poleR = this.root.localToWorld(this._poleR.set(0.6, p.y - 0.45, p.z + 0.05));
    const poleL = this.root.localToWorld(this._poleL.set(-0.6, p.y - 0.45, p.z + 0.05));
    const right = act === 'none' ? grip : this.handPath(act, t, grip, p, pistol);
    this.hold(right, support, this.gun.getWorldQuaternion(this._gunQ), pistol, poleR, poleL);
  }

  /**
   * Where the right hand is during a reload, a bolt cycle or a throw (world space). Key points on the weapon
   * (bolt, magazine well, the top of the receiver) and on the body (the pouches on the belt, behind the
   * head), joined with eased moves. Bolt-action reload: open the bolt, fetch a stripper clip from the
   * pouch, press the rounds in, close the bolt. Magazine weapons: out with the empty, a fresh one from the
   * pouch, in, cock. After each bolt-action shot: up, back, forward, down.
   */
  private handPath(act: HandAction, t: number, grip: Vector3, chest: Vector3, pistol: boolean): Vector3 {
    const ej = this.weapon!.points.ejection;
    const onGun = (x: number, y: number, z: number): Vector3 => this.gun.localToWorld(ej.clone().add(new Vector3(x, y, z)));
    const onBody = (x: number, y: number, z: number): Vector3 => this.root.localToWorld(new Vector3(chest.x + x, chest.y + y, chest.z + z));
    let keys: [number, Vector3][];
    if (act === 'bolt') {
      const b0 = onGun(0.05, 0.015, 0.02), b1 = onGun(0.05, 0.03, 0.12);
      keys = [[0, grip], [0.2, b0], [0.45, b1], [0.7, b0], [0.9, grip], [1, grip]];
    } else if (act === 'throw') {
      keys = [[0, grip], [0.3, onBody(0.24, 0.38, 0.22)], [0.55, onBody(0.16, 0.42, -0.45)], [0.78, onBody(0.12, -0.05, -0.32)], [1, grip]];
    } else if (this.act.bolt && !pistol) {
      const b0 = onGun(0.05, 0.015, 0.02), b1 = onGun(0.05, 0.03, 0.12);
      const pouch = onBody(0.14, -0.2, -0.19), clip = onGun(0, 0.1, 0.03), press = onGun(0, 0.045, 0.03);
      keys = [[0, grip], [0.1, b0], [0.18, b1], [0.36, pouch], [0.5, clip], [0.6, press], [0.66, clip], [0.72, press], [0.8, b1], [0.86, b0], [0.95, grip], [1, grip]];
    } else {
      const well = onGun(0, -0.09, 0.06), pouch = onBody(0.13, -0.2, -0.19), cock = onGun(-0.04, 0.03, 0.06);
      keys = [[0, grip], [0.15, well], [0.22, onGun(0.05, -0.25, 0.1)], [0.42, pouch], [0.62, well], [0.7, onGun(0, -0.06, 0.06)], [0.82, cock], [0.95, grip], [1, grip]];
    }
    for (let i = 0; i + 1 < keys.length; i++) {
      const [t0, a] = keys[i], [t1, b] = keys[i + 1];
      if (t <= t1) return a.clone().lerp(b, smooth01((t - t0) / Math.max(1e-6, t1 - t0)));
    }
    return grip;
  }
}
