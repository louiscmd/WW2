// Tank entity: tracked drive with terrain following, turret and gun laying, main gun + coaxial MG,
// armour plates with angle-dependent penetration, ricochets and module/crew damage.
import {
  Box3, BoxGeometry, CylinderGeometry, Euler, Group, InstancedMesh, LOD, Matrix4, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion,
  SphereGeometry, Vector3,
} from 'three';
import { audio, safeSound } from '../core/audio';
import { clamp, DEG, Rng } from '../core/math';
import { blastRadius, Faction, findMunition, isExplosive, Munition, zeroElevation } from '../sim/ballistics';
import {
  applyBlast, ArmorZone, canDrive, canFire, crewAlive, DriveState, fieldRepair, hitExposedCommander, isSmallArms,
  fordDepth, newTankDamage, reloadFactor, resolveProjectileHit, stepDrive, WADE_SWIM_DEPTH, TankDamage, TankSpec, tankHealth, tickFire, traverse,
} from '../sim/armor';
import { findWeapon, WeaponSpec } from '../sim/infantry';
import { mat, tankCrossMaterial } from '../world/assets';
import { tankScheme } from '../world/liveries';
import { loadTankModels, tankScene } from '../world/models';
import type { Soldier } from './soldier';
import type { BattleContext, Combatant, EntityHit, HitResponse } from './types';
import { HitBox, rayBoxes } from './vehicleUtil';
import type { SurfaceMaterial } from '../sim/ballistics';

/** Obstacles a tank crushes or pushes through when they are low (see Tank.footprintBlocked). */
const SOFT_OBSTACLE = new Set<SurfaceMaterial>(['sandbag', 'earth', 'sand', 'wood']);
/** Hard obstacles a tank climbs or shoves aside only when they are low and small (rubble, wall stumps). */
const HARD_OBSTACLE = new Set<SurfaceMaterial>(['brick', 'concrete', 'steel', 'glass']);

let nextId = 20000;


/** Beyond this camera distance an authored tank shows its `_lod1` meshes instead of the full model. */
const LOD_DISTANCE = 120;
/** One repeat of the camouflage pattern on authored models (their paint UVs are in metres). */
const CAMO_TILE_M = 3.4;
/** How far the main gun's barrel runs back on recoil (m). */
const RECOIL_M = 0.16;
/** Turret-yaw steps of the gun depression table (2.5 degrees each). */
const DEPRESSION_STEPS = 144;
/** Clearance kept between the barrel and the hull (deck, engine deck, fittings) when depressed over it (m). */
const DECK_CLEARANCE_M = 0.03;
/** Depression tables by tank model (the hull geometry is shared by every tank of a type). */
const depressionTables = new Map<string, Float32Array>();

/** Hit boxes exported with an authored model: the `hitBoxes` extras of its hull / turret node (tank_lib.export_hits). */
function authoredHitBoxes(v: unknown): HitBox[] | null {
  if (typeof v !== 'string') return null;
  try {
    const list = JSON.parse(v) as { zone?: unknown; c?: unknown; h?: unknown }[];
    const out: HitBox[] = [];
    for (const b of list) {
      const c = b.c as number[], h = b.h as number[];
      if (typeof b.zone !== 'string' || !Array.isArray(c) || !Array.isArray(h) || c.length !== 3 || h.length !== 3) continue;
      out.push({ zone: b.zone, c: new Vector3(c[0], c[1], c[2]), h: new Vector3(Math.abs(h[0]), Math.abs(h[1]), Math.abs(h[2])) });
    }
    return out.length ? out : null;
  } catch {
    return null;
  }
}

/**
 * Lowest gun pitch (rad) for each turret-yaw step so the barrel clears the hull: the hull's surfaces below the
 * trunnion are rasterised into a height map (hull frame, 5 cm cells), and for every yaw the barrel line is
 * walked out to the muzzle across its width; each column it crosses asks for atan((h + r + clearance - trunnion
 * height) / distance). Like the deck-clearance cams of real turrets, this lifts the gun over a raised engine deck
 * when the turret swings to the rear. Neighbouring steps are merged so interpolation never undercuts.
 */
function depressionTable(meshes: Mesh[], toHull: Matrix4[], ringPos: Vector3, gunPos: Vector3, barrelLen: number, barrelR: number,
  minRad: number, maxRad: number): Float32Array {
  const cell = 0.05;
  const ty = ringPos.y + gunPos.y;
  const reach = Math.hypot(gunPos.x, gunPos.z) + barrelLen + barrelR + 0.1;
  const n = Math.ceil((2 * reach) / cell);
  const x0 = ringPos.x - reach, z0 = ringPos.z - reach;
  const H = new Float32Array(n * n).fill(-Infinity);
  const put = (x: number, y: number, z: number): void => {
    if (y > ty) return;
    const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
    if (i < 0 || j < 0 || i >= n || j >= n) return;
    const k = j * n + i;
    if (y > H[k]) H[k] = y;
  };
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  meshes.forEach((m, mi) => {
    const pos = m.geometry.attributes.position;
    if (!pos) return;
    const idx = m.geometry.index;
    const tris = idx ? idx.count / 3 : pos.count / 3;
    const mat4 = toHull[mi];
    for (let t = 0; t < tris; t++) {
      const ia = idx ? idx.getX(3 * t) : 3 * t, ib = idx ? idx.getX(3 * t + 1) : 3 * t + 1, ic = idx ? idx.getX(3 * t + 2) : 3 * t + 2;
      a.fromBufferAttribute(pos, ia).applyMatrix4(mat4);
      b.fromBufferAttribute(pos, ib).applyMatrix4(mat4);
      c.fromBufferAttribute(pos, ic).applyMatrix4(mat4);
      if (Math.min(a.y, b.y, c.y) > ty) continue;
      const e = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
      const steps = Math.min(80, Math.ceil(e / (cell * 0.6)));
      for (let u = 0; u <= steps; u++) {
        for (let v = 0; v <= steps - u; v++) {
          const fu = u / steps, fv = v / steps;
          put(a.x + (b.x - a.x) * fu + (c.x - a.x) * fv, a.y + (b.y - a.y) * fu + (c.y - a.y) * fv, a.z + (b.z - a.z) * fu + (c.z - a.z) * fv);
        }
      }
    }
  });
  const raw = new Float32Array(DEPRESSION_STEPS);
  const start = Math.max(0.2, barrelR * 3);
  for (let k = 0; k < DEPRESSION_STEPS; k++) {
    const yaw = (k / DEPRESSION_STEPS) * 2 * Math.PI;
    const sn = Math.sin(yaw), cs = Math.cos(yaw);
    // trunnion in the hull frame, barrel direction (turret forward is -Z) and the barrel's right side
    const tx = ringPos.x + gunPos.x * cs + gunPos.z * sn, tz = ringPos.z - gunPos.x * sn + gunPos.z * cs;
    const fx = -sn, fz = -cs, rx = cs, rz = -sn;
    let need = minRad;
    for (let d = start; d <= barrelLen; d += cell * 0.5) {
      for (let o = -1; o <= 1; o += 0.5) {
        const x = tx + fx * d + rx * o * barrelR, z = tz + fz * d + rz * o * barrelR;
        const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const h = H[j * n + i];
        if (h === -Infinity) continue;
        need = Math.max(need, Math.atan2(h + barrelR + DECK_CLEARANCE_M - ty, d));
      }
    }
    raw[k] = Math.min(maxRad, need);
  }
  const out = new Float32Array(DEPRESSION_STEPS);
  for (let k = 0; k < DEPRESSION_STEPS; k++) {
    out[k] = Math.max(raw[(k + DEPRESSION_STEPS - 1) % DEPRESSION_STEPS], raw[k], raw[(k + 1) % DEPRESSION_STEPS]);
  }
  return out;
}

