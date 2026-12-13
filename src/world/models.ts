// Authored 3D models (glTF from the Blender scripts in tools/blender/). Loaded once at start-up and
// cloned per use; geometry and materials are shared between clones.
import { AnimationClip, BoxGeometry, Cache, BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, ShaderChunk, SkinnedMesh, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchKitMaterial } from './breach';
import { Faction } from '../sim/ballistics';
import { PACIFIC_VARIANTS, scenarioNations, soldierVariant, type SideNations, type SoldierVariant } from '../sim/nations';

/** Weapons that have an authored model, by weapon id (several ids may share a model). */
const WEAPON_FILES: Record<string, string> = {
  kar98k: 'kar98k',
  kbk_wz29: 'kbk_wz29',
  gew98: 'gew98',
  kb_wz98a: 'kb_wz98a',
  kbk_wz29_scoped: 'kbk_wz29_scoped',
  kar98k_zf: 'kar98k_zf',
  mp38: 'mp38',
  mors_wz39: 'mors_wz39',
  mg34: 'mg34',
  rkm_wz28: 'rkm_wz28',
  vis_wz35: 'vis_wz35',
  p08: 'p08',
  kb_ppanc_wz35: 'kb_ppanc_wz35',
  pzb38: 'pzb38',
  // Tarawa, November 1943 (tools/blender/weapons_pacific.py)
  type99: 'type99',
  type38: 'type38',
  type97_sniper: 'type97_sniper',
  type96: 'type96',
  nambu14: 'nambu14',
  type89: 'type89',
  m1carbine: 'm1carbine',
  // June 1944 (tools/blender/weapons44.py)
  m1garand: 'm1garand',
  m1903a4: 'm1903a4',
  thompson: 'thompson',
  bar: 'bar',
  m1911: 'm1911',
  bazooka: 'bazooka',
  mp40: 'mp40',
  mg42: 'mg42',
  p38: 'p38',
  g43: 'g43',
  g43_zf4: 'g43_zf4',
  stg44: 'stg44',
  panzerfaust: 'panzerfaust',
  // Red Army, Stalingrad 1942 (tools/blender/weapons_su.py)
  mosin9130: 'mosin9130',
  mosin9130_pu: 'mosin9130_pu',
  ppsh41: 'ppsh41',
  dp28: 'dp28',
  ptrd41: 'ptrd41',
  tt33: 'tt33',
  // the PzB 39 has no model of its own yet: the PzB 38's stands in
  pzb39: 'pzb38',
  // October 1942, British (tools/blender/weapons42.py)
  smle: 'smle',
  smle_t: 'smle_t',
  bren: 'bren',
  thompson_1928: 'thompson_1928',
  enfield_no2: 'enfield_no2',
  boys: 'boys',
};

/** Models with the physically based finishes of tools/blender/pbr.py (see limitSkyGlare). */
const PBR_WEAPON_FILES = new Set(['kb_ppanc_wz35', 'pzb38', 'mors_wz39', 'm1garand', 'm1903a4', 'thompson', 'bar', 'm1911', 'bazooka', 'mp40', 'mg42', 'p38', 'g43', 'g43_zf4', 'stg44', 'panzerfaust',
  'mosin9130', 'mosin9130_pu', 'ppsh41', 'dp28', 'ptrd41', 'tt33',
  'type99', 'type38', 'type97_sniper', 'type96', 'nambu14', 'type89', 'm1carbine',
  'smle', 'smle_t', 'bren', 'thompson_1928', 'enfield_no2', 'boys']);

const IBL_LINE = 'radiance += iblRadiance;';

/**
 * The reflection environment is a PMREM of the sky with the sun disc and its glow baked in, while the sun is
 * also a directional light. Facing a low dawn or evening sun, the tops of a dark steel weapon reflected that
 * glare a second time (most of it at the Fresnel angles of a weapon seen from behind) and the whole gun turned
 * cream. This limits the sky reflection of a material to the brightness of open sky (`cap`, in the scene's
 * environment units); the sun's own highlight comes from the light. For the PBR weapons and emplaced guns.
 */
