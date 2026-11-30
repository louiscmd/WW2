import { describe, expect, it } from 'vitest';
import {
  BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, InstancedMesh, LOD, Matrix4, Mesh, MeshStandardMaterial, Object3D,
  PlaneGeometry, Scene, Vector3,
} from 'three';
import { Decals, markParent } from '../src/world/decals';
import { SurfaceIndex, tangents } from '../src/world/surfaceIndex';
import type { Collider } from '../src/world/collision';

/** A drawn quad (two triangles, world space, facing +normal) registered in the scene's surface index. */
function quad(scene: Scene, corners: [number, number, number][], surface: 'brick' | 'wood' | 'steel' = 'brick'): void {
  const [a, b, c, d] = corners;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  SurfaceIndex.of(scene).add(g, 0, 2, surface);
}

/** Wall facing +x at x = 0, z in [-w, w], y in [0, h] (counter-clockwise seen from +x). */
function wall(scene: Scene, w: number, h: number, x = 0, surface: 'brick' | 'wood' = 'brick'): void {
  quad(scene, [[x, 0, w], [x, 0, -w], [x, h, -w], [x, h, w]], surface);
}

function box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, material: Collider['material'] = 'brick'): Collider {
  return { id: 1, cx, cy, cz, hx, hy, hz, yaw: 0, cos: 1, sin: 0, material, solid: true, opaque: true };
}

const W = new Vector3(-1, 0, 0);

describe('surface index coverage', () => {
  it('a mark well inside a wall is covered, one over its edge is not', () => {
    const scene = new Scene();
    wall(scene, 1, 3);
    const idx = SurfaceIndex.find(scene)!;
    const n = new Vector3(1, 0, 0);
    expect(idx.covers(new Vector3(0, 1.5, 0), n, 0.05)).toBe(true);
    expect(idx.covers(new Vector3(0, 1.5, 0.98), n, 0.05)).toBe(false);
    expect(idx.covers(new Vector3(0, 2.98, 0), n, 0.05)).toBe(false);
  });

  it('tangents span the face', () => {
    for (const n of [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0.6, 0.8, 0)]) {
      const t1 = new Vector3(), t2 = new Vector3();
      tangents(n, t1, t2);
      expect(Math.abs(t1.dot(n))).toBeLessThan(1e-6);
      expect(Math.abs(t2.dot(n))).toBeLessThan(1e-6);
      expect(t1.length()).toBeCloseTo(1, 5);
      expect(t2.length()).toBeCloseTo(1, 5);
    }
  });
});

describe('bullet holes on static surfaces', () => {
  it('a hole lands on the drawn wall when the hit box is a thin plank whose edge was hit', () => {
    // a log wall drawn as one face, its collision a stack of 0.2 m planks: the shot meets a plank near its top
    const scene = new Scene();
    wall(scene, 2, 3, 0, 'wood');
    const d = new Decals(scene);
    const plank = box(-0.1, 1.1, 0, 0.1, 0.1, 2, 'wood');
    const made = d.made;
    d.bulletHole(new Vector3(0, 1.195, 0.3), new Vector3(1, 0, 0), 'wood', false, plank, false, W);
    expect(d.made).toBe(made + 1);
  });

  it('a hole lands on a sloped roof drawn over a flat slab box', () => {
    // roof at 45 degrees (facing +x and up) through the point (0, 4, z); its collider a flat 0.2 m slab
    const scene = new Scene();
    quad(scene, [[1, 3, 2], [1, 3, -2], [-1, 5, -2], [-1, 5, 2]]);
    const d = new Decals(scene);
    const slab = box(0, 4, 0, 1, 0.1, 2);
    const dir = new Vector3(-1, 0, 0);
    // box hit on the slab's +x side face (x = 1) at y = 4.05; the drawn roof is met at x = -0.05
    const made = d.made;
    d.bulletHole(new Vector3(1, 4.05, 0), new Vector3(1, 0, 0), 'brick', false, slab, false, dir);
    expect(d.made).toBe(made + 1);
  });

  it('a hole lands on the drawn wall when the box stands 0.7 m proud of it', () => {
    const scene = new Scene();
    wall(scene, 2, 3);
    const d = new Decals(scene);
    const proud = box(0.35, 1.5, 0, 0.35, 1.5, 2);
    const snapped = d.snapped;
    d.bulletHole(new Vector3(0.7, 1.5, 0), new Vector3(1, 0, 0), 'brick', false, proud, false, W);
    expect(d.snapped).toBe(snapped + 1);
  });

  it('a hole beside a window opening is shrunk to fit, not dropped', () => {
    const scene = new Scene();
    // a wall with an opening for z in [0.05, 1]: the hit is 2 cm from its edge
    quad(scene, [[0, 0, 0.05], [0, 0, -2], [0, 3, -2], [0, 3, 0.05]]);
    const d = new Decals(scene);
    const pier = box(-0.2, 1.5, -1, 0.2, 1.5, 1.05);
    const made = d.made;
    d.bulletHole(new Vector3(0, 1.5, 0.03), new Vector3(1, 0, 0), 'brick', false, pier, false, W);
    expect(d.made).toBe(made + 1);
  });

  it('a glass box with no pane drawn makes no crack', () => {
    const scene = new Scene();
    wall(scene, 0.5, 3, -3); // something else, far behind
    const d = new Decals(scene);
    const pane = box(0, 1.5, 0, 0.02, 0.6, 0.5, 'glass');
    const made = d.made;
    d.bulletHole(new Vector3(0.02, 1.5, 0), new Vector3(1, 0, 0), 'glass', false, pane, false, W);
    expect(d.made).toBe(made);
  });
});

