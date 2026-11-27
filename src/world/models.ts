// Authored 3D models (glTF from the Blender scripts in tools/blender/). Loaded once at start-up and
// cloned per use; geometry and materials are shared between clones.
import { AnimationClip, Group, Mesh, MeshStandardMaterial, Object3D, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Weapons that have an authored model, by weapon id (several ids may share a model). */
const WEAPON_FILES: Record<string, string> = {
  kar98k: 'kar98k',
  kbk_wz29: 'kbk_wz29',
  gew98: 'gew98',
  kb_wz98a: 'kb_wz98a',
  kbk_wz29_scoped: 'kbk_wz29_scoped',
  kar98k_zf: 'kar98k_zf',
  mp38: 'mp38',
  mg34: 'mg34',
  rkm_wz28: 'rkm_wz28',
  vis_wz35: 'vis_wz35',
  p08: 'p08',
};

export interface WeaponModel {
  /** Full detail (first person, previews). Bore along -Z (forward), up +Y, origin at the grip. */
  high: Group;
  /** Low detail for soldiers in the world. Same frame. */
  low: Group;
  /** Moving part (bolt or slide) inside `high`, if any. */
  bolt: Object3D | null;
  /** Points in the model frame (metres). */
  points: Record<'grip' | 'support' | 'muzzle' | 'sight_rear' | 'sight_front' | 'ejection', Vector3>;
  length: number;
}

const loaded = new Map<string, { scene: Group }>();
let soldier: { scene: Group; animations: AnimationClip[] } | null = null;

/** The rigged soldier (scene with skinned meshes and its animation clips), once loaded. */
export const soldierAsset = (): { scene: Group; animations: AnimationClip[] } | null => soldier;
let loading: Promise<void> | null = null;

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
        for (const t of [m.map, m.normalMap, m.roughnessMap] as (Texture | null)[]) if (t) t.anisotropy = 4;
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

const cache = new Map<string, WeaponModel>();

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
  high.traverse((o) => {
    if (o.name === 'bolt') bolt = o;
  });
  const points = {
    grip: new Vector3(), support: toGame(pts.support ?? grip), muzzle: toGame(pts.muzzle ?? grip),
    sight_rear: toGame(pts.sight_rear ?? grip), sight_front: toGame(pts.sight_front ?? grip), ejection: toGame(pts.ejection ?? grip),
  };
  const length = Math.abs(points.muzzle.z) + 0.45;
  const wm: WeaponModel = { high, low, bolt, points, length };
  cache.set(id, wm);
  return wm;
}
