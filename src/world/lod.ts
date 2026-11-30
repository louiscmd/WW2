// Levels of detail for authored (kit) buildings placed in large numbers (Warsaw's tenements).
//
// A kit building with full interiors costs up to 25 000 triangles; a city map places hundreds, which as
// merged static geometry would be gigabytes of vertex data. Instead:
// - near: the authored model is drawn with GPU instancing (one copy of its geometry, one instance per
//   building within LOD_RADIUS of the camera; the instance list is refreshed as the camera moves);
// - far: a light procedural stand-in for every building, merged into static meshes; each vertex carries its
//   building's centre (attribute lodCenter) and the far material hides the stand-ins of buildings within
//   LOD_RADIUS, so exactly one version of each building is drawn and they swap whole.
// Collision, cover and doorways always come from the authored model.
import { InstancedMesh, Matrix4, MeshStandardMaterial, Object3D, Vector3 } from 'three';

/** Layer of shadow-only meshes (map shadow tiles, soldiers' shadow stand-ins): the sun's shadow camera renders it, the view camera does not. */
export const SHADOW_LAYER = 1;

/** Distance from the camera (m) inside which the authored model is shown. */
export const LOD_RADIUS = 160;

/** Shared by every LOD material: the camera position, updated by World each frame. */
export const LOD_UNIFORMS = { lodCam: { value: new Vector3() }, lodR: { value: LOD_RADIUS } };

const cache = new Map<string, MeshStandardMaterial>();

/** A copy of a material that shows a building only near (far = false) or only far (far = true). */
export function lodMaterial(src: MeshStandardMaterial, far: boolean): MeshStandardMaterial {
  const key = `${src.uuid}|${far ? 'far' : 'near'}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const m = src.clone();
  m.name = `${src.name}.${far ? 'lodfar' : 'lodnear'}`;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.lodCam = LOD_UNIFORMS.lodCam;
    sh.uniforms.lodR = LOD_UNIFORMS.lodR;
    sh.vertexShader = 'attribute vec2 lodCenter;\nuniform vec3 lodCam;\nuniform float lodR;\n' + sh.vertexShader.replace(
      '#include <project_vertex>',
      // a vertex of a building in the wrong range goes outside the clip volume: its triangles are culled
      `#include <project_vertex>\n{ float lodD = distance(lodCenter, lodCam.xz); if (lodD ${far ? '<' : '>='} lodR) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
    );
  };
  m.customProgramCacheKey = (): string => (far ? 'lodfar' : 'lodnear');
  cache.set(key, m);
  return m;
}

/** The instanced near versions of one kit building type: one InstancedMesh per part. */
export class InstancedBuildings {
  readonly root = new Object3D();
  private readonly meshes: InstancedMesh[] = [];
  private readonly partMatrices: Matrix4[] = [];
  private readonly last = new Vector3(Infinity, 0, Infinity);
  private readonly tmp = new Matrix4();

  constructor(parts: { geometry: InstancedMesh['geometry']; material: MeshStandardMaterial; matrix: Matrix4 }[],
    private readonly placements: { x: number; z: number; world: Matrix4 }[]) {
    this.root.name = 'lod_instances';
    for (const p of parts) {
      const m = new InstancedMesh(p.geometry, p.material, placements.length);
      m.count = 0;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false; // the instances spread over the whole map; the count keeps the cost down
      this.meshes.push(m);
      this.partMatrices.push(p.matrix);
      this.root.add(m);
    }
  }

  /** Shows the buildings within LOD_RADIUS of the camera (refreshed when the camera has moved 4 m). */
  update(camera: Vector3): void {
    if (Math.hypot(camera.x - this.last.x, camera.z - this.last.z) < 4) return;
    this.last.copy(camera);
    // the stand-ins' shader must use the same camera position as this instance list, or a building at the
    // boundary would be drawn twice or not at all between refreshes
    LOD_UNIFORMS.lodCam.value.copy(camera);
    let n = 0;
    for (const pl of this.placements) {
      if (Math.hypot(pl.x - camera.x, pl.z - camera.z) >= LOD_RADIUS) continue;
      for (let i = 0; i < this.meshes.length; i++) this.meshes[i].setMatrixAt(n, this.tmp.multiplyMatrices(pl.world, this.partMatrices[i]));
      n++;
    }
    for (const m of this.meshes) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    }
  }
}
