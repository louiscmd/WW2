// Map content. Each function populates a World with buildings, defences, vegetation and returns.
// Layout coordinates come from src/sim/terrain.ts so AI, objectives and tests agree with the visuals.
import { BoxGeometry, CylinderGeometry, Mesh, PlaneGeometry, Vector3 } from 'three';
import { Faction } from '../sim/ballistics';
import { BZURA, bzuraRiverZ, COUNTRYSIDE, Vec2, WARSAW, WESTERPLATTE } from '../sim/terrain';
import { mat, PALETTE, polishFlagMaterial } from './assets';
import { Builder } from './builder';
import { World } from './world';

export interface MapLayout {
  spawns: Record<number, Vec2[]>;
  /** Optional ambient bombardment source (e.g. the battleship). */
  bombardFrom?: Vector3;
  bombardArea?: { minX: number; maxX: number; minZ: number; maxZ: number };
}

function railway(b: Builder, line: Vec2[]): void {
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

function flagPole(b: Builder, x: number, z: number): void {
  const g = b.ground(x, z);
  b.cylinder(x, g, z, 0.05, 0.07, 9, 0xd8d4c8, null, 6);
  const flag = new Mesh(new PlaneGeometry(2.2, 1.4), polishFlagMaterial());
  flag.position.set(x + 1.15, g + 8.2, z);
  flag.castShadow = true;
  b.scene.add(flag);
}


function crates(b: Builder, x: number, z: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const px = x + b.rng.range(-3, 3), pz = z + b.rng.range(-3, 3);
    const g = b.ground(px, pz);
    b.box(px, g, pz, 1.0, 0.7, 0.6, b.rng.range(0, 3), PALETTE.wood, 'wood');
  }
}