/**
 * The scheme material with its pattern scaled for UVs in metres (shared by all tanks of a scheme). With
 * `weathered`, the model's vertex colours (baked mud, dust and shade) multiply the scheme's colours.
 */
const authoredPaint = new Map<string, MeshStandardMaterial>();
function paintFor(base: MeshStandardMaterial, weathered: boolean): MeshStandardMaterial {
  const key = `${base.uuid}:${weathered}`;
  let m = authoredPaint.get(key);
  if (m) return m;
  m = base.clone();
  m.vertexColors = weathered;
  if (base.map) {
    const t = base.map.clone();
    t.repeat.set(1 / CAMO_TILE_M, 1 / CAMO_TILE_M);
    t.needsUpdate = true;
    m.map = t;
  }
  authoredPaint.set(key, m);
  return m;
}

/** Radius of a spinning part from its geometry (fallback when the glb has no `radius` property). */
function partRadius(o: Object3D): number {
  const b = new Box3();
  o.traverse((c) => {
    const g = (c as Mesh).geometry;
    if (!g) return;
    if (!g.boundingBox) g.computeBoundingBox();
    b.union(g.boundingBox!);
  });
  return b.isEmpty() ? 0.3 : Math.max(0.05, (b.max.y - b.min.y) / 2);
}

/** Spinning parts sharing one mesh: instance i sits at pos[i] and turns about its local X. */
interface SpinBatch {
  mesh: InstancedMesh;
  side: 0 | 1;
  radius: number;
  pos: Vector3[];
  /** Transform of the primitive inside its node (identity for single-material parts). */
  local: Matrix4;
}

const _q = new Quaternion();
const _one = new Vector3(1, 1, 1);
const _xAxis = new Vector3(1, 0, 0);

/** Track links instanced along the closed pitch-line path exported with track_L / track_R. */
interface TrackRig {
  mesh: InstancedMesh;
  side: 0 | 1;
  x: number;
  pitch: number;
  /** Path points (game frame y, z), closed, with cumulative arc length. */
  ys: Float64Array;
  zs: Float64Array;
  cum: Float64Array;
  length: number;
  /** Offset the links were last placed at. */
  placed: number;
}

const _m4 = new Matrix4();
const _a = new Vector3();
const _b = new Vector3();
const _t = new Vector3();
const _n = new Vector3();
const _x = new Vector3();
const _z = new Vector3();

export class Tank implements Combatant {
  readonly id = nextId++;
  readonly kind = 'tank' as const;
  readonly spec: TankSpec;
  faction: Faction;
  name: string;
  tag?: string;
  alive = true;
  readonly pos = new Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  readonly quat = new Quaternion();
  drive: DriveState = { speed: 0, yawRate: 0 };
  throttle = 0;
  steer = 0;
  damage: TankDamage;
  turretYaw = 0;
  /** Online: a puppet of a tank simulated by the host. */
  remote = false;
  gunPitch = 0;
  readonly aimPoint = new Vector3();
  hasAim = false;
  /** Automatically compensate bullet drop for the aim point (arcade / AI). */
  autoRange = true;
  ammoIndex = 0;
  ammo: number[];
  readonly munitions: Munition[];
  reloadTimer = 0;
  clipLeft: number;
  mgAmmo: number;
  mgTimer = 0;
  mgTrigger = false;
  readonly mg: WeaponSpec;
  readonly mgMunition: Munition;
  occupant: Soldier | null = null;
  playerControlled = false;
  lastAttacker: Combatant | null = null;
  readonly model = new Group();
  readonly turret = new Group();
  readonly gun = new Group();
  readonly center = new Vector3();
  readonly boundRadius: number;
  private readonly hullBoxes: HitBox[];
  private readonly turretBoxes: HitBox[];
  /** Lowest gun pitch by turret yaw (depressionTable); null until the model is built. */
  private depression: Float32Array | null = null;
  private readonly hullH: number;
  private readonly rng: Rng;
  private recoilAnim = 0;
  private readonly zeroCache = new Map<string, number>();
  // Authored (glb) model: LOD switch, spinning running gear, animated track links, gun empties.
  private authored = false;
  private hullLod: LOD | null = null;
  private readonly spinners: { obj: Object3D; side: 0 | 1; radius: number }[] = [];
  /** Identical spinning parts (road wheels, return rollers) drawn as one instanced mesh per material and side. */
  private readonly spinBatches: SpinBatch[] = [];
  private readonly tracks: TrackRig[] = [];
  private readonly recoilParts: { obj: Object3D; z: number }[] = [];
  private muzzleNode: Object3D | null = null;
  /** DD tanks: the flotation screen folded on the deck and raised (top-level meshes of the glb, never LOD-switched). */
  private ddScreen: { up: Object3D; down: Object3D } | null = null;
  /** Depth of water under the hull (m), updated every step. */
  waterDepth = 0;
  private mgNode: Object3D | null = null;
  /** Height of the trunnion axis above the turret ring (authored model). */
  private gunHeight = 0;
  private halfGauge = 1;
  /** Distance travelled by the left and right tracks (m), for wheels and links. */
  private readonly travel: [number, number] = [0, 0];
  private readonly lastPos = new Vector3();
  private lastYaw = 0;
  private gearInit = false;

  /** Camouflage scheme index (liveries.ts). */
  readonly camo: number;

  /**
   * Commander's hatch. In 1939 tank commanders mostly fought standing in the open hatch to see (the
   * vision slits showed little); under fire they ducked in and closed it. AI tanks open it again after
   * a quiet spell; for the player's tank the controller may set `playerHatch` (commander's view).
   */
  playerHatch = false;
  /** Seconds since the tank was last struck by anything. */
  private quiet = 0;
  private hatchClosed = false;
  /** A grenade burst already applied to this tank by the grenade system (see skipBlastAt). */
  private skipBlast: Vector3 | null = null;
  private commanderFigure: Group | null = null;
  private readonly headBox: HitBox[];

  constructor(spec: TankSpec, faction: Faction, camo = 0) {
    this.spec = spec;
    this.camo = camo;
    this.faction = faction;
    this.name = spec.name;
    this.damage = newTankDamage(spec);
    this.ammo = spec.ammo.map((a) => a.count);
    this.munitions = spec.ammo.map((a) => findMunition(a.munition));
    this.clipLeft = spec.clipSize;
    this.mg = findWeapon(spec.mg);
    this.mgMunition = findMunition(this.mg.munition);
    this.mgAmmo = spec.mgAmmo;
    this.rng = new Rng(this.id * 31);
    this.boundRadius = Math.hypot(spec.length, spec.width, spec.height) * 0.55;
    this.hullH = Math.max(0.6, spec.height - spec.turret[2] - 0.35);
    const W = spec.width, L = spec.length;
    this.hullBoxes = [
      { zone: 'hull', c: new Vector3(0, 0.35 + this.hullH / 2, 0), h: new Vector3(W / 2 - 0.42, this.hullH / 2, L / 2) },
      { zone: 'trackL', c: new Vector3(-W / 2 + 0.21, 0.4, 0), h: new Vector3(0.21, 0.4, L / 2 - 0.05) },
      { zone: 'trackR', c: new Vector3(W / 2 - 0.21, 0.4, 0), h: new Vector3(0.21, 0.4, L / 2 - 0.05) },
    ];
    const [tw, tl, th] = spec.turret;
    this.turretBoxes = [{ zone: 'turret', c: new Vector3(0, th / 2, 0), h: new Vector3(tw / 2, th / 2, tl / 2) }];
    // Head and shoulders of a commander standing in the open hatch (turret frame; the hatch is a little aft).
    this.headBox = [{ zone: 'commanderHead', c: new Vector3(0, th + 0.27, tl * 0.15), h: new Vector3(0.24, 0.29, 0.2) }];
    const authored = tankScene(spec.model ?? spec.id);
    if (authored) this.buildAuthored(authored);
    else {
      this.buildModel();
      // Menus (garage preview) can build a tank before the models are loaded: swap in the authored model
      // when it arrives. In battle the models are loaded first, so this only matters for ids without one.
      void loadTankModels().then(() => this.upgradeModel());
    }
  }

