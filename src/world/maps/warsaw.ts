// Warsaw, western districts, September 1939.
import { BoxGeometry, CylinderGeometry, Mesh, Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { WARSAW } from '../../sim/terrain';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { World } from '../world';
import { MapLayout, railway, flagPole, crates } from './common';
import { cart } from './railwayTown';


// =============================================================================================
// WARSAW, western district (September 1939). Perimeter blocks of 3-5 storey tenements with
// courtyards, a square with a church, a tram depot, a park, the railway embankment to the south,
// and allotment gardens on the western edge where the attack forms up. Street barricades with an
// overturned tram, sandbags and steel anti-tank obstacles. The plan is invented.
// =============================================================================================
const TENEMENT_COLORS = [0xc9b79a, 0xb7a487, 0xd2c3a5, 0xa99a80, 0xbfae8f, 0x9d8f78, 0xc4a98b];

/** Steel anti-tank obstacle ("hedgehog") of three crossed beams. */
function hedgehog(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  const m = mat(0x3a3a36, { metalness: 0.6, roughness: 0.5 });
  for (let i = 0; i < 3; i++) {
    const mesh = new Mesh(new BoxGeometry(0.18, 0.18, 2.1), m);
    mesh.position.set(x, g + 0.75, z);
    mesh.rotation.set(i === 0 ? 0.8 : i === 1 ? -0.8 : 0, i === 2 ? Math.PI / 2 : 0, i === 2 ? 0.8 : 0);
    mesh.castShadow = true;
    b.scene.add(mesh);
  }
  b.col.addBox(x, g + 0.7, z, 0.8, 0.7, 0.8, 0, 'steel', true, false);
}

/** Street barricade across a road: an overturned tram car, sandbags, paving setts, obstacles. */
function barricade(b: Builder, x: number, z: number, yaw: number, width: number, threat: { x: number; z: number }): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (l: number, f: number): [number, number] => [x + l * c + f * s, z - l * s + f * c];
  // Tram car on its side (red and cream, as Warsaw trams were)
  const [tx, tz] = at(-width * 0.18, 0);
  b.box(tx, b.ground(tx, tz), tz, 11, 2.3, 2.6, yaw + 0.05, 0x8e2a22, 'steel', { roll: 0 });
  b.box(tx, b.ground(tx, tz) + 2.3, tz, 11, 0.5, 2.6, yaw + 0.05, 0xd8cdb0, 'steel');
  // Sandbags and setts across the rest of the street
  const [ax, az] = at(width * 0.12, 0), [bx, bz] = at(width * 0.5, 0);
  b.sandbags(ax, az, bx, bz, threat, 1.25);
  for (let i = 0; i < 6; i++) {
    const [px, pz] = at(-width * 0.5 + b.rng.range(0, width), b.rng.range(-4, -2));
    b.box(px, b.ground(px, pz), pz, b.rng.range(0.8, 1.6), b.rng.range(0.4, 0.8), b.rng.range(0.8, 1.4), b.rng.range(0, 3), 0x6e6a62, 'concrete');
  }
  for (let i = 0; i < 4; i++) {
    const [hx, hz] = at(-width * 0.45 + i * width * 0.3, -9);
    hedgehog(b, hx, hz);
  }
}


/** Places a kit building or, if it is not loaded, the procedural stand-in. */
function kit(b: Builder, id: string, x: number, z: number, yaw: number, fallback: () => void): void {
  // Tenements stand by the hundred: the authored model near the camera, the procedural one as its distant
  // stand-in (lod.ts). Other kit buildings are few and always drawn in full.
  if (id === 'pl_kamienica' ? !b.buildingLOD(id, x, z, yaw, fallback) : !b.building(id, x, z, yaw)) fallback();
}

/** Yaw that turns a kit building's front (local +Z) toward the direction (dx, dz). */
const facing = (dx: number, dz: number): number => Math.atan2(dx, dz);

