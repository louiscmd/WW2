// Map content. Each function populates a World with buildings, defences, vegetation and returns.
// Layout coordinates come from src/sim/terrain.ts so AI, objectives and tests agree with the visuals.
import { BoxGeometry, CylinderGeometry, Mesh, PlaneGeometry, Vector3 } from 'three';
import { Faction } from '../sim/ballistics';
import { BZURA, bzuraRiverZ, COUNTRYSIDE, Vec2, WESTERPLATTE } from '../sim/terrain';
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

function truck(b: Builder, x: number, z: number, yaw: number, color: number): void {
  const g = b.ground(x, z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  let [px, pz] = at(1.4, 0);
  b.box(px, g + 0.6, pz, 2.2, 1.5, 2.1, yaw, color, 'steel');
  [px, pz] = at(-1.2, 0);
  b.box(px, g + 0.9, pz, 3.4, 0.9, 2.2, yaw, color, 'wood');
  b.add(new BoxGeometry(3.3, 1.2, 2.15), mat(0x5c5a48, { roughness: 1 }), px, g + 2.4, pz, yaw);
  for (const [lx, lz] of [[1.6, 1], [1.6, -1], [-1.6, 1], [-1.6, -1]]) {
    const [wx, wz] = at(lx, lz);
    b.add(new CylinderGeometry(0.45, 0.45, 0.3, 10), mat(0x1d1d1b), wx, g + 0.45, wz, yaw, 0, Math.PI / 2);
  }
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
  b.blockhouse(B.x + 22, B.z + 2, 0, 9, 9, 'w');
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
  truck(b, GB.x - 15, GB.z + 10, 0.2, 0x4e5347);
  truck(b, GB.x + 8, GB.z + 14, -0.1, 0x4e5347);
  truck(b, GB.x + 30, GB.z + 6, 0.4, 0x4e5347);
  crates(b, GB.x - 5, GB.z - 8, 8);
  for (let i = 0; i < 4; i++) b.house(GB.x - 160 + i * 28, GB.z + 70, 0, 12, 9, 4, PALETTE.plaster, PALETTE.roofTile);
  // Railway embankment houses / sheds near the gate (outside).
  b.house(W.gate.x + 60, W.wallZ + 60, 0.4, 14, 8, 4, PALETTE.brick, 0x3f3b36);
  b.house(W.gate.x - 70, W.wallZ + 55, -0.3, 12, 8, 4, PALETTE.wood, PALETTE.roofTile, 'wood');

  // Forest and scattered trees.
  b.forest(9, -540, 520, -320, W.wallZ - 20, 0.55);
  for (let i = 0; i < 60; i++) {
    const x = b.rng.range(-500, 480), z = b.rng.range(W.wallZ + 20, 780);
    if (Math.hypot(x - GB.x, z - GB.z) > 60 && w.col.heightAt(x, z) > 1.5) b.tree(x, z, b.rng.range(9, 18), 'leaf');
  }

  b.finish();
  w.cover = b.cover;
  w.buildTerrainMesh();
  w.buildNav(2, 0.45);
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
  truck(b, Z.polishBase.x + 10, Z.polishBase.z, 0.3, 0x5b5c3c);
  crates(b, Z.polishBase.x - 15, Z.polishBase.z + 10, 6);
  b.forest(12, -1180, 1180, -1180, 1180, 0.4);
  b.finish();
  w.cover = b.cover;
  w.buildTerrainMesh();
  w.buildNav(4, 2.2);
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
  const A = C.airfield;
  const ag = b.ground(A.x, A.z);
  // Grass strip markers, hangars, tents, fuel drums
  for (let i = -4; i <= 4; i++) b.add(new BoxGeometry(2, 0.1, 2), mat(0xe8e4d8), A.x + i * 100, ag + 0.05, A.z - 32);
  for (let i = 0; i < 3; i++) b.house(A.x - 200 + i * 45, A.z + 90, 0, 30, 22, 7, 0x6b6a5a, 0x4f4e46, 'wood');
  for (let i = 0; i < 6; i++) b.box(A.x + 120 + i * 14, ag, A.z + 80, 6, 2.4, 5, 0, 0x6e6c4c, 'wood');
  flagPole(b, A.x - 260, A.z + 60);
  // Villages
  for (const v of C.villages) {
    for (let i = 0; i < 14; i++) {
      const x = v.x + b.rng.range(-160, 160), z = v.z + b.rng.range(-80, 80);
      if (w.col.heightAt(x, z) < w.terrain.waterLevel + 2) continue;
      b.house(x, z, b.rng.range(0, 3.1), 10, 7, 3, b.rng.next() < 0.5 ? 0xc9bfa6 : PALETTE.wood, b.rng.next() < 0.5 ? PALETTE.roofThatch : PALETTE.roofTile);
    }
  }
  // Target town: blocks, a station and the bridge
  const T = C.town;
  for (let i = 0; i < 40; i++) {
    const x = T.x + b.rng.range(-260, 260), z = T.z + b.rng.range(-200, 120);
    b.house(x, z, b.rng.range(-0.2, 0.2), b.rng.range(12, 22), b.rng.range(10, 16), b.rng.range(6, 12), b.rng.next() < 0.6 ? PALETTE.brick : PALETTE.plaster, 0x4c3f36);
  }
  const brg = C.bridge;
  b.box(brg.x, w.terrain.waterLevel + 4, brg.z, 9, 1.2, 180, 0, PALETTE.steel, 'steel');
  for (let zz = -80; zz <= 80; zz += 40) b.box(brg.x, w.terrain.waterLevel - 5, brg.z + zz, 4, 9.5, 4, 0, PALETTE.concreteDark, 'concrete');
  b.forest(110, -7900, 7900, -7900, 7900, 0.5);
  b.finish();
  w.cover = b.cover;
  w.buildTerrainMesh();
  return {
    spawns: {
      [Faction.Poland]: [{ x: A.x, z: A.z }],
      [Faction.Germany]: [C.bomberEntry],
    },
  };
}
