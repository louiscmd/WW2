// Distant living soldiers drawn as instanced impostors: a crowded beach (Omaha: two hundred men and more) must
// not cost eight skinned draw calls and a skinning pass per man where each is a few pixels tall.
//
// Beyond IMPOSTOR_ON metres from the camera a living AI soldier's rigged figure is hidden and he is drawn as one
// instance of a static, vertex-coloured copy of the far level of detail (bodyBatch.ts bakeFigure) in his stance:
// standing, crouching or prone, one template per side and stance, baked from the first man seen settled in it. All
// the men of one side in one stance are then a single draw call. He is not animated meanwhile (Soldier.update).
// Inside IMPOSTOR_OFF (hysteresis) he is his real figure again; a man who dies, mounts, or boards a vehicle is
// released at once (the ragdoll needs the figure).
import { BufferGeometry, Float32BufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Object3D, Scene } from 'three';
import type { Soldier } from './soldier';
import { RiggedSoldier } from './riggedSoldier';

export const IMPOSTOR_ON = 100;
export const IMPOSTOR_OFF = 88;

type Pose = 'stand' | 'crouch' | 'prone';

interface Set {
  geo: BufferGeometry;
  mesh: InstancedMesh | null;
  cap: number;
}

const _m = new Matrix4();
const _inv = new Matrix4();

/** The settled pose of a man (null while he is between stances: the template would be half one, half the other). */
function settled(s: Soldier): Pose | null {
  if (s.stance === 'prone') return s.proneBlend > 0.95 ? 'prone' : null;
  if (s.stance === 'crouch') return s.stanceBlend > 0.95 && s.proneBlend < 0.05 ? 'crouch' : null;
  return s.stanceBlend < 0.05 && s.proneBlend < 0.05 ? 'stand' : null;
}

/** Vertex clustering cell for the impostors (m): a man 120 m off is some 15 pixels tall, a few cm are invisible. */
const CLUSTER_M = 0.06;

/**
 * Vertex clustering: vertices in one cell of a `cell` grid merged (position and colour averaged), triangles that
 * collapse dropped. Cuts the far figure (5,000-7,000 triangles with the helmet and kit) to a fraction.
 */
export function simplify(g: BufferGeometry, cell: number): BufferGeometry {
  const P = g.getAttribute('position'), C = g.getAttribute('color'), I = g.index!;
  const ids = new Map<string, number>();
  const map = new Int32Array(P.count);
  const pos: number[] = [], col: number[] = [], n: number[] = [];
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const k = `${Math.round(x / cell)},${Math.round(y / cell)},${Math.round(z / cell)}`;
    let id = ids.get(k);
    if (id === undefined) {
      id = n.length;
      ids.set(k, id);
      n.push(0);
      pos.push(0, 0, 0);
      col.push(0, 0, 0);
    }
    map[i] = id;
    n[id]++;
    pos[id * 3] += x;
    pos[id * 3 + 1] += y;
    pos[id * 3 + 2] += z;
    if (C) {
      col[id * 3] += C.getX(i);
      col[id * 3 + 1] += C.getY(i);
      col[id * 3 + 2] += C.getZ(i);
    }
  }
  for (let id = 0; id < n.length; id++) for (let j = 0; j < 3; j++) {
    pos[id * 3 + j] /= n[id];
    col[id * 3 + j] /= n[id];
  }
  const idx: number[] = [];
  const seen = new Set<string>();
  for (let t = 0; t < I.count; t += 3) {
    const a = map[I.getX(t)], b = map[I.getX(t + 1)], c = map[I.getX(t + 2)];
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((u, v) => u - v).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    idx.push(a, b, c);
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3));
  out.setAttribute('color', new Float32BufferAttribute(col, 3));
  out.setIndex(idx);
  out.computeVertexNormals();
  return out;
}

export class Crowd {
  private readonly sets = new Map<string, Set>();
  private readonly members = new Map<Soldier, string>();
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  private readonly counts = new Map<string, number>();
  /** Where each impostor's figure was in the scene graph (it is put back there). */
  private readonly parents = new Map<Soldier, Object3D>();

  /**
   * Figures that stand for men outside the fight (the other regiments along the rest of a beach, beyond the play
   * area): never simulated, drawn with the impostors of their side and stance while the camera is far from them.
   */
  private readonly extras: { key: string; m: Matrix4; x: number; z: number }[] = [];

  constructor(private readonly scene: Scene) {
    this.material.name = 'crowd_impostor';
  }

  get size(): number {
    return this.members.size;
  }

  has(s: Soldier): boolean {
    return this.members.has(s);
  }

  /** Can this man be drawn as an impostor (alive, on foot or in a boat, an AI figure)? */
  static eligible(s: Soldier): boolean {
    return s.alive && !s.isPlayer && !s.inVehicle && !s.mount && s.model instanceof RiggedSoldier;
  }