/** Warsaw courtyard (podworko) life: a shrine, a pump, a shed, a tree, carpet-beating rail, bins. */
function courtyard(b: Builder, x0: number, x1: number, z0: number, z1: number): void {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  if (x1 - x0 < 30 || z1 - z0 < 30) return;
  const g = (x: number, z: number): number => b.ground(x, z);
  // courtyard shrine (kapliczka podworkowa): a small glazed cabinet on a post, with a cross
  const sx = cx + b.rng.range(-8, 8), sz = cz + b.rng.range(-8, 8);
  b.box(sx, g(sx, sz), sz, 0.3, 1.6, 0.3, 0, 0x6b5a44, 'wood');
  b.box(sx, g(sx, sz) + 1.6, sz, 0.7, 0.9, 0.4, 0, 0xd8d0be, 'wood');
  b.box(sx, g(sx, sz) + 2.5, sz, 0.06, 0.6, 0.06, 0, 0x2a2a2a, null);
  // hand pump, shed, carpet-beating rail, bins, a chestnut tree
  b.box(cx - 10, g(cx - 10, cz + 6), cz + 6, 0.25, 1.1, 0.25, 0, 0x2c4a3a, 'steel');
  b.box(cx + 9, g(cx + 9, cz - 9), cz - 9, 5, 2.4, 3.5, 0.1, 0x6b5a44, 'wood');
  b.box(cx + 9, g(cx + 9, cz - 9) + 2.4, cz - 9, 5.4, 0.15, 3.9, 0.1, 0x3a3a38, null);
  for (const dx of [-1.6, 1.6]) b.box(cx + dx, g(cx + dx, cz + 12), cz + 12, 0.08, 1.4, 0.08, 0, 0x2a2a2a, null);
  b.box(cx, g(cx, cz + 12) + 1.35, cz + 12, 3.2, 0.06, 0.06, 0, 0x2a2a2a, null);
  for (let i = 0; i < 3; i++) b.box(cx - 14 + i * 1.1, g(cx - 14, cz - 12), cz - 12, 0.9, 1.0, 0.9, 0, 0x5a5650, 'steel');
  b.tree(cx + b.rng.range(-6, 6), cz + b.rng.range(-6, 6), b.rng.range(9, 13), 'leaf');
}

/**
 * Street life and the marks of the fighting: tram tracks and overhead wires on the avenue, cast-iron
 * lamps, advertising columns, a kiosk, chestnut trees; rubble from the shelled western blocks, craters
 * on the avenue, abandoned carts, and the burnt-out German tank stopped in front of the barricade
 * (the 4th Panzer Division lost tanks at the Ochota and Wola barricades on 8-9 September 1939).
 */
