// Roads and railway beds as terrain-following ribbon meshes: asphalt, cobblestone and rutted dirt,
// with a gravel ballast bed and steel rails for railways. Shading detail comes from world-space noise.
import { BufferAttribute, BufferGeometry, Color, Mesh, MeshStandardMaterial, Scene } from 'three';
import type { Road, RoadKind, Vec2 } from '../sim/terrain';

const KIND_COLOR: Record<RoadKind | 'ballast' | 'rail', number> = {
  asphalt: 0x4a4846, cobble: 0x6c665c, dirt: 0x7a6447, ballast: 0x6b665e, rail: 0x3a3632,
};

function roadMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float roadKind; attribute float across; varying float vKind; varying float vAcross; varying vec3 vRW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = roadKind; vAcross = across; vRW = (modelMatrix * vec4(transformed,1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vKind; varying float vAcross; varying vec3 vRW;
float rHash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float rNoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(rHash(i), rHash(i+vec2(1,0)), u.x), mix(rHash(i+vec2(0,1)), rHash(i+vec2(1,1)), u.x), u.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 p = vRW.xz;
  float n = rNoise(p * 1.7) * 0.6 + rNoise(p * 7.0) * 0.4;
  float edge = smoothstep(0.0, 0.18, 1.0 - abs(vAcross));
  if (vKind < 0.5) { // asphalt: patched, darker centre wear
    diffuseColor.rgb *= 0.85 + 0.25 * n;
  } else if (vKind < 1.5) { // cobble: stone pattern
    vec2 c = fract(p * vec2(4.0, 3.2));
    float joint = smoothstep(0.0, 0.12, min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y)));
    diffuseColor.rgb *= (0.7 + 0.3 * joint) * (0.85 + 0.3 * rHash(floor(p * vec2(4.0, 3.2))));
  } else if (vKind < 2.5) { // dirt: wheel ruts and grass on the crown
    float rut = 1.0 - 0.25 * (exp(-pow((abs(vAcross) - 0.45) * 7.0, 2.0)));
    float crown = smoothstep(0.25, 0.0, abs(vAcross)) * smoothstep(0.45, 0.7, n);
    diffuseColor.rgb = mix(diffuseColor.rgb * rut * (0.85 + 0.3 * n), vec3(0.11, 0.14, 0.06), crown * 0.6);
  } else {
    diffuseColor.rgb *= 0.8 + 0.35 * n;
  }
  diffuseColor.rgb *= mix(0.75, 1.0, edge);
}`);
  };
  return m;
}

const KIND_ID: Record<string, number> = { asphalt: 0, cobble: 1, dirt: 2, ballast: 3, rail: 3 };

/** Builds ribbons for all roads and rails. heightAt follows the terrain; clip limits to an area. */
export function buildRoads(scene: Scene, roads: Road[], rails: Vec2[][], heightAt: (x: number, z: number) => number,
  clip: { minX: number; maxX: number; minZ: number; maxZ: number }, step: number): Mesh {
  const pos: number[] = [], col: number[] = [], kind: number[] = [], across: number[] = [], idx: number[] = [];
  const c = new Color();
  const ribbon = (pts: Vec2[], width: number, k: string, lift: number, offset = 0, color?: number): void => {
    // resample
    const samples: Vec2[] = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(1, Math.ceil(len / step));
      for (let s = 0; s < n; s++) samples.push({ x: a.x + ((b.x - a.x) * s) / n, z: a.z + ((b.z - a.z) * s) / n });
    }
    samples.push(pts[pts.length - 1]);
    c.setHex(color ?? KIND_COLOR[k as keyof typeof KIND_COLOR]);
    const kindId = color !== undefined ? KIND_ID.ballast : KIND_ID[k];
    let started = false;
    let prevBase = -1;
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i];
      const inside = p.x > clip.minX && p.x < clip.maxX && p.z > clip.minZ && p.z < clip.maxZ;
      if (!inside) {
        started = false;
        continue;
      }
      const q = samples[Math.min(samples.length - 1, i + 1)], r = samples[Math.max(0, i - 1)];
      let dx = q.x - r.x, dz = q.z - r.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const nx = -dz, nz = dx;
      const base = pos.length / 3;
      for (const side of [-1, 1]) {
        const x = p.x + nx * (side * width * 0.5 + offset), z = p.z + nz * (side * width * 0.5 + offset);
        const y = Math.max(heightAt(x, z), heightAt(p.x, p.z) - 0.3) + lift;
        pos.push(x, y, z);
        col.push(c.r, c.g, c.b);
        kind.push(kindId);
        across.push(side);
      }
      if (started && prevBase >= 0) idx.push(prevBase, prevBase + 1, base, prevBase + 1, base + 1, base); // CCW from above
      started = true;
      prevBase = base;
    }
  };
  for (const r of roads) ribbon(r.points, r.width, r.kind, 0.06, 0, r.color);
  for (const r of rails) {
    ribbon(r, 3.4, 'ballast', 0.12);
    ribbon(r, 0.12, 'rail', 0.3, -0.72);
    ribbon(r, 0.12, 'rail', 0.3, 0.72);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('roadKind', new BufferAttribute(new Float32Array(kind), 1));
  g.setAttribute('across', new BufferAttribute(new Float32Array(across), 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Roads lie on the ground: point normals up (ribbons are nearly flat).
  const nrm = g.getAttribute('normal') as BufferAttribute;
  for (let i = 0; i < nrm.count; i++) {
    if (nrm.getY(i) < 0) nrm.setXYZ(i, -nrm.getX(i), -nrm.getY(i), -nrm.getZ(i));
  }
  g.computeBoundingSphere();
  const mesh = new Mesh(g, roadMaterial());
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);
  return mesh;
}