// ============================================================================================
export function buildWesterplatte(w: World): MapLayout {
  const W = WESTERPLATTE;
  const b = new Builder(w.scene, w.col, 1939);
  const south = { x: 300, z: 800 };

  // Flatten pads for the main buildings.
  for (const [p, r] of [[W.barracks, 26], [W.guardhouse1, 10], [W.guardhouse2, 9], [W.guardhouse5, 9], [W.powerPlant, 16], [W.ferryPost, 8], [W.fort, 16]] as [Vec2, number][]) {
    const h = w.col.heightAt(p.x, p.z);
    w.col.modifyHeight(p.x, p.z, r + 8, (old, d) => (d < r ? h : old + (h - old) * (1 - (d - r) / 8)));
  }

  // Quays: Nowy Port across the canal and the depot's canal edge.
  b.box(-722, -6, 0, 6, 8.7, 1600, 0, PALETTE.concreteDark, 'concrete');
  for (let z = -300; z < 760; z += 60) {
    const x = -560 + 10 * Math.sin((z + 30) / 90);
    b.box(x - 1, -5, z + 30, 3, 6.5, 61, 0, PALETTE.concreteDark, 'concrete');
  }
  // Warehouses on the Nowy Port side
  for (let i = 0; i < 7; i++) b.house(-790, -380 + i * 150, Math.PI / 2, 60, 20, 9, PALETTE.brickDark, 0x3b3a38);

  // The battleship Schleswig-Holstein, moored in the canal (placeholder silhouette).
  const s = W.battleship;
  b.box(s.x, -5, s.z, 22, 11.5, 127, 0, PALETTE.shipGrey, 'steel');
  b.box(s.x, 6.5, s.z - 46, 12, 1.2, 25, 0, PALETTE.shipGrey, 'steel');
  b.box(s.x, 6.5, s.z + 2, 14, 7, 30, 0, PALETTE.shipGrey, 'steel');
  b.box(s.x, 13.5, s.z - 4, 8, 6, 10, 0, PALETTE.shipGrey, 'steel');
  b.cylinder(s.x, 13, s.z + 6, 2.2, 2.4, 11, 0x5c6366, null, 12);
  b.cylinder(s.x, 13, s.z + 14, 2.2, 2.4, 10, 0x5c6366, null, 12);
  b.cylinder(s.x, 19, s.z - 6, 0.4, 0.5, 18, 0x5c6366, null, 6);
  for (const tz of [-38, 42]) {
    b.box(s.x, 6.5, s.z + tz, 8, 3, 9, 0, 0x6c7477, 'steel');
    for (const gx of [-1.3, 1.3]) b.add(new CylinderGeometry(0.35, 0.4, 12, 8), mat(0x50575a), s.x + gx, 8.2, s.z + tz + (tz < 0 ? 9 : -9), 0, Math.PI / 2, 0);
  }

  // Brick wall along the land boundary with the railway gate.
  const gateT = W.gate.x - W.wallFromX;
  b.wall(W.wallFromX, W.wallZ, W.wallToX, W.wallZ, 2.4, 0.45, PALETTE.brick, 'brick', [[gateT - W.gateHalfWidth, gateT + W.gateHalfWidth], [140 - W.wallFromX, 150 - W.wallFromX]]);
  for (const gx of [W.gate.x - W.gateHalfWidth - 0.5, W.gate.x + W.gateHalfWidth + 0.5]) b.box(gx, b.ground(gx, W.wallZ) - 0.2, W.wallZ, 1.1, 3.4, 1.1, 0, PALETTE.brickDark, 'brick');
  railway(b, W.railway);

  // Guardhouses (Wartownie): hollow concrete blockhouses with firing slits.
  b.blockhouse(W.guardhouse1.x, W.guardhouse1.z, 0.3, 9, 8, 'n');
  b.blockhouse(W.guardhouse2.x, W.guardhouse2.z, -0.2, 8, 7, 'n');
  b.blockhouse(W.guardhouse5.x, W.guardhouse5.z, 0.1, 8, 7, 'n');
  b.blockhouse(W.ferryPost.x, W.ferryPost.z, 0, 7, 6, 'e', PALETTE.concreteDark);

  // Barracks (Koszary): long two-storey building with sandbagged windows and a blockhouse wing.
  const B = W.barracks;
  const bg = b.ground(B.x, B.z) - 0.2;
  b.box(B.x, bg, B.z, 34, 8.5, 13, 0, PALETTE.plaster, 'brick');
  for (let i = -5; i <= 5; i++) {
    for (const fl of [1.4, 4.9]) {
      b.add(new BoxGeometry(1.2, 1.5, 0.1), mat(PALETTE.glass), B.x + i * 3, bg + fl + 0.75, B.z + 6.52);
      b.add(new BoxGeometry(1.2, 1.5, 0.1), mat(PALETTE.glass), B.x + i * 3, bg + fl + 0.75, B.z - 6.52);
    }
  }
  b.box(B.x, bg + 8.5, B.z, 35, 0.6, 14, 0, 0x5e5a52, 'concrete');
  b.blockhouse(B.x + 22, B.z + 2, 0, 9, 9, 's'); // door away from the barracks wall (0.5 m off its west side)
  b.sandbags(B.x - 17, B.z + 9, B.x + 17, B.z + 9, south);
  b.sandbags(B.x - 20, B.z - 6, B.x - 20, B.z + 8, { x: B.x - 60, z: B.z });
  crates(b, B.x - 10, B.z - 12, 8);

  // Power plant with chimney.
  const P = W.powerPlant;
  b.box(P.x, b.ground(P.x, P.z) - 0.3, P.z, 22, 9, 14, 0.15, PALETTE.brick, 'brick');
  b.cylinder(P.x + 9, b.ground(P.x, P.z), P.z - 9, 1.2, 1.9, 32, PALETTE.brickDark, 'brick', 12);

  // The Fort: earthwork ring with a bunker on the north shore.
  const F = W.fort;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
    const a2 = a + Math.PI / 6;
    if (a > Math.PI * 0.35 && a < Math.PI * 0.65) continue; // entrance facing south
    b.berm(F.x + Math.cos(a) * 16, F.z + Math.sin(a) * 16, F.x + Math.cos(a2) * 16, F.z + Math.sin(a2) * 16, { x: F.x + Math.cos(a) * 60, z: F.z + Math.sin(a) * 60 });
  }
  b.blockhouse(F.x, F.z, 0, 8, 7, 's');

  // Polish base / HQ area.
  const PB = W.polishBase;
  flagPole(b, PB.x + 12, PB.z - 8);
  for (let i = 0; i < 3; i++) b.house(PB.x - 20 + i * 14, PB.z - 24, 0, 10, 7, 3.2, PALETTE.wood, PALETTE.roofTile, 'wood');
  crates(b, PB.x + 5, PB.z + 10, 10);

  // Defensive lines facing the land approach (south).
  const G1 = W.guardhouse1;
  b.berm(G1.x - 40, G1.z + 22, G1.x - 8, G1.z + 26, south);
  b.berm(G1.x + 10, G1.z + 26, G1.x + 45, G1.z + 20, south);
  b.sandbags(G1.x - 6, G1.z + 14, G1.x + 6, G1.z + 14, south);
  b.berm(B.x - 50, B.z + 60, B.x - 10, B.z + 66, south);
  b.berm(B.x + 10, B.z + 66, B.x + 60, B.z + 58, south);
  b.sandbags(W.guardhouse5.x - 10, W.guardhouse5.z + 12, W.guardhouse5.x + 10, W.guardhouse5.z + 12, south);
  b.sandbags(W.guardhouse2.x - 8, W.guardhouse2.z + 12, W.guardhouse2.x + 8, W.guardhouse2.z + 12, south);
  // Barbed wire belts between the wall and the guardhouses (gaps left for paths).
  b.barbedWire(W.gate.x - 120, W.wallZ - 45, W.gate.x - 25, W.wallZ - 60);
  b.barbedWire(W.gate.x + 20, W.wallZ - 55, W.gate.x + 110, W.wallZ - 40);
  b.barbedWire(G1.x - 70, G1.z + 55, G1.x - 15, G1.z + 60);
  b.barbedWire(G1.x + 15, G1.z + 60, G1.x + 70, G1.z + 52);
  // Cover near the gate for the attackers and defenders.
  b.sandbags(W.gate.x - 25, W.wallZ - 18, W.gate.x - 12, W.wallZ - 22, south);
  b.sandbags(W.gate.x + 12, W.wallZ - 22, W.gate.x + 25, W.wallZ - 18, south);
  b.sandbags(W.gate.x - 20, W.wallZ + 30, W.gate.x - 6, W.wallZ + 28, { x: W.gate.x, z: W.wallZ - 100 });
  b.sandbags(W.gate.x + 8, W.wallZ + 28, W.gate.x + 22, W.wallZ + 30, { x: W.gate.x, z: W.wallZ - 100 });

  // German assembly area beyond the wall.
  const GB = W.germanBase;
  crates(b, GB.x - 5, GB.z - 8, 8);
  for (let i = 0; i < 4; i++) b.house(GB.x - 160 + i * 28, GB.z + 70, 0, 12, 9, 4, PALETTE.plaster, PALETTE.roofTile);
  // Railway embankment houses / sheds near the gate (outside).
  b.house(W.gate.x + 60, W.wallZ + 60, 0.4, 14, 8, 4, PALETTE.brick, 0x3f3b36);
  b.house(W.gate.x - 70, W.wallZ + 55, -0.3, 12, 8, 4, PALETTE.wood, PALETTE.roofTile, 'wood');

  // More guardhouses and the outposts (layout inspired by the depot's guardhouses and outposts).
  const G3 = W.guardhouse3, G4 = W.guardhouse4;
  b.blockhouse(G3.x, G3.z, 0.05, 8, 7, 'e');
  b.blockhouse(G4.x, G4.z, -0.15, 8, 7, 'n');
  b.sandbags(G3.x - 9, G3.z + 11, G3.x + 9, G3.z + 11, south);
  b.sandbags(G4.x - 9, G4.z + 11, G4.x + 9, G4.z + 11, south);
  crates(b, G3.x + 8, G3.z - 8, 4);
  crates(b, G4.x - 8, G4.z - 8, 4);
  // "Wał": a sandbagged MG nest behind an earth rampart close to the wall.
  const OW = W.outpostWall;
  b.berm(OW.x - 14, OW.z + 8, OW.x + 14, OW.z + 8, south);
  b.sandbags(OW.x - 14, OW.z + 6, OW.x - 14, OW.z - 6, { x: OW.x - 60, z: OW.z });
  b.sandbags(OW.x + 14, OW.z + 6, OW.x + 14, OW.z - 6, { x: OW.x + 60, z: OW.z });
  crates(b, OW.x, OW.z - 6, 3);
  // "Kolejowa": by the railway embankment, facing the gate.
  const OR = W.outpostRail;
  b.sandbags(OR.x - 8, OR.z + 6, OR.x + 6, OR.z + 10, { x: W.gate.x, z: W.gate.z + 40 });
  b.sandbags(OR.x + 6, OR.z + 10, OR.x + 10, OR.z, { x: W.gate.x + 60, z: W.gate.z });
  // "Łazienki": beach outpost on the north-east shore.
  const OB = W.outpostBeach;
  b.house(OB.x - 10, OB.z - 6, 0.2, 8, 5, 2.8, PALETTE.wood, PALETTE.roofTile, 'wood');
  b.sandbags(OB.x - 6, OB.z + 8, OB.x + 8, OB.z + 8, south);
  b.sandbags(OB.x + 10, OB.z - 6, OB.x + 10, OB.z + 6, { x: OB.x + 80, z: OB.z });
  // The NCO house by the barracks, wrecked by shellfire.
  b.ruin(W.ncoHouse.x, W.ncoHouse.z, 0.1, 14, 10, 6, PALETTE.plaster);
  // Trench lines: behind Guardhouses No. 5 and No. 1, south of the barracks, and the fort approach.
  const zig = (x0: number, x1: number, z: number, amp: number, step: number): { x: number; z: number }[] => {
    const pts: { x: number; z: number }[] = [];
    for (let x = x0, k = 0; x <= x1; x += step, k++) pts.push({ x, z: z + (k % 2 ? amp : -amp) });
    return pts;
  };
  b.trench(zig(W.guardhouse5.x + 22, G1.x - 50, 238, 3, 14), south);
  b.trench(zig(B.x - 45, B.x + 45, B.z + 50, 2.5, 15), south);
  b.trench([{ x: F.x, z: F.z + 22 }, { x: F.x + 6, z: F.z + 40 }, { x: F.x - 2, z: F.z + 58 }], south);
  b.barbedWire(W.guardhouse5.x - 20, W.guardhouse5.z + 35, W.guardhouse5.x + 40, W.guardhouse5.z + 38);
  b.barbedWire(G4.x - 40, G4.z + 40, G4.x + 30, G4.z + 34);

  // Forest and scattered trees.
  b.forest(9, -540, 520, -320, W.wallZ - 20, 0.55);
  for (let i = 0; i < 60; i++) {
    const x = b.rng.range(-500, 480), z = b.rng.range(W.wallZ + 20, 780);
    if (Math.hypot(x - GB.x, z - GB.z) > 60 && w.col.heightAt(x, z) > 1.5) b.tree(x, z, b.rng.range(9, 18), 'leaf');
  }

  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  w.finalize(b.trees, new Vector3(PB.x, 2, PB.z));
  w.buildNav(2, 0.45);
  w.buildVehicleNav(4, 2.2);
  return {
    spawns: {
      [Faction.Poland]: [PB, { x: PB.x + 20, z: PB.z + 6 }, { x: PB.x - 18, z: PB.z + 4 }],
      [Faction.Germany]: [GB, { x: GB.x - 25, z: GB.z - 10 }, { x: GB.x + 25, z: GB.z - 12 }],
    },
    bombardFrom: new Vector3(s.x, 14, s.z - 40),
    bombardArea: { minX: -350, maxX: 120, minZ: -150, maxZ: 300 },
  };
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
  for (const [x, z, yaw] of hs) {
    if (Math.abs(z - V.z) < 12 && x > V.x) continue;
    const thatch = b.rng.next() < 0.55;
    b.house(x, z, yaw, b.rng.range(9, 12), b.rng.range(6.5, 8), 3.1, thatch ? 0xc4b99c : PALETTE.plaster, thatch ? PALETTE.roofThatch : PALETTE.roofTile, thatch ? 'wood' : 'brick');
  }
  // Church
  const cg = b.ground(V.x + 45, V.z - 5);
  b.box(V.x + 45, cg - 0.3, V.z - 5, 12, 9, 22, 0, PALETTE.plaster, 'brick');
  b.box(V.x + 45, cg - 0.3, V.z - 19, 6, 20, 6, 0, PALETTE.plaster, 'brick');
  b.add(new CylinderGeometry(0.1, 3.6, 6, 4), mat(0x3e4a48), V.x + 45, cg + 22.7, V.z - 19, Math.PI / 4);
  // Barns, haystacks and fences around the fields
  for (let i = 0; i < 10; i++) {
    const x = V.x + b.rng.range(-220, 220), z = V.z + b.rng.range(-60, 220);
    if (Math.abs(x - V.x) < 45) continue;
    b.house(x, z, b.rng.range(0, 3), 14, 8, 4, PALETTE.wood, PALETTE.roofThatch, 'wood');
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
  b.house(M.x, M.z, 0.1, 26, 14, 7, 0xd9d0bb, 0x4b4a46, 'brick');
  // Polish assembly area
  crates(b, Z.polishBase.x - 15, Z.polishBase.z + 10, 6);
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

// ============================================================================================
export function buildCountryside(w: World): MapLayout {
  const C = COUNTRYSIDE;
  const b = new Builder(w.scene, w.col, 77);

  // ---- Airfields: grass strips with boundary markers, landing T, hangars, tents, fuel, windsock ----
  const airfield = (cx: number, cz: number, len: number, polish: boolean, main: boolean): void => {
    const g = b.ground(cx, cz);
    for (let i = -len / 2; i <= len / 2; i += 100) {
      for (const side of [-35, 35]) b.add(new BoxGeometry(3, 0.12, 1.2), mat(0xe8e4d8), cx + i, g + 0.06, cz + side);
    }
    // Landing T at the downwind end
    b.add(new BoxGeometry(14, 0.1, 2.5), mat(0xf0ece0), cx + len / 2 - 60, g + 0.05, cz);
    b.add(new BoxGeometry(2.5, 0.1, 10), mat(0xf0ece0), cx + len / 2 - 66, g + 0.05, cz);
    const hz = cz + (main ? 180 : 130);
    for (let i = 0; i < (main ? 4 : 2); i++) b.hangar(cx - 250 + i * 70, hz, 0, 30, 24, 7, polish ? 0x6d6a55 : 0x5d6157);
    for (let i = 0; i < 6; i++) b.box(cx + 150 + i * 16, g, hz - 10, 6, 2.6, 5, 0, polish ? 0x6e6c4c : 0x5a5d4f, 'wood');
    for (let i = 0; i < 12; i++) b.cylinder(cx - 330 + (i % 4) * 1.3, g, hz + 30 + Math.floor(i / 4) * 1.3, 0.3, 0.3, 0.9, 0x40463a, 'steel');
    b.house(cx + 60, hz + 40, 0, 12, 8, 3.2, polish ? PALETTE.wood : PALETTE.plaster, polish ? PALETTE.roofTile : 0x4c4a46, 'wood');
    b.cylinder(cx + len / 2 - 20, g, cz - 60, 0.06, 0.06, 7, 0xd8d4c8, null, 6);
    b.add(new CylinderGeometry(0.25, 0.5, 2.2, 8, 1, true), mat(0xd96a2a, { side: 2 }), cx + len / 2 - 18.9, g + 6.4, cz - 60, 0, 0, Math.PI / 2);
    if (polish) flagPole(b, cx - 300, hz - 20);
    // Camouflage nets and trees at the edge of field airfields
    if (!main) for (let i = 0; i < 40; i++) b.tree(cx + b.rng.range(-len / 2, len / 2), cz + b.rng.range(-260, -120), b.rng.range(14, 22), b.rng.next() < 0.5 ? 0 : 2);
  };
  airfield(C.airfield.x, C.airfield.z, C.runwayLength, true, false);
  airfield(C.airbase.x, C.airbase.z, 1500, true, true);
  airfield(C.germanAirfield.x, C.germanAirfield.z, 1500, false, true);

  // ---- Town: brick blocks along a street grid, church, railway station ----
  const T = C.town;
  for (let gx = -5; gx <= 5; gx++) {
    for (let gz = -4; gz <= 4; gz++) {
      const x = T.x + gx * 48 + b.rng.range(-4, 4), z = T.z + gz * 42 + b.rng.range(-4, 4);
      if (Math.hypot(gx, gz) > 5.5 || (gx === 0 && gz === 0)) continue;
      if (w.col.heightAt(x, z) < w.terrain.waterLevel + 2) continue;
      for (const off of [-12, 12]) {
        b.house(x + off, z, 0, b.rng.range(14, 20), b.rng.range(11, 15), b.rng.range(7, 13), b.rng.next() < 0.6 ? PALETTE.brick : PALETTE.plaster, b.rng.next() < 0.5 ? 0x4c3f36 : PALETTE.roofTile);
      }
    }
  }
  b.church(T.x, T.z, 0);
  b.house(T.x + 40, T.z + 420, 0, 46, 14, 9, PALETTE.brick, 0x3f3b36); // railway station
  // Road bridge over the river and a rail bridge
  const bridge = (x: number, rz: number, width: number): void => {
    const y = w.terrain.waterLevel + 7;
    b.box(x, y, rz, width, 1.4, 300, 0, PALETTE.steel, 'steel');
    for (const side of [-1, 1]) b.box(x + side * (width / 2 - 0.3), y + 1.4, rz, 0.3, 2.4, 300, 0, 0x3b3d3b, 'steel', { opaque: false });
    for (let k = -120; k <= 120; k += 60) b.box(x, w.terrain.waterLevel - 6, rz + k, 6, 13, 6, 0, PALETTE.concreteDark, 'concrete');
  };
  bridge(C.bridge.x, C.bridge.z, 9);

  // ---- Villages along the roads, with farms and fences ----
  for (const v of C.villages) {
    for (let i = 0; i < 16; i++) {
      const a = b.rng.range(0, Math.PI * 2), r = b.rng.range(20, 170);
      const x = v.x + Math.cos(a) * r, z = v.z + Math.sin(a) * r * 0.6;
      if (w.col.heightAt(x, z) < w.terrain.waterLevel + 2) continue;
      const thatch = b.rng.next() < 0.6;
      const yaw = b.rng.range(-0.3, 0.3) + (b.rng.next() < 0.5 ? 0 : Math.PI / 2);
      b.house(x, z, yaw, b.rng.range(9, 12), b.rng.range(6.5, 8), 3, thatch ? 0xcbc2a8 : PALETTE.wood, thatch ? PALETTE.roofThatch : PALETTE.roofTile, thatch ? 'wood' : 'brick');
      if (b.rng.next() < 0.4) b.house(x + 18, z + 6, yaw, 14, 8, 4, PALETTE.wood, PALETTE.roofThatch, 'wood'); // barn
      if (b.rng.next() < 0.5) b.fence(x - 10, z + 9, x + 12, z + 9);
    }
    if (b.rng.next() < 0.6) b.church(v.x + 30, v.z - 40, b.rng.range(0, 1));
  }

  // The German supply column on the road west of the front is made of real vehicles (Battle).
  // Artillery park near the German airfield
  for (let i = 0; i < 4; i++) {
    const x = C.germanAirfield.x + 500 + i * 25, z = C.germanAirfield.z + 420;
    const g = b.ground(x, z);
    b.box(x, g, z, 1.8, 1.2, 1.2, 0, 0x4d5145, 'steel');
    b.add(new CylinderGeometry(0.08, 0.1, 3, 8), mat(0x3a3d38), x, g + 1.5, z - 1.4, 0, Math.PI / 2 - 0.4, 0);
  }

  b.finish();
  w.cover = b.cover;
  w.doorways = b.doorways;
  w.footprints.push(...b.footprints);
  w.finalize(null, new Vector3(C.airfield.x, 300, C.airfield.z), 34000);
  return {
    spawns: {
      [Faction.Poland]: [{ x: C.airfield.x, z: C.airfield.z }, { x: C.airbase.x, z: C.airbase.z }],
      [Faction.Germany]: [{ x: C.germanAirfield.x, z: C.germanAirfield.z }],
    },
  };
}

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
        else b.tenement(x, z, yaw, len, 12, floors, color, b.rng.next() < 0.5 ? 0x5a4a40 : 0x6e3b2c);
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
        b.tenement(x, z, yaw + (side > 0 ? Math.PI : 0), 22, 12, b.rng.int(4, 5), TENEMENT_COLORS[b.rng.int(0, 6)], 0x5a4a40);
      }
    }
  }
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
  crates(b, A.polishBase.x - 10, A.polishBase.z + 10, 8);
  crates(b, A.germanBase.x + 12, A.germanBase.z - 8, 8);
  flagPole(b, A.polishBase.x + 14, A.polishBase.z - 6);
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