  /** Draws `s` as an impostor (on) or as his figure (off). Returns whether he is an impostor now. */
  set(s: Soldier, on: boolean): boolean {
    if (!on || !Crowd.eligible(s)) {
      if (this.members.delete(s)) {
        s.impostor = false;
        s.unimpostor = null;
        const root = s.model.root;
        const parent = this.parents.get(s);
        this.parents.delete(s);
        if (parent && !root.parent) parent.add(root);
        // (a man who got into a vehicle stays hidden: the vehicle draws him)
        root.visible = !s.inVehicle;
      }
      return false;
    }
    if (this.members.has(s)) return true;
    const pose = settled(s) ?? (s.stance === 'prone' ? 'prone' : s.stance === 'crouch' ? 'crouch' : 'stand');
    const key = `${s.faction}:${pose}`;
    if (!this.sets.has(key)) {
      // the first man of his side seen settled in this stance gives the template
      if (settled(s) !== pose) return false;
      const geo = this.bake(s);
      if (!geo) return false;
      this.sets.set(key, { geo, mesh: null, cap: 0 });
    }
    this.members.set(s, key);
    s.impostor = true;
    s.unimpostor = () => this.set(s, false);
    // out of the scene graph meanwhile: a hundred bones a man are otherwise still updated every frame, drawn or not
    const root = s.model.root;
    if (root.parent) {
      this.parents.set(s, root.parent);
      root.parent.remove(root);
    }
    root.visible = false;
    return true;
  }

  private bake(s: Soldier): BufferGeometry | null {
    const m = s.model as RiggedSoldier;
    m.root.updateMatrixWorld(true);
    const g = m.bakeFar();
    if (!g) return null;
    g.applyMatrix4(_inv.copy(m.root.matrixWorld).invert());
    const out = simplify(g, CLUSTER_M);
    g.dispose();
    out.computeBoundingSphere();
    return out;
  }

  /** Adds set-dressing figures (see extras): faction, stance, position on the ground and heading. */
  addExtras(list: { faction: number; pose: Pose; x: number; y: number; z: number; yaw: number }[]): void {
    for (const e of list) {
      const m = new Matrix4().makeRotationY(e.yaw).setPosition(e.x, e.y, e.z);
      this.extras.push({ key: `${e.faction}:${e.pose}`, m, x: e.x, z: e.z });
    }
  }

  /**
   * Every frame: the instances follow their men (stance changes move a man to the other template). `cam`: the
   * extras near it are not drawn (a figure that does not move would give itself away close up).
   */
  update(cam?: { x: number; z: number }): void {
    const counts = this.counts;
    counts.clear();
    for (const [s, key] of this.members) {
      if (!Crowd.eligible(s)) {
        this.set(s, false);
        continue;
      }
      // a change of stance: the template of the new one, if there is one yet
      const pose = s.stance === 'prone' ? 'prone' : s.stance === 'crouch' ? 'crouch' : 'stand';
      let k = key;
      const want = `${s.faction}:${pose}`;
      if (want !== key && this.sets.has(want)) {
        k = want;
        this.members.set(s, k);
      }
      const set = this.sets.get(k)!;
      const n = counts.get(k) ?? 0;
      if (n >= set.cap) this.grow(set, Math.max(64, set.cap * 2));
      // the figure's own frame (the template is baked in it), kept current while it is detached (hit marks are
      // placed in it)
      const root = s.model.root;
      root.updateMatrix();
      root.matrixWorld.copy(root.matrix);
      set.mesh!.setMatrixAt(n, root.matrix);
      counts.set(k, n + 1);
    }
    for (const e of this.extras) {
      if (cam && Math.hypot(e.x - cam.x, e.z - cam.z) < IMPOSTOR_ON + 30) continue;
      const set = this.sets.get(e.key);
      if (!set) continue; // its template is baked from the first real man seen in that stance
      const n = counts.get(e.key) ?? 0;
      if (n >= set.cap) this.grow(set, Math.max(64, set.cap * 2));
      set.mesh!.setMatrixAt(n, e.m);
      counts.set(e.key, n + 1);
    }
    for (const [k, set] of this.sets) {
      if (!set.mesh) continue;
      const n = counts.get(k) ?? 0;
      set.mesh.count = n;
      set.mesh.visible = n > 0;
      set.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private grow(set: Set, cap: number): void {
    const old = set.mesh;
    const mesh = new InstancedMesh(set.geo, this.material, cap);
    mesh.name = 'crowd';
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    if (old) {
      for (let i = 0; i < set.cap; i++) {
        old.getMatrixAt(i, _m);
        mesh.setMatrixAt(i, _m);
      }
      this.scene.remove(old);
      old.dispose();
    }
    mesh.count = 0;
    set.mesh = mesh;
    set.cap = cap;
    this.scene.add(mesh);
  }

  dispose(): void {
    for (const s of this.members.keys()) this.set(s, false);
    for (const set of this.sets.values()) {
      if (set.mesh) {
        this.scene.remove(set.mesh);
        set.mesh.dispose();
      }
      set.geo.dispose();
    }
    this.sets.clear();
    this.material.dispose();
  }
}
