// Merging the rigid parts of a small model (a vehicle, a crate) into one mesh per material: the same
// triangles in the same place, drawn in a few calls instead of one per part. Used for distant or
// motionless copies of models whose moving parts cannot be told apart.
import { BufferGeometry, Material, Matrix4, Mesh, Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface MergedPart {
  geometry: BufferGeometry;
  material: Material;
}

const _m = new Matrix4();

/**
 * The visible meshes under `roots`, transformed into `frame`'s local space and merged per material.
 * Returns null when something cannot be merged faithfully (multi-material, skinned, instanced or
 * mirrored meshes), so the caller keeps the separate parts.
 */
export function mergeByMaterial(roots: Object3D[], frame: Object3D): MergedPart[] | null {
  frame.updateMatrixWorld(true);
  const inv = new Matrix4().copy(frame.matrixWorld).invert();
  const groups = new Map<string, { material: Material; geos: BufferGeometry[] }>();
  const shown = (o: Object3D | null): boolean => {
    for (let p = o; p && p !== frame; p = p.parent) if (!p.visible) return false;
    return true;
  };
  let ok = true;
  for (const r of roots) {
    r.traverse((o) => {
      const m = o as Mesh;
      if (!ok || !m.isMesh || !shown(m)) return;
      const special = (m as unknown as { isSkinnedMesh?: boolean; isInstancedMesh?: boolean });
      if (Array.isArray(m.material) || special.isSkinnedMesh || special.isInstancedMesh || m.geometry.morphAttributes.position) {
        ok = false;
        return;
      }
      _m.multiplyMatrices(inv, m.matrixWorld);
      if (_m.determinant() < 0) {
        ok = false; // a mirrored part would be merged inside out
        return;
      }
      const g = m.geometry.clone().applyMatrix4(_m);
      const key = `${m.material.uuid}|${Object.keys(g.attributes).sort().join(',')}|${g.index ? 'i' : 'n'}`;
      let e = groups.get(key);
      if (!e) groups.set(key, (e = { material: m.material, geos: [] }));
      e.geos.push(g);
    });
  }
  if (!ok || !groups.size) return null;
  const out: MergedPart[] = [];
  for (const { material, geos } of groups.values()) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!merged) return null;
    if (geos.length > 1) for (const g of geos) g.dispose();
    merged.computeBoundingSphere();
    out.push({ geometry: merged, material });
  }
  return out;
}