function dressStreets(b: Builder, west: { x: number; z: number }): void {
  const A = WARSAW;
  const iron = mat(0x2c2c2a, { metalness: 0.5, roughness: 0.55 });
  const railM = mat(PALETTE.rail, { metalness: 0.7, roughness: 0.4 });
  const seg = (ax: number, az: number, bx: number, bz: number, y: number, w: number, h: number, m: typeof iron): void => {
    const len = Math.hypot(bx - ax, bz - az);
    b.add(new BoxGeometry(len, h, w), m, (ax + bx) / 2, y, (az + bz) / 2, Math.atan2(-(bz - az), bx - ax));
  };
  // Tram tracks (two lines) and the overhead wires on their poles along the avenue
  for (let i = 0; i + 1 < A.avenue.length; i++) {
    const p = A.avenue[i], q = A.avenue[i + 1];
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    const ux = (q.x - p.x) / len, uz = (q.z - p.z) / len;
    const nx = -uz, nz = ux;
    for (const track of [-2.4, 2.4]) {
      for (const rail of [-0.72, 0.72]) {
        const o = track + rail;
        const steps = Math.ceil(len / 6);
        for (let k = 0; k < steps; k++) {
          const t0 = (k / steps) * len, t1 = ((k + 1) / steps) * len;
          const ax = p.x + ux * t0 + nx * o, az = p.z + uz * t0 + nz * o, bx = p.x + ux * t1 + nx * o, bz = p.z + uz * t1 + nz * o;
          seg(ax, az, bx, bz, b.ground((ax + bx) / 2, (az + bz) / 2) + 0.03, 0.09, 0.06, railM);
        }
      }
    }
    for (let d = 10; d < len; d += 32) {
      const cx = p.x + ux * d, cz = p.z + uz * d;
      if (cx < A.edgeX) continue;
      const pts: [number, number][] = [];
      for (const side of [-1, 1]) {
        const x = cx + nx * side * 8.6, z = cz + nz * side * 8.6;
        b.cylinder(x, b.ground(x, z), z, 0.1, 0.14, 7.2, 0x2c2c2a, 'steel', 8);
        pts.push([x, z]);
      }
      const g = b.ground(cx, cz);
      seg(pts[0][0], pts[0][1], pts[1][0], pts[1][1], g + 6.9, 0.03, 0.03, iron); // span wire
      for (const track of [-2.4, 2.4]) {
        const x0 = cx + nx * track, z0 = cz + nz * track;
        seg(x0, z0, x0 + ux * 32, z0 + uz * 32, g + 5.8, 0.02, 0.02, iron); // contact wire
      }
    }
    // chestnut trees on the pavements
    for (let d = 8; d < len - 8; d += 17) {
      for (const side of [-1, 1]) {
        const x = p.x + ux * d + nx * side * 12.5, z = p.z + uz * d + nz * side * 12.5;
        if (x < A.edgeX + 5 || Math.hypot(x - A.square.x, z - A.square.z) < A.square.r) continue;
        if (A.streetsX.some((s2) => Math.abs(s2 - x) < 10)) continue;
        b.tree(x, z, b.rng.range(9, 13), 'leaf');
      }
    }
  }
  // Cast-iron lamps along the cross streets, advertising columns and a kiosk at corners
  for (const sx of A.streetsX) {
    for (let z = -540; z < 430; z += 36) {
      const x = sx + (Math.floor(z / 36) % 2 === 0 ? 4.8 : -4.8);
      if (Math.abs(z - A.railZ) < 30) continue;
      const g = b.ground(x, z);
      b.cylinder(x, g, z, 0.06, 0.12, 4.4, 0x2c2c2a, 'steel', 8);
      b.add(new BoxGeometry(0.4, 0.5, 0.4), mat(0xd8d2b8, { emissive: 0x000000, roughness: 0.3 }), x, g + 4.6, z);
    }
  }
  for (let i = 0; i < A.streetsX.length; i += 2) {
    for (const zz of A.streetsZ) {
      const x = A.streetsX[i] + 7, z = zz + 7;
      const g = b.ground(x, z);
      b.cylinder(x, g, z, 0.55, 0.58, 3.0, 0x8d877a, 'brick', 14); // advertising column with posters
      b.cylinder(x, g + 3.0, z, 0.7, 0.62, 0.35, 0x3a4a3e, null, 14);
    }
  }
  {
    const x = A.square.x + A.square.r + 6, z = A.square.z - 14;
    b.box(x, b.ground(x, z), z, 2.2, 2.4, 1.8, 0.2, 0x4a5a46, 'wood'); // kiosk
    b.box(x, b.ground(x, z) + 2.4, z, 2.6, 0.2, 2.2, 0.2, 0x3a3a38, null);
  }
  // Rubble from the shelled blocks of the western district spilling into the streets
  for (let i = 0; i < 70; i++) {
    const sx = A.streetsX[b.rng.int(0, 2)], z = b.rng.range(-520, 420);
    const x = sx + (b.rng.next() < 0.5 ? -1 : 1) * b.rng.range(5, 8.5);
    if (Math.abs(z - A.railZ) < 30) continue;
    const g = b.ground(x, z);
    b.box(x, g - 0.1, z, b.rng.range(0.6, 1.6), b.rng.range(0.3, 0.9), b.rng.range(0.6, 1.4), b.rng.range(0, 3), b.rng.next() < 0.6 ? PALETTE.brick : 0x8a8478, 'brick');
  }
  // Craters on the avenue west of the square, a ring of thrown-up setts round each
  for (const [cx, cz] of [[-420, 108], [-260, 80], [-180, 70], [-40, 40]]) {
    const g = b.ground(cx, cz);
    b.add(new CylinderGeometry(2.6, 2.2, 0.04, 14), mat(0x2a2622), cx, g + 0.03, cz);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      b.box(cx + Math.cos(a) * 2.9, g, cz + Math.sin(a) * 2.9, 0.7, 0.35, 0.6, a, 0x6e6a62, 'concrete');
    }
  }
  // Abandoned carts in the side streets
  cart(b, A.streetsX[2] + 3, -110, 0.3, true);
  cart(b, A.streetsX[3] - 3, 300, 2.9, true, true);
  cart(b, A.streetsX[1] + 4, -260, 1.4, false, true);
  // A knocked-out German tank in front of the avenue barricade: burnt, hatches open, track off
  {
    const x = A.barricade.x - 42, z = A.barricade.z + 6, yaw = -Math.PI / 2 - 0.12;
    const g = b.ground(x, z);
    const burnt = 0x26241f, rust = 0x4a3426;
    b.box(x, g + 0.35, z, 2.2, 1.0, 4.8, yaw, burnt, 'steel');
    for (const side of [-1, 1]) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      b.box(x + side * 1.2 * c, g, z - side * 1.2 * s, 0.45, 0.8, side < 0 ? 4.6 : 3.2, yaw + (side < 0 ? 0 : 0.08), rust, 'steel');
    }
    b.box(x, g + 1.35, z, 1.4, 0.6, 1.8, yaw + 0.5, burnt, 'steel'); // turret jammed off-line
    b.add(new CylinderGeometry(0.05, 0.06, 1.8, 8), mat(0x1e1d1a), x - 1.1, g + 1.6, z + 0.4, yaw + 0.5, Math.PI / 2, 0);
    b.add(new CylinderGeometry(0.6, 1.4, 0.05, 12), mat(0x1a1816), x, g + 0.02, z); // scorch
    b.cover.push({ x: x + 2.5, y: g, z, nx: -1, nz: 0, claimedBy: -1 }, { x: x + 2.4, y: g, z: z + 1.6, nx: -1, nz: 0, claimedBy: -1 });
    void west;
  }
}