export function limitSkyGlare(m: MeshStandardMaterial, cap = 1): void {
  const chunk = ShaderChunk.lights_fragment_maps;
  if (!chunk.includes(IBL_LINE)) return; // a three.js version with another chunk: leave the material as it is
  const limited = chunk.replace(
    IBL_LINE,
    `radiance += iblRadiance * min( 1.0, ${cap.toFixed(3)} / max( 1e-4, max( iblRadiance.r, max( iblRadiance.g, iblRadiance.b ) ) ) );`,
  );
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', limited);
  };
  m.customProgramCacheKey = () => `skyGlare${cap}`;
  m.needsUpdate = true;
}

export interface WeaponModel {
  /** Full detail (first person, previews). Bore along -Z (forward), up +Y, origin at the grip. */
  high: Group;
  /** Low detail for soldiers in the world. Same frame. */
  low: Group;
  /** Moving part (bolt or slide) inside `high`, if any. */
  bolt: Object3D | null;
  /**
   * Magazine, clip and cartridges inside `high` (the `magazine` and `rounds` nodes): hidden while the magazine is
   * out during a reload, and once a single-shot launcher has fired (the Panzerfaust's warhead).
   */
  mags: Object3D[];
  /** Points in the model frame (metres). */
  points: Record<'grip' | 'support' | 'muzzle' | 'sight_rear' | 'sight_front' | 'ejection', Vector3>;
  length: number;
}

const loaded = new Map<string, { scene: Group }>();
let soldier: { scene: Group; animations: AnimationClip[] } | null = null;
/** The Tarawa soldiers (sim/nations.ts PACIFIC_VARIANTS), loaded on demand: same skeleton and clips. */
let soldierPacific: { scene: Group; animations: AnimationClip[] } | null = null;
let pacificLoading: Promise<void> | null = null;

/**
 * The rigged soldier (scene with skinned meshes and its animation clips), once loaded. With a variant: the file
 * holding that variant (soldier_pacific.glb for the Japanese and the US Marines; null until it has loaded).
 */
export const soldierAsset = (variant?: SoldierVariant): { scene: Group; animations: AnimationClip[] } | null =>
  (variant && PACIFIC_VARIANTS.has(variant) ? soldierPacific : soldier);

/**
 * Loads the soldier files a battle's nations need beyond soldier.glb: the Pacific variants' own file, and the
 * variants merged into soldier.glb's scene on demand (SOLDIER_VARIANT_FILES: the Red Army, El Alamein's British and
 * Afrikakorps). Safe to repeat.
 */
export function loadSoldiersFor(sc: { nations?: Partial<SideNations> }): Promise<void> {
  const n = scenarioNations(sc);
  const variants = [Faction.Poland, Faction.Germany].map((f) => soldierVariant(f, n));
  const jobs: Promise<void>[] = [];
  // one load per file (the British and the Afrikakorps share soldier_desert.glb)
  for (const file of new Set(variants.map((v) => SOLDIER_VARIANT_FILES[v]))) if (file) jobs.push(loadSoldierVariant(file));
  if (!variants.some((v) => PACIFIC_VARIANTS.has(v))) return Promise.all(jobs).then(() => undefined);
  if (!pacificLoading) {
    pacificLoading = new GLTFLoader().loadAsync('/models/soldier_pacific.glb').then((g) => {
      soldierPacific = { scene: g.scene, animations: g.animations };
    }).catch((e) => {
      console.warn('Pacific soldier model failed', e);
      pacificLoading = null;
    });
  }
  jobs.push(pacificLoading);
  return Promise.all(jobs).then(() => undefined);
}
let loading: Promise<void> | null = null;

/**
 * Soldier variants exported in files of their own (tools/blender/soldier_su.py: the Red Army of 1942;
 * tools/blender/soldier.py's second file: El Alamein's British Eighth Army and Afrikakorps, kit only), with the
 * same skeleton and rest pose as soldier.glb: their skinned meshes are re-bound to soldier.glb's skeleton. Only
 * battles with that variant load them (loadSoldiersFor); once merged they stay in the soldier scene.
 */
export const SOLDIER_VARIANT_FILES: Partial<Record<SoldierVariant, string>> = { su: 'soldier_su', uk: 'soldier_desert', dak: 'soldier_desert' };
const variantLoading = new Map<string, Promise<void>>();

