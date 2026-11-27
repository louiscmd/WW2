// Skinned, animated soldier built from public/models/soldier.glb (tools/blender/soldier.py).
// - Locomotion: idle, walk, run, sprint and the crouch clips are blended by speed and kept in phase. The
//   cycle advances by the distance actually covered (each clip knows how far one cycle travels), so the
//   feet do not slide at any speed.
// - Arms: two-bone IK puts the right hand on the weapon's grip and the left hand on its fore-end; the
//   weapon follows the chest and the aim pitch.
// - Country: uniform, legwear, leather, helmet and kit meshes are chosen and tinted per soldier.
import {
  AnimationAction, AnimationClip, AnimationMixer, Bone, CylinderGeometry, Group, LoopOnce, Mesh, MeshStandardMaterial, Object3D, Quaternion,
  SkinnedMesh, Vector3,
} from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { clamp } from '../core/math';
import type { SoldierLook } from '../core/settings';
import { Faction } from '../sim/ballistics';
import { FACES, HEADGEAR, pickIndex, UNIFORMS } from '../sim/uniforms';
import { PALETTE } from '../world/assets';
import { soldierAsset, weaponModel, WeaponModel } from '../world/models';

/** Metres travelled per second by each clip at its natural rate (printed by the Blender script). */
const NATURAL: Record<string, number> = { walk: 1.132, run: 2.626, sprint: 3.686, crouch_walk: 0.868 };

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

