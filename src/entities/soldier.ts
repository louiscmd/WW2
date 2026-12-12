// Infantry soldier: movement, weapons, injuries, hit zones and a low-poly procedurally animated model.
// The same class is driven by the player controller or by SoldierAI.
import {
  BoxGeometry, BufferGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D, SkinnedMesh, Sphere, SphereGeometry, Vector3,
} from 'three';
import { antiTankIssue, isAntiTankGrenade } from '../sim/atGrenade';
import { AMMO_PACK, CARRY, carriedKg, compatible, interchangeable, isSidearm, maxReserve, type Stack, trimToLimit } from '../sim/items';
import { audio, ShotKind } from '../core/audio';
import { settings, SoldierLook } from '../core/settings';
import { FACES, headgearFor, pickIndex, uniformsFor } from '../sim/uniforms';
import { profileOf } from '../sim/nations';
import { clamp, DEG, GRAVITY, lerp } from '../core/math';
import { blastDamage, Faction, findMunition, impactDamage, Munition, penetrateMaterial } from '../sim/ballistics';
import {
  applyGenericDamage, applyHit, bandage, BodyZone, CLASS_NAMES, crateOptions, DEFAULT_INJURY, findGrenade, findLoadout, findWeapon, InfantryClass, InjuryState, Loadout,
  medicTreat, moveSpeedFactor, newInjuryState, tickInjury, aimPenalty, addSuppression,
} from '../sim/infantry';
import { mat, PALETTE } from '../world/assets';
import type { BattleContext, BoatRide, Combatant, EntityHit, HitResponse } from './types';
import { soldierAsset, weaponModel } from '../world/models';
import { RiggedSoldier } from './riggedSoldier';
import { simplify } from './crowd';
import type { DeathHit } from './ragdoll';
import type { Horse } from './horse';
import { canFireMounted, MOUNTED_SPREAD } from '../sim/horses';
import { WeaponState } from './weapon';

/** Vertex clustering cell of a baked body (m). */
const BODY_CLUSTER_M = 0.035;

let nextId = 1;
const FORGIVING = { ...DEFAULT_INJURY, bleedFactor: 0.015 };
const SEVERE = { ...DEFAULT_INJURY, bleedFactor: 0.05, maxBleed: 5 };

export type Stance = 'stand' | 'crouch' | 'prone';

/** Equipment chosen at a supply crate. */
export interface EquipChoice {
  primary: string;
  secondary: string | null;
  /** Munition id for the primary weapon. */
  ammo: string;
  grenade: string;
  grenades: number;
  bandages: number;
  medKits: number;
  repairKits: number;
  binoculars: boolean;
}

export interface SoldierInput {
  forward: number;
  right: number;
  sprint: boolean;
  jump: boolean;
}

const SHOT_KIND: Record<string, ShotKind> = {
  rifle: 'rifle', sniper: 'rifle', pistol: 'pistol', smg: 'smg', lmg: 'mg', mg: 'mg', atRifle: 'atRifle',
};