function loadSoldierVariant(file: string): Promise<void> {
  let p = variantLoading.get(file);
  if (!p) {
    p = Promise.all([loadModels(), new GLTFLoader().loadAsync(`/models/${file}.glb`)]).then(([, g]) => {
      if (soldier) mergeSoldierVariant(soldier.scene, g.scene);
    }).catch((e) => {
      console.warn('soldier variant failed', file, e);
      variantLoading.delete(file); // try again with the next battle
    });
    variantLoading.set(file, p);
  }
  return p;
}

/**
 * Moves the skinned meshes of a variant file into the main soldier scene, bound to the main skeleton: each
 * vertex's joint indices are mapped from the variant's bone list to the main one by bone name, and the mesh takes
 * the main body's bind matrix (both files are exported from the same rest pose).
 */
function mergeSoldierVariant(main: Group, extra: Group): void {
  let ref: SkinnedMesh | null = null;
  main.traverse((o) => {
    const m = o as SkinnedMesh;
    if (!ref && m.isSkinnedMesh && m.skeleton) ref = m;
  });
  if (!ref) return;
  const host = ref as SkinnedMesh;
  const index = new Map(host.skeleton.bones.map((b, i) => [b.name, i]));
  const meshes: SkinnedMesh[] = [];
  extra.traverse((o) => {
    const m = o as SkinnedMesh;
    if (m.isSkinnedMesh && m.skeleton) meshes.push(m);
  });
  for (const m of meshes) {
    const map = m.skeleton.bones.map((b) => index.get(b.name) ?? 0);
    const geom = m.geometry.clone();
    const si = geom.getAttribute('skinIndex');
    const out = new Uint16Array(si.count * 4);
    for (let i = 0; i < si.count; i++) {
      out[i * 4] = map[si.getX(i)];
      out[i * 4 + 1] = map[si.getY(i)];
      out[i * 4 + 2] = map[si.getZ(i)];
      out[i * 4 + 3] = map[si.getW(i)];
    }
    geom.setAttribute('skinIndex', new BufferAttribute(out, 4));
    const sm = new SkinnedMesh(geom, m.material);
    sm.name = m.name;
    sm.castShadow = m.castShadow;
    host.parent!.add(sm);
    sm.bind(host.skeleton, host.bindMatrix);
  }
}

/** Loads all authored models. Safe to call repeatedly. */
export function loadModels(): Promise<void> {
  if (loading) return loading;
  const loader = new GLTFLoader();
  const files = [...new Set(Object.values(WEAPON_FILES))];
  loading = Promise.all(files.map((f) => loader.loadAsync(`/models/weapons/${f}.glb`).then((g) => {
    loaded.set(f, { scene: g.scene });
    g.scene.traverse((o) => {
      const m = (o as Mesh).material as MeshStandardMaterial | undefined;
      if (m && m.isMeshStandardMaterial) {
        // Weapons are seen from a few centimetres in first person, often at grazing angles along the
        // barrel: full anisotropic filtering keeps the sights and steel crisp (WebGL clamps to the GPU maximum).
        for (const t of [m.map, m.normalMap, m.roughnessMap] as (Texture | null)[]) if (t) t.anisotropy = 16;
        if (PBR_WEAPON_FILES.has(f)) limitSkyGlare(m);
      }
    });
  }).catch((e) => console.warn('model failed', f, e))).concat(
    loader.loadAsync('/models/soldier.glb').then((g) => {
      soldier = { scene: g.scene, animations: g.animations };
    }).catch((e) => console.warn('soldier model failed', e)),
  )).then(() => undefined);
  return loading;
}

export const hasWeaponModel = (id: string): boolean => loaded.has(WEAPON_FILES[id] ?? '');

/**
 * A fresh instance of a weapon model, re-framed for the game: the glTF has the bore along +X; here it
 * runs along -Z with the right-hand grip at the origin.
 */