/** Analytic two-bone IK: shoulder-elbow-wrist reach `target`, elbow bending toward `pole`. */
function twoBoneIK(upper: Bone, lower: Bone, hand: Bone, target: Vector3, pole: Vector3): void {
  const a = upper.getWorldPosition(new Vector3());
  const b = lower.getWorldPosition(new Vector3());
  const c = hand.getWorldPosition(new Vector3());
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
  const dir = target.clone().sub(a);
  const d = clamp(dir.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  dir.normalize();
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const n = pole.clone().sub(a);
  n.addScaledVector(dir, -n.dot(dir)).normalize();
  const elbow = a.clone().addScaledVector(dir, cosA * l1).addScaledVector(n, sinA * l1);
  aimBone(upper, lower, elbow);
  const hand2 = elbow.clone().addScaledVector(a.clone().addScaledVector(dir, d).sub(elbow).normalize(), l2);
  aimBone(lower, hand, hand2);
}

export class RiggedSoldier {
  readonly root = new Group();
  /** Holds the weapon; positioned from the chest each frame. */
  readonly gun = new Group();
  readonly upper: Object3D;
  private readonly mixer: AnimationMixer;
  private readonly actions: Record<string, AnimationAction> = {};
  private readonly bones: Record<string, Bone> = {};
  private weapon: WeaponModel | null = null;
  private phase = 0;
  private idleT = Math.random() * 2;
  private dead = false;
  /** Set by the owner: false skips IK (distant soldiers). */
  ik = true;

  /** fp: first-person arms only (the viewmodel). */
  constructor(faction: Faction, look: SoldierLook, private readonly fp = false) {
    const src = soldierAsset()!;
    const inner = cloneSkinned(src.scene) as Group;
    inner.rotation.y = Math.PI; // the glTF faces +Z; the game's soldier faces -Z
    this.root.add(inner);
    this.root.add(this.gun);
    inner.traverse((o) => {
      if ((o as Bone).isBone) this.bones[o.name] = o as Bone;
    });
    this.upper = this.bones.chest ?? inner;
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
    this.dress(inner, faction, look);
    if (fp) {
      this.actions.idle?.setEffectiveWeight(1);
      this.mixer.update(0);
    }
  }

  /** First person: hands onto the weapon (or the item) at these world points. */
  fpReach(right: Vector3, left: Vector3 | null): void {
    const B = this.bones;
    this.root.updateMatrixWorld(true);
    const pole = (x: number): Vector3 => this.root.localToWorld(new Vector3(x, 1.0, 0.25));
    if (B.upperarmR && B.forearmR && B.handR) twoBoneIK(B.upperarmR, B.forearmR, B.handR, right, pole(0.7));
    if (left && B.upperarmL && B.forearmL && B.handL) twoBoneIK(B.upperarmL, B.forearmL, B.handL, left, pole(-0.7));
  }

  /** Country uniform colours, kit and headgear. */
  private dress(inner: Group, faction: Faction, look: SoldierLook): void {
    const pl = faction === Faction.Poland;
    const uni = pickIndex(UNIFORMS[faction], look.uniform).color;
    const hg = pickIndex(HEADGEAR[faction], look.headgear);
    const colours: Record<string, number> = {
      uniform: uni, skin: pickIndex(FACES, look.face).skin,
      legwear: pl ? 0x5d5a3c : 0x17130f, boots: pl ? 0x3a2414 : 0x15110d,
      helmet: pl ? PALETTE.plHelmet : PALETTE.deHelmet, leather: pl ? 0x4a2e1a : 0x17140f,
      canvas: pl ? 0x6b6547 : 0x5d5c4b, metal_paint: pl ? 0x58593f : 0x4b5148,
    };
    inner.traverse((o) => {
      const m = o as SkinnedMesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.frustumCulled = false;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const out = mats.map((mm) => {
        const std = mm as MeshStandardMaterial;
        return colours[std.name] !== undefined ? tinted(std, colours[std.name]) : std;
      });
      m.material = Array.isArray(m.material) ? out : out[0];
      const n = m.name;
      if (this.fp) {
        m.visible = n.startsWith('fp_arms');
        m.castShadow = false;
        return;
      }
      if (n.startsWith('fp_arms')) m.visible = false;
      else if (n.startsWith('de_kit')) m.visible = !pl;
      else if (n.startsWith('pl_kit')) m.visible = pl;
      else if (n.startsWith('pack')) m.visible = look.equipment.pack;
      else if (n.startsWith('breadbag')) m.visible = look.equipment.breadBag;
      else if (n.startsWith('helmet_m35')) m.visible = !pl && hg.kind === 'helmetDE';
      else if (n.startsWith('helmet_wz31')) m.visible = pl && hg.kind === 'helmetPL';
    });
    // Field caps (not part of the authored kit yet): a simple cap on the head bone.
    if (hg.kind === 'capPL' || hg.kind === 'capDE') {
      const cap = new Mesh(new CylinderGeometry(0.095, 0.1, 0.07, 16), tinted(new MeshStandardMaterial({ name: 'cap', roughness: 0.9 }), uni));
      cap.position.set(0, 0.16, 0.0);
      this.bones.head?.add(cap);
    }
  }

  setWeapon(id: string, _len: number): void {
    if (this.weapon) this.gun.remove(this.weapon.low);
    this.weapon = weaponModel(id);
    if (this.weapon) this.gun.add(this.weapon.low);
  }

  /** Standing at ease with the weapon at the low ready (menus). */
  restPose(): void {
    this.animate(0.016, 0, 'stand', -0.35, true, 0, false);
  }

  animate(dt: number, speed: number, stance: 'stand' | 'crouch', aimPitch: number, alive: boolean, _deathT: number, sprint: boolean): void {
    const A = this.actions;
    const set = (name: string, w: number): void => {
      const a = A[name];
      if (a) a.setEffectiveWeight(w);
    };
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
    const w: Record<string, number> = { idle: 0, walk: 0, run: 0, sprint: 0, crouch_idle: 0, crouch_walk: 0 };
    if (crouch) {
      w.crouch_idle = clamp(1 - s / 0.4, 0, 1);
      w.crouch_walk = 1 - w.crouch_idle;
    } else {
      w.idle = clamp(1 - s / 0.6, 0, 1);
      const mv = 1 - w.idle;
      const tri = (x: number, a: number, b: number, c: number): number => (x <= a || x >= c ? 0 : x < b ? (x - a) / (b - a) : (c - x) / (c - b));
      let walk = s < 1.132 ? 1 : tri(s, 0, 1.132, 2.626);
      let run = tri(s, 1.132, 2.626, 3.686);
      let spr = s >= 3.686 || sprint ? 1 : clamp((s - 2.626) / (3.686 - 2.626), 0, 1);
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
    for (const k of ['walk', 'run', 'sprint', 'crouch_walk']) {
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
    this.placeWeapon(aimPitch, sprint, false);
  }

  /** Weapon in front of the chest, pitched with the aim; hands on it by IK. */
  private placeWeapon(aimPitch: number, sprint: boolean, dead: boolean): void {
    const chest = this.bones.chest;
    const wm = this.weapon;
    if (!chest || !wm) return;
    this.root.updateMatrixWorld(true);
    const p = chest.getWorldPosition(new Vector3());
    this.root.worldToLocal(p);
    if (dead) {
      this.gun.position.set(p.x + 0.25, Math.max(0.05, p.y - 0.2), p.z);
      this.gun.rotation.set(0, 0.9, Math.PI / 2);
      return;
    }
    const pistol = wm.length < 0.6;
    if (sprint) {
      this.gun.position.set(p.x + 0.05, p.y - 0.05, p.z - 0.25);
      this.gun.rotation.set(0.5, 0.9, 0.2);
    } else {
      this.gun.position.set(p.x + 0.11, p.y + 0.05 + Math.sin(aimPitch) * 0.1, p.z - (pistol ? 0.38 : 0.22));
      this.gun.rotation.set(aimPitch, 0, 0);
    }
    if (!this.ik) return;
    this.gun.updateMatrixWorld(true);
    const B = this.bones;
    const grip = this.gun.localToWorld(wm.points.grip.clone());
    const support = this.gun.localToWorld(pistol ? wm.points.grip.clone().add(new Vector3(-0.03, -0.01, 0.0)) : wm.points.support.clone());
    const side = (x: number): Vector3 => this.root.localToWorld(new Vector3(x, p.y - 0.45, p.z + 0.05));
    if (B.upperarmR && B.forearmR && B.handR) twoBoneIK(B.upperarmR, B.forearmR, B.handR, grip, side(0.6));
    if (B.upperarmL && B.forearmL && B.handL) twoBoneIK(B.upperarmL, B.forearmL, B.handL, support, side(-0.6));
  }
}
