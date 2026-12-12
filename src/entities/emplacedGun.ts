// A crewed, mounted weapon placed in the map (heavy machine guns: ckm wz. 30, ckm wz. 08, MG 34 on the
// Lafette 34; the same entity can carry anti-aircraft guns). The gun is not a combatant itself: its crew
// are ordinary soldiers who stay exposed behind it (none of these guns had a shield), so they are shot,
// bandaged and killed like anyone else, and the rounds it fires are ordinary projectiles credited to the
// gunner (hits, bullet holes, blood and the kill feed work as for any weapon).
//
// Model contract (public/models/emplaced/<model>.glb, listed in public/models/emplaced/index.json as
// {"ids": [...]}; frame as the tanks: the gun faces -Z in the game, +Y in Blender, ground at 0):
//   MOUNT_PIVOT  traverse pivot (turns about Y)        ELEV_PIVOT  elevation pivot, child of MOUNT_PIVOT
//   MUZZLE       empty at the muzzle (child of ELEV)   SIGHT_EYE   empty where the gunner's eye is when sighting
//   SEAT or GUNNER  empty where the gunner lies or sits (LOADER optional, the assistant)
// While a model is missing the gun is drawn by a procedural stand-in with the same nodes.
import { BoxGeometry, CylinderGeometry, Group, LOD, Mesh, MeshStandardMaterial, Object3D, Quaternion, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { audio } from '../core/audio';
import { clamp, DEG, Rng, wrapRad } from '../core/math';
import { blastRadius, Faction, findMunition, Munition, zeroElevation } from '../sim/ballistics';
import { clampAim, EmplacedSpec, GunMechanism, heatSpread } from '../sim/emplaced';
import { mat, PALETTE } from '../world/assets';
import { limitSkyGlare } from '../world/models';
import type { Soldier } from './soldier';
import type { BattleContext } from './types';
import type { Collider } from '../world/collision';

// ---------------------------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------------------------
const scenes = new Map<string, Group>();
let loading: Promise<void> | null = null;

/**
 * Loads the authored emplaced-weapon models: the ids in public/models/emplaced/index.json plus the model ids
 * of the known specs (a file that is not there is skipped quietly). Safe to call repeatedly.
 */
export function loadEmplacedModels(extraIds: readonly string[] = []): Promise<void> {
  if (loading) return loading;
  const loader = new GLTFLoader();
  const fetchGlb = async (id: string): Promise<void> => {
    try {
      const r = await fetch(`/models/emplaced/${id}.glb`);
      // a dev server answers a missing file with its HTML page
      if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html')) return;
      const buf = await r.arrayBuffer();
      const g = await loader.parseAsync(buf, '/models/emplaced/');
      g.scene.traverse((o) => {
        const m = (o as Mesh).material as MeshStandardMaterial | undefined;
        if (!m || !m.isMeshStandardMaterial) return;
        for (const t of [m.map, m.normalMap, m.roughnessMap] as (Texture | null)[]) if (t) t.anisotropy = 8;
        limitSkyGlare(m); // PBR finishes: no second sun glare from the sky reflection (world/models.ts)
      });
      scenes.set(id, g.scene);
    } catch (e) {
      console.warn('emplaced model failed', id, e);
    }
  };
  loading = (async () => {
    let ids: string[] = [];
    try {
      const r = await fetch('/models/emplaced/index.json');
      if (r.ok && !(r.headers.get('content-type') ?? '').includes('text/html')) ids = ((await r.json()) as { ids?: string[] }).ids ?? [];
    } catch {
      /* no index yet */
    }
    await Promise.all([...new Set([...ids, ...extraIds])].map(fetchGlb));
  })();
  return loading;
}

export const hasEmplacedModel = (id: string): boolean => scenes.has(id);

/** Beyond this camera distance an authored gun shows its `_lod1` meshes instead of the full ones. */
const LOD_DISTANCE = 60;

/**
 * Puts each pivot's mesh parts (`base_`, `traverse_`, `elevate_` + material) behind a LOD switch with their
 * `_lod1` siblings, so only one of the two is drawn (without this both were drawn, overlapping).
 */
function splitLods(root: Object3D): void {
  const parents: Object3D[] = [];
  root.traverse((o) => {
    if (o.children.some((c) => c.name.endsWith('_lod1'))) parents.push(o);
  });
  for (const p of parents) {
    const high = new Group();
    const low = new Group();
    for (const c of [...p.children]) {
      if (!/^(base|traverse|elevate)_/.test(c.name)) continue;
      (c.name.endsWith('_lod1') ? low : high).add(c);
    }
    const lod = new LOD();
    lod.addLevel(high, 0, 0.05);
    lod.addLevel(low, LOD_DISTANCE, 0.05);
    p.add(lod);
  }
}

/** Finds a node by name, also with a Blender/glTF suffix (MUZZLE.001, MUZZLE_1). */
function node(root: Object3D, name: string): Object3D | null {
  let hit: Object3D | null = null;
  root.traverse((o) => {
    if (!hit && (o.name === name || o.name.startsWith(`${name}.`) || o.name.startsWith(`${name}_`))) hit = o;
  });
  return hit;
}

/** The procedural stand-in: tripod or sledge, receiver, water jacket or perforated barrel casing. */
function standIn(spec: EmplacedSpec): Group {
  const root = new Group();
  const steel = mat(spec.side === Faction.Poland ? 0x3d4033 : 0x3b3e3c, { metalness: 0.5, roughness: 0.55 });
  const dark = mat(0x22231f, { metalness: 0.6, roughness: 0.45 });
  const wood = mat(PALETTE.wood);
  const h = spec.boreHeight;
  const mount = new Group();
  mount.name = 'MOUNT_PIVOT';
  mount.position.set(0, h - 0.08, 0);
  root.add(mount);
  if (spec.mount.startsWith('sledge')) {
    // Schlitten 08: two runners and a frame
    for (const sx of [-0.28, 0.28]) {
      const runner = new Mesh(new BoxGeometry(0.06, 0.05, 1.3), steel);
      runner.position.set(sx, 0.03, 0.2);
      root.add(runner);
    }
    const frame = new Mesh(new BoxGeometry(0.62, 0.05, 0.08), steel);
    frame.position.set(0, h - 0.18, 0);
    root.add(frame);
    for (const sx of [-0.25, 0.25]) {
      const post = new Mesh(new BoxGeometry(0.04, h - 0.15, 0.04), steel);
      post.position.set(sx, (h - 0.15) / 2, 0);
      root.add(post);
    }
  } else {
    // tripod: a front leg and two rear legs splayed back
    const legs: [number, number][] = [[0, -0.75], [-0.5, 0.6], [0.5, 0.6]];
    for (const [lx, lz] of legs) {
      const len = Math.hypot(lx, lz, h);
      const leg = new Mesh(new CylinderGeometry(0.018, 0.022, len, 6), steel);
      leg.position.set(lx / 2, h / 2 - 0.04, lz / 2);
      const dir = new Vector3(lx, -h, lz).normalize();
      leg.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), dir);
      leg.castShadow = true;
      root.add(leg);
    }
  }
  const elev = new Group();
  elev.name = 'ELEV_PIVOT';
  elev.position.set(0, 0.08, 0);
  mount.add(elev);
  const recv = new Mesh(new BoxGeometry(0.1, 0.13, 0.42), dark);
  recv.position.set(0, 0, 0.08);
  elev.add(recv);
  const fwd = spec.muzzleForward;
  if (spec.cooling === 'water') {
    const jacket = new Mesh(new CylinderGeometry(0.05, 0.05, fwd - 0.18, 12), steel);
    jacket.rotation.x = Math.PI / 2;
    jacket.position.set(0, 0, -(fwd - 0.18) / 2 - 0.12);
    elev.add(jacket);
  } else {
    const casing = new Mesh(new CylinderGeometry(0.024, 0.024, fwd - 0.1, 10), dark);
    casing.rotation.x = Math.PI / 2;
    casing.position.set(0, 0.01, -(fwd - 0.1) / 2 - 0.1);
    elev.add(casing);
    const butt = new Mesh(new BoxGeometry(0.05, 0.11, 0.24), wood);
    butt.position.set(0, -0.03, 0.4);
    elev.add(butt);
  }
  const grips = new Mesh(new BoxGeometry(0.16, 0.05, 0.05), dark);
  grips.position.set(0, -0.02, 0.32);
  elev.add(grips);
  const muzzle = new Object3D();
  muzzle.name = 'MUZZLE';
  muzzle.position.set(0, 0.0, -fwd);
  elev.add(muzzle);
  const eye = new Object3D();
  eye.name = 'SIGHT_EYE';
  eye.position.set(0, 0.17, 0.5);
  elev.add(eye);
  const seat = new Object3D();
  seat.name = 'SEAT';
  seat.position.set(0, 0, spec.seatBack);
  root.add(seat);
  root.traverse((o) => {
    if ((o as Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return root;
}

// ---------------------------------------------------------------------------------------------
// Crew register: which gun a soldier serves (one gun per soldier)
// ---------------------------------------------------------------------------------------------
const crewOf = new WeakMap<Soldier, EmplacedGun>();

/** The gun a soldier is serving (gunner or assistant), if any. */
export const gunOf = (s: Soldier | null | undefined): EmplacedGun | undefined => (s ? crewOf.get(s) : undefined);

const zeroCache = new Map<string, number>();
function zeroFor(m: Munition, mv: number, range: number): number {
  const r = Math.round(range / 100) * 100;
  if (r < 50) return 0;
  const k = `${m.id}@${mv}@${r}`;
  let z = zeroCache.get(k);
  if (z === undefined) {
    z = zeroElevation(m, mv, r);
    zeroCache.set(k, z);
  }
  return z;
}

let nextGunId = 1;

export class EmplacedGun {
  readonly id = nextGunId++;
  readonly spec: EmplacedSpec;
  readonly mech: GunMechanism;
  readonly munition: Munition;
  /** Ground point under the traverse pivot. */
  readonly pos: Vector3;
  /** Direction the emplacement faces (game yaw, radians: forward = (-sin, 0, -cos)). */
  readonly facing: number;
  /** Lay of the gun: traverse from the facing and elevation (radians), and where the crew wants it laid. */
  aimYaw = 0;
  aimPitch = 0;
  wantYaw = 0;
  wantPitch = 0;
  /** Range set on the sight, metres. */
  sightRange = 400;
  gunner: Soldier | null = null;
  loader: Soldier | null = null;
  /** Trigger held by the gunner (player or AI). */
  trigger = false;
  /** Extra aiming error of the gunner (AI), degrees. */
  aimError = 0;
  /** Online: simulated on another machine (its crew is a puppet there); the room id of that machine. */
  remote = false;
  remoteFrom = '';
  remoteSeen = 0;
  /** Position in battle.emplaced (the network id). */
  netIndex = -1;
  /** Wrecked by a blast: nobody can use it any more. */
  destroyed = false;
  /** AI crews keep away until this battle time (they abandoned it under close fire). */
  abandonedUntil = 0;
  /**
   * Laying error of its AI crew, times this: below 1 for a gun laid on registered fire lines (the Omaha MGs had every
   * yard of the beach ranged in for weeks: ScenarioDef.registeredFire).
   */
  layError = 1;
  readonly root = new Group();
  private model: Group;
  private authored = false;
  private mount!: Object3D;
  private elev!: Object3D;
  private muzzleNode!: Object3D;
  private eyeNode!: Object3D;
  private mountQ = new Quaternion();
  private elevQ = new Quaternion();
  /** Gunner's and loader's places in the gun's frame with the gun laid straight ahead. */
  private seatLocal = new Vector3();
  private loaderLocal: Vector3 | null = null;
  private pivotLocal = new Vector3();
  private readonly rng: Rng;
  private steamUntil = 0;
  private hazeUntil = 0;
  collider: Collider | null = null;

  constructor(spec: EmplacedSpec, pos: Vector3, facing: number) {
    this.spec = spec;
    this.mech = new GunMechanism(spec);
    this.munition = findMunition(spec.munition);
    this.pos = pos.clone();
    this.facing = facing;
    this.rng = new Rng(0x5eed + this.id * 7919);
    this.root.position.copy(this.pos);
    this.root.rotation.y = facing;
    this.model = this.build();
    this.root.add(this.model);
    this.pose();
  }

  /** Side of the gun: its crew's, or the side that issues it while nobody serves it. */
  get faction(): Faction {
    return this.gunner?.faction ?? this.spec.side;
  }

  get name(): string {
    return this.spec.name;
  }

  get manned(): boolean {
    return !!this.gunner;
  }

  /** Whether the authored model is used (false: procedural stand-in). */
  get hasModel(): boolean {
    return this.authored;
  }

  private build(): Group {
    const src = scenes.get(this.spec.model);
    this.authored = !!src;
    const g = src ? (src.clone(true) as Group) : standIn(this.spec);
    if (src) {
      splitLods(g);
      g.traverse((o) => {
        if ((o as Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
    }
    const mount = node(g, 'MOUNT_PIVOT') ?? g;
    const elev = node(g, 'ELEV_PIVOT') ?? mount;
    this.mount = mount;
    this.elev = elev;
    this.mountQ.copy(mount.quaternion);
    this.elevQ.copy(elev.quaternion);
    g.updateMatrixWorld(true);
    const inv = g.matrixWorld.clone().invert();
    const local = (o: Object3D): Vector3 => o.getWorldPosition(new Vector3()).applyMatrix4(inv);
    let muzzle = node(g, 'MUZZLE');
    if (!muzzle) {
      muzzle = new Object3D();
      muzzle.position.set(0, 0, -this.spec.muzzleForward);
      elev.add(muzzle);
    }
    let eye = node(g, 'SIGHT_EYE');
    if (!eye) {
      eye = new Object3D();
      eye.position.set(0, 0.1, 0.5);
      elev.add(eye);
    }
    this.muzzleNode = muzzle;
    this.eyeNode = eye;
    this.pivotLocal.copy(local(mount));
    const seat = node(g, 'SEAT') ?? node(g, 'GUNNER');
    this.seatLocal.copy(seat ? local(seat) : new Vector3(0, 0, this.spec.seatBack)).setY(0);
    const ld = node(g, 'LOADER');
    this.loaderLocal = ld ? local(ld).setY(0) : null;
    return g;
  }

  /** Swaps the stand-in for the authored model once it has loaded. */
  refreshModel(): void {
    if (this.authored || !scenes.has(this.spec.model)) return;
    this.root.remove(this.model);
    this.model = this.build();
    this.root.add(this.model);
    this.pose();
  }

  /** World yaw of the bore (game convention). */
  get worldYaw(): number {
    return this.facing + this.aimYaw;
  }

  /** Unit vector along the bore (before the sight's superelevation). */
  boreDir(out = new Vector3()): Vector3 {
    const y = this.worldYaw, cp = Math.cos(this.aimPitch);
    return out.set(-Math.sin(y) * cp, Math.sin(this.aimPitch), -Math.cos(y) * cp);
  }

  muzzle(out = new Vector3()): Vector3 {
    return this.muzzleNode.getWorldPosition(out);
  }

  /** The gunner's eye at the sight. */
  sightEye(out = new Vector3()): Vector3 {
    return this.eyeNode.getWorldPosition(out);
  }

  /** Traverse pivot in the world. */
  pivot(out = new Vector3()): Vector3 {
    return out.copy(this.pivotLocal).applyAxisAngle(UP, this.facing).add(this.pos);
  }

  /** A place in the gun's frame (laid straight ahead) turned with the traverse, in the world (y = ground at the gun). */
  private placeWorld(local: Vector3, out = new Vector3()): Vector3 {
    const p = out.copy(local).sub(this.pivotLocal).applyAxisAngle(UP, this.aimYaw).add(this.pivotLocal);
    return p.applyAxisAngle(UP, this.facing).add(this.pos).setY(this.pos.y);
  }

  /** Where the gunner lies or sits. */
  seatWorld(out = new Vector3()): Vector3 {
    return this.placeWorld(this.seatLocal, out);
  }

  /** Where the assistant is, on the feed side. */
  loaderWorld(out = new Vector3()): Vector3 {
    const l = this.loaderLocal ?? new Vector3(this.spec.feedSide * 0.85, 0, this.seatLocal.z * 0.55);
    return this.placeWorld(l, out);
  }

  /** Point a crew must reach to take the gun (behind the seat). */
  approachPoint(out = new Vector3()): Vector3 {
    const back = new Vector3(0, 0, this.seatLocal.z + 0.4);
    return this.placeWorld(back, out);
  }

  /** Lays the gun (offset from the facing, radians) within the mount's limits. */
  setAim(yaw: number, pitch: number): void {
    const a = clampAim(this.spec, yaw, pitch);
    this.wantYaw = a.yaw;
    this.wantPitch = a.pitch;
  }

  /** A soldier takes the gun as gunner or assistant. */
  man(s: Soldier, role: 'gunner' | 'loader' = 'gunner'): boolean {
    if (this.destroyed || !s.alive || s.inVehicle) return false;
    const cur = crewOf.get(s);
    if (cur && cur !== this) return false;
    if (role === 'gunner') {
      if (this.gunner && this.gunner !== s) return false;
      if (this.loader === s) this.loader = null;
      this.gunner = s;
    } else {
      if (this.loader && this.loader !== s) return false;
      if (this.gunner === s) return false;
      this.loader = s;
    }
    crewOf.set(s, this);
    s.sprinting = false;
    s.aiming = false;
    s.vel.set(0, 0, 0);
    return true;
  }

  /** A crewman leaves (he gets up behind the gun if alive). */
  unman(s: Soldier, ctx?: BattleContext): void {
    if (crewOf.get(s) === this) crewOf.delete(s);
    if (this.gunner === s) {
      this.gunner = null;
      this.trigger = false;
      this.mech.release();
      // the assistant moves up to the gun
      if (this.loader && this.loader.alive) {
        const l = this.loader;
        this.loader = null;
        this.man(l, 'gunner');
      }
    }
    if (this.loader === s) this.loader = null;
    if (s.alive && ctx) {
      const p = this.approachPoint();
      const nav = ctx.world.nav;
      const free = nav?.nearestFree(p.x, p.z, 3) ?? { x: p.x, z: p.z };
      s.spawnAt(free.x, ctx.world.col.heightAt(free.x, free.z), free.z, this.worldYaw);
      if (s.stance === 'prone') s.setStance('crouch', ctx);
    }
  }

  /** Everyone leaves (the gun is taken over from another machine, wrecked, or abandoned). */
  unmanAll(ctx?: BattleContext): void {
    const l = this.loader;
    if (l) this.unman(l, ctx);
    const g = this.gunner;
    if (g) this.unman(g, ctx);
  }

  /** A blast nearby: close enough, it wrecks the gun (the crew take the blast as soldiers). */
  onBlast(point: Vector3, explosiveKg: number, ctx: BattleContext): void {
    if (this.destroyed) return;
    const d = point.distanceTo(this.pivot());
    if (d > blastRadius(explosiveKg) * 0.35) return;
    this.destroyed = true;
    this.unmanAll(ctx);
    this.mech.release();
    // knocked over
    this.model.rotation.z = (this.rng.next() - 0.5) * 1.2;
    this.model.rotation.x = 0.35;
    this.model.position.y = -0.1;
  }

  /** Starts a belt change. */
  reload(): boolean {
    return this.mech.startReload(!!this.loader?.alive);
  }

  /** Barrel change (air-cooled) or water for the jacket (water-cooled). */
  service(): boolean {
    return this.mech.startService(!!this.loader?.alive);
  }

  private viewFar = false;
  private viewShadow = true;

  /**
   * Drawn by camera distance: beyond 240 m a tripod gun is a pixel or two (its nest, the map's sandbags or the Tobruk,
   * is still drawn), and only guns within 80 m cast shadows. A line of thirty MGs on the bluffs costs nothing far off.
   */
  setViewDistance(d: number): void {
    const far = d > 240, shadow = d < 80;
    if (far !== this.viewFar) {
      this.viewFar = far;
      this.root.visible = !far;
    }
    if (shadow !== this.viewShadow) {
      this.viewShadow = shadow;
      this.root.traverse((o) => {
        if ((o as Mesh).isMesh) o.castShadow = shadow;
      });
    }
  }

  update(dt: number, ctx: BattleContext): void {
    if (!this.authored) this.refreshModel();
    // the crew still there?
    if (this.loader && (!this.loader.alive || crewOf.get(this.loader) !== this)) {
      const l = this.loader;
      this.loader = null;
      if (crewOf.get(l) === this) crewOf.delete(l);
    }
    if (this.gunner && (!this.gunner.alive || crewOf.get(this.gunner) !== this)) {
      const g = this.gunner;
      if (crewOf.get(g) === this) crewOf.delete(g);
      this.gunner = null;
      this.trigger = false;
      this.mech.release();
      if (this.loader && !this.remote) {
        const l = this.loader;
        this.loader = null;
        crewOf.delete(l);
        this.man(l, 'gunner');
      }
    }
    // laying the gun: it follows the crew's wish at the rate the mount allows
    const max = this.spec.slewDegS * DEG * dt * (this.remote ? 2 : 1);
    this.aimYaw += clamp(wrapRad(this.wantYaw - this.aimYaw), -max, max);
    this.aimPitch += clamp(this.wantPitch - this.aimPitch, -max, max);
    const a = clampAim(this.spec, this.aimYaw, this.aimPitch);
    this.aimYaw = a.yaw;
    this.aimPitch = a.pitch;
    this.pose();
    if (this.remote) {
      // shots arrive from the machine that simulates it; the heat follows its rate of fire roughly
      this.mech.update(dt, 1);
      this.effectsTick(ctx);
      return;
    }
    const cooked = this.mech.update(dt, this.rng.next());
    if (cooked && !this.destroyed) this.shoot(ctx);
    if (this.trigger && this.gunner && !this.destroyed) {
      let guard = 0;
      while (this.mech.canFire() && guard++ < 8) {
        if (!this.mech.fire(this.rng.next())) break;
        this.shoot(ctx);
      }
    } else this.mech.release();
    this.placeCrew(ctx);
    this.effectsTick(ctx);
  }

  /** Puts the crew in their places behind the gun every frame. */
  private placeCrew(ctx: BattleContext): void {
    const col = ctx.world.col;
    const g = this.gunner;
    if (g && g.alive) {
      const p = this.seatWorld();
      g.spawnAt(p.x, col.heightAt(p.x, p.z), p.z, this.worldYaw);
      g.pitch = this.aimPitch;
      g.vel.set(0, 0, 0);
      g.sprinting = false;
      if (g.stance !== this.spec.gunnerStance) g.setStance(this.spec.gunnerStance);
    }
    const l = this.loader;
    if (l && l.alive) {
      const p = this.loaderWorld();
      l.spawnAt(p.x, col.heightAt(p.x, p.z), p.z, this.worldYaw);
      l.pitch = 0;
      l.vel.set(0, 0, 0);
      l.sprinting = false;
      const st = this.spec.gunnerStance === 'prone' ? 'prone' : 'crouch';
      if (l.stance !== st) l.setStance(st);
    }
  }

  /** One round leaves the muzzle. */
  private shoot(ctx: BattleContext): void {
    const src = this.gunner;
    const dir = this.boreDir();
    const right = new Vector3(Math.cos(this.worldYaw), 0, -Math.sin(this.worldYaw));
    const up = new Vector3().crossVectors(right, dir).normalize();
    // the sight's superelevation for its range; at high angles gravity bends the path less across the bore
    const zero = zeroFor(this.munition, this.spec.muzzleVelocity, this.sightRange) * Math.cos(this.aimPitch);
    const spread = (this.spec.dispersionDeg * heatSpread(this.mech.heat) + this.aimError) * DEG;
    // tripod dispersion is close to normal about the point of aim
    const r = spread * Math.min(2.5, Math.abs(this.rng.gaussian())) * 0.7;
    const ang = this.rng.next() * Math.PI * 2;
    dir.addScaledVector(right, Math.cos(ang) * r).addScaledVector(up, Math.sin(ang) * r + zero).normalize();
    const origin = this.muzzle();
    const tracer = this.spec.tracerEvery > 0 && this.mech.fired % this.spec.tracerEvery === 0;
    const ignore = [this.gunner, this.loader].filter((s): s is Soldier => !!s);
    ctx.fire({ origin, velocity: dir.clone().multiplyScalar(this.spec.muzzleVelocity), munition: this.munition, source: src, tracer, ignore, fuseS: this.spec.selfDestructS });
    ctx.effects.muzzleFlash(origin, dir, this.munition.diameterMm >= 30 ? 2.2 : this.munition.diameterMm >= 20 ? 1.6 : 1.1, ctx.isPlayer(src));
    audio.shot(this.spec.shot, origin, { own: ctx.isPlayer(src), key: this.spec.shot === 'mg' });
  }

  /** Steam from a boiling jacket, haze off a hot barrel. */
  private effectsTick(ctx: BattleContext): void {
    const h = this.mech.heat;
    const t = ctx.time;
    if (this.spec.cooling === 'water' && h.waterL > 0 && h.tempC >= 99 && t > this.steamUntil) {
      this.steamUntil = t + 2;
      const at = this.muzzle().lerp(this.pivot(), 0.5);
      at.y += 0.08;
      ctx.effects.burn(() => (this.mech.heat.tempC >= 99 ? at : null), 2, 'coolant', 0.12);
    } else if (h.tempC > 380 && this.mech.sinceShot < 6 && t > this.hazeUntil) {
      this.hazeUntil = t + 1.5;
      const at = this.muzzle().lerp(this.pivot(), 0.4);
      ctx.effects.burn(() => (this.mech.heat.tempC > 380 ? at : null), 1.5, 'smoke', 0.06);
    }
  }

  /** Model pivots follow the lay. */
  private pose(): void {
    this.mount.quaternion.copy(this.mountQ).multiply(TMPQ.setFromAxisAngle(UP, this.aimYaw));
    if (this.elev !== this.mount) this.elev.quaternion.copy(this.elevQ).multiply(TMPQ.setFromAxisAngle(RIGHT, this.aimPitch));
    else this.mount.quaternion.multiply(TMPQ.setFromAxisAngle(RIGHT, this.aimPitch));
    this.root.updateMatrixWorld(true);
  }

  dispose(): void {
    this.unmanAll();
    this.root.parent?.remove(this.root);
  }
}

const UP = new Vector3(0, 1, 0);
const RIGHT = new Vector3(1, 0, 0);
const TMPQ = new Quaternion();