export function weaponModel(id: string): WeaponModel | null {
  const file = WEAPON_FILES[id];
  const src = file ? loaded.get(file) : undefined;
  if (!src) return null;
  const raw = src.scene;
  const pts: Record<string, Vector3> = {};
  raw.traverse((o) => {
    if (!(o as Mesh).isMesh && o !== raw) pts[o.name] = o.position.clone();
  });
  const grip = pts.grip ?? new Vector3();
  // glTF frame -> game frame: x (forward) -> -z, z (right) -> +x, y stays up.
  const toGame = (v: Vector3): Vector3 => new Vector3(v.z - grip.z, v.y - grip.y, -(v.x - grip.x));
  const build = (lod: boolean): Group => {
    const g = new Group();
    const inner = new Group();
    // A +90 degree turn about Y maps glTF +X (muzzle) to game -Z and glTF +Z (right) to game +X;
    // the offset puts the grip at the origin.
    inner.rotation.y = Math.PI / 2;
    inner.position.set(-grip.z, -grip.y, grip.x);
    for (const c of raw.children) {
      if (!(c as Mesh).isMesh) continue;
      const isLod = c.name.endsWith('_lod1');
      if (lod ? !isLod : isLod) continue;
      const m = (c as Mesh).clone();
      m.castShadow = true;
      m.receiveShadow = !lod;
      inner.add(m);
    }
    g.add(inner);
    return g;
  };
  const high = build(false);
  const low = build(true);
  let bolt: Object3D | null = null;
  const mags: Object3D[] = [];
  high.traverse((o) => {
    if (o.name === 'bolt') bolt = o;
    if (o.name === 'magazine' || o.name === 'rounds') mags.push(o);
  });
  const points = {
    grip: new Vector3(), support: toGame(pts.support ?? grip), muzzle: toGame(pts.muzzle ?? grip),
    sight_rear: toGame(pts.sight_rear ?? grip), sight_front: toGame(pts.sight_front ?? grip), ejection: toGame(pts.ejection ?? grip),
  };
  const length = Math.abs(points.muzzle.z) + 0.45;
  const wm: WeaponModel = { high, low, bolt, mags, points, length };
  return wm;
}

// ---------------------------------------------------------------------------------------------
// Vehicles (tools/blender/vehicles.py): body groups, wheels that spin about their local X, the
// handlebars/fork of two-wheelers ("steer") and bicycle cranks ("crank").
// ---------------------------------------------------------------------------------------------
const VEHICLE_IDS = ['pf621', 'opelblitz', 'henschel33', 'pf508', 'horch901', 'stoewer_r180', 'sokol1000', 'bmwr12', 'sokol600', 'dkwnz350', 'rower_pl', 'fahrrad_de'];
const vehicleScenes = new Map<string, Group>();
let vehiclesLoading: Promise<void> | null = null;

/** Loads the vehicle models (in the background at start; battles wait for them). */
export function loadVehicleModels(): Promise<void> {
  if (vehiclesLoading) return vehiclesLoading;
  const loader = new GLTFLoader();
  vehiclesLoading = Promise.all(VEHICLE_IDS.map((id) => loader.loadAsync(`/models/vehicles/${id}.glb`).then((g) => {
    g.scene.traverse((o) => {
      const m = (o as Mesh).material as MeshStandardMaterial | undefined;
      if (!m || !m.isMeshStandardMaterial) return;
      for (const t of [m.map, m.normalMap, m.roughnessMap] as (Texture | null)[]) if (t) t.anisotropy = 4;
      if (m.name.startsWith('glass')) {
        m.transparent = true;
        m.opacity = 0.3;
        m.depthWrite = false;
      }
    });
    vehicleScenes.set(id, g.scene);
  }).catch((e) => console.warn('vehicle model failed', id, e)))).then(() => undefined);
  return vehiclesLoading;
}

export interface VehicleModel {
  /** Static parts (body, chassis, bed, trim). */
  body: Object3D[];
  /** Wheels: spinning parts with their hub position; `front` ones steer. */
  wheels: { obj: Object3D; front: boolean }[];
  /** Fork and handlebars of a two-wheeler (positioned at the front hub). */
  steer: Object3D | null;
  /** Bicycle cranks (positioned at the bottom bracket). */
  crank: Object3D | null;
}

