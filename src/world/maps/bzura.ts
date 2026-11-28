// The Bzura: river, bridge, village and manor (Bzura and Last Resistance battles).
import { CylinderGeometry, Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { BZURA, bzuraRiverZ } from '../../sim/terrain';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { World } from '../world';
import { MapLayout, crates } from './common';

/** Places a kit building, or the procedural stand-in if the model is not loaded. */
function place(b: Builder, id: string, x: number, z: number, yaw: number, fallback: (b: Builder, x: number, z: number, yaw: number) => void): void {
  if (!b.building(id, x, z, yaw)) fallback(b, x, z, yaw);
}


// ============================================================================================
export function buildBzura(w: World): MapLayout {
  const Z = BZURA;
  const b = new Builder(w.scene, w.col, 1709);
  const V = Z.village;
  const north = { x: 0, z: -1000 };
  // Village houses along the roads (whitewashed walls, thatch or tile roofs), a church and barns.
  const hs: [number, number, number][] = [];
  for (let i = -4; i <= 4; i++) {
    hs.push([V.x - 18, V.z + i * 22, Math.PI / 2], [V.x + 22, V.z + i * 22 + 8, -Math.PI / 2]);
  }
  const fbCottage = (thatch: boolean) => (bb: Builder, x: number, z: number, yaw: number): void =>
    bb.house(x, z, yaw, 10.5, 7.2, 3.1, thatch ? 0xc4b99c : PALETTE.plaster, thatch ? PALETTE.roofThatch : PALETTE.roofTile, thatch ? 'wood' : 'brick');
  for (const [x, z, yaw] of hs) {
    if (Math.abs(z - V.z) < 12 && x > V.x) continue;
    const thatch = b.rng.next() < 0.55;
    place(b, thatch ? 'pl_cottage_wood' : 'pl_cottage_brick', x, z, yaw, fbCottage(thatch));
  }
  // Barns, haystacks and fences around the fields
  const fbBarn = (bb: Builder, x: number, z: number, yaw: number): void => bb.house(x, z, yaw, 14, 8, 4, PALETTE.wood, PALETTE.roofThatch, 'wood');
  for (let i = 0; i < 10; i++) {
    const x = V.x + b.rng.range(-220, 220), z = V.z + b.rng.range(-60, 220);
    if (Math.abs(x - V.x) < 45 || Math.hypot(x - Z.germanBase.x, z - Z.germanBase.z) < 45) continue;
    place(b, 'pl_barn', x, z, b.rng.range(0, 3), fbBarn);
  }
  for (let i = 0; i < 40; i++) {
    const x = b.rng.range(-1000, 1000), z = b.rng.range(-1000, 1000);
    if (Math.abs(z - bzuraRiverZ(x)) < 60 || w.terrain.forest(x, z) > 0.2) continue;
    const g = b.ground(x, z);
    b.add(new CylinderGeometry(1.6, 2.2, 3.2, 10), mat(0xb59d5c), x, g + 1.6, z);
    b.add(new CylinderGeometry(0.1, 1.7, 1.4, 10), mat(0xa58f52), x, g + 3.9, z);
    w.col.addBox(x, g + 1.6, z, 1.8, 1.6, 1.8, 0, 'earth');
  }
  // Bridge over the Bzura
  const br = Z.bridge;
  b.box(br.x, 1.6, br.z, 6, 0.5, 52, 0, PALETTE.woodDark, 'wood');
  for (const side of [-3.1, 3.1]) b.box(br.x + side, 2.1, br.z, 0.2, 1, 52, 0, PALETTE.wood, 'wood', { opaque: false });
  for (let zz = -20; zz <= 20; zz += 10) for (const side of [-2.5, 2.5]) b.box(br.x + side, -3, br.z + zz, 0.5, 4.6, 0.5, 0, PALETTE.woodDark, 'wood');
  // Defensive positions: German side faces north
  b.berm(V.x - 60, V.z - 120, V.x - 15, V.z - 118, north);
  b.berm(V.x + 25, V.z - 118, V.x + 80, V.z - 122, north);
  b.sandbags(V.x - 8, V.z - 95, V.x + 8, V.z - 95, north);
  b.sandbags(br.x - 14, br.z + 45, br.x - 4, br.z + 42, north);
  b.sandbags(br.x + 4, br.z + 42, br.x + 14, br.z + 45, north);
  // Manor with a park
  const M = Z.manor;
  place(b, 'pl_manor', M.x, M.z, 0.1, (bb, x, z, yaw) => bb.house(x, z, yaw, 26, 14, 7, 0xd9d0bb, 0x4b4a46, 'brick'));
  // Park round the manor: an avenue of limes and a pond
  for (let i = -5; i <= 5; i++) for (const side of [-1, 1]) b.tree(M.x + side * 9, M.z - 30 + i * 7 - 40, b.rng.range(14, 19), 'leaf');

  // ---- Polish staging area (Last Resistance: German assembly area): a farm (folwark) north of the river ----
  const S = Z.polishBase;
  place(b, 'pl_cottage_brick', S.x + 6, S.z - 42, 0, fbCottage(false));
  place(b, 'pl_barn', S.x - 38, S.z - 46, 0.05, fbBarn);
  place(b, 'pl_barn', S.x + 44, S.z - 50, -0.05, fbBarn);
  b.fence(S.x - 60, S.z - 70, S.x + 70, S.z - 70);
  b.fence(S.x - 60, S.z - 70, S.x - 60, S.z + 20);
  for (let i = 0; i < 16; i++) b.tree(S.x + 70 + b.rng.range(0, 40), S.z - 60 + b.rng.range(0, 70), b.rng.range(4.5, 6.5), 'leaf'); // orchard
  crates(b, S.x - 15, S.z + 12, 6);
  {
    const g = b.ground(S.x + 12, S.z + 14); // field kitchen
    b.cylinder(S.x + 12, g + 0.6, S.z + 14, 0.6, 0.6, 1.1, 0x4a4c36, 'steel', 12);
    b.box(S.x + 12, g, S.z + 14, 1.6, 0.6, 1.0, 0, 0x4a4c36, 'steel');
  }
  b.sandbags(S.x - 20, S.z + 30, S.x + 20, S.z + 32, { x: 0, z: 400 }, 1.0);

  // ---- The meadow between the farm and the river: willow lines on the drainage ditches ----
  // (covered routes; the road itself is exposed)
  const southward = { x: 0, z: 400 };
  const willows = (ax: number, az: number, bx: number, bz: number): void => {
    const len = Math.hypot(bx - ax, bz - az);
    for (let d = 0; d < len; d += 5.5) {
      const x = ax + ((bx - ax) * d) / len + b.rng.range(-1.5, 1.5), z = az + ((bz - az) * d) / len + b.rng.range(-1.5, 1.5);
      b.tree(x, z, b.rng.range(5, 8), 'leaf');
      if (d % 4 < 2) b.cover.push({ x, y: b.ground(x, z), z: z - 1.2, nx: 0, nz: 1, claimedBy: -1 });
    }
  };
  willows(-260, -220, 160, -205);
  willows(-220, -130, 120, -118);
  willows(-150, -260, -150, -110);
  willows(110, -250, 130, -120);
  for (const [cx, cz] of [[-60, -170], [40, -150], [-20, -90], [70, -60], [-90, -60]]) {
    // craters from the German artillery on the approaches, a lip of earth round each
    b.berm(cx - 3, cz - 2, cx + 3, cz - 2, southward);
  }

  // ---- German headquarters in a farmyard behind the village ----
  const H = Z.germanBase;
  place(b, 'pl_cottage_wood', H.x - 30, H.z + 40, Math.PI, fbCottage(true));
  place(b, 'pl_barn', H.x + 36, H.z + 44, Math.PI, fbBarn);
  b.fence(H.x - 60, H.z + 60, H.x + 70, H.z + 60);
  crates(b, H.x + 10, H.z + 30, 6);
  b.sandbags(H.x - 15, H.z - 26, H.x + 15, H.z - 26, { x: 0, z: -400 }, 1.0);
  b.forest(12, -1180, 1180, -1180, 1180, 0.4);
  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  w.finalize(b.trees, new Vector3(Z.polishBase.x, 5, Z.polishBase.z));
  w.buildNav(2, 0.45); // infantry
  w.buildVehicleNav(4, 2.2); // tanks and lorries
  return {
    spawns: {
      [Faction.Poland]: [Z.polishBase, { x: Z.polishBase.x + 30, z: Z.polishBase.z + 10 }, { x: Z.polishBase.x - 30, z: Z.polishBase.z + 10 }],
      [Faction.Germany]: [Z.germanBase, { x: Z.germanBase.x + 30, z: Z.germanBase.z - 10 }, { x: Z.germanBase.x - 30, z: Z.germanBase.z - 10 }],
    },
  };
}