describe('marks on vehicles', () => {
  it('stays on its part when a LOD switch shows the other level', () => {
    const model = new Group();
    const lod = new LOD();
    const high = new Group(), low = new Group();
    const part = new Object3D();
    const mesh = new Mesh(new BoxGeometry(1, 1, 1));
    part.add(mesh);
    high.add(part);
    lod.addLevel(high, 0);
    lod.addLevel(low, 120);
    model.add(lod);
    expect(markParent(mesh)).toBe(model);
    // a merged stand-in names its owner
    const merged = new Group();
    merged.userData.markRoot = model;
    const m2 = new Mesh(new BoxGeometry(1, 1, 1));
    merged.add(m2);
    model.add(merged);
    expect(markParent(m2)).toBe(model);
    // an ordinary part keeps its parent
    const turret = new Group();
    const m3 = new Mesh(new BoxGeometry(1, 1, 1));
    turret.add(m3);
    model.add(turret);
    expect(markParent(m3)).toBe(turret);
  });

  it('a mark is put on the drawn hull standing in front of the hit box, facing the shot', () => {
    const scene = new Scene();
    const d = new Decals(scene);
    const model = new Group();
    scene.add(model);
    const hull = new Mesh(new BoxGeometry(2, 1, 2), new MeshStandardMaterial({ name: 'paint' }));
    hull.position.set(0, 0.5, 0); // drawn front face at x = 1
    model.add(hull);
    // the box that was hit is 1 m behind the drawn face (x = 0); the mark is searched from 0.6 m before it
    const m = d.attachMark(model, new Vector3(0.6, 0.5, 0), new Vector3(-1, 0, 0), 3, 6, 0.085, { byPart: true });
    expect(m).not.toBeNull();
    const p = m!.getWorldPosition(new Vector3());
    expect(p.x).toBeGreaterThan(0.99);
    expect(p.x).toBeLessThan(1.02);
  });

  it('a hit while the plain LOD level shows is marked on the detailed hull', () => {
    const scene = new Scene();
    const d = new Decals(scene);
    const model = new Group();
    scene.add(model);
    const lod = new LOD();
    const high = new Group(), low = new Group();
    high.add(new Mesh(new BoxGeometry(2, 1, 2), new MeshStandardMaterial({ name: 'paint' }))); // face at x = 1
    low.add(new Mesh(new BoxGeometry(1.8, 1, 2), new MeshStandardMaterial({ name: 'paint' }))); // face at x = 0.9
    lod.addLevel(high, 0);
    lod.addLevel(low, 120);
    model.add(lod);
    high.visible = false; // seen from far away
    const m = d.attachMark(model, new Vector3(2, 0, 0), new Vector3(-1, 0, 0), 3, 6, 0.085, { byPart: true });
    expect(m).not.toBeNull();
    expect(m!.parent).toBe(model);
    expect(m!.getWorldPosition(new Vector3()).x).toBeGreaterThan(0.99);
  });

  it('a mark on an instanced part (a road wheel) faces the shot', () => {
    const scene = new Scene();
    const d = new Decals(scene);
    const model = new Group();
    scene.add(model);
    // a disc facing +z in its geometry, turned by its instance to face +x
    const wheel = new InstancedMesh(new PlaneGeometry(0.6, 0.6), new MeshStandardMaterial({ name: 'paint' }), 1);
    wheel.setMatrixAt(0, new Matrix4().makeRotationY(Math.PI / 2));
    wheel.computeBoundingSphere();
    model.add(wheel);
    const m = d.attachMark(model, new Vector3(2, 0.05, 0.05), new Vector3(-1, 0, 0), 3, 6, 0.085, { byPart: true });
    expect(m).not.toBeNull();
    const n = new Vector3(0, 0, 1).applyQuaternion(m!.getWorldQuaternion(m!.quaternion.clone()));
    expect(n.x).toBeGreaterThan(0.99);
  });

  it('a bullet through a tyre leaves a puncture', () => {
    const scene = new Scene();
    const d = new Decals(scene);
    const model = new Group();
    scene.add(model);
    const tyre = new Mesh(new BoxGeometry(0.2, 0.8, 0.8), new MeshStandardMaterial({ name: 'rubber' }));
    model.add(tyre);
    const m = d.attachMark(model, new Vector3(2, 0, 0), new Vector3(-1, 0, 0), 3, 6, 0.085, { byPart: true });
    expect(m).not.toBeNull();
  });
});