/** A fresh instance of a vehicle model (geometry and materials shared), or null if not loaded. */
export function vehicleModel(id: string): VehicleModel | null {
  const src = vehicleScenes.get(id);
  if (!src) return null;
  const out: VehicleModel = { body: [], wheels: [], steer: null, crank: null };
  for (const c of src.children) {
    const o = c.clone(true);
    o.traverse((m) => {
      if ((m as Mesh).isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    if (o.name.endsWith('_lod1')) continue;
    if (o.name.startsWith('wheel_')) out.wheels.push({ obj: o, front: /^wheel_(f|fl|fr)$/.test(o.name) });
    else if (o.name === 'steer') out.steer = o;
    else if (o.name === 'crank') out.crank = o;
    else out.body.push(o);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Tanks (tools/blender/tanks/*.py, contract in docs/ASSET_PIPELINE.md): a scene per tank with the
// pivots 'turret' (turret ring centre) and 'gun' (trunnion axis, child of the turret), the empties
// 'muzzle' and 'mg_muzzle' (children of the gun), spinning 'wheel_*' parts, and '_lod1' meshes.
// The list of authored tanks is public/models/tanks/index.json, so new tanks need no code change.
// ---------------------------------------------------------------------------------------------
const tankScenes = new Map<string, Group>();
let tanksLoading: Promise<void> | null = null;

async function loadIndex(dir: string): Promise<string[]> {
  try {
    const r = await fetch(`/models/${dir}/index.json`);
    if (!r.ok) return [];
    const j = (await r.json()) as { ids?: string[] };
    return j.ids ?? [];
  } catch {
    return [];
  }
}

function prepare(scene: Group): void {
  scene.traverse((o) => {
    const m = (o as Mesh).material as MeshStandardMaterial | undefined;
    if (!m || !m.isMeshStandardMaterial) return;
    for (const t of [m.map, m.normalMap, m.roughnessMap] as (Texture | null)[]) if (t) t.anisotropy = 4;
    if (m.name.startsWith('glass')) {
      m.transparent = true;
      m.opacity = 0.35;
      m.depthWrite = false;
    }
  });
}

/** Loads the authored tank models listed in public/models/tanks/index.json. */
export function loadTankModels(): Promise<void> {
  if (tanksLoading) return tanksLoading;
  const loader = new GLTFLoader();
  tanksLoading = loadIndex('tanks').then((ids) => Promise.all(ids.map((id) => loader.loadAsync(`/models/tanks/${id}.glb`).then((g) => {
    prepare(g.scene);
    tankScenes.set(id, g.scene);
  }).catch((e) => console.warn('tank model failed', id, e))))).then(() => undefined);
  return tanksLoading;
}

/** A fresh instance of an authored tank (geometry and materials shared), or null if there is none. */
export function tankScene(id: string): Group | null {
  const src = tankScenes.get(id);
  return src ? (src.clone(true) as Group) : null;
}

// ---------------------------------------------------------------------------------------------
// Landing craft (tools/blender/boats.py, contract in docs/ASSET_PIPELINE.md): hull_* meshes, the RAMP_PIVOT empty with
// the ramp_* meshes under it, _lod1 copies, SEAT_n / COXSWAIN / DOOR / MG_* / PROP empties and COL_<surface>_* boxes.
// ---------------------------------------------------------------------------------------------
const BOAT_IDS = ['lcvp', 'apa', 'battleship', 'destroyer'];
const boatScenes = new Map<string, Group>();
let boatsLoading: Promise<void> | null = null;

/** Loads the landing craft models. */
export function loadBoatModels(): Promise<void> {
  if (boatsLoading) return boatsLoading;
  const loader = new GLTFLoader();
  boatsLoading = Promise.all(BOAT_IDS.map((id) => loader.loadAsync(`/models/boats/${id}.glb`).then((g) => {
    prepare(g.scene);
    boatScenes.set(id, g.scene);
  }).catch((e) => console.warn('boat model failed', id, e)))).then(() => undefined);
  return boatsLoading;
}

/** A fresh instance of a landing craft model (geometry and materials shared), or null if it is not loaded. */
export function boatScene(id: string): Group | null {
  const src = boatScenes.get(id);
  return src ? (src.clone(true) as Group) : null;
}

// ---------------------------------------------------------------------------------------------
// Buildings (tools/blender/buildings/*.py, contract in docs/ASSET_PIPELINE.md). Each glb is one
// building in its local frame (origin at the ground-floor level in the middle of the footprint, front
// facade toward +Z). Visual meshes are merged into the map's per-material batches by the Builder;
// empties carry the game data: COL_<surface>_* boxes (scale = half extents, yaw only) become colliders,
// DOOR_* mark doorways for the navigation grid, COVER_* mark firing positions at windows.
// Materials with the same name are shared between all buildings (one batch per material per map).
// ---------------------------------------------------------------------------------------------
export interface BuildingCollider { c: Vector3; h: Vector3; yaw: number; surface: string }
export interface BuildingAsset {
  id: string;
  /** Visual meshes with their transform in the building frame. */
  parts: { geometry: BufferGeometry; material: MeshStandardMaterial; matrix: Matrix4 }[];
  colliders: BuildingCollider[];
  doors: Vector3[];
  cover: Vector3[];
  /** Footprint half sizes (x, z) and height. */
  half: { x: number; z: number; h: number };
}
const buildingAssets = new Map<string, BuildingAsset>();
const sharedMaterials = new Map<string, MeshStandardMaterial>();
let buildingsLoading: Promise<void> | null = null;

function parseBuilding(id: string, scene: Group): BuildingAsset {
  scene.updateMatrixWorld(true);
  const out: BuildingAsset = { id, parts: [], colliders: [], doors: [], cover: [], half: { x: 0, z: 0, h: 0 } };
  const pos = new Vector3(), scl = new Vector3(), quat = new Quaternion();
  scene.traverse((o) => {
    if (o === scene) return;
    o.matrixWorld.decompose(pos, quat, scl);
    if (o.name.startsWith('COL_')) {
      const yaw = 2 * Math.atan2(quat.y, quat.w);
      out.colliders.push({ c: pos.clone(), h: new Vector3(Math.abs(scl.x), Math.abs(scl.y), Math.abs(scl.z)), yaw, surface: o.name.slice(4).split('_')[0] || 'brick' });
      return;
    }
    if (o.name.startsWith('DOOR')) {
      out.doors.push(pos.clone());
      return;
    }
    if (o.name.startsWith('COVER')) {
      out.cover.push(pos.clone());
      return;
    }
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const m0 = mats[0] as MeshStandardMaterial;
    let shared = sharedMaterials.get(m0.name);
    if (!shared) {
      sharedMaterials.set(m0.name, m0);
      // draws breaches, broken panes and smashed furniture as gaps (see breach.ts)
      patchKitMaterial(m0);
      shared = m0;
    }
    out.parts.push({ geometry: mesh.geometry, material: shared, matrix: mesh.matrixWorld.clone() });
  });
  for (const c of out.colliders) {
    const ex = Math.abs(Math.cos(c.yaw)) * c.h.x + Math.abs(Math.sin(c.yaw)) * c.h.z;
    const ez = Math.abs(Math.sin(c.yaw)) * c.h.x + Math.abs(Math.cos(c.yaw)) * c.h.z;
    out.half.x = Math.max(out.half.x, Math.abs(c.c.x) + ex);
    out.half.z = Math.max(out.half.z, Math.abs(c.c.z) + ez);
    out.half.h = Math.max(out.half.h, c.c.y + c.h.y);
  }
  return out;
}

let sharedFetches = 0;
/**
 * Runs `load` with three's file cache on, so loads that name the same file share one fetch and one decode (the
 * building kit's GLBs reference the same few dozen textures over a thousand times, and GLTFLoader only shares
 * textures within one file). Off and emptied again once the last such load is done: the cache would otherwise pin
 * every model file fetched afterwards in memory.
 */
export async function withSharedFetches<T>(load: () => Promise<T>): Promise<T> {
  if (sharedFetches++ === 0) Cache.enabled = true;
  try {
    return await load();
  } finally {
    if (--sharedFetches === 0) {
      Cache.enabled = false;
      Cache.clear();
    }
  }
}

/** Loads the authored buildings listed in public/models/buildings/index.json. */
export function loadBuildingModels(): Promise<void> {
  if (buildingsLoading) return buildingsLoading;
  const loader = new GLTFLoader();
  buildingsLoading = withSharedFetches(() => loadIndex('buildings').then((ids) => Promise.all(ids.map((id) => loader.loadAsync(`/models/buildings/${id}.glb`).then((g) => {
    prepare(g.scene);
    buildingAssets.set(id, parseBuilding(id, g.scene));
  }).catch((e) => console.warn('building model failed', id, e)))))).then(() => undefined);
  return buildingsLoading;
}

/**
 * Maps built without the building kit (no authored buildings, kit materials or textures): their battles skip
 * loading it. Every other map loads it, so a new map gets the kit until it is listed here; tests/mapAssets.test.ts
 * checks that the maps listed really use none of it.
 */
export const MAPS_WITHOUT_BUILDING_KIT: ReadonlySet<string> = new Set(['alamein', 'tarawa']);

/** The building kit a battle on `map` needs (all of it, or none). */
export const needsBuildingKit = (map: string): boolean => !MAPS_WITHOUT_BUILDING_KIT.has(map);

/** A loaded building, or null (callers fall back to the procedural builder). */
export const buildingAsset = (id: string): BuildingAsset | null => buildingAssets.get(id) ?? null;
const proxies = new Map<string, BufferGeometry | null>();
/**
 * A cheap stand-in that casts the building's shadow (in the building frame, positions only): its collision
 * boxes (the walls with their door and window openings, floors, stairs) plus the authored roof surfaces.
 * About a fifth of the triangles of the full model, which keeps the shadow pass cheap while the shadow
 * shape (walls, roof, light through the windows) stays that of the real building.
 */
export function buildingShadowProxy(a: BuildingAsset): BufferGeometry | null {
  if (proxies.has(a.id)) return proxies.get(a.id)!;
  const geoms: BufferGeometry[] = [];
  const m = new Matrix4(), q = new Quaternion();
  for (const k of a.colliders) {
    if (k.surface === 'glass') continue;
    const g = new BoxGeometry(k.h.x * 2, k.h.y * 2, k.h.z * 2);
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    q.setFromAxisAngle(new Vector3(0, 1, 0), k.yaw);
    g.applyMatrix4(m.compose(k.c, q, new Vector3(1, 1, 1)));
    geoms.push(g.toNonIndexed());
  }
  for (const p of a.parts) {
    if (!p.material.name.startsWith('bld_roof')) continue;
    const g = new BufferGeometry();
    const src = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry;
    g.setAttribute('position', src.getAttribute('position').clone());
    g.applyMatrix4(p.matrix);
    geoms.push(g);
  }
  const out = geoms.length ? mergeGeometries(geoms, false) : null;
  out?.computeBoundingSphere();
  proxies.set(a.id, out);
  return out;
}

/** A shared kit material by name (bld_plaster_cream, ...), or null if no loaded building uses it. */
export const kitMaterial = (name: string): MeshStandardMaterial | null => sharedMaterials.get(name) ?? null;
/** Ids of all loaded buildings. */
export const buildingIds = (): string[] => [...buildingAssets.keys()];

/**
 * Fresh copies of every loaded model template (weapons, the soldier, vehicles, tanks, boats): the loading screen's
 * warm-up compiles their shaders and uploads their textures before the battle shows, so a tank or boat that first
 * appears mid-battle does not stall a frame doing it then.
 */
/**
 * A copy of every loaded weapon model and of the soldier (whose materials the first-person arms wear): the warm-up
 * compiles them in the first-person view's scene too.
 */
export function firstPersonTemplates(): Object3D[] {
  const out = [...loaded.values()].map(({ scene }) => scene.clone(true));
  if (soldier) out.push(soldier.scene.clone(true));
  return out;
}

export function warmupTemplates(): Object3D[] {
  const out: Object3D[] = [];
  for (const { scene } of loaded.values()) out.push(scene.clone(true));
  if (soldier) out.push(soldier.scene.clone(true));
  for (const m of [vehicleScenes, tankScenes, boatScenes]) for (const g of m.values()) out.push(g.clone(true));
  return out;
}
