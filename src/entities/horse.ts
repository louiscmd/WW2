// Rideable cavalry horse (Polish side). The authored model is public/models/animals/horse_pl.glb (contract in
// docs/ASSET_PIPELINE.md: +Y up, facing -Z, metres, origin on the ground between the hooves; a skinned armature
// with the clips idle / walk / trot / canter / gallop / death; empties SADDLE, STIRRUP_L, STIRRUP_R, REINS,
// CAMERA_FP; 'hitBoxes' JSON on the root). Until it has loaded (or if it is missing) a simple procedural horse
// stands in, with the same seat, stirrups and hit boxes.
//
// The rider stays an ordinary Soldier (he can be shot off; he can fire a pistol, sub-machine gun or carbine
// from the saddle with much less accuracy): his position is pinned to the saddle each frame (pinRider).
import {
  AnimationAction, AnimationClip, AnimationMixer, BoxGeometry, CylinderGeometry, Euler, Group, LoopOnce, Material, Mesh, MeshStandardMaterial, Object3D,
  Quaternion, SkinnedMesh, Sphere, SphereGeometry, Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { audio, safeSound } from '../core/audio';
import { clamp } from '../core/math';
import { blastDamage, Faction, impactDamage, Munition } from '../sim/ballistics';
import { applyGenericDamage } from '../sim/infantry';
import {
  effectiveGait, GAIT_SPEED, GAITS, Gait, gaitForSpeed, HORSE_PL, HorseDrive, HorseGround, HorseInput, horseZone, HorseSpec, newHorseDrive, stepHorse, ZONE_DAMAGE,
} from '../sim/horses';
import { mat } from '../world/assets';
import type { Soldier } from './soldier';
import type { BattleContext, Combatant, EntityHit, HitResponse } from './types';
import { HitBox, rayBoxes } from './vehicleUtil';

let nextId = 60000;

/** Height of the rider's hip joints above his feet when standing: his position is the saddle seat minus this. */
export const RIDER_HIP = 0.9;
/** Horses are not drawn beyond this distance (m); their animation stops beyond ANIM_DISTANCE. Beyond LOD_DISTANCE
 *  the reduced model (horse_pl_lod1.glb, same rig) is drawn, and beyond SHADOW_DISTANCE it casts no shadow. */
const DRAW_DISTANCE = 450;
const ANIM_DISTANCE = 160;
const LOD_DISTANCE = 50;
const SHADOW_DISTANCE = 80;

// ---- The authored model ----------------------------------------------------------------------
interface HorseAsset { scene: Group; animations: AnimationClip[]; lod?: Group }
const assets = new Map<string, HorseAsset>();
let loading: Promise<void> | null = null;

/** Loads the animal models listed in public/models/animals/index.json (once). Horses made before it finishes
 *  switch to the authored model when it arrives. */
export function loadHorseModels(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    let ids: string[] = [];
    try {
      const r = await fetch('/models/animals/index.json');
      if (r.ok) ids = ((await r.json()) as { ids?: string[] }).ids ?? [];
    } catch {
      ids = [];
    }
    const loader = new GLTFLoader();
    await Promise.all(ids.map(async (id) => {
      try {
        const g = await loader.loadAsync(`/models/animals/${id}.glb`);
        // the far level of detail is optional
        const lod = await loader.loadAsync(`/models/animals/${id}_lod1.glb`).then((l) => l.scene as Group).catch(() => undefined);
        assets.set(id, { scene: g.scene as Group, animations: g.animations, lod });
      } catch (e) {
        console.warn('animal model failed', id, e);
      }
    }));
  })();
  return loading;
}

/** Coat colours of troop horses (bay, dark bay, chestnut, brown). */
const COATS = [0x634330, 0x45301f, 0x7a4f33, 0x58402e, 0x37271b];

