// Headless soldier skeleton for ragdoll tests: the bones of public/models/soldier.glb (rest pose, or the
// first frame of one of its animation clips) without GLTFLoader, textures or a renderer.
import { Bone, Group, Object3D } from 'three';

interface Gltf {
  nodes: { name?: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  skins: { joints: number[] }[];
  animations: { name: string; channels: { sampler: number; target: { node: number; path: string } }[]; samplers: { input: number; output: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number; count: number; type: string }[];
  bufferViews: { byteOffset?: number; byteLength: number }[];
}

// node:fs through a computed specifier (the project has no node typings; vitest runs in node)
const fsName = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsName)) as { readFileSync(p: URL): Uint8Array };
const glb = fs.readFileSync(new URL('../../public/models/soldier.glb', import.meta.url));
const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
const jl = dv.getUint32(12, true);
const cache = {
  json: JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jl))) as Gltf,
  bin: glb.subarray(28 + jl, 28 + jl + dv.getUint32(20 + jl, true)),
};
const load = (): { json: Gltf; bin: Uint8Array } => cache;

const SIZE: Record<string, number> = { SCALAR: 1, VEC3: 3, VEC4: 4 };
const read = (i: number): Float32Array => {
  const { json, bin } = load();
  const a = json.accessors[i];
  const v = json.bufferViews[a.bufferView];
  const off = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const n = a.count * SIZE[a.type];
  return new Float32Array(bin.buffer.slice(off, off + n * 4));
};

/** Three's name sanitising ("hand.L" -> "handL"). */
const clean = (s: string): string => s.replace(/\s/g, '_').replace(/[[\]./:]/g, '');

/**
 * A soldier root (facing -Z like the game's) with the skeleton posed at `time` of `clip` (rest pose when
 * no clip is given).
 */
export function soldierRig(clip?: string, time = 0): { root: Group; bones: Record<string, Bone> } {
  const { json } = load();
  const joints = new Set(json.skins[0].joints);
  const objs: Object3D[] = json.nodes.map((n, i) => {
    const o = joints.has(i) ? new Bone() : new Object3D();
    o.name = clean(n.name ?? '');
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  json.nodes.forEach((n, i) => n.children?.forEach((c) => objs[i].add(objs[c])));
  if (clip) {
    const a = json.animations.find((x) => x.name === clip);
    if (!a) throw new Error(`no clip ${clip}`);
    for (const ch of a.channels) {
      if (!joints.has(ch.target.node)) continue;
      const s = a.samplers[ch.sampler];
      const times = read(s.input), vals = read(s.output);
      let k = 0;
      while (k + 1 < times.length && times[k + 1] <= time) k++;
      const o = objs[ch.target.node];
      if (ch.target.path === 'rotation') o.quaternion.fromArray(vals, k * 4);
      else if (ch.target.path === 'translation') o.position.fromArray(vals, k * 3);
    }
  }
  const root = new Group();
  const inner = new Group();
  inner.rotation.y = Math.PI; // the glTF faces +Z; the game's soldier faces -Z
  root.add(inner);
  const sceneRoots = new Set(json.nodes.flatMap((n) => n.children ?? []));
  json.nodes.forEach((_, i) => {
    if (!sceneRoots.has(i)) inner.add(objs[i]);
  });
  const bones: Record<string, Bone> = {};
  root.traverse((o) => {
    if ((o as Bone).isBone) bones[o.name] = o as Bone;
  });
  root.updateMatrixWorld(true);
  return { root, bones };
}
