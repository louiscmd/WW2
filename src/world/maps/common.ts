// Shared map content helpers and the layout type every map returns.
import { BoxGeometry, Mesh, PlaneGeometry, Vector3 } from 'three';
import { Vec2 } from '../../sim/terrain';
import { mat, PALETTE, polishFlagMaterial } from '../assets';
import { Builder } from '../builder';

export interface MapLayout {
  spawns: Record<number, Vec2[]>;
  /** Optional ambient bombardment source (e.g. the battleship). */
  bombardFrom?: Vector3;
  bombardArea?: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export function railway(b: Builder, line: Vec2[]): void {
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], c = line[i + 1];
    const len = Math.hypot(c.x - a.x, c.z - a.z);
    const yaw = Math.atan2(-(c.z - a.z), c.x - a.x);
    const ux = (c.x - a.x) / len, uz = (c.z - a.z) / len;
    for (let d = 0; d < len; d += 1.6) {
      const x = a.x + ux * d, z = a.z + uz * d;
      const g = b.ground(x, z);
      b.add(new BoxGeometry(0.22, 0.14, 2.5), mat(PALETTE.woodDark), x, g + 0.07, z, yaw);
    }
    for (const off of [-0.72, 0.72]) {
      const n = Math.ceil(len / 8);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const x = a.x + (c.x - a.x) * t - uz * off, z = a.z + (c.z - a.z) * t + ux * off;
        b.add(new BoxGeometry(len / n + 0.05, 0.14, 0.08), mat(PALETTE.rail, { metalness: 0.7, roughness: 0.4 }), x, b.ground(x, z) + 0.2, z, yaw);
      }
    }
  }
}

export function flagPole(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  b.cylinder(x, g, z, 0.05, 0.07, 9, 0xd8d4c8, null, 6);
  const flag = new Mesh(new PlaneGeometry(2.2, 1.4), polishFlagMaterial());
  flag.position.set(x + 1.15, g + 8.2, z);
  flag.castShadow = true;
  b.scene.add(flag);
}


export function crates(b: Builder, x: number, z: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const px = x + b.rng.range(-3, 3), pz = z + b.rng.range(-3, 3);
    const g = b.ground(px, pz);
    b.box(px, g, pz, 1.0, 0.7, 0.6, b.rng.range(0, 3), PALETTE.wood, 'wood');
  }
}