  /** Replaces the procedural model with the authored one once it is loaded. */
  private upgradeModel(): void {
    if (this.authored || !this.alive) return;
    const scene = tankScene(this.spec.model ?? this.spec.id);
    if (!scene) return;
    this.model.traverse((o) => {
      if ((o as Mesh).isMesh) (o as Mesh).geometry.dispose();
    });
    this.model.clear();
    this.turret.clear();
    this.gun.clear();
    this.turret.position.set(0, 0, 0);
    this.gun.position.set(0, 0, 0);
    this.buildAuthored(scene);
    this.syncModel();
  }

  /**
   * Builds the tank from its glb (tools/blender/tank_lib.py, contract in docs/ASSET_PIPELINE.md): hull parts and
   * spinning wheels in the model, the 'turret' node's children under this.turret (at its pivot), the 'gun'
   * node's children under this.gun (trunnion), '_lod1' meshes behind a LOD switch, and the track links as
   * instanced meshes that follow the exported track path.
   */
  private buildAuthored(scene: Object3D): void {
    const scheme = tankScheme(this.spec, this.camo).material;
    this.model.rotation.order = 'YXZ';
    const high = new Group();
    const low = new Group();
    let link: Mesh | null = null;
    const trackNodes: Object3D[] = [];
    const spinNodes: { obj: Object3D; side: 0 | 1; radius: number }[] = [];
    scene.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh && !Array.isArray(mesh.material) && mesh.material.name === 'paint') mesh.material = paintFor(scheme, !!mesh.geometry.attributes.color);
    });
    for (const c of [...scene.children]) {
      const name = c.name;
      if (name === 'hull') {
        // the model's own armour boxes replace the spec-sized ones (only when they include the hull itself)
        const boxes = authoredHitBoxes(c.userData.hitBoxes);
        if (boxes && boxes.some((b) => b.zone === 'hull')) this.hullBoxes.splice(0, this.hullBoxes.length, ...boxes);
      }
      if (name === 'turret') {
        this.adoptTurret(c);
        continue;
      }
      if (name === 'track_link') {
        c.traverse((o) => {
          if ((o as Mesh).isMesh && !link) link = o as Mesh;
        });
        continue;
      }
      if (name === 'dd_screen_up' || name === 'dd_screen_down') {
        this.model.add(c);
        if (name === 'dd_screen_up') c.visible = false;
        const up = name === 'dd_screen_up' ? c : this.ddScreen?.up, down = name === 'dd_screen_down' ? c : this.ddScreen?.down;
        this.ddScreen = { up: up ?? c, down: down ?? c };
        continue;
      }
      if (/^track_[LR]$/.test(name)) {
        trackNodes.push(c);
        continue;
      }
      if (name.endsWith('_lod1')) {
        low.add(c);
        continue;
      }
      const m = /^(wheel|sprocket|idler|roller)_([LR])/.exec(name);
      if (m) {
        const r = Number(c.userData.radius);
        spinNodes.push({ obj: c, side: m[2] === 'L' ? 0 : 1, radius: r > 0 ? r : partRadius(c) });
        this.halfGauge = Math.max(this.halfGauge, Math.abs(c.position.x));
        continue;
      }
      high.add(c);
    }
    this.batchSpinners(spinNodes, high);
    for (const t of trackNodes) {
      const rig = link ? this.makeTrackRig(t, link) : null;
      if (rig) {
        this.tracks.push(rig);
        high.add(rig.mesh);
        this.halfGauge = Math.abs(rig.x);
      } else high.add(t);
    }
    this.hullLod = this.withLod(this.model, high, low);
    this.model.add(this.turret);
    this.model.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    this.authored = true;
    this.buildDepression(high, `${this.spec.id}:glb`);
  }

  /**
   * Fills this.depression from the hull meshes under `hullRoot` (the turret, instanced running gear and LOD
   * stand-ins are left out), the trunnion position and the barrel (authored: the muzzle empty and the barrel
   * mesh's radius over its front part; procedural: the spec's barrel length).
   */
  private buildDepression(hullRoot: Object3D, key: string): void {
    const cached = depressionTables.get(key);
    if (cached) {
      this.depression = cached;
      return;
    }
    this.model.updateMatrixWorld(true);
    const inv = this.model.matrixWorld.clone().invert();
    const meshes: Mesh[] = [];
    const toHull: Matrix4[] = [];
    const skip = new Set<Object3D>([this.turret]);
    hullRoot.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh || (o as InstancedMesh).isInstancedMesh || o.name.endsWith('_lod1')) return;
      for (let p: Object3D | null = o; p; p = p.parent) if (skip.has(p)) return;
      meshes.push(m);
      toHull.push(inv.clone().multiply(m.matrixWorld));
    });
    let len = this.spec.barrelLength + 0.1;
    if (this.muzzleNode) len = this.muzzleNode.position.length();
    let r = 0.05;
    if (this.recoilParts.length) {
      let rr = 0;
      const v = new Vector3();
      for (const part of this.recoilParts) {
        part.obj.traverse((o) => {
          const g = (o as Mesh).geometry;
          const pos = g?.attributes.position;
          if (!pos) return;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i);
            if (-v.z > 0.35 * len) rr = Math.max(rr, Math.abs(v.x), Math.abs(v.y));
          }
        });
      }
      if (rr > 0.01) r = Math.min(0.12, rr);
    }
    const table = depressionTable(meshes, toHull, this.turret.position.clone(), this.gun.position.clone(), len, r,
      this.spec.gunElevMin * DEG, this.spec.gunElevMax * DEG);
    depressionTables.set(key, table);
    this.depression = table;
  }

  /** Lowest gun pitch (rad) the hull allows at a turret yaw (hull-relative), at least the spec's depression. */
  depressionLimit(turretYaw: number): number {
    const base = this.spec.gunElevMin * DEG;
    const t = this.depression;
    if (!t) return base;
    const f = ((((turretYaw / (2 * Math.PI)) % 1) + 1) % 1) * DEPRESSION_STEPS;
    const i = Math.floor(f) % DEPRESSION_STEPS;
    const u = f - Math.floor(f);
    return Math.max(base, t[i] + (t[(i + 1) % DEPRESSION_STEPS] - t[i]) * u);
  }

  /**
   * Spinning parts that share a mesh (the glb exports the road wheels and return rollers of a side as one mesh
   * used by several nodes) become one InstancedMesh per primitive; the others stay separate objects.
   */
  private batchSpinners(nodes: { obj: Object3D; side: 0 | 1; radius: number }[], parent: Group): void {
    const meshesOf = (o: Object3D): Mesh[] => {
      const out: Mesh[] = [];
      o.traverse((c) => {
        if ((c as Mesh).isMesh) out.push(c as Mesh);
      });
      return out;
    };
    const groups = new Map<string, { nodes: typeof nodes; meshes: Mesh[] }>();
    for (const n of nodes) {
      const ms = meshesOf(n.obj);
      const key = `${n.side}|${n.radius}|${ms.map((m) => m.geometry.uuid).join(',')}`;
      const g = groups.get(key);
      if (g) g.nodes.push(n);
      else groups.set(key, { nodes: [n], meshes: ms });
    }
    for (const g of groups.values()) {
      if (g.nodes.length < 2) {
        for (const n of g.nodes) {
          this.spinners.push(n);
          parent.add(n.obj);
        }
        continue;
      }
      const n0 = g.nodes[0];
      for (const m of g.meshes) {
        const local = new Matrix4();
        if (m !== n0.obj) {
          m.updateMatrix();
          local.copy(m.matrix);
        }
        const im = new InstancedMesh(m.geometry, m.material, g.nodes.length);
        im.name = `${n0.obj.name}_x${g.nodes.length}`;
        im.frustumCulled = false;
        const batch: SpinBatch = { mesh: im, side: n0.side, radius: n0.radius, pos: g.nodes.map((n) => n.obj.position.clone()), local };
        this.spinBatches.push(batch);
        this.turnBatch(batch, 0);
        parent.add(im);
      }
    }
  }

  private turnBatch(b: SpinBatch, angle: number): void {
    _q.setFromAxisAngle(_xAxis, angle);
    for (let i = 0; i < b.pos.length; i++) {
      _m4.compose(b.pos[i], _q, _one).multiply(b.local);
      b.mesh.setMatrixAt(i, _m4);
    }
    b.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Adds high/low detail groups to a parent behind a LOD switch (or just the high group without low parts). */
  private withLod(parent: Object3D, high: Group, low: Group): LOD | null {
    if (!low.children.length) {
      parent.add(high);
      return null;
    }
    const lod = new LOD();
    lod.addLevel(high, 0, 0.05);
    lod.addLevel(low, LOD_DISTANCE, 0.05);
    parent.add(lod);
    return lod;
  }

  /** A pivot node that is itself a mesh keeps its geometry as a part at the pivot. */
  private static pivotMesh(node: Object3D, into: Group): void {
    const m = node as Mesh;
    if (!m.isMesh) return;
    const part = new Mesh(m.geometry, m.material);
    part.name = `${node.name}_body`;
    into.add(part);
  }

  private adoptTurret(node: Object3D): void {
    this.turret.position.copy(node.position);
    const boxes = authoredHitBoxes(node.userData.hitBoxes);
    if (boxes) this.turretBoxes.splice(0, this.turretBoxes.length, ...boxes);
    const high = new Group();
    const low = new Group();
    Tank.pivotMesh(node, high);
    for (const c of [...node.children]) {
      if (c.name === 'gun') this.adoptGun(c);
      else (c.name.endsWith('_lod1') ? low : high).add(c);
    }
    this.withLod(this.turret, high, low);
    this.turret.add(this.gun);
  }

  private adoptGun(node: Object3D): void {
    this.gun.position.copy(node.position);
    this.gunHeight = node.position.y;
    const high = new Group();
    const low = new Group();
    Tank.pivotMesh(node, high);
    for (const c of [...node.children]) {
      if (c.name === 'muzzle') {
        this.muzzleNode = c;
        this.gun.add(c);
      } else if (c.name === 'mg_muzzle') {
        this.mgNode = c;
        this.gun.add(c);
      } else if (c.name.endsWith('_lod1')) low.add(c);
      else {
        high.add(c);
        if (c.name.startsWith('barrel')) this.recoilParts.push({ obj: c, z: c.position.z });
      }
    }
    this.withLod(this.gun, high, low);
  }

  private makeTrackRig(node: Object3D, link: Mesh): TrackRig | null {
    const ud = node.userData as { path?: number[]; x?: number; pitch?: number; links?: number };
    const path = ud.path;
    if (!path || path.length < 8 || !ud.pitch || !ud.links) return null;
    const n = path.length / 2;
    const ys = new Float64Array(n + 1), zs = new Float64Array(n + 1), cum = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) {
      ys[i] = path[(2 * i) % path.length];
      zs[i] = path[(2 * i + 1) % path.length];
      if (i > 0) cum[i] = cum[i - 1] + Math.hypot(ys[i] - ys[i - 1], zs[i] - zs[i - 1]);
    }
    const mesh = new InstancedMesh(link.geometry, link.material, ud.links);
    mesh.name = node.name;
    mesh.frustumCulled = false;
    const rig: TrackRig = {
      mesh, side: node.name.endsWith('L') ? 0 : 1, x: ud.x ?? node.position.x, pitch: ud.pitch, ys, zs, cum, length: cum[n], placed: NaN,
    };
    this.placeLinks(rig, 0);
    return rig;
  }

  /** Point at arc length s on a track path (wraps round the loop). */
  private static pathAt(r: TrackRig, s: number, out: Vector3): Vector3 {
    s = ((s % r.length) + r.length) % r.length;
    let lo = 0, hi = r.cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (r.cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const seg = r.cum[lo + 1] - r.cum[lo];
    const u = seg > 0 ? (s - r.cum[lo]) / seg : 0;
    return out.set(r.x, r.ys[lo] + (r.ys[lo + 1] - r.ys[lo]) * u, r.zs[lo] + (r.zs[lo + 1] - r.zs[lo]) * u);
  }

  /** Lays the links along the path, shifted by `offset` metres in the direction the track runs forward. */
  private placeLinks(r: TrackRig, offset: number): void {
    const off = ((offset % r.length) + r.length) % r.length;
    if (Math.abs(off - r.placed) < 1e-4) return;
    r.placed = off;
    Tank.pathAt(r, off, _a);
    for (let i = 0; i < r.mesh.count; i++) {
      Tank.pathAt(r, off + (i + 1) * r.pitch, _b);
      _t.subVectors(_b, _a).normalize();
      // the link's local axes: X across the track, Y toward the wheels (inner side), Z against the travel
      _n.set(0, _t.z, -_t.y);
      _z.copy(_t).negate();
      _x.crossVectors(_n, _z);
      _m4.makeBasis(_x, _n, _z).setPosition((_a.x + _b.x) / 2, (_a.y + _b.y) / 2, (_a.z + _b.z) / 2);
      r.mesh.setMatrixAt(i, _m4);
      _a.copy(_b);
    }
    r.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Spins wheels and runs the track links from the hull's actual movement (works for puppets too). */
  private animateGear(): void {
    if (!this.authored) return;
    if (!this.gearInit) {
      this.lastPos.copy(this.pos);
      this.lastYaw = this.yaw;
      this.gearInit = true;
      return;
    }
    const dx = this.pos.x - this.lastPos.x, dz = this.pos.z - this.lastPos.z;
    let dyaw = this.yaw - this.lastYaw;
    while (dyaw > Math.PI) dyaw -= 2 * Math.PI;
    while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
    this.lastPos.copy(this.pos);
    this.lastYaw = this.yaw;
    const moved = -Math.sin(this.yaw) * dx - Math.cos(this.yaw) * dz;
    if (Math.abs(moved) > 3 || (moved === 0 && dyaw === 0)) return;
    // yaw decreases when turning right: the left track then runs faster than the right one
    const turn = -dyaw * this.halfGauge;
    this.travel[0] += moved + turn;
    this.travel[1] += moved - turn;
    if (this.hullLod && this.hullLod.getCurrentLevel() !== 0) return;
    for (const sp of this.spinners) sp.obj.rotation.x = (-this.travel[sp.side] / sp.radius) % (2 * Math.PI);
    for (const b of this.spinBatches) this.turnBatch(b, (-this.travel[b.side] / b.radius) % (2 * Math.PI));
    for (const t of this.tracks) this.placeLinks(t, this.travel[t.side]);
  }

  private buildModel(): void {
    const s = this.spec;
    const W = s.width, L = s.length;
    const body = tankScheme(s, this.camo).material;
    const dark = mat(0x26241f, { roughness: 0.9 });
    const steel = mat(0x3a3b3a, { metalness: 0.6, roughness: 0.5 });
    const add = (parent: Object3D, m: Mesh): Mesh => {
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    this.model.rotation.order = 'YXZ';
    const hull = add(this.model, new Mesh(new BoxGeometry(W - 0.84, this.hullH, L), body));
    hull.position.y = 0.35 + this.hullH / 2;
    const fenders = add(this.model, new Mesh(new BoxGeometry(W, 0.06, L * 0.96), body));
    fenders.position.y = 0.82;
    const glacis = add(this.model, new Mesh(new BoxGeometry(W - 0.84, 0.06, this.hullH * 1.1), body));
    glacis.position.set(0, 0.35 + this.hullH * 0.6, -L / 2 + 0.2);
    glacis.rotation.x = -(90 - s.frontSlopeDeg) * DEG * 0.6;
    for (const side of [-1, 1]) {
      const track = add(this.model, new Mesh(new BoxGeometry(0.42, 0.7, L * 0.98), dark));
      track.position.set(side * (W / 2 - 0.21), 0.38, 0);
      const wheels = Math.max(3, Math.round(L / 0.7));
      for (let i = 0; i < wheels; i++) {
        const wh = add(this.model, new Mesh(new CylinderGeometry(0.26, 0.26, 0.44, 10), steel));
        wh.rotation.z = Math.PI / 2;
        wh.position.set(side * (W / 2 - 0.21), 0.3, -L / 2 + 0.35 + (i * (L - 0.7)) / (wheels - 1));
      }
    }
    // Turret group: positioned on the hull roof, rotates in yaw.
    this.turret.position.set(0, 0.35 + this.hullH, -this.spec.turretForward);
    this.model.add(this.turret);
    const [tw, tl, th] = s.turret;
    if (s.turretArcDeg !== undefined) {
      // Turretless tankette: raised superstructure.
      add(this.turret, new Mesh(new BoxGeometry(tw, th, tl), body)).position.y = th / 2;
    } else {
      add(this.turret, new Mesh(new BoxGeometry(tw, th, tl), body)).position.y = th / 2;
      const cup = add(this.turret, new Mesh(new CylinderGeometry(0.28, 0.3, 0.25, 10), body));
      cup.position.set(-tw * 0.2, th + 0.12, tl * 0.2);
      if (this.faction === Faction.Germany) {
        for (const side of [-1, 1]) {
          const cross = new Mesh(new PlaneGeometry(th * 0.7, th * 0.7), tankCrossMaterial());
          cross.rotation.y = side * Math.PI / 2;
          cross.position.set(side * (tw / 2 + 0.01), th / 2, 0);
          this.turret.add(cross);
        }
      }
    }
    this.gun.position.set(s.turretArcDeg !== undefined ? 0.2 : 0, th * 0.55, -tl / 2);
    this.turret.add(this.gun);
    const mantlet = add(this.gun, new Mesh(new BoxGeometry(0.5, 0.36, 0.2), body));
    mantlet.position.z = -0.05;
    const cal = s.gunName ? Math.max(0.035, findMunition(s.ammo[0].munition).diameterMm / 1000) : 0.03;
    const barrel = add(this.gun, new Mesh(new CylinderGeometry(cal * 0.9, cal * 1.3, s.barrelLength, 10), steel));
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = -s.barrelLength / 2 - 0.1;
    this.buildDepression(this.model, `${s.id}:box`);
  }

  place(x: number, z: number, yaw: number, ctx: { world: { col: { heightAt(x: number, z: number): number } } }): void {
    this.pos.set(x, ctx.world.col.heightAt(x, z), z);
    this.yaw = yaw;
    this.turretYaw = 0;
    this.gearInit = false;
    this.syncModel();
  }

  forward(out = new Vector3()): Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** World-space muzzle position and firing direction. */
  muzzle(): { pos: Vector3; dir: Vector3 } {
    this.model.updateMatrixWorld(true);
    const pos = this.muzzleNode
      ? this.muzzleNode.getWorldPosition(new Vector3())
      : new Vector3(0, 0, -this.spec.barrelLength - 0.1).applyMatrix4(this.gun.matrixWorld);
    const dir = new Vector3(0, 0, -1).transformDirection(this.gun.matrixWorld);
    return { pos, dir };
  }

  /** Turret pivot in world space (for aiming and cameras). */
  turretPivot(out = new Vector3()): Vector3 {
    this.model.updateMatrixWorld(true);
    return out.set(0, this.authored ? this.gunHeight : this.spec.turret[2] * 0.55, 0).applyMatrix4(this.turret.matrixWorld);
  }

  get currentMunition(): Munition | null {
    return this.munitions[this.ammoIndex] ?? null;
  }

  selectAmmo(i: number): void {
    if (i < 0 || i >= this.munitions.length || i === this.ammoIndex) return;
    this.ammoIndex = i;
    this.reloadTimer = this.spec.reloadS * reloadFactor(this.spec, this.damage);
    this.clipLeft = this.spec.clipSize;
  }

  get reloadProgress(): number {
    const total = this.spec.reloadS * reloadFactor(this.spec, this.damage);
    return this.reloadTimer <= 0 ? 1 : 1 - this.reloadTimer / total;
  }

  /** Overall condition 0..1 for the health bars (0 once destroyed or knocked out). */
  get health(): number {
    return this.alive ? tankHealth(this.spec, this.damage) : 0;
  }

  /** The commander stands head and shoulders out of the hatch (a target for rifle fire and splinters). */
  get commanderExposed(): boolean {
    if (!this.alive || this.remote || !crewAlive(this.spec, this.damage, 'commander')) return false;
    if (this.playerControlled) return this.playerHatch;
    return !this.hatchClosed;
  }

  /** Under fire: the commander ducks in and closes the hatch; he opens it again after a quiet spell. */
  buttonUp(): void {
    this.quiet = 0;
    this.hatchClosed = true;
  }

  /** The grenade system has applied a hand-grenade burst at `p` itself: the general blast there is skipped. */
  skipBlastAt(p: Vector3): void {
    this.skipBlast = p.clone();
  }

  update(dt: number, ctx: BattleContext): void {
    if (this.remote) {
      this.syncModel();
      return;
    }
    const col = ctx.world.col;
    tickFire(this.damage, dt);
    if (this.alive && this.damage.destroyed) this.destroy(null, ctx);
    this.quiet += dt;
    if (this.hatchClosed && this.quiet > 25) this.hatchClosed = false;
    if (!this.alive) {
      this.syncModel();
      return;
    }
    const mobile = canDrive(this.spec, this.damage);
    const fwd = this.forward();
    const half = this.spec.length * 0.45;
    const hF = col.heightAt(this.pos.x + fwd.x * half, this.pos.z + fwd.z * half);
    const hB = col.heightAt(this.pos.x - fwd.x * half, this.pos.z - fwd.z * half);
    const slope = (hF - hB) / (2 * half);
    const terrain = ctx.world.terrain;
    const offRoad = terrain.surface(this.pos.x, this.pos.z, this.pos.y) !== 'road';
    stepDrive(this.spec, this.drive, { throttle: this.throttle, steer: this.steer }, clamp(slope, -0.7, 0.7), offRoad, this.damage.engine * Math.min(1, this.damage.transmission + 0.3), mobile, dt);
    // Ground that holds a tank back (loose shingle, soft sand): the terrain's going factor caps the speed.
    const going = terrain.tankGoing ? terrain.tankGoing(this.pos.x, this.pos.z, this.pos.y) : 1;
    // In the water: a DD swims on its propellers once it is deep enough, a wading tank crawls.
    this.waterDepth = Math.max(0, terrain.waterLevel - col.groundAt(this.pos.x, this.pos.z, this.pos.y + 1.2));
    const swim = this.spec.swimKmh !== undefined && this.waterDepth > WADE_SWIM_DEPTH;
    const wade = this.waterDepth > 0.4 ? clamp(1 - (this.waterDepth - 0.4) / 2.5, 0.45, 1) : 1;
    const cap = swim ? this.spec.swimKmh! / 3.6 : (this.spec.maxRoadKmh / 3.6) * Math.min(going, wade);
    if (Math.abs(this.drive.speed) > cap) this.drive.speed = Math.sign(this.drive.speed) * cap;
    if (this.ddScreen) {
      const raised = this.waterDepth > WADE_SWIM_DEPTH * 0.6;
      this.ddScreen.up.visible = raised;
      this.ddScreen.down.visible = !raised;
    }
    // A smashed visor block: the driver creeps along on what he can see through the cracked glass.
    if (this.damage.visionDriver < 1) {
      const cap = (this.spec.maxRoadKmh / 3.6) * (0.55 + 0.45 * this.damage.visionDriver);
      if (this.drive.speed > cap) this.drive.speed = cap;
    }
    // Move with collision.
    const newYaw = this.yaw - this.drive.yawRate * dt;
    const nx = this.pos.x + -Math.sin(newYaw) * this.drive.speed * dt;
    const nz = this.pos.z + -Math.cos(newYaw) * this.drive.speed * dt;
    // Low obstacles (sandbag piles, fences, timber, rubble, the stump of a wall) are pushed over or climbed, as real
    // tanks did; walls and buildings still stop it.
    // A hull that has settled into an obstacle (it slid down into a ditch against the revetment, so the
    // timber now stands above its tracks) may back out of it: reversing is never blocked by what it already touches.
    const wedged = this.drive.speed < 0 && this.footprintBlocked(col, this.pos.x, this.pos.z, this.yaw);
    const blocked = (!wedged && this.footprintBlocked(col, nx, nz, newYaw))
      || (col.groundAt(nx, nz, this.pos.y + 1.2) < ctx.world.terrain.waterLevel - fordDepth(this.spec) // deep water, not a bridge deck
        && col.groundAt(nx, nz, this.pos.y + 1.2) < col.groundAt(this.pos.x, this.pos.z, this.pos.y + 1.2)) // (it may always climb out)
      || this.blockedByVehicle(nx, nz, ctx);
    if (blocked) {
      this.drive.speed *= -0.2;
      if (!this.footprintBlocked(col, this.pos.x, this.pos.z, newYaw)) this.yaw = newYaw;
    } else {
      this.pos.x = nx;
      this.pos.z = nz;
      this.yaw = newYaw;
    }
    const t = ctx.world.terrain;
    this.pos.x = clamp(this.pos.x, t.minX + 10, t.maxX - 10);
    this.pos.z = clamp(this.pos.z, t.minZ + 10, t.maxZ - 10);
    // Terrain following: pitch and roll from track contact points (bridges count as ground).
    const f2 = this.forward();
    const r2 = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const g = (x: number, z: number): number => col.groundAt(x, z, this.pos.y + 1.2, 0.5);
    const gF = g(this.pos.x + f2.x * half, this.pos.z + f2.z * half);
    const gB = g(this.pos.x - f2.x * half, this.pos.z - f2.z * half);
    const w2 = this.spec.width * 0.4;
    const gL = g(this.pos.x - r2.x * w2, this.pos.z - r2.z * w2);
    const gR = g(this.pos.x + r2.x * w2, this.pos.z + r2.z * w2);
    const targetY = (gF + gB + gL + gR) / 4;
    this.pos.y += (targetY - this.pos.y) * Math.min(1, dt * 8);
    this.pitch += (Math.atan2(gF - gB, 2 * half) - this.pitch) * Math.min(1, dt * 6);
    this.roll += (Math.atan2(gR - gL, 2 * w2) - this.roll) * Math.min(1, dt * 6);
    this.syncModel();
    this.layGun(dt, ctx);
    // Weapons
    this.reloadTimer = Math.max(0, this.reloadTimer - dt);
    this.recoilAnim = Math.max(0, this.recoilAnim - dt * 4);
    this.mgTimer -= dt;
    if (this.mgTrigger && this.mgAmmo > 0 && this.mgTimer <= 0 && canFire(this.spec, this.damage)) this.fireMG(ctx);
  }

  /**
   * Whether the hull, standing at (cx, cz) with heading `yaw`, runs into something it can not push over or climb.
   * - Anything lower than 0.5 m above the tracks is driven over (kerbs, steps, low plinths).
   * - Soft or loose obstacles up to 1.1 m (sandbags, earth, timber, fences, hedges) are crushed or pushed through by
   *   every tank, the 2.6 t TKS included: a pile of sandbags gives way under a tracked vehicle.
   * - Small hard pieces (rubble, a broken stump of brick or concrete wall, at most about 2 m long) up to 1.1 m are
   *   pushed or climbed by the 6-20 t tanks; the TKS manages 0.75 m of those.
   * - Long or tall masonry (walls, buildings) and anything above 1.1 m stops it.
   */
  private footprintBlocked(col: BattleContext['world']['col'], cx: number, cz: number, yaw: number): boolean {
    const hx = this.spec.width / 2, hz = this.spec.length / 2;
    const y0 = this.pos.y, y1 = this.pos.y + this.spec.height;
    const softTop = y0 + 1.1;
    const hardTop = y0 + (this.spec.massT >= 5 ? 1.1 : 0.75);
    const r = Math.hypot(hx, hz);
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    const axesA: [number, number][] = [[ca, -sa], [sa, ca]];
    let found = false;
    col.forEachNear(cx - r, cx + r, cz - r, cz + r, (c) => {
      if (found || !c.solid) return;
      if ((c.hx < 0.45 && c.hz < 0.45) || c.material === 'foliage') return; // trees, posts, wire, single sandbags
      const top = c.cy + c.hy;
      if (top < y0 + 0.5 || c.cy - c.hy > y1) return;
      if (SOFT_OBSTACLE.has(c.material) && top <= softTop) return;
      if (HARD_OBSTACLE.has(c.material) && top <= hardTop && Math.max(c.hx, c.hz) <= 1.05) return;
      const axesB: [number, number][] = [[c.cos, -c.sin], [c.sin, c.cos]];
      const dx = c.cx - cx, dz = c.cz - cz;
      for (const [ax, az] of [...axesA, ...axesB]) {
        const projA = Math.abs(hx * (axesA[0][0] * ax + axesA[0][1] * az)) + Math.abs(hz * (axesA[1][0] * ax + axesA[1][1] * az));
        const projB = Math.abs(c.hx * (axesB[0][0] * ax + axesB[0][1] * az)) + Math.abs(c.hz * (axesB[1][0] * ax + axesB[1][1] * az));
        if (Math.abs(dx * ax + dz * az) > projA + projB) return;
      }
      found = true;
    });
    return found;
  }

  private blockedByVehicle(nx: number, nz: number, ctx: BattleContext): boolean {
    for (const c of ctx.combatants()) {
      if (c === this || c.kind !== 'tank') continue;
      const o = c as Tank;
      const d = Math.hypot(o.pos.x - nx, o.pos.z - nz);
      if (d < (this.spec.length + o.spec.length) * 0.42 && d < Math.hypot(o.pos.x - this.pos.x, o.pos.z - this.pos.z)) return true;
    }
    return false;
  }

  private syncModel(): void {
    this.quat.setFromEuler(new Euler(this.pitch, this.yaw, this.roll, 'YXZ'));
    this.model.position.copy(this.pos);
    this.model.quaternion.copy(this.quat);
    this.turret.rotation.y = this.turretYaw;
    this.gun.rotation.x = this.gunPitch;
    this.showCommander(this.commanderExposed);
    if (this.authored) for (const r of this.recoilParts) r.obj.position.z = r.z + this.recoilAnim * RECOIL_M;
    else this.gun.position.z = -this.spec.turret[1] / 2 + this.recoilAnim * 0.25;
    this.center.copy(this.pos).setY(this.pos.y + this.spec.height / 2);
    this.animateGear();
  }

  private zeroFor(m: Munition, range: number): number {
    const r = Math.round(range / 50) * 50;
    const key = `${m.id}@${r}`;
    let z = this.zeroCache.get(key);
    if (z === undefined) {
      z = r < 30 ? 0 : zeroElevation(m, this.spec.muzzleVelocity, r);
      this.zeroCache.set(key, z);
    }
    return z;
  }

  private layGun(dt: number, _ctx: BattleContext): void {
    if (!this.hasAim) return;
    const pivot = this.turretPivot();
    const inv = this.quat.clone().invert();
    const local = this.aimPoint.clone().sub(pivot).applyQuaternion(inv);
    const wantYaw = Math.atan2(-local.x, -local.z);
    const ringOk = this.damage.turretRing > 0;
    this.turretYaw = traverse(this.turretYaw, wantYaw, this.spec.turretTraverseDegS * (ringOk ? 1 : 0.15), dt, this.spec.turretArcDeg);
    const horiz = Math.hypot(local.x, local.z);
    let elev = Math.atan2(local.y, horiz);
    const m = this.currentMunition ?? this.mgMunition;
    if (this.autoRange) elev += this.zeroFor(m, this.aimPoint.distanceTo(pivot));
    // the barrel may not dip into the hull: over a raised engine deck the depression is smaller
    const low = this.depressionLimit(this.turretYaw);
    const target = clamp(elev, low, this.spec.gunElevMax * DEG);
    this.gunPitch += clamp(target - this.gunPitch, -0.35 * dt, 0.35 * dt);
    if (this.gunPitch < low) this.gunPitch = low; // lifted as the turret swings over the deck
  }

  /** Fires the main gun. Returns true on a shot. */
  fireMain(ctx: BattleContext): boolean {
    if (!this.alive || !this.spec.gunName || !canFire(this.spec, this.damage) || this.reloadTimer > 0) return false;
    const m = this.currentMunition;
    if (!m || this.ammo[this.ammoIndex] <= 0) {
      const other = this.ammo.findIndex((n) => n > 0);
      if (other >= 0) this.selectAmmo(other);
      return false;
    }
    this.ammo[this.ammoIndex]--;
    const { pos, dir } = this.muzzle();
    // a cracked sight block spoils the gunner's lay
    const disp = 0.12 * DEG * (1 + 4 * (1 - this.damage.visionGunner));
    dir.x += (this.rng.next() - 0.5) * disp;
    dir.y += (this.rng.next() - 0.5) * disp;
    dir.z += (this.rng.next() - 0.5) * disp;
    dir.normalize();
    ctx.fire({ origin: pos, velocity: dir.clone().multiplyScalar(this.spec.muzzleVelocity), munition: m, source: this, tracer: true, ignore: [this] });
    ctx.effects.muzzleFlash(pos, dir, 2.2, true);
    ctx.effects.dust(this.pos.clone().addScaledVector(dir, 3), 0x8a7b60, 2.5);
    safeSound(() => audio.shot(this.spec.clipSize > 1 ? 'cannon' : 'tankGun', pos, { own: ctx.isPlayer(this) }));
    this.recoilAnim = 1;
    if (this.spec.clipSize > 1) {
      this.clipLeft--;
      if (this.clipLeft <= 0) {
        this.clipLeft = this.spec.clipSize;
        this.reloadTimer = this.spec.reloadS * reloadFactor(this.spec, this.damage);
      } else {
        this.reloadTimer = 60 / this.spec.clipFireRpm;
      }
    } else {
      this.reloadTimer = this.spec.reloadS * reloadFactor(this.spec, this.damage);
    }
    return true;
  }

  private fireMG(ctx: BattleContext): void {
    this.mgAmmo--;
    this.mgTimer = 60 / this.mg.rpm;
    const { pos, dir } = this.muzzle();
    let origin: Vector3;
    if (this.mgNode) origin = this.mgNode.getWorldPosition(new Vector3());
    else {
      const right = new Vector3(1, 0, 0).applyQuaternion(this.quat);
      origin = pos.addScaledVector(dir, -this.spec.barrelLength * 0.7).addScaledVector(right, 0.25);
    }
    const sp = this.mg.hipSpreadDeg * DEG * (1 + 1.5 * (1 - this.damage.visionGunner));
    dir.x += (this.rng.next() - 0.5) * sp;
    dir.y += (this.rng.next() - 0.5) * sp;
    dir.z += (this.rng.next() - 0.5) * sp;
    dir.normalize();
    ctx.fire({ origin, velocity: dir.multiplyScalar(this.mg.muzzleVelocity), munition: this.mgMunition, source: this, tracer: this.mgAmmo % 4 === 0, ignore: [this] });
    safeSound(() => audio.shot('mg', origin, { own: ctx.isPlayer(this) }));
  }

  /** Ammunition mix chosen in the garage: 0 standard, 1 more AP, 2 more HE (30 % shifted). */
  applyAmmoMix(mix: number): void {
    if (this.ammo.length < 2 || !mix) return;
    const from = mix === 1 ? 1 : 0, to = mix === 1 ? 0 : 1;
    const n = Math.round(this.ammo[from] * 0.3);
    this.ammo[from] -= n;
    this.ammo[to] += n;
  }

  repair(amount: number): boolean {
    return fieldRepair(this.damage, amount);
  }

  // -------------------------------------------------------------------------------------------
  raycast(origin: Vector3, dir: Vector3, maxDist: number): EntityHit | null {
    const hull = rayBoxes(this.hullBoxes, this.pos, this.quat, origin, dir, maxDist);
    this.model.updateMatrixWorld(true);
    const tq = new Quaternion();
    const tp = new Vector3();
    this.turret.matrixWorld.decompose(tp, tq, new Vector3());
    const tur = rayBoxes(this.turretBoxes, tp, tq, origin, dir, maxDist);
    let best: { t: number; zone: string; n: Vector3 } | null = null;
    if (this.commanderExposed) {
      for (const h of rayBoxes(this.headBox, tp, tq, origin, dir, maxDist)) {
        if (!best || h.t < best.t) best = { t: h.t, zone: 'commanderHead', n: h.nLocal.clone().applyQuaternion(tq) };
      }
    }
    for (const h of hull) {
      if (!best || h.t < best.t) {
        let zone = h.zone;
        if (zone === 'hull') zone = h.nLocal.z < -0.5 ? 'hullFront' : h.nLocal.z > 0.5 ? 'hullRear' : h.nLocal.y > 0.5 ? 'top' : 'hullSide';
        best = { t: h.t, zone, n: h.nLocal.clone().applyQuaternion(this.quat) };
      }
    }
    for (const h of tur) {
      if (!best || h.t < best.t) {
        const zone = h.nLocal.z < -0.5 ? 'turretFront' : h.nLocal.z > 0.5 ? 'turretRear' : h.nLocal.y > 0.5 ? 'top' : 'turretSide';
        best = { t: h.t, zone, n: h.nLocal.clone().applyQuaternion(tq) };
      }
    }
    if (!best) return null;
    return { t: best.t, point: origin.clone().addScaledVector(dir, best.t), normal: best.n, zone: best.zone };
  }

  armorFor(zone: ArmorZone): number {
    const a = this.spec.armor;
    if (zone === 'trackL' || zone === 'trackR') return a.hullSide;
    return a[zone];
  }

  onProjectile(hit: EntityHit, m: Munition, velocity: Vector3, source: Combatant | null, ctx: BattleContext): HitResponse {
    if (!this.alive) return { stop: true };
    const speed = velocity.length();
    const dir = velocity.clone().normalize();
    if (source && source !== this) this.lastAttacker = source;
    if (hit.zone === 'commanderHead') {
      // the commander standing in his hatch
      const out = hitExposedCommander(this.spec, this.damage, isSmallArms(m), this.rng);
      this.buttonUp();
      safeSound(() => audio.impact(hit.point, false));
      if (this.damage.destroyed) {
        this.destroy(source, ctx);
        return { stop: true, feedback: 'Destroyed' };
      }
      return { stop: true, feedback: out ? 'Commander killed' : 'Commander hit' };
    }
    const zone = hit.zone as ArmorZone;
    let angle = Math.acos(clamp(-dir.dot(hit.normal), -1, 1)) / DEG;
    if (zone === 'hullFront') angle = Math.acos(Math.cos(angle * DEG) * Math.cos(this.spec.frontSlopeDeg * DEG)) / DEG;
    ctx.effects.sparks(hit.point);
    // anything striking the tank sends the commander down into the turret
    this.buttonUp();
    const before = { vd: this.damage.visionDriver, vg: this.damage.visionGunner };
    const r = resolveProjectileHit(this.spec, this.damage, zone, m, speed, angle, this.rng);
    const small = isSmallArms(m);
    const visionHit = this.damage.visionDriver < before.vd || this.damage.visionGunner < before.vg;
    if (r.outcome === 'track') {
      if (this.damage.destroyed) this.destroy(source, ctx);
      return { stop: true, feedback: m.diameterMm >= 20 ? 'Track hit' : 'Armour hit' };
    }
    if (r.outcome === 'ricochet') {
      const v = velocity.clone().reflect(hit.normal).multiplyScalar(0.55);
      safeSound(() => audio.ricochet(hit.point));
      if (this.damage.destroyed) this.destroy(source, ctx);
      return { stop: false, velocity: v, feedback: visionHit ? 'Vision block hit' : m.diameterMm >= 7.9 && m.kind !== 'bullet' ? 'Ricochet' : 'Armour hit' };
    }
    if (r.outcome === 'blocked') {
      safeSound(() => audio.impact(hit.point, true));
      if (this.damage.destroyed) this.destroy(source, ctx);
      return { stop: true, feedback: visionHit ? 'Vision block hit' : small && m.kind === 'bullet' ? 'Armour hit' : 'Non-penetration' };
    }
    if (this.damage.destroyed) {
      this.destroy(source, ctx);
      return { stop: true, feedback: 'Destroyed' };
    }
    return { stop: true, feedback: 'Penetration' };
  }

  onBlast(center: Vector3, explosiveKg: number, source: Combatant | null, ctx: BattleContext): void {
    if (!this.alive) return;
    // a hand grenade the grenade system has already applied (see GrenadeSystem.detonateOnTanks)
    const skip = this.skipBlast;
    this.skipBlast = null;
    if (skip && skip.distanceToSquared(center) < 1e-4) return;
    const d = Math.max(0, center.distanceTo(this.center) - this.spec.width * 0.4);
    const reach = blastRadius(explosiveKg);
    if (d > reach * 1.5) return;
    // splinters and blast reach a commander standing in his hatch
    if (this.commanderExposed) {
      const head = this.turret.localToWorld(new Vector3(0, this.spec.turret[2] + 0.35, this.spec.turret[1] * 0.15));
      const hd = head.distanceTo(center);
      if (hd < reach && this.rng.next() < 1 - hd / reach) hitExposedCommander(this.spec, this.damage, true, this.rng);
      this.buttonUp();
    } else if (d < reach) this.buttonUp();
    const before = this.health;
    applyBlast(this.spec, this.damage, explosiveKg, d, this.rng);
    if (source && source !== this) this.lastAttacker = source;
    if (this.damage.destroyed) {
      this.destroy(source, ctx);
      ctx.reportHit(source, this, 'Destroyed');
    } else if (d < reach) {
      // a blast close enough to matter shows on the attacker's crosshair (grey if it barely scratched the armour)
      ctx.reportHit(source, this, before - this.health > 0.03 ? 'Blast damage' : 'Armour hit');
    }
  }

  /** Head and shoulders of the commander in his hatch: simple shapes, dark Panzer black or the Polish leather helmet. */
  private showCommander(on: boolean): void {
    if (!on) {
      if (this.commanderFigure) this.commanderFigure.visible = false;
      return;
    }
    if (!this.commanderFigure) {
      const g = new Group();
      const de = this.faction === Faction.Germany;
      // Panzer crews: black wrap jacket and the padded black beret (Schutzmütze); Polish armoured troops:
      // leather jacket and the French-pattern padded leather helmet.
      const coat = mat(de ? 0x1d1e21 : 0x4a3a2a);
      const skin = mat(0xc9a184);
      const hat = mat(de ? 0x141416 : 0x3b2c1f);
      const body = new Mesh(new CylinderGeometry(0.17, 0.2, 0.42, 10), coat);
      body.position.y = 0.17;
      const shoulders = new Mesh(new BoxGeometry(0.44, 0.13, 0.24), coat);
      shoulders.position.y = 0.34;
      const head = new Mesh(new SphereGeometry(0.1, 12, 10), skin);
      head.position.y = 0.5;
      const cap = new Mesh(de ? new CylinderGeometry(0.135, 0.11, 0.08, 14) : new SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hat);
      cap.position.y = de ? 0.585 : 0.52;
      for (const m of [body, shoulders, head, cap]) {
        m.castShadow = true;
        g.add(m);
      }
      this.commanderFigure = g;
    }
    const f = this.commanderFigure;
    if (f.parent !== this.turret) {
      this.turret.add(f);
      f.position.set(0, this.spec.turret[2] - 0.08, this.spec.turret[1] * 0.15);
    }
    f.visible = true;
    // he looks where the gun points, a little to the side now and then
    f.rotation.y = Math.sin(this.quiet * 0.4) * 0.5;
  }

  /**
   * A tank knocked out before the battle (the burning wrecks at the waterline at Omaha): dead, darkened, the turret
   * turned where it was hit, smoke and fire for a while; no kill is reported.
   */
  placeWreck(ctx: BattleContext, turretYaw = 0, burnS = 600): void {
    if (!this.alive) return;
    this.alive = false;
    this.damage.destroyed = true;
    this.damage.structure = 0;
    this.damage.cause = 'knocked out';
    this.drive.speed = 0;
    this.turretYaw = turretYaw;
    this.gunPitch = -0.08;
    ctx.effects.burn(() => (this.model.parent ? this.center : null), burnS, 'fire');
    this.darken(0.14); // burnt out: the paint scorched black and rust brown
    this.syncModel();
  }

  private darken(f = 0.35): void {
    this.model.traverse((o) => {
      if (o instanceof Mesh && !Array.isArray(o.material)) {
        const m = o.material.clone();
        if ('color' in m) (m as { color: { multiplyScalar(n: number): void } }).color.multiplyScalar(f);
        o.material = m;
      }
    });
  }

  destroy(killer: Combatant | null, ctx: BattleContext): void {
    if (!this.alive) return;
    this.alive = false;
    this.damage.destroyed = true;
    this.drive.speed = 0;
    const by = killer ?? this.lastAttacker;
    ctx.reportKill(this, by, this.damage.cause || 'destroyed');
    const c = this.center.clone();
    if (this.damage.cause === 'ammunition detonation') {
      ctx.effects.explosion(c, 8);
      this.turret.position.y += 0.6;
      this.turret.rotation.z = 0.5;
      this.turret.rotation.x = 0.3;
    }
    // The fire goes out with the wreck when it is taken off the map (a tank may be placed on that spot next).
    ctx.effects.burn(() => (this.model.parent ? this.center : null), 150, 'fire');
    this.darken();
    if (this.occupant && this.occupant.alive) this.occupant.die(by, 'tank destroyed', ctx);
    void isExplosive;
  }
}