export function buildWarsaw(w: World): MapLayout {
  const A = WARSAW;
  const b = new Builder(w.scene, w.col, 1939);
  const west = { x: -1000, z: 100 };
  const sx = A.streetsX, sz = [-560, ...A.streetsZ, 440];
  const onAvenue = (x: number, z: number, pad: number): boolean => {
    for (let i = 0; i + 1 < A.avenue.length; i++) {
      const p = A.avenue[i], q = A.avenue[i + 1];
      const vx = q.x - p.x, vz = q.z - p.z;
      const t = Math.max(0, Math.min(1, ((x - p.x) * vx + (z - p.z) * vz) / (vx * vx + vz * vz)));
      if (Math.hypot(p.x + vx * t - x, p.z + vz * t - z) < 9 + pad) return true;
    }
    return false;
  };
  const reserved = (x: number, z: number, pad: number): boolean =>
    onAvenue(x, z, pad) || Math.hypot(x - A.square.x, z - A.square.z) < A.square.r + pad
    || (x > A.park.minX - pad && x < A.park.maxX + pad && z > A.park.minZ - pad && z < A.park.maxZ + pad)
    || Math.hypot(x - A.depot.x, z - A.depot.z) < 45 + pad || Math.hypot(x - A.church.x, z - A.church.z) < 20 + pad
    || Math.abs(z - A.railZ) < 26 + pad;
  // Perimeter blocks of tenements
  for (let i = 0; i + 1 < sx.length; i++) {
    for (let j = 0; j + 1 < sz.length; j++) {
      const x0 = sx[i] + 9, x1 = sx[i + 1] - 9, z0 = sz[j] + 9, z1 = sz[j + 1] - 9;
      const westPart = sx[i] < -200;
      const place = (x: number, z: number, yaw: number, len: number): void => {
        if (reserved(x, z, 6)) return;
        const floors = b.rng.int(3, 5);
        const color = TENEMENT_COLORS[b.rng.int(0, TENEMENT_COLORS.length - 1)];
        // Shelling has wrecked part of the western blocks.
        if (westPart && b.rng.next() < 0.22) b.ruin(x, z, yaw, len, 12, floors * 3.2 * 0.6, color);
        else {
          // front toward the street: away from the block's middle
          const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
          const toStreet = Math.abs(yaw) < 0.01 || Math.abs(Math.abs(yaw) - Math.PI) < 0.01 ? [0, Math.sign(z - mz)] : [Math.sign(x - mx), 0];
          kit(b, 'pl_kamienica', x, z, facing(toStreet[0], toStreet[1]), () => b.tenement(x, z, yaw, len, 12, floors, color, b.rng.next() < 0.5 ? 0x5a4a40 : 0x6e3b2c));
        }
        // Doorway cover on the street side
        const nx = -Math.sin(yaw), nz = -Math.cos(yaw);
        b.cover.push({ x: x + Math.cos(yaw) * (len / 2 + 0.8) + nx * 6.8, y: b.ground(x, z), z: z - Math.sin(yaw) * (len / 2 + 0.8) + nz * 6.8, nx: -1, nz: 0, claimedBy: -1 });
      };
      // North and south rows face the side streets, west and east rows face the cross streets.
      for (let x = x0 + 10; x < x1 - 10; x += 24) {
        if (b.rng.next() < 0.85) place(x, z0 + 6, 0, 22);
        if (b.rng.next() < 0.85) place(x, z1 - 6, Math.PI, 22);
      }
      for (let z = z0 + 22; z < z1 - 22; z += 24) {
        if (b.rng.next() < 0.8) place(x0 + 6, z, Math.PI / 2, 22);
        if (b.rng.next() < 0.8) place(x1 - 6, z, -Math.PI / 2, 22);
      }
      if (!reserved((x0 + x1) / 2, (z0 + z1) / 2, 0)) courtyard(b, x0 + 18, x1 - 18, z0 + 18, z1 - 18);
    }
  }
  // Buildings lining the avenue (set back from it)
  for (let i = 0; i + 1 < A.avenue.length; i++) {
    const p = A.avenue[i], q = A.avenue[i + 1];
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    const ux = (q.x - p.x) / len, uz = (q.z - p.z) / len;
    const yaw = Math.atan2(-uz, ux);
    for (let d = 14; d < len - 14; d += 26) {
      for (const side of [-1, 1]) {
        const x = p.x + ux * d - uz * side * 20, z = p.z + uz * d + ux * side * 20;
        if (x < A.edgeX + 10 || Math.hypot(x - A.square.x, z - A.square.z) < A.square.r + 14) continue;
        if (A.streetsX.some((s2) => Math.abs(s2 - x) < 16)) continue;
        const fl = b.rng.int(4, 5), col = TENEMENT_COLORS[b.rng.int(0, 6)];
        // front toward the avenue (the avenue point is at side * -20 across)
        kit(b, 'pl_kamienica', x, z, facing(uz * side, -ux * side), () => b.tenement(x, z, yaw + (side > 0 ? Math.PI : 0), 22, 12, fl, col, 0x5a4a40));
      }
    }
  }
  dressStreets(b, west);
  // The square with its church and a ring of low walls
  b.church(A.church.x, A.church.z, 0.1);
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 5) b.sandbags(A.square.x + Math.cos(a) * 30, A.square.z + Math.sin(a) * 30, A.square.x + Math.cos(a + 0.3) * 30, A.square.z + Math.sin(a + 0.3) * 30, west, 0.9);
  // Tram depot: a long shed with trams inside
  const D = A.depot;
  b.hangar(D.x, D.z, Math.PI / 2, 26, 60, 9, 0x7c6a58);
  for (let i = 0; i < 2; i++) b.box(D.x - 6 + i * 12, b.ground(D.x, D.z), D.z + 8, 2.4, 2.9, 11, 0, 0x8e2a22, 'steel');
  crates(b, D.x - 30, D.z + 30, 6);
  // Park
  for (let x = A.park.minX + 6; x < A.park.maxX; x += 12) for (let z = A.park.minZ + 6; z < A.park.maxZ; z += 12) if (b.rng.next() < 0.7) b.tree(x + b.rng.range(-4, 4), z + b.rng.range(-4, 4), b.rng.range(10, 18), b.rng.next() < 0.6 ? 1 : 2);
  // Railway embankment
  railway(b, [{ x: -700, z: A.railZ }, { x: 700, z: A.railZ }]);
  // Allotment gardens: sheds, fences and fruit trees where the attackers form up
  for (let i = 0; i < 26; i++) {
    const x = b.rng.range(-690, A.edgeX - 15), z = b.rng.range(-520, 520);
    if (Math.abs(z - A.railZ) < 30) continue;
    if (b.rng.next() < 0.45) b.house(x, z, b.rng.range(0, 3), b.rng.range(3, 5), b.rng.range(3, 4), 2.3, PALETTE.wood, PALETTE.roofTile, 'wood');
    else b.tree(x, z, b.rng.range(5, 9), 1);
  }
  for (let z = -500; z < 500; z += 60) b.fence(A.edgeX - 30, z, A.edgeX - 30, z + 40);
  // Barricades: on the avenue (first line), at the side streets of the western edge, before the square
  barricade(b, A.barricade.x, A.barricade.z, -0.08, 18, west);
  for (const z of A.streetsZ) barricade(b, A.streetsX[1] + 2, z, 0, 10, west);
  barricade(b, A.square.x - A.square.r - 12, A.square.z + 6, -0.15, 18, west);
  for (const z of [-60, 0, 60, 160]) hedgehog(b, A.edgeX + 10, z);
  // Defensive sandbag nests in the first block
  b.sandbags(A.streetsX[1] - 6, 40, A.streetsX[1] - 6, 70, west);
  b.sandbags(A.streetsX[1] - 6, 130, A.streetsX[1] - 6, 160, west);
  // ---- Polish main base: an army garrison (koszary) east of the district ----
  // Two barracks blocks round a parade ground, a brick perimeter wall with the gate to the west (toward the
  // fighting), a guardhouse and sandbagged gate posts, a motor pool along the north wall, stores.
  const P = A.polishBase;
  const fbBarracks = (x: number, z: number, yaw: number) => () => b.house(x, z, yaw, 40, 12, 8, PALETTE.brick, PALETTE.roofTile, 'brick');
  kit(b, 'pl_barracks', P.x + 20, P.z - 52, facing(0, 1), fbBarracks(P.x + 20, P.z - 52, 0));
  kit(b, 'pl_barracks', P.x + 20, P.z + 58, facing(0, -1), fbBarracks(P.x + 20, P.z + 58, Math.PI));
  const wallC = 0x8a4a36;
  b.wall(P.x - 28, P.z - 85, P.x + 75, P.z - 85, 2.4, 0.45, wallC, 'brick');
  b.wall(P.x - 28, P.z + 90, P.x + 75, P.z + 90, 2.4, 0.45, wallC, 'brick');
  b.wall(P.x + 75, P.z - 85, P.x + 75, P.z + 90, 2.4, 0.45, wallC, 'brick');
  b.wall(P.x - 28, P.z - 85, P.x - 28, P.z + 90, 2.4, 0.45, wallC, 'brick', [[78, 92]]); // gate in the west wall
  kit(b, 'pl_cottage_brick', P.x - 14, P.z - 12, facing(-1, 0), () => b.house(P.x - 14, P.z - 12, Math.PI / 2, 9, 7, 3.4, PALETTE.brick, PALETTE.roofTile, 'brick')); // guardhouse
  b.sandbags(P.x - 34, P.z - 6, P.x - 34, P.z - 18, west, 1.2);
  b.sandbags(P.x - 34, P.z + 12, P.x - 34, P.z + 22, west, 1.2);
  crates(b, P.x + 50, P.z - 20, 10);
  crates(b, P.x + 50, P.z + 20, 10);
  flagPole(b, P.x + 4, P.z + 2);
  // ---- German assembly area in the allotments: supply dump, aid post, a command post in a shed ----
  crates(b, A.germanBase.x + 12, A.germanBase.z - 8, 10);
  b.sandbags(A.germanBase.x + 40, A.germanBase.z - 20, A.germanBase.x + 40, A.germanBase.z + 20, { x: 1000, z: 0 }, 1.0);
  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  w.finalize(b.trees, new Vector3(A.polishBase.x, 33, A.polishBase.z));
  w.buildNav(2, 0.45);
  w.buildVehicleNav(4, 2.2);
  return {
    spawns: {
      [Faction.Poland]: [A.polishBase, { x: A.polishBase.x - 20, z: A.polishBase.z + 30 }],
      [Faction.Germany]: [A.germanBase, { x: A.germanBase.x + 20, z: A.germanBase.z - 40 }],
    },
  };
}
