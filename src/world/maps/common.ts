// Shared map content helpers and the layout type every map returns.
import { BoxGeometry, Mesh, PlaneGeometry, Vector3 } from 'three';
import { Vec2 } from '../../sim/terrain';
import { mat, PALETTE, polishFlagMaterial } from '../assets';
import { Builder } from '../builder';

/**
 * A crewed weapon placed by the map (src/sim/emplaced.ts spec id): ground position and the compass bearing
 * of its line of fire (0 = north = -Z, 90 = east = +X). The battle places them in infantry battles.
 */
export interface EmplacementDef {
  spec: string;
  x: number;
  z: number;
  bearing: number;
  /** What the position is for (the docs, the map check). */
  note: string;
}

export interface MapLayout {
  spawns: Record<number, Vec2[]>;
  /** Heavy machine-gun nests and anti-aircraft guns, in placing order (the network ids follow it). */
  emplacements?: EmplacementDef[];
  /**
   * Defenders' posts (trenches, rifle pits, mortar pits): the defending side's starting men are placed at them and
   * hold them (out of the squads) instead of gathering at the objectives. kind 'mortar': a mortar crew (the battle
   * script fires the mortar while a man is at it).
   */
  posts?: { x: number; z: number; kind: 'rifle' | 'mortar' }[];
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

/** Compass bearing (degrees, 0 = north = -Z, 90 = east = +X) from one point to another. */
export function bearingTo(from: Vec2, to: Vec2): number {
  return ((Math.atan2(to.x - from.x, -(to.z - from.z)) * 180) / Math.PI + 360) % 360;
}

/** Bore height of the mounts, for the parapets (src/sim/emplaced.ts boreHeight). */
const BORE: Record<string, number> = { ckm_wz30: 0.55, ckm_wz08: 0.6, mg34_lafette: 0.42, mg42_lafette: 0.42, type92_hmg: 0.55, bofors_wz36: 1.55, flak30: 0.95 };

/**
 * A sandbagged position for an emplaced weapon, built the way the field manuals drew them, and its entry
 * for the battle:
 * - machine guns: a low breastwork of bags in an arc in front, kept below the line of the bore so the gun
 *   fires over it, and chest-high flank walls beyond the arc of fire, the rear open for the crew and the
 *   ammunition (`parapet: 'none'` where the gun stands at a barricade or a wall that is cover already);
 * - anti-aircraft guns: a ring of sandbags round the gun pit, waist high (the gun fires over it at
 *   aircraft), with the entrance at the back.
 * `toward` is the point the gun covers (or a bearing in degrees).
 */
export function gunNest(b: Builder, spec: string, x: number, z: number, toward: Vec2 | number, note: string, parapet: 'nest' | 'none' = 'nest'): EmplacementDef {
  const bearing = typeof toward === 'number' ? toward : bearingTo({ x, z }, toward);
  const f = (bearing * Math.PI) / 180;
  const fx = Math.sin(f), fz = -Math.cos(f);
  // a point at angle a (radians, from the line of fire, positive to the right) and radius r round the gun
  const at = (a: number, r: number): [number, number] => {
    const c = Math.cos(a), s = Math.sin(a);
    // rotate the forward vector by a clockwise (seen from above: compass sense)
    const dx = fx * c - fz * s, dz = fz * c + fx * s;
    return [x + dx * r, z + dz * r];
  };
  const threat = { x: x + fx * 100, z: z + fz * 100 };
  const deg = Math.PI / 180;
  if (parapet === 'nest') {
    if (spec === 'bofors_wz36' || spec === 'flak30') {
      const r = spec === 'bofors_wz36' ? 5.2 : 3.4;
      const n = spec === 'bofors_wz36' ? 14 : 10;
      for (let i = 0; i < n; i++) {
        // the entrance at the back (the segment centred on 180 degrees)
        const a0 = (i / n) * 2 * Math.PI, a1 = ((i + 1) / n) * 2 * Math.PI;
        if (Math.abs(((a0 + a1) / 2) - Math.PI) < Math.PI / n + 1e-6) continue;
        b.sandbags(...at(a0, r), ...at(a1, r), null, 0.95);
      }
    } else {
      const h = (BORE[spec] ?? 0.5) - 0.05;
      // breastwork in front, below the bore, beyond the muzzle
      b.sandbags(...at(-48 * deg, 1.9), ...at(-16 * deg, 1.9), threat, h);
      b.sandbags(...at(-16 * deg, 1.9), ...at(16 * deg, 1.9), threat, h);
      b.sandbags(...at(16 * deg, 1.9), ...at(48 * deg, 1.9), threat, h);
      // flank walls, outside the arc of fire
      b.sandbags(...at(-62 * deg, 2.1), ...at(-122 * deg, 2.3), { x: x - fz * -100, z: z + fx * -100 }, 0.95);
      b.sandbags(...at(62 * deg, 2.1), ...at(122 * deg, 2.3), { x: x - fz * 100, z: z + fx * 100 }, 0.95);
    }
  }
  return { spec, x, z, bearing, note };
}