const geo = {
  leg: new BoxGeometry(0.17, 0.86, 0.19).translate(0, -0.43, 0),
  boot: new BoxGeometry(0.17, 0.14, 0.28).translate(0, -0.86, 0.04),
  torso: new BoxGeometry(0.44, 0.6, 0.26),
  belt: new BoxGeometry(0.46, 0.08, 0.28),
  pouch: new BoxGeometry(0.1, 0.1, 0.06),
  arm: new BoxGeometry(0.11, 0.6, 0.12).translate(0, -0.28, 0),
  hand: new BoxGeometry(0.09, 0.1, 0.1).translate(0, -0.6, 0),
  head: new SphereGeometry(0.115, 10, 8),
  domePL: new SphereGeometry(0.15, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
  brimPL: new CylinderGeometry(0.175, 0.175, 0.02, 14),
  domeDE: new SphereGeometry(0.145, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
  skirtDE: new CylinderGeometry(0.15, 0.175, 0.08, 14, 1, true),
  stock: new BoxGeometry(0.06, 0.09, 0.75),
  barrel: new CylinderGeometry(0.012, 0.012, 0.5, 6).rotateX(Math.PI / 2),
  pack: new BoxGeometry(0.34, 0.36, 0.14),
  bag: new BoxGeometry(0.17, 0.2, 0.09),
  canister: new CylinderGeometry(0.055, 0.055, 0.26, 10),
  cross: new BoxGeometry(0.07, 0.07, 0.01),
  coat: new BoxGeometry(0.5, 0.5, 0.32).translate(0, -0.25, 0),
  moustache: new BoxGeometry(0.09, 0.02, 0.02),
  capBand: new CylinderGeometry(0.12, 0.12, 0.08, 12),
  capTop: new BoxGeometry(0.24, 0.05, 0.24),
  visor: new BoxGeometry(0.16, 0.02, 0.08),
  sideCap: new BoxGeometry(0.11, 0.09, 0.25),
  leaf: new BoxGeometry(0.09, 0.03, 0.06),
};

/** Varied but mostly regulation appearance for AI soldiers. */
export function randomLook(rng: () => number = Math.random): SoldierLook {
  const r = rng();
  return {
    uniform: r < 0.75 ? 0 : r < 0.95 ? 1 : 2,
    headgear: rng() < 0.12 ? 1 : rng() < 0.05 ? 2 : 0,
    equipment: { pack: rng() < 0.8, breadBag: true, gasMask: rng() < 0.9, medBag: false },
    face: Math.floor(rng() * FACES.length),
  };
}

class SoldierModel {
  readonly root = new Group();
  readonly hips = new Object3D();
  readonly upper = new Object3D();
  readonly legL: Object3D;
  readonly legR: Object3D;
  readonly armL: Object3D;
  readonly armR: Object3D;
  readonly gun = new Group();
  private phase = 0;

  constructor(faction: Faction, gunLength: number, look: SoldierLook) {
    // the model family of the team's nation (sim/nations.ts): the PL or DE body until a nation has its own
    const nat = profileOf(faction);
    const pl = nat.body !== 'DE';
    const uni = pickIndex(uniformsFor(faction), look.uniform);
    const hg = pickIndex(headgearFor(faction), look.headgear);
    const face = pickIndex(FACES, look.face);
    const uniform = mat(uni.color);
    const helmet = mat(nat.colours?.helmet ?? (pl ? PALETTE.plHelmet : PALETTE.deHelmet), { roughness: 0.6, metalness: 0.2 });
    const skin = mat(face.skin);
    const boots = mat(PALETTE.boots);
    const leather = mat(PALETTE.leather);
    const wood = mat(PALETTE.wood);
    const steel = mat(PALETTE.steel, { metalness: 0.6, roughness: 0.45 });
    const add = (parent: Object3D, g: BoxGeometry | SphereGeometry | CylinderGeometry, m: MeshStandardMaterial, x = 0, y = 0, z = 0): Mesh => {
      const mesh = new Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    this.root.rotation.order = 'YXZ';
    this.hips.position.y = 0.92;
    this.root.add(this.hips);
    const mkLeg = (x: number): Object3D => {
      const o = new Object3D();
      o.position.set(x, 0, 0);
      add(o, geo.leg, uniform);
      add(o, geo.boot, boots);
      this.hips.add(o);
      return o;
    };
    this.legL = mkLeg(-0.11);
    this.legR = mkLeg(0.11);
    this.hips.add(this.upper);
    add(this.upper, geo.torso, uniform, 0, 0.3, 0);
    add(this.upper, geo.belt, leather, 0, 0.02, 0);
    for (const px of [-0.15, -0.05, 0.05, 0.15]) add(this.upper, geo.pouch, leather, px, 0.06, -0.16);
    const eq = look.equipment;
    if (eq.pack) add(this.upper, geo.pack, pl ? mat(0x5a5634) : mat(0x4c4a3a), 0, 0.36, 0.2);
    if (eq.breadBag) add(this.upper, geo.bag, pl ? mat(0x6e6a48) : mat(0x6a6a58), -0.25, -0.04, 0.06);
    if (eq.gasMask) {
      if (pl) add(this.upper, geo.bag, mat(0x5c5a3c), 0.25, -0.02, 0.05);
      else add(this.upper, geo.canister, mat(0x4e5548, { metalness: 0.4 }), 0.12, 0.0, 0.17);
    }
    if (eq.medBag) {
      add(this.upper, geo.bag, mat(0xd8d2c2), -0.25, 0.1, -0.02);
      add(this.upper, geo.cross, mat(0xb3262b), -0.25, 0.1, -0.075);
    }
    if (uni.coat) add(this.hips, geo.coat, uniform, 0, 0.06, 0.02);
    add(this.upper, geo.head, skin, 0, 0.72, 0);
    if (face.moustache) add(this.upper, geo.moustache, mat(0x3a2c20), 0, 0.68, -0.11);
    if (hg.kind === 'helmetPL' || hg.kind === 'helmetUS' || hg.kind === 'helmetSU' || hg.kind === 'helmetJP' || hg.kind === 'helmetUK' || hg.kind === 'pithDAK') {
      add(this.upper, geo.domePL, helmet, 0, 0.75, 0);
      add(this.upper, geo.brimPL, helmet, 0, 0.75, 0);
    } else if (hg.kind === 'helmetDE' || hg.kind === 'helmetDAK') {
      add(this.upper, geo.domeDE, helmet, 0, 0.76, 0);
      add(this.upper, geo.skirtDE, helmet, 0, 0.73, 0.01);
    } else if (hg.kind === 'capPL') {
      add(this.upper, geo.capBand, uniform, 0, 0.8, 0);
      add(this.upper, geo.capTop, uniform, 0, 0.86, 0).rotation.y = Math.PI / 4;
      add(this.upper, geo.visor, mat(0x2a241c), 0, 0.79, -0.12);
    } else {
      add(this.upper, geo.sideCap, uniform, 0, 0.83, 0.01);
    }
    if (hg.foliage) {
      const leaf = mat(0x4f5f2e, { roughness: 1 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        add(this.upper, geo.leaf, leaf, Math.cos(a) * 0.13, 0.82 + (i % 2) * 0.04, Math.sin(a) * 0.13).rotation.set(i, i * 2, 0);
      }
    }
    const mkArm = (x: number): Object3D => {
      const o = new Object3D();
      o.position.set(x, 0.55, 0);
      add(o, geo.arm, uniform);
      add(o, geo.hand, skin);
      this.upper.add(o);
      return o;
    };
    this.armL = mkArm(-0.27);
    this.armR = mkArm(0.27);
    // Rifle held at the shoulder, pointing forward (-Z).
    this.gun.position.set(0.12, 0.5, -0.3);
    const stock = add(this.gun, geo.stock, wood);
    stock.scale.z = gunLength / 1.1;
    const barrel = add(this.gun, geo.barrel, steel, 0, 0.03, -0.35 * (gunLength / 1.1) - 0.2);
    barrel.scale.z = gunLength / 1.1;
    this.upper.add(this.gun);
  }

  private authored: Object3D | null = null;

  /** Shows the weapon: the authored model when there is one, otherwise the simple stand-in. */
  setWeapon(id: string, len: number): void {
    const [stock, barrel] = this.gun.children as Mesh[];
    if (this.authored) {
      this.gun.remove(this.authored);
      this.authored = null;
    }
    const wm = weaponModel(id);
    if (wm) {
      this.authored = wm.low;
      // Grip at the right hand, slightly behind the old stand-in's centre.
      wm.low.position.set(0, -0.05, 0.16);
      this.gun.add(wm.low);
    }
    if (stock) stock.visible = !wm;
    if (barrel) barrel.visible = !wm;
    if (stock) stock.scale.z = len / 1.1;
    if (barrel) {
      barrel.scale.z = len / 1.1;
      barrel.position.z = -0.35 * (len / 1.1) - 0.2;
    }
  }

  /** "Order arms": standing at ease, rifle upright at the right side (menus). */
  restPose(): void {
    this.hips.position.y = 0.92;
    this.legL.rotation.set(0, 0, 0.03);
    this.legR.rotation.set(0, 0, -0.03);
    this.upper.rotation.set(0, 0, 0);
    this.armR.rotation.set(0.05, 0, 0.12);
    this.armL.rotation.set(0.02, 0, -0.08);
    this.gun.rotation.set(Math.PI / 2, 0, 0);
    this.gun.position.set(0.36, -0.42, -0.1);
  }

  animate(dt: number, speed: number, stance: Stance, aimPitch: number, alive: boolean, deathT: number, sprint: boolean): void {
    if (!alive) {
      const t = clamp(deathT / 0.7, 0, 1);
      this.root.rotation.x = lerp(0, -Math.PI / 2 * 0.96, t * t);
      this.hips.position.y = lerp(0.92, 0.25, t);
      return;
    }
    this.phase += dt * speed * 2.4;
    const swing = Math.sin(this.phase) * clamp(speed / 4, 0, 1) * (sprint ? 0.8 : 0.55);
    if (stance === 'crouch') {
      this.hips.position.y = lerp(this.hips.position.y, 0.55, Math.min(1, dt * 10));
      this.legL.rotation.x = 1.25 + swing * 0.3;
      this.legR.rotation.x = -0.35 - swing * 0.3;
    } else {
      this.hips.position.y = lerp(this.hips.position.y, 0.92, Math.min(1, dt * 10));
      this.legL.rotation.x = swing;
      this.legR.rotation.x = -swing;
    }
    const pitch = sprint ? -0.5 : aimPitch;
    this.upper.rotation.x = pitch * 0.55;
    this.gun.rotation.x = pitch * 0.45 + (sprint ? -0.6 : 0);
    this.armR.rotation.set(1.2 + pitch * 0.45, 0, 0.25);
    this.armL.rotation.set(1.45 + pitch * 0.45, 0, -0.45);
  }
}

export class Soldier implements Combatant {
  readonly id = nextId++;
  readonly kind = 'soldier' as const;
  faction: Faction;
  cls: InfantryClass;
  loadout: Loadout;
  name: string;
  tag?: string;
  alive = true;
  isPlayer = false;
  squad = 0;
  /** Level of detail set by the battle (0 near the player .. 2 far): far soldiers animate less often. */
  lod = 0;
  private animAcc = 0;
  private animFrame = 0;
  private stepAcc = 0;
  /** Seconds spent in water too deep to stand in. */
  private wetFor = 0;
  /** Climbing over a low wall or sandbag line: start, landing, top of the obstacle, progress. */
  private vault: { from: Vector3; to: Vector3; top: number; t: number; dur: number } | null = null;

  private shadows = true;
  /** Online: a puppet of a soldier simulated on another machine (moved by the network). */
  remote = false;

  /** Turns the model's shadow casting on or off (distant soldiers skip the shadow pass). */
  castShadows(on: boolean): void {
    if (on === this.shadows) return;
    this.shadows = on;
    if (this.model instanceof RiggedSoldier) {
      this.model.setShadows(on);
      return;
    }
    this.model.root.traverse((o) => {
      if ((o as Mesh).isMesh) o.castShadow = on;
    });
  }

  get vaulting(): boolean {
    return this.vault !== null;
  }

  /**
   * Climbs over a low obstacle straight ahead (0.4-1.25 m high, up to about a metre thick) if there
   * is head room above it and ground to land on beyond it. Returns true if the climb started.
   */
  tryVault(dir: Vector3, ctx: BattleContext): boolean {
    if (this.vault || !this.onGround || this.busy > 0 || this.inVehicle || !this.alive) return false;
    const col = ctx.world.col;
    const d = new Vector3(dir.x, 0, dir.z);
    if (d.lengthSq() < 1e-6) return false;
    d.normalize();
    const f = this.pos;
    const low = col.raycast(new Vector3(f.x, f.y + 0.35, f.z), d, 0.9);
    if (!low || low.terrain || low.water) return false;
    // head and chest room over the obstacle (a firing slit or a window is not a way over)
    for (const h of [1.3, 1.6, 1.9]) if (col.raycast(new Vector3(f.x, f.y + h, f.z), d, low.distance + 1.4)) return false;
    const px = f.x + d.x * (low.distance + 0.12), pz = f.z + d.z * (low.distance + 0.12);
    const top = col.groundAt(px, pz, f.y + 1.3, 0.05);
    if (top - f.y < 0.4 || top - f.y > 1.25) return false;
    for (const ahead of [0.7, 1.0, 1.3]) {
      const lx = f.x + d.x * (low.distance + ahead), lz = f.z + d.z * (low.distance + ahead);
      const g = col.groundAt(lx, lz, top + 0.1);
      if (top - g < 0.3) continue; // still on top of it
      if (!col.lineOfSight(new Vector3(f.x, f.y + 1.3, f.z), new Vector3(lx, g + 1.0, lz))) return false;
      this.vault = { from: f.clone(), to: new Vector3(lx, g, lz), top, t: 0, dur: 0.7 + (top - f.y) * 0.35 };
      this.aiming = false;
      this.sprinting = false;
      return true;
    }
    return false;
  }

  readonly pos = new Vector3();
  readonly vel = new Vector3();
  /** Heading: forward = (-sin yaw, 0, -cos yaw). */
  yaw = 0;
  /** Look pitch, radians, up positive. */
  pitch = 0;
  stance: Stance = 'stand';
  sprinting = false;
  aiming = false;
  onGround = true;
  injury: InjuryState;
  weapons: WeaponState[] = [];
  weaponIndex = 0;
  bandages: number;
  medKits: number;
  repairKits: number;
  /** Grenade type and count carried. */
  grenadeId: string;
  grenades: number;
  /** Name of the last explosive this soldier set off (grenade or launcher round), for the kill card. */
  lastBlastWeapon = '';
  binoculars = false;
  /** Inventory slot in hand: 1 primary, 2 secondary, 3 grenade, 4 bandage, 5 medical/repair kit, 6 binoculars. */
  slot = 1;
  /** 0 = standing, 1 = crouched; eases between the two. */
  stanceBlend = 0;
  /** 0 standing or crouching, 1 lying prone (smoothed). */
  proneBlend = 0;
  private grenadeCooldown = 0;
  /** Time-limited actions (bandaging, healing) block shooting. */
  busy = 0;
  busyLabel = '';
  deathTime = 0;
  /** How the killing hit pushed the body (direction, impulse, zone); drives the ragdoll. */
  deathHit: DeathHit | null = null;
  /**
   * The weapon lying beside the body (the one in his hands when he fell, dropped by the ragdoll), or
   * another one left there in exchange; null once taken.
   */
  droppedWeapon: WeaponState | null = null;
  /** Everything of use was taken off the body (only an empty placeholder weapon remains). */
  stripped = false;
  /** The body has come to rest and costs nothing per frame: no simulation, matrix updates or bone uploads. */
  private frozen: { nodes: Object3D[]; skins: SkinnedMesh[] } | null = null;
  /** The frozen body baked to one static geometry (see bodyBatch.ts): undefined until tried. */
  private baked: BufferGeometry | null | undefined = undefined;
  lastHitTime = -99;
  lastDamageDir = new Vector3();
  /** Recent hits taken (newest last, at most 8): when, from which direction, how much health it cost. The HUD reads it. */
  readonly hitLog: { time: number; dir: Vector3; dmg: number; zone: string; blast: boolean }[] = [];
  inVehicle = false;
  /** Drawn as a distant impostor (crowd.ts): his figure is hidden and not animated. */
  impostor = false;
  /** Puts the figure back (set by the crowd while he is an impostor): called when he dies. */
  unimpostor: (() => void) | null = null;
  /** The horse he rides (horse.ts pins him to the saddle; he stays a combatant and can be shot off). */
  mount: Horse | null = null;
  /** In a landing craft's well (src/entities/boat.ts): the boat carries him, he does not walk. */
  boat: BoatRide | null = null;
  readonly model: SoldierModel | RiggedSoldier;
  readonly look: SoldierLook;
  readonly center = new Vector3();
  readonly boundRadius = 1.1;
  /** Recoil applied to the view (player) or aim (AI), decays each frame. */
  recoil = 0;
  private triggerHeldLast = false;

  constructor(faction: Faction, cls: InfantryClass, name?: string, look?: SoldierLook) {
    this.faction = faction;
    this.cls = cls;
    this.loadout = findLoadout(faction, cls);
    this.name = name ?? CLASS_NAMES[cls];
    this.injury = newInjuryState();
    this.weapons.push(new WeaponState(findWeapon(this.loadout.primary)));
    if (this.loadout.secondary) this.weapons.push(new WeaponState(findWeapon(this.loadout.secondary)));
    this.bandages = this.loadout.bandages;
    this.medKits = this.loadout.medKits;
    this.repairKits = this.loadout.repairKits;
    const opts = crateOptions(faction, cls);
    this.grenadeId = opts.grenades[0];
    this.grenades = Math.min(2, opts.maxGrenades);
    // Anti-tank riflemen carry one or two anti-tank bundles (geballte Ladung / wiązka granatów) in the grenade slot.
    const at = antiTankIssue(faction, cls);
    if (at) {
      this.grenadeId = at.id;
      this.grenades = at.count;
      trimToLimit(this);
    }
    this.binoculars = opts.binoculars;
    this.look = look ?? randomLook();
    if (cls === InfantryClass.Medic && !look) this.look.equipment.medBag = true;
    // The rigged, animated soldier when its model is loaded; the older box figure otherwise.
    this.model = soldierAsset() ? new RiggedSoldier(faction, this.look, false, cls) : new SoldierModel(faction, this.weapons[0].spec.lengthM, this.look);
    this.model.setWeapon(this.weapons[0].spec.id, this.weapons[0].spec.lengthM);
  }

  get weapon(): WeaponState {
    return this.weapons[this.weaponIndex];
  }

  /** Eye height above the feet, blended between stances (stand 1.64 m, crouch 1.08 m, prone 0.38 m). */
  get eyeHeight(): number {
    return 1.64 - 0.56 * this.stanceBlend - 0.7 * this.proneBlend;
  }

  /** Applies a supply-crate selection to this soldier's actual equipment. */
  equip(choice: EquipChoice): void {
    this.weapons = [new WeaponState(findWeapon(choice.primary))];
    if (choice.ammo) this.weapons[0].munition = findMunition(choice.ammo);
    if (choice.secondary) this.weapons.push(new WeaponState(findWeapon(choice.secondary)));
    this.weaponIndex = 0;
    this.slot = 1;
    this.grenadeId = choice.grenade;
    this.grenades = choice.grenades;
    this.bandages = choice.bandages;
    this.medKits = choice.medKits;
    this.repairKits = choice.repairKits;
    this.binoculars = choice.binoculars;
    this.model.setWeapon(this.weapons[0].spec.id, this.weapons[0].spec.lengthM);
  }

  /** Call after items were taken or put back: shows the weapon now in hand. */
  inventoryChanged(): void {
    if (this.weaponIndex >= this.weapons.length) this.weaponIndex = 0;
    if (this.slot <= 2) this.slot = this.weaponIndex + 1;
    this.aiming = false;
    this.model.setWeapon(this.weapon.spec.id, this.weapon.spec.lengthM);
  }

  /**
   * Takes the item in hand out of the inventory to drop it: the weapon (with its spare rounds, as
   * long as another weapon remains), one grenade, one dressing, one kit or the binoculars.
   */
  dropInHand(): Stack[] {
    const out: Stack[] = [];
    if (this.slot <= 2) {
      if (this.weapons.length <= 1) return out;
      const w = this.weapons[this.weaponIndex];
      out.push({ kind: 'weapon', id: w.spec.id, count: 1, full: 0 });
      const p = AMMO_PACK[w.munition.id];
      const packets = p ? Math.floor(w.reserve / p.rounds) : 0;
      if (packets > 0) out.push({ kind: 'ammo', id: w.munition.id, count: packets, full: 0 });
      this.weapons.splice(this.weaponIndex, 1);
      this.weaponIndex = 0;
      this.slot = 1;
      this.inventoryChanged();
    } else if (this.slot === 3 && this.grenades > 0) {
      out.push({ kind: 'grenade', id: this.grenadeId, count: 1, full: 0 });
      this.grenades--;
    } else if (this.slot === 4 && this.bandages > 0) {
      out.push({ kind: 'bandage', id: '', count: 1, full: 0 });
      this.bandages--;
    } else if (this.slot === 5 && (this.repairKits > 0 || this.medKits > 0)) {
      if (this.repairKits > 0) {
        out.push({ kind: 'repairkit', id: '', count: 1, full: 0 });
        this.repairKits--;
      } else {
        out.push({ kind: 'medkit', id: '', count: 1, full: 0 });
        this.medKits--;
      }
    } else if (this.slot === 6 && this.binoculars) {
      out.push({ kind: 'binoculars', id: '', count: 1, full: 0 });
      this.binoculars = false;
    }
    // nothing left of that item: back to the weapon
    if (this.slot >= 3 && !(this.slot === 3 ? this.grenades : this.slot === 4 ? this.bandages : this.slot === 5 ? this.medKits + this.repairKits : this.binoculars ? 1 : 0)) this.slot = this.weaponIndex + 1;
    return out;
  }

  /** What the soldier carries now, in crate-choice form. */
  currentEquipment(): EquipChoice {
    return {
      primary: this.weapons[0].spec.id, secondary: this.weapons[1]?.spec.id ?? null, ammo: this.weapons[0].munition.id,
      grenade: this.grenadeId, grenades: this.grenades, bandages: this.bandages, medKits: this.medKits, repairKits: this.repairKits, binoculars: this.binoculars,
    };
  }

  /** Inventory slot selection (number keys). Weapon slots switch weapons; others put the item in hand. */
  selectSlot(n: number): void {
    if (n === 1 || (n === 2 && this.weapons.length > 1)) {
      this.switchWeapon(n - 1);
      this.slot = n;
      return;
    }
    const has = n === 3 ? this.grenades > 0 : n === 4 ? this.bandages > 0 : n === 5 ? this.medKits > 0 || this.repairKits > 0 : n === 6 ? this.binoculars : false;
    if (has) {
      this.slot = n;
      this.aiming = false;
    }
  }

  /** True when the current slot is a weapon (shooting allowed). */
  get weaponInHand(): boolean {
    return this.slot <= 2;
  }

  /** Throws the carried grenade along the look direction. */
  throwGrenade(ctx: BattleContext, strength = 1): boolean {
    if (this.grenades <= 0 || this.grenadeCooldown > 0 || !this.alive || this.busy > 0 || this.inVehicle) return false;
    const spec = findGrenade(this.grenadeId);
    this.grenades--;
    this.grenadeCooldown = 1.2;
    const dir = this.lookDir();
    dir.y += 0.25;
    dir.normalize();
    const origin = this.eye().addScaledVector(dir, 0.5);
    this.lastBlastWeapon = spec.name;
    ctx.throwGrenade(origin, dir.multiplyScalar(spec.throwSpeed * strength).add(this.vel), spec, this);
    if (this.grenades === 0 && this.slot === 3) this.selectSlot(1);
    return true;
  }

  /**
   * Lobs the grenade at a point (AI): low-arc ballistic solution for the grenade's throw speed,
   * corrected for the height difference; if out of reach it is thrown at 45 degrees. An anti-tank
   * bundle is only thrown when `atTank` says the target is a tank (it is wasted on infantry).
   */
  throwGrenadeAt(ctx: BattleContext, target: Vector3, atTank = false): boolean {
    if (this.grenades <= 0 || this.grenadeCooldown > 0 || !this.alive || this.busy > 0 || this.inVehicle) return false;
    const spec = findGrenade(this.grenadeId);
    if (isAntiTankGrenade(spec) && !atTank) return false;
    const eye = this.eye();
    const dx = target.x - eye.x, dz = target.z - eye.z;
    const d = Math.hypot(dx, dz);
    const v = spec.throwSpeed;
    const dy = target.y - eye.y;
    // Low-arc launch angle reaching (d, dy): a*u^2 - d*u + (a + dy) = 0 with u = tan(theta).
    const a = (GRAVITY * d * d) / (2 * v * v);
    const disc = d * d - 4 * a * (a + dy);
    const theta = disc < 0 || a < 1e-6 ? Math.PI / 4 : clamp(Math.atan((d - Math.sqrt(disc)) / (2 * a)), -0.3, Math.PI / 3);
    const h = Math.cos(theta) * v;
    const vel = new Vector3((dx / (d || 1)) * h, Math.sin(theta) * v, (dz / (d || 1)) * h);
    this.grenades--;
    this.grenadeCooldown = 1.2;
    this.yaw = Math.atan2(-dx, -dz);
    this.lastBlastWeapon = spec.name;
    ctx.throwGrenade(eye.addScaledVector(vel.clone().normalize(), 0.5), vel, spec, this);
    return true;
  }

  /** Room to get up from prone to a crouch (nothing between 0.6 and 1.2 m overhead)? */
  canCrouch(ctx: BattleContext): boolean {
    let free = true;
    const col = ctx.world.col;
    col.forEachNear(this.pos.x - 0.4, this.pos.x + 0.4, this.pos.z - 0.4, this.pos.z + 0.4, (c) => {
      if (!free || !c.solid) return;
      const bottom = c.cy - c.hy;
      if (bottom > this.pos.y + 0.6 && bottom < this.pos.y + 1.2 && col.pointInBoxXZ(c, this.pos.x, this.pos.z, 0.3)) free = false;
    });
    return free;
  }

  /** Room overhead to stand up? */
  canStand(ctx: BattleContext): boolean {
    let free = true;
    const col = ctx.world.col;
    col.forEachNear(this.pos.x - 0.4, this.pos.x + 0.4, this.pos.z - 0.4, this.pos.z + 0.4, (c) => {
      if (!free || !c.solid) return;
      const bottom = c.cy - c.hy;
      if (bottom > this.pos.y + 1.15 && bottom < this.pos.y + 1.85 && col.pointInBoxXZ(c, this.pos.x, this.pos.z, 0.3)) free = false;
    });
    return free;
  }

  eye(out = new Vector3()): Vector3 {
    if (this.mount && this.alive) return this.mount.eye(out); // in the saddle: the model's CAMERA_FP
    return out.set(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
  }

  lookDir(out = new Vector3()): Vector3 {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  forwardFlat(out = new Vector3()): Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  spawnAt(x: number, y: number, z: number, yaw: number): void {
    this.pos.set(x, y, z);
    this.yaw = yaw;
    this.updateCenter();
    this.model.root.position.copy(this.pos);
    this.model.root.rotation.set(0, yaw, 0);
  }

  private updateCenter(): void {
    this.center.set(this.pos.x, this.pos.y + (this.stance === 'prone' ? 0.25 : this.stance === 'crouch' ? 0.6 : 0.9), this.pos.z);
  }

  // -------------------------------------------------------------------------------------------
  // Movement
  // -------------------------------------------------------------------------------------------
  maxSpeed(): number {
    let s = this.stance === 'prone' ? 0.45 : this.stance === 'crouch' ? 1.9 : this.sprinting ? 5.6 : 3.5;
    if (this.aiming) s = Math.min(s, this.stance === 'prone' ? 0.2 : 1.7);
    return s * this.loadout.moveSpeedFactor * moveSpeedFactor(this.injury);
  }

  move(input: SoldierInput, dt: number, ctx: BattleContext): void {
    if (!this.alive || this.inVehicle) return;
    if (this.boat) {
      // in a landing craft: it carries him (LandingCraft pins him to his place)
      this.sprinting = false;
      this.onGround = true;
      this.updateCenter();
      return;
    }
    if (this.mount) {
      // in the saddle: the horse carries him (Horse.pinRider)
      this.sprinting = false;
      this.updateCenter();
      return;
    }
    const col = ctx.world.col;
    if (this.vault) {
      // hands on the top, body over, drop down the far side
      const v = this.vault;
      v.t += dt / v.dur;
      const s = Math.min(1, v.t);
      const e = s * s * (3 - 2 * s);
      const over = v.top + 0.12;
      this.pos.x = v.from.x + (v.to.x - v.from.x) * e;
      this.pos.z = v.from.z + (v.to.z - v.from.z) * e;
      this.pos.y = s < 0.35 ? v.from.y + (over - v.from.y) * (s / 0.35) : s < 0.7 ? over : over + (v.to.y - over) * ((s - 0.7) / 0.3);
      this.vel.set(0, 0, 0);
      this.onGround = false;
      if (s >= 1) {
        this.pos.copy(v.to);
        this.onGround = true;
        this.vault = null;
        audio.footstep('wood', this.pos, this.isPlayer ? 0.8 : 1);
      }
      this.updateCenter();
      return;
    }
    this.sprinting = input.sprint && input.forward > 0.1 && this.stance === 'stand' && !this.injury.legWound && this.busy <= 0;
    if (this.sprinting) this.aiming = false;
    const fwd = this.forwardFlat();
    const right = new Vector3(-fwd.z, 0, fwd.x);
    const wish = fwd.multiplyScalar(input.forward).addScaledVector(right, input.right);
    if (wish.lengthSq() > 1) wish.normalize();
    // wading, shingle, soft sand: the ground itself slows a man down (maps with a footing function)
    const ft = ctx.world.terrain.footing;
    wish.multiplyScalar(this.maxSpeed() * (ft && this.onGround ? ft(this.pos.x, this.pos.z, this.pos.y) : 1));
    const k = this.onGround ? Math.min(1, 10 * dt) : Math.min(1, 1.5 * dt);
    this.vel.x += (wish.x - this.vel.x) * k;
    this.vel.z += (wish.z - this.vel.z) * k;
    if (input.jump && this.onGround && this.stance === 'stand') {
      this.vel.y = 4.2;
      this.onGround = false;
    }
    this.vel.y -= GRAVITY * dt;
    const prev = this.pos.clone();
    this.pos.addScaledVector(this.vel, dt);
    col.resolveCylinder(this.pos, this.stance === 'prone' ? 0.42 : 0.34, this.stance === 'prone' ? 0.55 : this.stance === 'crouch' ? 1.2 : 1.75, this.stance === 'prone' ? 0.3 : 0.5);
    // Deep water and map edges block. What counts is what the feet stand on: a bridge deck over a deep river is
    // walkable (the riverbed under it is not).
    const t = ctx.world.terrain;
    if (col.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.55) < t.waterLevel - 1.1 || this.pos.x < t.minX + 5 || this.pos.x > t.maxX - 5 || this.pos.z < t.minZ + 5 || this.pos.z > t.maxZ - 5) {
      this.pos.x = prev.x;
      this.pos.z = prev.z;
    }
    // A man in the deep water (knocked off a deck, thrown by a blast) is not left standing on the riverbed:
    // he swims for the nearest bank or deck edge, toward the shallower bottom.
    const here = col.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.55);
    if (here < t.waterLevel - 0.9 && this.pos.y < t.waterLevel - 0.3) {
      let bx = 0, bz = 0, bg = here;
      for (const r of [3, 9, 18]) {
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4, g = col.heightAt(this.pos.x + Math.cos(a) * r, this.pos.z + Math.sin(a) * r);
          if (g > bg + 0.05) {
            bg = g;
            bx = Math.cos(a);
            bz = Math.sin(a);
          }
        }
        if (bx || bz) break;
      }
      if (bx || bz) {
        this.pos.x += bx * 1.6 * dt;
        this.pos.z += bz * 1.6 * dt;
      }
      // an AI man still in the water after a few seconds (beside a deck, under a bank too steep) climbs out
      // onto the nearest place he can stand
      this.wetFor += dt;
      const nav = ctx.world.nav;
      if (this.wetFor > 4 && !this.isPlayer && nav) {
        out: for (const r of [1, 2, 3, 4, 6, 8, 11]) {
          for (let k = 0; k < 8; k++) {
            const a = (k * Math.PI) / 4, px = this.pos.x + Math.cos(a) * r, pz = this.pos.z + Math.sin(a) * r;
            const gy = col.groundAt(px, pz, this.pos.y + 3);
            if (gy < t.waterLevel - 0.5 || !nav.isFree(px, pz)) continue;
            this.pos.set(px, gy, pz);
            this.vel.set(0, 0, 0);
            break out;
          }
        }
        this.wetFor = 0;
      }
    } else this.wetFor = 0;
    const ground = col.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.55);
    if (this.pos.y <= ground || (this.onGround && this.pos.y - ground < 0.35 && this.vel.y <= 0)) {
      this.pos.y = ground;
      this.vel.y = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }
    this.updateCenter();
    // Footsteps: stride by gait; the player always, others when near enough to be heard.
    const v = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && v > 0.5 && (this.isPlayer || this.lod === 0)) {
      this.stepAcc += v * dt;
      const stride = this.sprinting ? 1.7 : this.stance === 'prone' ? 0.6 : this.stance === 'crouch' ? 0.85 : 1.25;
      if (this.stepAcc > stride) {
        this.stepAcc = 0;
        const onObject = ground > col.heightAt(this.pos.x, this.pos.z) + 0.25;
        const surf = onObject ? 'wood' : t.surface(this.pos.x, this.pos.z, this.pos.y);
        audio.footstep(surf, this.pos, (this.isPlayer ? 0.7 : 1) * (this.sprinting ? 1.3 : this.stance === 'prone' ? 0.3 : this.stance === 'crouch' ? 0.5 : 1));
      }
    }
  }

  setStance(s: Stance, ctx?: BattleContext): void {
    if (s === 'stand' && this.stance !== 'stand' && ctx && !this.canStand(ctx)) return; // something overhead
    if (s !== 'prone' && this.stance === 'prone' && ctx && !this.canCrouch(ctx)) return; // under something low
    this.stance = s;
    this.updateCenter();
  }

  // -------------------------------------------------------------------------------------------
  // Weapons
  // -------------------------------------------------------------------------------------------
  /** Current cone half-angle (degrees) for the shot. */
  spreadDeg(): number {
    const w = this.weapon.spec;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    let s = this.aiming ? w.aimSpreadDeg * (1 + speed * 0.9) : w.hipSpreadDeg * (1 + speed * 0.25);
    if (this.stance === 'crouch') s *= 0.8;
    if (this.stance === 'prone') s *= 0.6; // rested on the ground
    if (!this.onGround) s *= 3;
    if (this.mount) s *= MOUNTED_SPREAD; // from the saddle of a moving horse
    return s * aimPenalty(this.injury);
  }

  /** Pulls the trigger. Returns true if a round was fired. Bolt/semi need a fresh press. */
  trigger(held: boolean, ctx: BattleContext, aimError = 0): boolean {
    const fresh = held && !this.triggerHeldLast;
    this.triggerHeldLast = held;
    if (!held || !this.alive || this.busy > 0 || this.sprinting || this.inVehicle || !this.weaponInHand || this.vault) return false;
    const w = this.weapon;
    if (!w.spec || (w.spec.mode !== 'auto' && !fresh)) return false;
    if (this.mount && !canFireMounted(w.spec.category, w.spec.scoped)) return false;
    if (w.ammo <= 0) {
      if (fresh) {
        audio.click();
        if (w.reserve > 0) w.startReload();
      }
      return false;
    }
    if (!w.fire()) return false;
    const dir = this.lookDir();
    // Bore is elevated relative to the sight line (zeroing), then random spread.
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const up = new Vector3().crossVectors(right, dir).normalize();
    const spread = (this.spreadDeg() + aimError) * DEG;
    const r = spread * Math.sqrt(ctx.rng.next());
    const a = ctx.rng.next() * Math.PI * 2;
    dir.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r + w.zero).normalize();
    const origin = this.eye().addScaledVector(this.lookDir(), 0.4);
    const launcher = w.spec.category === 'launcher';
    const mortar = launcher && w.spec.launch === 'mortar';
    // a rocket or a Panzerfaust bomb is always seen in flight (its smoke trail and the glint of its body); a knee
    // mortar's shell is not (no motor, no trail)
    const tracer = (launcher && !mortar) || (w.spec.tracerEvery > 0 && w.ammo % w.spec.tracerEvery === 0);
    ctx.fire({ origin, velocity: dir.multiplyScalar(w.spec.muzzleVelocity), munition: w.munition, source: this, tracer, ignore: this.mount ? [this, this.mount] : undefined });
    const muzzle = this.eye().addScaledVector(this.lookDir(), 1.0).add(right.multiplyScalar(0.12));
    ctx.effects.muzzleFlash(muzzle, this.lookDir(), w.spec.category === 'pistol' ? 0.6 : launcher ? 1.6 : 1, this.isPlayer);
    if (launcher) {
      this.lastBlastWeapon = w.spec.name;
      if (mortar) audio.mortarLaunch(this.eye());
      else audio.rocketLaunch(this.eye(), w.spec.disposable === true);
      this.backblast(ctx);
    } else audio.shot(SHOT_KIND[w.spec.category] ?? 'rifle', this.eye(), { own: this.isPlayer });
    if (this.isPlayer && w.spec.mode === 'bolt' && w.ammo > 0) audio.boltCycle();
    if (w.clipEjected) {
      w.clipEjected = false;
      audio.clipPing(this.eye());
    }
    this.recoil += w.spec.recoilPitchDeg * DEG * (this.stance === 'prone' ? 0.6 : this.stance === 'crouch' ? 0.8 : 1) * (this.aiming ? 0.85 : 1);
    if (w.ammo === 0 && w.reserve > 0) window.setTimeout(() => w.startReload(), 250);
    return true;
  }

  reload(): void {
    if (this.busy <= 0 && this.weapon.startReload() && this.weapon.clipEjected) {
      this.weapon.clipEjected = false;
      audio.clipPing(this.eye());
    }
  }

  /**
   * The blast out of the rear of a rocket launcher or Panzerfaust: a cloud of smoke and dust behind the shooter,
   * and anyone standing in the danger zone behind the tube is hurt (burns, blast; lethal close behind a Panzerfaust).
   */
  private backblast(ctx: BattleContext): void {
    const depth = this.weapon.spec.backblastM ?? 0;
    if (depth <= 0) return;
    const look = this.lookDir();
    const rear = this.eye().addScaledVector(look, -0.9);
    ctx.effects.dust(rear.clone().addScaledVector(look, -1.2), 0x9a9286, 1.4);
    ctx.effects.dust(rear.clone().addScaledVector(look, -2.6), 0x8a7b60, 1.0);
    const kg = this.weapon.spec.disposable ? 0.1 : 0.03;
    for (const c of ctx.combatants()) {
      if (c === this || !c.alive || c.kind !== 'soldier') continue;
      const to = c.center.clone().sub(rear);
      const d = to.length();
      if (d > depth || d < 1e-3 || to.dot(look) / d > -0.6) continue;
      if (ctx.ownsDamage && !ctx.ownsDamage(c)) continue;
      c.onBlast(rear, kg, this, ctx);
    }
  }

  switchWeapon(index: number): void {
    if (index < 0 || index >= this.weapons.length || index === this.weaponIndex || this.weapon.reloading) return;
    this.weaponIndex = index;
    this.weapon.cooldown = Math.max(this.weapon.cooldown, 0.6);
    this.aiming = false;
  }

  startBandage(): boolean {
    if (this.bandages <= 0 || this.injury.bleedPerSecond <= 0 || this.busy > 0) return false;
    this.bandages--;
    this.busy = 3;
    this.busyLabel = 'Bandaging';
    return true;
  }

  /** Medic treatment of another soldier. */
  treat(other: Soldier): boolean {
    if (this.medKits <= 0 || this.busy > 0 || !other.alive || other.injury.health >= other.injury.maxHealth) return false;
    this.medKits--;
    this.busy = 2.5;
    this.busyLabel = `Treating ${other.name}`;
    medicTreat(other.injury, 70);
    return true;
  }

  // -------------------------------------------------------------------------------------------
  // Update
  // -------------------------------------------------------------------------------------------
  update(dt: number, ctx: BattleContext): void {
    if (this.frozen && !this.alive) {
      // a body at rest: nothing to simulate
      this.deathTime += dt;
      return;
    }
    for (const w of this.weapons) w.update(dt);
    this.grenadeCooldown = Math.max(0, this.grenadeCooldown - dt);
    this.stanceBlend += ((this.stance === 'stand' ? 0 : 1) - this.stanceBlend) * Math.min(1, dt * 9);
    this.proneBlend += ((this.stance === 'prone' ? 1 : 0) - this.proneBlend) * Math.min(1, dt * 4);
    this.recoil = Math.max(0, this.recoil - this.recoil * Math.min(1, dt * 7) - 0.01 * dt);
    if (this.busy > 0) {
      this.busy -= dt;
      if (this.busy <= 0 && this.busyLabel === 'Bandaging') bandage(this.injury);
    }
    if (this.alive && !this.remote) {
      // Bleeding: the player's damage option (forgiving / component / severe), the AI follows the preset.
      const dmg = this.isPlayer ? settings.realismOptions.damage : ctx.realism === 'arcade' ? 'forgiving' : 'component';
      const tune = dmg === 'forgiving' ? FORGIVING : dmg === 'severe' ? SEVERE : DEFAULT_INJURY;
      if (tickInjury(this.injury, dt, tune)) {
        this.die(null, 'bled out', ctx);
      }
    } else if (!this.alive) {
      this.deathTime += dt;
    }
    if (this.impostor && !this.alive) this.unimpostor?.();
    if (!this.inVehicle && !this.alive && this.model instanceof RiggedSoldier) {
      // Dead: the ragdoll moves the body in world space; the model root stays where he fell.
      const m = this.model;
      if (!m.ragdolling) {
        m.root.position.copy(this.pos);
        m.root.rotation.y = this.yaw;
        m.startRagdoll(this.deathHit ?? this.fallbackDeathHit(ctx), this.vel, ctx.world.col);
      }
      if (this.frozen) return;
      m.stepRagdoll(dt, this.isPlayer ? 0 : this.lod);
      // the soldier's position follows the body (death camera, clean-up), the model root does not move
      if (m.ragdoll && !this.remote) {
        const pv = m.ragdoll.pelvis(new Vector3());
        this.pos.set(pv.x, Math.min(this.pos.y, pv.y), pv.z);
      }
      if (m.ragdoll?.resting && this.deathTime > 1) this.freezeBody();
      return;
    }
    if (this.frozen) this.thawBody(); // back from the dead (online respawn of a puppet)
    if (!this.inVehicle) {
      this.model.root.position.copy(this.pos);
      // in the saddle the body faces the horse's way, turning at the waist toward where he looks
      const m = this.mount;
      this.model.root.rotation.y = m ? m.yaw + clamp(Math.atan2(Math.sin(this.yaw - m.yaw), Math.cos(this.yaw - m.yaw)), -0.9, 0.9) : this.yaw;
      if (this.model instanceof RiggedSoldier) {
        if (m) {
          const r = this.model.ride ?? { footL: new Vector3(), footR: new Vector3() };
          m.stirrups(r.footL, r.footR);
          // STIRRUP is the top of the tread; the ankle sits above it, the ball of the foot on the tread
          r.footL.y += 0.07;
          r.footR.y += 0.07;
          this.model.ride = r;
        } else this.model.ride = null;
      }
      this.animAcc += dt;
      const every = this.lod === 0 || this.isPlayer ? 1 : this.lod === 1 ? 2 : this.lod === 2 ? 4 : 8;
      if (this.model instanceof RiggedSoldier) {
        this.model.ik = this.lod < 2 || this.isPlayer;
        // what the hands are doing besides holding the weapon: reloading, working the bolt, throwing
        const w = this.weapon, throwT = (1.2 - this.grenadeCooldown) / 0.75;
        if (this.grenadeCooldown > 0 && throwT < 1) this.model.setAction('throw', throwT, false);
        else if (w.reloading) this.model.setAction('reload', w.reloadPhase, w.spec.mode === 'bolt');
        else if (w.spec.mode === 'bolt' && w.cooldown > 0 && w.cycleTotal > 0.5) this.model.setAction('bolt', w.cyclePhase, true);
        else this.model.setAction('none', 0, false);
      }
      if (++this.animFrame % every === 0 && !this.impostor) {
        this.model.animate(this.animAcc, this.mount ? 0 : this.vault ? 1.2 : Math.hypot(this.vel.x, this.vel.z), this.vault ? 'crouch' : this.stance, this.pitch, this.alive, this.deathTime, this.sprinting);
        this.animAcc = 0;
      }
      if (m && this.model instanceof SoldierModel) {
        // the box figure astride: thighs forward and apart
        this.model.legL.rotation.set(1.25, 0, -0.25);
        this.model.legR.rotation.set(1.25, 0, 0.25);
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Damage
  // -------------------------------------------------------------------------------------------
  raycast(origin: Vector3, dir: Vector3, maxDist: number): EntityHit | null {
    if (!this.alive || this.inVehicle) return null;
    const crouch = this.stance === 'crouch';
    const e = this.eyeHeight;
    const fwd = this.forwardFlat();
    const right = new Vector3(-fwd.z, 0, fwd.x);
    const prone = this.stance === 'prone';
    // Prone: measured from the prone_idle pose (head at the front, over the eye; legs trailing behind).
    const spheres: [number, number, number, number, BodyZone][] = prone ? [
      [0, 0.38, 0.26, 0.13, 'head'],
      [0, 0.21, -0.06, 0.2, 'torso'],
      [0, 0.18, -0.38, 0.2, 'torso'],
      [-0.1, 0.13, -0.62, 0.13, 'leg'],
      [0.1, 0.13, -0.62, 0.13, 'leg'],
      [-0.1, 0.13, -0.86, 0.12, 'leg'],
      [0.1, 0.13, -0.86, 0.12, 'leg'],
      [-0.1, 0.13, -1.1, 0.11, 'leg'],
      [0.1, 0.13, -1.1, 0.11, 'leg'],
    ] : [
      [0, e + 0.05, 0, 0.13, 'head'],
      [0, e - 0.36, 0, 0.23, 'torso'],
      [0, e - 0.66, 0, 0.21, 'torso'],
      [-0.11, crouch ? 0.32 : 0.55, 0, 0.15, 'leg'],
      [0.11, crouch ? 0.32 : 0.55, 0, 0.15, 'leg'],
      [-0.11, crouch ? 0.14 : 0.2, 0, 0.13, 'leg'],
      [0.11, crouch ? 0.14 : 0.2, 0, 0.13, 'leg'],
    ];
    let best: EntityHit | null = null;
    const c = new Vector3();
    for (const [lx, ly, lf, r, zone] of spheres) {
      c.set(this.pos.x, this.pos.y + ly, this.pos.z).addScaledVector(right, lx).addScaledVector(fwd, lf);
      const oc = origin.clone().sub(c);
      const b = oc.dot(dir);
      const cc = oc.lengthSq() - r * r;
      const disc = b * b - cc;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t < 0 || t > maxDist || (best && t >= best.t)) continue;
      const point = origin.clone().addScaledVector(dir, t);
      let z: string = zone;
      if (zone === 'torso' && Math.abs(point.clone().sub(c).dot(right)) > r * 0.72) z = 'arm';
      best = { t, point, normal: point.clone().sub(c).normalize(), zone: z };
    }
    return best;
  }

  onProjectile(hit: EntityHit, m: Munition, velocity: Vector3, source: Combatant | null, ctx: BattleContext): HitResponse {
    const speed = velocity.length();
    const dmg = impactDamage(m, speed);
    const friendly = source && source.faction === this.faction && source !== this;
    const scale = friendly ? (ctx.realism === 'arcade' ? 0 : 0.5) : 1;
    const before = this.injury.health;
    applyHit(this.injury, hit.zone as BodyZone, dmg * scale);
    this.lastHitTime = ctx.time;
    this.lastDamageDir.copy(velocity).normalize().negate();
    this.logHit(ctx.time, this.lastDamageDir, before - this.injury.health, hit.zone, false);
    ctx.effects.blood(hit.point);
    if (this.injury.dead && this.alive) {
      // The body reacts to the round's momentum (exaggerated, as the eye expects): heavier and faster
      // rounds push harder; a pistol round barely, a rifle round staggers, a heavy MG round throws.
      const push = clamp(1.1 + m.massKg * speed * 0.09, 1.2, 4.5) * (hit.zone === 'head' ? 0.7 : hit.zone === 'leg' ? 0.6 : 1);
      this.die(source, hit.zone === 'head' ? 'headshot' : 'shot', ctx, { dir: velocity.clone().normalize(), impulse: push, zone: hit.zone, point: hit.point.clone() });
    }
    // Over-penetration: a full-power rifle round can pass through a limb.
    const through = penetrateMaterial(m, speed, 'flesh', hit.zone === 'torso' ? 40 : 18);
    const feedback = this.alive ? 'hit' : 'kill';
    if (through.penetrated && m.diameterMm < 20) return { stop: false, velocity: velocity.clone().multiplyScalar(through.residualVelocity / speed), feedback };
    return { stop: true, feedback };
  }

  onBlast(center: Vector3, explosiveKg: number, source: Combatant | null, ctx: BattleContext): void {
    if (!this.alive || this.inVehicle) return;
    const d = center.distanceTo(this.center);
    let dmg = blastDamage(explosiveKg, d);
    if (dmg <= 0) return;
    // Cover between the blast and the soldier absorbs most fragments.
    if (!ctx.world.col.lineOfSight(center.clone().setY(center.y + 0.3), this.center)) dmg *= 0.25;
    if (this.stance === 'crouch') dmg *= 0.75;
    if (this.boat) dmg *= this.boat.shield(center);
    addSuppression(this.injury, 0.8);
    const before = this.injury.health;
    applyGenericDamage(this.injury, dmg);
    this.lastHitTime = ctx.time;
    this.lastDamageDir.copy(center).sub(this.center).normalize();
    this.logHit(ctx.time, this.lastDamageDir, before - this.injury.health, 'blast', true);
    if (this.injury.dead && this.alive) {
      const push = clamp((14 * Math.cbrt(Math.max(explosiveKg, 0.01))) / Math.max(1.2, d), 2, 9);
      this.die(source, 'explosion', ctx, { dir: this.center.clone().sub(center).normalize(), impulse: push, zone: 'blast', point: center.clone(), blast: true });
    }
  }

  /** The push when the death came without hit data (bled out, crushed, or a puppet killed on another machine). */
  private fallbackDeathHit(ctx: BattleContext): DeathHit {
    const recent = ctx.time - this.lastHitTime < 1.5 && this.lastDamageDir.lengthSq() > 0.5;
    const a = Math.random() * Math.PI * 2;
    const dir = recent ? this.lastDamageDir.clone().negate().setY(0).normalize() : new Vector3(Math.cos(a), 0, Math.sin(a));
    return { dir, impulse: recent ? 1.2 : 0.4, zone: 'none' };
  }

  private logHit(time: number, dir: Vector3, dmg: number, zone: string, blast: boolean): void {
    if (dmg <= 0) return;
    this.hitLog.push({ time, dir: dir.clone(), dmg, zone, blast });
    if (this.hitLog.length > 8) this.hitLog.shift();
  }

  /**
   * Death. `hit` is the killing push for the ragdoll (bullet direction and impulse, or the blast); without
   * it (bled out, vehicle deaths) the body slumps, pushed a little the way the last hit came from.
   */
  die(killer: Combatant | null, how: string, ctx: BattleContext, hit?: DeathHit): void {
    if (!this.alive) return;
    this.deathHit = hit ?? null;
    const m = this.mount;
    if (m) {
      // shot out of the saddle: he falls off the horse's side (the way the hit pushed him), not into it
      const right = new Vector3(Math.cos(m.yaw), 0, -Math.sin(m.yaw));
      const push = hit?.dir ? hit.dir.dot(right) : 0;
      const side = push > 0.05 ? 1 : push < -0.05 ? -1 : Math.random() < 0.5 ? -1 : 1;
      this.pos.addScaledVector(right, side * 0.8);
      if (m.rider === this) m.rider = null;
      this.mount = null;
    }
    this.alive = false;
    this.injury.dead = true;
    this.injury.health = 0;
    this.deathTime = 0;
    this.aiming = false;
    this.droppedWeapon = this.weapon ?? null;
    ctx.reportKill(this, killer, how);
  }

  // -------------------------------------------------------------------------------------------
  // The fallen: bodies stay for the whole battle; their weapons and ammunition can be taken
  // -------------------------------------------------------------------------------------------
  /**
   * Freezes a body that has come to rest: its matrices are computed one last time and then left
   * alone, the skeleton stops re-uploading its bone texture every frame, and the meshes get a
   * bounding sphere so a body out of view is culled (living soldiers draw unculled because the
   * animation moves them outside their bind-pose bounds).
   */
  private freezeBody(): void {
    if (this.frozen) return;
    const root = this.model.root;
    root.updateMatrixWorld(true);
    const centre = new Vector3(), scale = new Vector3();
    if (this.model instanceof RiggedSoldier && this.model.ragdoll) this.model.ragdoll.pelvis(centre);
    else centre.copy(this.pos).setY(this.pos.y + 0.3);
    const nodes: Object3D[] = [], skins: SkinnedMesh[] = [];
    const seen = new Set<object>();
    root.traverse((o) => {
      if (o.matrixAutoUpdate) {
        nodes.push(o);
        o.matrixAutoUpdate = false;
        o.matrixWorldAutoUpdate = false;
      }
      const sm = o as SkinnedMesh;
      if (!sm.isSkinnedMesh) return;
      skins.push(sm);
      if (!seen.has(sm.skeleton)) {
        seen.add(sm.skeleton);
        sm.skeleton.update(); // the final pose; from now on the bone texture stays as it is
        (sm.skeleton as unknown as { update: () => void }).update = noop;
      }
      sm.getWorldScale(scale);
      const local = sm.worldToLocal(centre.clone());
      sm.boundingSphere = new Sphere(local, 1.6 / Math.max(1e-3, Math.min(scale.x, scale.y, scale.z)));
      sm.frustumCulled = true;
    });
    this.frozen = { nodes, skins };
  }

  /**
   * The frozen body as one static, vertex-coloured geometry in world space at the far level of detail
   * (baked once; null if the body is not frozen or the model cannot be baked).
   */
  bakedBody(): BufferGeometry | null {
    if (!this.frozen || !(this.model instanceof RiggedSoldier)) return null;
    if (this.baked === undefined) {
      // (merged a few centimetres a cell: the baked body is drawn only beyond the nearest bodies, 14 m and more
      // off, and five hundred of them at full detail were three million triangles on Omaha)
      const full = this.model.bakeFar();
      this.baked = full ? simplify(full, BODY_CLUSTER_M) : null;
      full?.dispose();
    }
    return this.baked;
  }

  /** Shows the body as its figure (true), or hides it while a baked copy is drawn instead (the weapon stays). */
  showFigure(on: boolean): void {
    if (this.model instanceof RiggedSoldier) this.model.figure.visible = on;
  }

  /** Frees the baked copy of the body (the soldier is leaving the battle). */
  dropBaked(): void {
    this.baked?.dispose();
    this.baked = undefined;
  }

  /** Undoes freezeBody (a puppet that respawns online). */
  private thawBody(): void {
    const f = this.frozen;
    if (!f) return;
    this.frozen = null;
    this.showFigure(true);
    this.baked?.dispose();
    this.baked = undefined;
    for (const o of f.nodes) {
      o.matrixAutoUpdate = true;
      o.matrixWorldAutoUpdate = true;
    }
    for (const sm of f.skins) {
      Reflect.deleteProperty(sm.skeleton, 'update');
      sm.frustumCulled = false;
    }
  }

  get bodyFrozen(): boolean {
    return this.frozen !== null;
  }

  /** Where the dropped weapon lies (its grip), or the body itself when the model has no loose weapon. */
  droppedWeaponPos(out = new Vector3()): Vector3 {
    const g = this.model.gun;
    if (this.model instanceof RiggedSoldier && this.model.ragdoll && g.visible) {
      g.getWorldPosition(out);
      return out.setY(Math.max(out.y, this.pos.y - 0.3) + 0.05);
    }
    return out.copy(this.pos).setY(this.pos.y + 0.2);
  }

  /** Weapons on a fallen soldier that another could take (the dropped one first). */
  lootWeapons(): WeaponState[] {
    if (this.alive || this.stripped) return [];
    const out = this.droppedWeapon && this.weapons.includes(this.droppedWeapon) ? [this.droppedWeapon] : [];
    for (const w of this.weapons) if (w !== this.droppedWeapon && w.spec.category !== 'aircraftGun') out.push(w);
    return out;
  }

  /**
   * Spare rounds from a fallen soldier's pouches (and the loaded magazine of the same weapon) that
   * fit this soldier's weapons, pouches and carrying limit. `take` moves them; otherwise it only
   * counts. `onBody` is what would fit the weapons if there were room.
   */
  ammoFrom(body: Soldier, take: boolean): { rounds: number; onBody: number; munition: string } {
    let rounds = 0, onBody = 0, munition = '';
    if (body.alive || body.stripped || body === this) return { rounds, onBody, munition };
    let kgLeft = CARRY.maxKg - carriedKg(this);
    for (const w of this.weapons) {
      if (w.spec.reserve <= 0) continue;
      let room = maxReserve(w.spec) - w.reserve;
      // empty pouches take whatever fits; otherwise only the same cartridge (no mixing ball and AP; Polish
      // and German 7.92 ball are one cartridge, see interchangeable)
      let mun = w.reserve === 0 ? '' : w.munition.id;
      for (const bw of body.weapons) {
        if (!compatible(w.spec, bw.munition.id)) continue;
        if (mun && !interchangeable(bw.munition.id, mun)) continue;
        const sameGun = bw.spec.id === w.spec.id;
        const avail = bw.reserve + (sameGun && !bw.reloading ? bw.ammo : 0);
        if (avail <= 0) continue;
        onBody += avail;
        const p = AMMO_PACK[bw.munition.id];
        const perRound = p ? p.kg / p.rounds : 0.025;
        const n = Math.max(0, Math.min(room, avail, Math.floor(kgLeft / perRound + 1e-6)));
        if (n <= 0) continue;
        if (!munition) munition = bw.munition.id;
        if (!mun) mun = bw.munition.id;
        if (take) {
          if (w.reserve === 0) w.munition = bw.munition;
          const fromPouch = Math.min(n, bw.reserve);
          bw.reserve -= fromPouch;
          bw.ammo -= n - fromPouch;
          w.reserve += n;
        }
        room -= n;
        kgLeft -= n * perRound;
        rounds += n;
      }
    }
    return { rounds, onBody, munition };
  }

  /**
   * Takes a fallen soldier's weapon as he left it (the rounds in it and the spares for it in his
   * pouches) and leaves the one it replaces (long arm for long arm, pistol for pistol) in its place.
   */
  takeWeaponFrom(body: Soldier, bw: WeaponState): boolean {
    const bi = body.weapons.indexOf(bw);
    if (bi < 0 || body.alive || body.stripped || this.weapons.some((w) => w.spec.id === bw.spec.id)) return false;
    const side = isSidearm(bw.spec);
    const oi = this.weapons.findIndex((w) => isSidearm(w.spec) === side);
    const old = oi >= 0 ? this.weapons[oi] : null;
    // own spare rounds go along when they fit the new weapon (the same cartridge, or 7.92 ball of either
    // army: see interchangeable); the pouch is then counted as the larger share's load
    if (old && old.reserve > 0 && compatible(bw.spec, old.munition.id) && (bw.reserve === 0 || interchangeable(bw.munition.id, old.munition.id))) {
      const n = Math.min(old.reserve, maxReserve(bw.spec) - bw.reserve);
      if (n > 0) {
        if (bw.reserve === 0 || n > bw.reserve) bw.munition = old.munition;
        bw.reserve += n;
        old.reserve -= n;
      }
    }
    bw.reloadTimer = 0;
    bw.cooldown = 0;
    if (old) {
      old.reloadTimer = 0;
      this.weapons[oi] = bw;
      body.weapons[bi] = old;
    } else {
      this.weapons.push(bw);
      body.weapons.splice(bi, 1);
      if (!body.weapons.length) {
        // nothing left: an empty placeholder keeps `weapon` valid for the body (network state, notices)
        const ph = new WeaponState(bw.spec);
        ph.ammo = 0;
        ph.reserve = 0;
        body.weapons.push(ph);
        body.stripped = true;
      }
      body.weaponIndex = 0;
    }
    this.weapons.sort((a, b) => Number(isSidearm(a.spec)) - Number(isSidearm(b.spec)));
    this.weaponIndex = this.weapons.indexOf(bw);
    this.slot = this.weaponIndex + 1;
    this.inventoryChanged();
    // what lies beside the body now
    if (body.droppedWeapon === bw) {
      body.droppedWeapon = old;
      if (old) body.model.setWeapon(old.spec.id, old.spec.lengthM);
      else body.model.gun.visible = false;
    }
    return true;
  }
}

function noop(): void {}