/** Hit boxes the model carries as its root's 'hitBoxes' extra: [{zone, c, h}] (half extents) or [{zone, c, size}]. */
export function parseHorseHitBoxes(v: unknown): HitBox[] | null {
  let list: unknown = v;
  if (typeof v === 'string') {
    try {
      list = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(list)) return null;
  const out: HitBox[] = [];
  for (const b of list as { zone?: unknown; c?: unknown; h?: unknown; size?: unknown }[]) {
    const c = b.c as number[] | undefined;
    const h = (b.h as number[] | undefined) ?? (Array.isArray(b.size) ? (b.size as number[]).map((x) => x / 2) : undefined);
    if (typeof b.zone !== 'string' || !Array.isArray(c) || !Array.isArray(h) || c.length !== 3 || h.length !== 3) continue;
    if (![...c, ...h].every((x) => typeof x === 'number' && isFinite(x))) continue;
    out.push({ zone: b.zone, c: new Vector3(c[0], c[1], c[2]), h: new Vector3(Math.abs(h[0]), Math.abs(h[1]), Math.abs(h[2])) });
  }
  return out.length ? out : null;
}

/** Stand-in hit boxes for a 1.6 m horse (model frame: facing -Z). */
function defaultBoxes(): HitBox[] {
  const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
  return [
    { zone: 'body', c: v(0, 1.2, 0.05), h: v(0.32, 0.34, 0.8) },
    { zone: 'neck', c: v(0, 1.55, -0.85), h: v(0.14, 0.3, 0.22) },
    { zone: 'head', c: v(0, 1.72, -1.2), h: v(0.11, 0.15, 0.3) },
    { zone: 'leg_FL', c: v(-0.18, 0.45, -0.6), h: v(0.07, 0.45, 0.08) },
    { zone: 'leg_FR', c: v(0.18, 0.45, -0.6), h: v(0.07, 0.45, 0.08) },
    { zone: 'leg_HL', c: v(-0.18, 0.45, 0.65), h: v(0.08, 0.45, 0.1) },
    { zone: 'leg_HR', c: v(0.18, 0.45, 0.65), h: v(0.08, 0.45, 0.1) },
  ];
}

/** A horse lying on its side (either side): the barrel, neck and head close to the ground. */
const DEAD_BOXES: HitBox[] = [
  { zone: 'body', c: new Vector3(0, 0.36, 0.1), h: new Vector3(0.75, 0.36, 0.85) },
  { zone: 'neck', c: new Vector3(0, 0.25, -1.0), h: new Vector3(0.6, 0.25, 0.3) },
];

/** Rider points of the stand-in horse (model frame). */
const DEFAULT_POINTS = {
  SADDLE: new Vector3(0, 1.62, 0.02),
  STIRRUP_L: new Vector3(-0.3, 0.98, -0.02),
  STIRRUP_R: new Vector3(0.3, 0.98, -0.02),
  REINS: new Vector3(0, 1.78, -0.42),
  CAMERA_FP: new Vector3(0, 2.32, 0.0),
};
type PointName = keyof typeof DEFAULT_POINTS;

/** Leg phase offsets of each gait (FL, FR, HL, HR) for the stand-in's legs. */
const LEG_PHASE: Record<Gait, [number, number, number, number]> = {
  idle: [0, 0, 0, 0], walk: [0, 0.5, 0.75, 0.25], trot: [0, 0.5, 0.5, 0], canter: [0.3, 0.6, 0, 0.3], gallop: [0.5, 0.6, 0, 0.1],
};
/** Strides per metre... cycle length of each gait (m per stride cycle). */
const STRIDE: Record<Gait, number> = { idle: 1, walk: 1.6, trot: 2.6, canter: 3.4, gallop: 5.5 };

export class Horse implements Combatant {
  readonly id = nextId++;
  readonly kind = 'horse' as const;
  faction: Faction;
  name: string;
  tag?: string;
  alive = true;
  readonly spec: HorseSpec;
  readonly pos = new Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  readonly quat = new Quaternion();
  readonly drive: HorseDrive = newHorseDrive();
  readonly input: HorseInput = { gait: 'idle', turn: 0, gallop: false };
  health: number;
  /** The man in the saddle (the player or an AI soldier), or null. */
  rider: Soldier | null = null;
  readonly model = new Group();
  readonly center = new Vector3();
  readonly boundRadius = 1.6;
  lastAttacker: Combatant | null = null;
  lastHitTime = -99;
  diedAt = -1;
  /** Online: a puppet of a horse simulated on another machine. */
  remote = false;
  /** Tied at a hitching line (the slot index), or -1. */
  hitch = -1;
  /** Coat index (COATS), the same on every machine. */
  readonly coat: number;
  private boxes: HitBox[] = defaultBoxes();
  private points = new Map<PointName, Object3D>();
  private mixer: AnimationMixer | null = null;
  private actions: Partial<Record<Gait | 'death', AnimationAction>> = {};
  /** The locomotion clip being shown and the crossfade weights. */
  private clip: Gait = 'idle';
  private readonly wts: Record<Gait, number> = { idle: 1, walk: 0, trot: 0, canter: 0, gallop: 0 };
  /** Full-detail and far-detail meshes of the authored model. */
  private near: Mesh[] = [];
  private far: Mesh[] = [];
  private lodFar = false;
  private shadows = true;
  private legs: Object3D[] = [];
  private neck: Object3D | null = null;
  private body: Group | null = null;
  private phase = 0;
  private deathT = 0;
  /** Distance from the camera (set each frame). */
  viewD = 0;
  /** Seconds since anyone sat on it. */
  idleT = 0;
  private stepAcc = 0;

  constructor(spec: HorseSpec = HORSE_PL, faction: Faction = spec.side, coat = Math.floor(Math.random() * COATS.length)) {
    this.spec = spec;
    this.faction = faction;
    this.name = spec.name;
    this.health = spec.health;
    this.coat = ((coat % COATS.length) + COATS.length) % COATS.length;
    if (!this.useAuthored()) {
      this.buildStandIn();
      void loadHorseModels().then(() => {
        if (this.mixer) return;
        this.useAuthored();
      });
    }
  }

  // -------------------------------------------------------------------------------------------
  // Model
  // -------------------------------------------------------------------------------------------
  private useAuthored(): boolean {
    const a = assets.get(this.spec.id);
    if (!a) return false;
    const inner = cloneSkinned(a.scene) as Group;
    for (const c of [...this.model.children]) this.model.remove(c);
    this.legs = [];
    this.neck = null;
    this.body = null;
    this.points.clear();
    const tint = COATS[this.coat];
    let boxes: HitBox[] | null = null;
    let coatMat: Material | null = null;
    // the coat varies from horse to horse: materials named coat / hide / horse are tinted (one clone per horse)
    const tintOne = (mm: Material): Material => {
      const std = mm as MeshStandardMaterial;
      if (!std.isMeshStandardMaterial || !/coat|hide|horse|body/i.test(std.name)) return mm;
      if (!coatMat) {
        const c = std.clone();
        c.color.setHex(tint);
        c.roughness = Math.max(c.roughness, 0.68);
        coatMat = c;
      }
      return coatMat;
    };
    const setUp = (m: Mesh): void => {
      m.castShadow = true;
      m.receiveShadow = true;
      // skinned: the bones move it out of its bind-pose bounds, so it gets a sphere that holds every pose
      // (lying dead included) and stays culled out of view
      const sm = m as SkinnedMesh;
      if (sm.isSkinnedMesh) {
        sm.boundingSphere = new Sphere(new Vector3(0, 1.0, 0), 2.9);
        m.frustumCulled = true;
      } else m.frustumCulled = false;
      m.material = Array.isArray(m.material) ? m.material.map(tintOne) : tintOne(m.material);
    };
    this.near = [];
    this.far = [];
    let skel: SkinnedMesh | null = null;
    inner.traverse((o) => {
      if (!boxes && o.userData?.hitBoxes) boxes = parseHorseHitBoxes(o.userData.hitBoxes);
      for (const n of Object.keys(DEFAULT_POINTS) as PointName[]) if (o.name === n || o.name.startsWith(`${n}_`) || o.name.startsWith(`${n}.`)) this.points.set(n, o);
      const m = o as Mesh;
      if (!m.isMesh) return;
      setUp(m);
      this.near.push(m);
      if (!skel && (m as SkinnedMesh).isSkinnedMesh) skel = m as SkinnedMesh;
    });
    // the far level of detail: its mesh bound to this horse's skeleton (the same rig, the same joint order)
    const main = skel as SkinnedMesh | null;
    if (a.lod && main) {
      const lodScene = cloneSkinned(a.lod) as Group;
      lodScene.traverse((o) => {
        const sm = o as SkinnedMesh;
        if (!sm.isSkinnedMesh) return;
        const names = sm.skeleton.bones.map((bn) => bn.name);
        if (names.length !== main.skeleton.bones.length || names.some((n, i) => main.skeleton.bones[i].name !== n)) return;
        this.far.push(sm);
      });
      for (const sm of this.far as SkinnedMesh[]) {
        sm.removeFromParent();
        main.parent?.add(sm);
        sm.position.copy(main.position);
        sm.quaternion.copy(main.quaternion);
        sm.scale.copy(main.scale);
        sm.bind(main.skeleton, sm.bindMatrix);
        setUp(sm);
        sm.visible = false;
      }
    }
    this.lodFar = false;
    this.shadows = true;
    if (boxes) this.boxes = boxes;
    this.model.add(inner);
    this.mixer = new AnimationMixer(inner);
    this.actions = {};
    for (const clip of a.animations) {
      const name = clip.name.toLowerCase();
      const k = (GAITS as readonly string[]).includes(name) || name === 'death' ? (name as Gait | 'death') : null;
      if (!k) continue;
      const act = this.mixer.clipAction(clip);
      if (k === 'death') {
        act.setLoop(LoopOnce, 1);
        act.clampWhenFinished = true;
      } else act.play();
      act.setEffectiveWeight(k === 'idle' ? 1 : 0);
      this.actions[k] = act;
    }
    if (!this.alive) this.playDeath(true);
    this.syncModel();
    return true;
  }

  private buildStandIn(): void {
    const coat = mat(COATS[this.coat], { roughness: 0.75 });
    const dark = mat(0x1c1410, { roughness: 0.9 });
    const leather = mat(0x3a2414, { roughness: 0.7 });
    const blanket = mat(0x5d5a3c, { roughness: 1 });
    const steel = mat(0x5a5a55, { metalness: 0.6, roughness: 0.4 });
    const body = new Group();
    this.body = body;
    this.model.add(body);
    const add = (g: BoxGeometry | CylinderGeometry | SphereGeometry, m: MeshStandardMaterial, x: number, y: number, z: number, parent: Object3D = body): Mesh => {
      const mesh = new Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const barrel = add(new SphereGeometry(0.5, 14, 10), coat, 0, 1.2, 0.05);
    barrel.scale.set(0.62, 0.68, 1.65);
    // neck and head
    const neck = new Group();
    neck.position.set(0, 1.38, -0.7);
    body.add(neck);
    this.neck = neck;
    const nk = add(new BoxGeometry(0.24, 0.62, 0.32), coat, 0, 0.25, -0.12, neck);
    nk.rotation.x = -0.55;
    const head = add(new BoxGeometry(0.2, 0.22, 0.55), coat, 0, 0.45, -0.5, neck);
    head.rotation.x = 0.55;
    add(new BoxGeometry(0.05, 0.36, 0.06), dark, 0, 0.42, -0.08, neck).rotation.x = -0.55; // mane
    for (const sx of [-1, 1]) add(new BoxGeometry(0.04, 0.1, 0.03), coat, sx * 0.07, 0.62, -0.32, neck); // ears
    // tail
    const tail = add(new BoxGeometry(0.08, 0.6, 0.1), dark, 0, 1.0, 0.92);
    tail.rotation.x = 0.35;
    // legs: a pivot at the shoulder / hip, the hoof at the ground
    for (const [x, z] of [[-0.17, -0.6], [0.17, -0.6], [-0.17, 0.65], [0.17, 0.65]]) {
      const pivot = new Group();
      pivot.position.set(x, 1.0, z);
      body.add(pivot);
      add(new CylinderGeometry(0.075, 0.05, 0.95, 6), coat, 0, -0.47, 0, pivot);
      add(new CylinderGeometry(0.06, 0.07, 0.07, 6), dark, 0, -0.965, 0, pivot);
      this.legs.push(pivot);
    }
    // saddle, blanket roll, saddlebags, carbine scabbard, stirrups
    add(new BoxGeometry(0.5, 0.05, 0.7), blanket, 0, 1.54, 0.03);
    add(new BoxGeometry(0.36, 0.1, 0.52), leather, 0, 1.6, 0.02);
    add(new BoxGeometry(0.32, 0.12, 0.08), leather, 0, 1.68, -0.24); // pommel
    add(new BoxGeometry(0.32, 0.1, 0.08), leather, 0, 1.66, 0.28); // cantle
    const roll = add(new CylinderGeometry(0.08, 0.08, 0.6, 8), blanket, 0, 1.66, 0.42);
    roll.rotation.z = Math.PI / 2;
    for (const sx of [-1, 1]) {
      add(new BoxGeometry(0.1, 0.22, 0.26), leather, sx * 0.3, 1.42, 0.45); // saddlebags
      add(new BoxGeometry(0.02, 0.6, 0.02), leather, sx * 0.3, 1.28, 0.0); // stirrup leathers
      add(new BoxGeometry(0.1, 0.03, 0.06), steel, sx * 0.3, 0.97, -0.02); // stirrups
    }
    const scab = add(new BoxGeometry(0.06, 0.08, 0.85), leather, 0.33, 1.25, 0.35); // carbine scabbard, right side
    scab.rotation.x = -0.5;
    this.syncModel();
  }

  /** Detail by distance from the camera. */
  setViewDistance(d: number): void {
    this.viewD = d;
    this.model.visible = d < DRAW_DISTANCE;
    const far = this.far.length > 0 && d > LOD_DISTANCE;
    if (far !== this.lodFar) {
      this.lodFar = far;
      for (const m of this.near) m.visible = !far;
      for (const m of this.far) m.visible = far;
    }
    const sh = d < SHADOW_DISTANCE;
    if (sh !== this.shadows) {
      this.shadows = sh;
      for (const m of this.near) m.castShadow = sh;
      for (const m of this.far) m.castShadow = sh;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Placement and rider points
  // -------------------------------------------------------------------------------------------
  place(x: number, z: number, yaw: number, ctx: { world: { col: { heightAt(x: number, z: number): number } } }): void {
    this.pos.set(x, ctx.world.col.heightAt(x, z), z);
    this.yaw = yaw;
    this.syncModel();
  }

  forward(out = new Vector3()): Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** World position of a rider point (from the model's empty, else the stand-in's). */
  point(name: PointName, out = new Vector3()): Vector3 {
    const o = this.points.get(name);
    if (o && this.alive) {
      o.updateWorldMatrix(true, false);
      return o.getWorldPosition(out);
    }
    return out.copy(DEFAULT_POINTS[name]).applyQuaternion(this.quat).add(this.pos);
  }

  /** The rider's feet. */
  stirrups(l: Vector3, r: Vector3): void {
    this.point('STIRRUP_L', l);
    this.point('STIRRUP_R', r);
  }

  /** Puts the rider in the saddle: hips on the seat, moving with the horse. */
  pinRider(s: Soldier): void {
    this.point('SADDLE', s.pos);
    s.pos.y -= RIDER_HIP;
    const f = this.forward();
    s.vel.set(f.x * this.drive.speed, 0, f.z * this.drive.speed);
    s.onGround = true;
  }

  /** The rider's eye (first-person camera). */
  eye(out = new Vector3()): Vector3 {
    return this.point('CAMERA_FP', out);
  }

  get gait(): Gait {
    return effectiveGait(this.drive, this.input);
  }

  // -------------------------------------------------------------------------------------------
  // Update
  // -------------------------------------------------------------------------------------------
  update(dt: number, ctx: BattleContext): void {
    if (this.rider && (!this.rider.alive || this.rider.mount !== this)) {
      if (this.rider.mount === this) this.rider.mount = null;
      this.rider = null;
    }
    this.idleT = this.rider ? 0 : this.idleT + dt;
    if (!this.alive) {
      this.deathT += dt;
      this.animate(dt);
      this.syncModel();
      return;
    }
    if (this.remote) {
      this.animate(dt);
      this.syncModel();
      if (this.rider) this.pinRider(this.rider);
      return;
    }
    if (!this.rider) {
      this.input.gait = 'idle';
      this.input.turn = 0;
      this.input.gallop = false;
    }
    const col = ctx.world.col, t = ctx.world.terrain;
    const moving = this.drive.speed > 0.01 || this.input.gait !== 'idle' || Math.abs(this.drive.yawRate) > 0.01 || this.input.turn !== 0;
    if (moving) {
      const fwd = this.forward();
      const half = this.spec.length * 0.4;
      const hF = col.groundAt(this.pos.x + fwd.x * half, this.pos.z + fwd.z * half, this.pos.y + 1.2, 0.2);
      const hB = col.groundAt(this.pos.x - fwd.x * half, this.pos.z - fwd.z * half, this.pos.y + 1.2, 0.2);
      const slope = clamp((hF - hB) / (2 * half), -1.5, 1.5);
      const surf = t.surface(this.pos.x, this.pos.z, this.pos.y);
      const ground: HorseGround = surf === 'road' || surf === 'concrete' ? 'road' : surf === 'sand' ? 'sand' : surf === 'forest' ? 'forest' : surf === 'mud' ? 'mud' : 'field';
      stepHorse(this.spec, this.drive, this.input, ground, slope, dt);
      const newYaw = this.yaw + this.drive.yawRate * dt;
      const nx = this.pos.x - Math.sin(newYaw) * this.drive.speed * dt;
      const nz = this.pos.z - Math.cos(newYaw) * this.drive.speed * dt;
      if (this.blocked(nx, nz, newYaw, ctx)) {
        // a horse refuses a wall, a house or deep water: it stops (and can still turn on the spot)
        if (this.drive.speed > 6) safeSound(() => audio.impact(this.center, false));
        this.drive.speed = 0;
        // (already wedged with the nose in a corner: it may turn either way to get out)
        if (!this.blocked(this.pos.x, this.pos.z, newYaw, ctx) || this.blocked(this.pos.x, this.pos.z, this.yaw, ctx)) this.yaw = newYaw;
      } else {
        this.pos.x = nx;
        this.pos.z = nz;
        this.yaw = newYaw;
      }
      this.pos.x = clamp(this.pos.x, t.minX + 8, t.maxX - 8);
      this.pos.z = clamp(this.pos.z, t.minZ + 8, t.maxZ - 8);
      const f2 = this.forward();
      const gF = col.groundAt(this.pos.x + f2.x * half, this.pos.z + f2.z * half, this.pos.y + 1.2, 0.2);
      const gB = col.groundAt(this.pos.x - f2.x * half, this.pos.z - f2.z * half, this.pos.y + 1.2, 0.2);
      const gy = col.groundAt(this.pos.x, this.pos.z, this.pos.y + 1.2, 0.25);
      this.pos.y += (Math.max(gy, (gF + gB) / 2) - this.pos.y) * Math.min(1, dt * 12);
      this.pitch += (Math.atan2(gF - gB, 2 * half) * 0.8 - this.pitch) * Math.min(1, dt * 6);
      // leaning into a turn (the sideways pull of the curve), a little less than the full angle
      const lean = clamp(Math.atan2(this.drive.speed * this.drive.yawRate, 9.81) * 0.7, -0.22, 0.22);
      this.roll += (lean - this.roll) * Math.min(1, dt * 5);
      // hoofbeats
      this.stepAcc += this.drive.speed * dt;
      const stride = STRIDE[this.gait] / 2;
      if (this.stepAcc > stride && this.viewD < 120) {
        this.stepAcc = 0;
        safeSound(() => audio.footstep(surf === 'road' || surf === 'concrete' ? 'concrete' : surf, this.pos, 1.3 + this.drive.speed * 0.1));
      }
    }
    this.animate(dt);
    this.syncModel();
    if (this.rider) this.pinRider(this.rider);
  }

  /** No way through: a wall or building, a vehicle, or water too deep to wade (over 1.2 m). */
  private blocked(nx: number, nz: number, yaw: number, ctx: BattleContext): boolean {
    const w = ctx.world, col = w.col;
    const f = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
    const nose = { x: nx + f.x * this.spec.length * 0.45, z: nz + f.z * this.spec.length * 0.45 };
    if (w.insideBuilding(nose.x, nose.z, 0.2) || w.insideBuilding(nx, nz, 0.2)) return true;
    if (col.groundAt(nose.x, nose.z, this.pos.y + 1.2) < w.terrain.waterLevel - 1.2) return true;
    const g = col.groundAt(nx, nz, this.pos.y + 1.2);
    if (col.overlapsFootprint(nx, nz, this.spec.width / 2, this.spec.length / 2, yaw, g + 0.55, g + 1.9, true)) return true;
    for (const c of ctx.combatants()) {
      if (c.kind !== 'tank' && c.kind !== 'vehicle') continue;
      const o = c as unknown as { pos: Vector3; spec: { length: number } };
      const d = Math.hypot(o.pos.x - nx, o.pos.z - nz);
      if (d < (this.spec.length + o.spec.length) * 0.4 && d < Math.hypot(o.pos.x - this.pos.x, o.pos.z - this.pos.z)) return true;
    }
    return false;
  }

  private animate(dt: number): void {
    if (this.viewD > ANIM_DISTANCE && this.alive) return;
    const v = Math.abs(this.drive.speed);
    if (this.mixer) {
      if (this.alive) {
        // one locomotion clip at a time (the gait the horse goes at), played at the rate that matches the ground
        // covered so the hooves do not slide; a short crossfade between gaits, the new one picked up in step
        let want = gaitForSpeed(this.gait, v, this.clip);
        if (!this.actions[want]) want = this.actions.idle ? 'idle' : want;
        if (want !== this.clip) {
          const from = this.actions[this.clip], to = this.actions[want];
          if (from && to && this.clip !== 'idle' && want !== 'idle') {
            const df = from.getClip().duration, dt2 = to.getClip().duration;
            if (df > 0 && dt2 > 0) to.time = ((from.time % df) / df) * dt2;
          }
          this.clip = want;
        }
        const fade = Math.min(1, dt / 0.22);
        for (const g of GAITS) {
          const act = this.actions[g];
          if (!act) continue;
          this.wts[g] = g === this.clip ? Math.min(1, this.wts[g] + fade) : Math.max(0, this.wts[g] - fade);
          act.setEffectiveWeight(this.wts[g]);
          if (g === this.clip) act.timeScale = g === 'idle' ? 1 : clamp(v / GAIT_SPEED[g], 0.35, 1.8);
        }
      }
      this.mixer.update(dt);
      return;
    }
    // stand-in: swinging legs, nodding head; on its side when dead
    if (!this.alive) {
      const k = Math.min(1, this.deathT / 1.1);
      if (this.body) {
        this.body.rotation.z = k * k * (Math.PI / 2) * 0.96;
        this.body.position.set(k * 0.5, -k * 0.62, 0);
      }
      for (const l of this.legs) l.rotation.x *= 0.9;
      return;
    }
    const g = this.gait;
    this.phase = (this.phase + (v * dt) / STRIDE[v < 0.05 ? 'idle' : g === 'idle' ? 'walk' : g]) % 1;
    const amp = v < 0.05 ? 0 : g === 'walk' ? 0.35 : g === 'trot' ? 0.5 : 0.75;
    const ph = LEG_PHASE[g === 'idle' ? 'walk' : g];
    this.legs.forEach((l, i) => {
      l.rotation.x = Math.sin((this.phase + ph[i]) * Math.PI * 2) * amp;
    });
    if (this.neck) this.neck.rotation.x = Math.sin(this.phase * Math.PI * 4) * (g === 'gallop' || g === 'canter' ? 0.12 : 0.05) + (v < 0.05 ? 0.15 : 0);
  }

  private syncModel(): void {
    this.quat.setFromEuler(new Euler(this.pitch, this.yaw, this.roll, 'YXZ'));
    this.model.position.copy(this.pos);
    this.model.quaternion.copy(this.quat);
    this.center.copy(this.pos).setY(this.pos.y + (this.alive ? 1.15 : 0.4));
  }

  // -------------------------------------------------------------------------------------------
  // Riders
  // -------------------------------------------------------------------------------------------
  /** Puts a soldier in the saddle. */
  mount(s: Soldier): boolean {
    if (!this.alive || this.rider || s.mount || !s.alive || s.inVehicle) return false;
    this.rider = s;
    s.mount = this;
    s.setStance('stand');
    s.aiming = false;
    this.hitch = -1;
    this.drive.speed = 0;
    this.input.gait = 'idle';
    this.pinRider(s);
    return true;
  }

  /** The rider gets down on the left (near) side, or wherever there is room. Returns false if he cannot. */
  dismount(ctx: BattleContext): boolean {
    const s = this.rider;
    if (!s) return false;
    const col = ctx.world.col;
    const right = { x: Math.cos(this.yaw), z: -Math.sin(this.yaw) };
    const f = this.forward();
    for (const [side, back] of [[-1, 0], [1, 0], [-1, 1.2], [1, 1.2], [0, 2.2]]) {
      const x = this.pos.x + right.x * side * 0.95 - f.x * back, z = this.pos.z + right.z * side * 0.95 - f.z * back;
      const y = col.groundAt(x, z, this.pos.y + 1.5);
      if (ctx.world.insideBuilding(x, z) || y < ctx.world.terrain.waterLevel - 1.0) continue;
      if (col.overlapsFootprint(x, z, 0.3, 0.3, 0, y + 0.3, y + 1.7, true)) continue;
      this.release(s);
      s.pos.set(x, y, z);
      s.vel.set(0, 0, 0);
      s.onGround = true;
      return true;
    }
    return false;
  }

  private release(s: Soldier): void {
    if (s.mount === this) s.mount = null;
    this.rider = null;
    this.input.gait = 'idle';
    this.input.turn = 0;
    this.input.gallop = false;
  }

  // -------------------------------------------------------------------------------------------
  // Damage
  // -------------------------------------------------------------------------------------------
  raycast(origin: Vector3, dir: Vector3, maxDist: number): EntityHit | null {
    // a dead horse lying on its side still stops bullets (cover)
    const hits = rayBoxes(this.alive ? this.boxes : DEAD_BOXES, this.pos, this.quat, origin, dir, maxDist);
    if (!hits.length) return null;
    const h = hits[0];
    return { t: h.t, point: origin.clone().addScaledVector(dir, h.t), normal: h.nLocal.clone().applyQuaternion(this.quat), zone: h.zone };
  }

  onProjectile(hit: EntityHit, m: Munition, velocity: Vector3, source: Combatant | null, ctx: BattleContext): HitResponse {
    if (!this.alive) return { stop: true };
    if (source && source !== this) this.lastAttacker = source;
    this.lastHitTime = ctx.time;
    const zone = horseZone(hit.zone);
    ctx.effects.blood(hit.point);
    let dmg = impactDamage(m, velocity.length()) * ZONE_DAMAGE[zone];
    if (m.explosiveKg > 0) dmg += 200;
    if (zone === 'leg' && dmg > 20) this.drive.lame = true;
    this.health -= dmg;
    if (this.health <= 0) {
      this.kill(source, ctx);
      return { stop: true, feedback: 'Horse down' };
    }
    // a rifle round goes through a leg or the neck; the body stops it
    if ((zone === 'leg' || zone === 'neck') && m.diameterMm < 15) return { stop: false, velocity: velocity.clone().multiplyScalar(0.55) };
    return { stop: true, feedback: 'Horse hit' };
  }

  onBlast(center: Vector3, explosiveKg: number, source: Combatant | null, ctx: BattleContext): void {
    if (!this.alive) return;
    const dmg = blastDamage(explosiveKg, Math.max(0, center.distanceTo(this.center) - 0.5));
    if (dmg <= 0) return;
    if (source && source !== this) this.lastAttacker = source;
    this.lastHitTime = ctx.time;
    this.health -= dmg * 1.1;
    if (this.health <= 0) this.kill(source, ctx);
  }

  /** The horse falls: it lies on its side for the rest of the battle; the rider is thrown. */
  kill(killer: Combatant | null, ctx: BattleContext): void {
    if (!this.alive) return;
    this.alive = false;
    this.health = 0;
    this.diedAt = ctx.time;
    this.deathT = 0;
    const speed = this.drive.speed;
    this.drive.speed = 0;
    this.drive.yawRate = 0;
    this.roll = 0;
    this.playDeath(false);
    this.syncModel();
    const s = this.rider;
    if (s) this.throwRider(s, speed, killer, ctx);
  }

  /** Online: the horse died on the machine that simulates it. */
  killRemote(): void {
    if (!this.alive) return;
    this.alive = false;
    this.health = 0;
    this.deathT = 0;
    this.drive.speed = 0;
    this.playDeath(false);
    if (this.rider && this.rider.mount === this) this.rider.mount = null;
    this.rider = null;
  }

  /** The rider is thrown clear as the horse goes down: hurt by the fall, worse the faster it was going. */
  private throwRider(s: Soldier, speed: number, killer: Combatant | null, ctx: BattleContext): void {
    this.release(s);
    const f = this.forward(), side = Math.random() < 0.5 ? -1 : 1;
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    s.vel.set(f.x * speed * 0.7 + right.x * side * 1.5, 1.5, f.z * speed * 0.7 + right.z * side * 1.5);
    s.onGround = false;
    if (s.remote || (ctx.ownsDamage && !ctx.ownsDamage(s))) return;
    applyGenericDamage(s.injury, 6 + speed * speed * 0.35);
    if (s.injury.dead && s.alive) s.die(killer, 'thrown from his horse', ctx, { dir: s.vel.clone().normalize(), impulse: 1.5 + speed * 0.2, zone: 'none' });
    else if (s.alive) s.setStance('prone'); // knocked down
  }

  private playDeath(instant: boolean): void {
    const d = this.actions.death;
    if (!d || !this.mixer) return;
    for (const g of GAITS) this.actions[g]?.setEffectiveWeight(0);
    d.reset().play();
    d.setEffectiveWeight(1);
    if (instant) d.time = d.getClip().duration;
  }
}
