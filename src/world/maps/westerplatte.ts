// Westerplatte: the Military Transit Depot, 1 September 1939.
import { BoxGeometry, CylinderGeometry, Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { Vec2, WESTERPLATTE } from '../../sim/terrain';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { World } from '../world';
import { MapLayout, railway, flagPole, crates, EmplacementDef, gunNest } from './common';


/**
 * Where the fighting of 1-7 September 1939 left its marks, as far as history records it (the kit buildings'
 * _damaged variants are used only here; everything else stands intact, and the intact guardhouse model
 * already carries light shell scars):
 * - the barracks: shelled by the Schleswig-Holstein and hit hard by the Ju 87 raid of 2 September;
 * - Guardhouse No. 5: destroyed by that raid (its ruin is still on the peninsula);
 * - Guardhouse No. 2: by the canal, in the battleship's direct line of fire;
 * - the NCO house next to the barracks: wrecked by shellfire;
 * - the brick house outside the gate: caught in the fire on the gate on the morning of 1 September.
 */
export const westerplatteBuildingStats = { kit: 0, damaged: 0, fallback: 0 };

// ============================================================================================
export function buildWesterplatte(w: World): MapLayout {
  const W = WESTERPLATTE;
  const b = new Builder(w.scene, w.col, 1939);
  const south = { x: 300, z: 800 };
  const stats = westerplatteBuildingStats;
  stats.kit = stats.damaged = stats.fallback = 0;
  /** A kit building (its _damaged variant if `damaged`), or the procedural fallback if the model is missing. */
  const kit = (id: string, x: number, z: number, yaw: number, damaged: boolean, fallback: () => void): boolean => {
    if (damaged && b.building(`${id}_damaged`, x, z, yaw)) {
      stats.kit++;
      stats.damaged++;
      return true;
    }
    if (b.building(id, x, z, yaw)) {
      stats.kit++;
      return true;
    }
    stats.fallback++;
    fallback();
    return false;
  };

  // Flatten pads for the main buildings.
  for (const [p, r] of [[W.barracks, 26], [W.guardhouse1, 12], [W.guardhouse2, 11], [W.guardhouse5, 11], [W.powerPlant, 16], [W.ferryPost, 8], [W.fort, 16]] as [Vec2, number][]) {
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

  // Guardhouses (Wartownie): reinforced-concrete posts disguised as houses (the Blender kit's pl_wartownia,
  // door on its front), or the procedural concrete blockhouse if the model is not loaded.
  const wartownia = (x: number, z: number, yaw: number, ww: number, dd: number, door: 'n' | 's' | 'e' | 'w', damaged = false,
    color = PALETTE.concrete): void => {
    const turn = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 }[door];
    kit('pl_wartownia', x, z, yaw + turn, damaged, () => b.blockhouse(x, z, yaw, ww, dd, door, color));
  };
  wartownia(W.guardhouse1.x, W.guardhouse1.z, 0.3, 9, 8, 'n');
  wartownia(W.guardhouse2.x, W.guardhouse2.z, -0.2, 8, 7, 'n', true);
  wartownia(W.guardhouse5.x, W.guardhouse5.z, 0.1, 8, 7, 'n', true);
  // the ferry post ("Prom") by the canal: a post of the same pattern
  wartownia(W.ferryPost.x, W.ferryPost.z, 0, 7, 6, 'e', false, PALETTE.concreteDark);

  // Barracks (Koszary): the long two-storey block (kit pl_barracks, main door on the south front), shelled and
  // dive-bombed (damaged variant). Fallback: the procedural block with a blockhouse wing.
  const B = W.barracks;
  const barracksKit = kit('pl_barracks', B.x, B.z, 0, true, () => {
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
  });
  // sandbag breastwork before the front, open at the main door; a flank wall off the west end
  const bz = barracksKit ? B.z + 11.5 : B.z + 9, bwx = barracksKit ? B.x - 24 : B.x - 20;
  b.sandbags(B.x - 17, bz, B.x - 3.5, bz, south);
  b.sandbags(B.x + 3.5, bz, B.x + 17, bz, south);
  b.sandbags(bwx, B.z - 6, bwx, B.z + 8, { x: B.x - 60, z: B.z });
  crates(b, B.x - 12, B.z - 13, 8);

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
  // the depot's staff houses behind the HQ (brick, tin roofs), fronts to the HQ yard
  for (let i = 0; i < 3; i++) {
    const hx = PB.x - 24 + i * 16, hz = PB.z - 25;
    kit('pl_cottage_brick', hx, hz, 0.04 * (i - 1), false, () => b.house(hx, hz, 0, 10, 7, 3.2, PALETTE.wood, PALETTE.roofTile, 'wood'));
  }
  crates(b, PB.x + 5, PB.z + 10, 10);

  // Defensive lines facing the land approach (south).
  const G1 = W.guardhouse1;
  b.berm(G1.x - 40, G1.z + 22, G1.x - 8, G1.z + 26, south);
  b.berm(G1.x + 10, G1.z + 26, G1.x + 45, G1.z + 20, south);
  // Heavy machine guns of the garrison (the depot had some eighteen ckm, Browning wz. 30 and Maxim wz. 08, in
  // the guardhouses and the outposts). Each is sited the way the garrison sited them: to fire along the wall
  // and across the ground between the wall and the guardhouses, the gate road in every arc.
  const guns: EmplacementDef[] = [];
  // Guardhouse No. 1: in the gap between the two ramparts in front of it, covering the road from the gate
  guns.push(gunNest(b, 'ckm_wz30', G1.x + 1, G1.z + 26.5, 150, 'Guardhouse No. 1: the gate road and the ground south of it', 'none'));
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
  // houses of the Danzig side along the road, fronts to the road (north)
  for (let i = 0; i < 4; i++) {
    const hx = GB.x - 160 + i * 28, hz = GB.z + 70;
    kit('pl_cottage_brick', hx, hz, Math.PI + [0.03, -0.05, 0.02, -0.02][i], false,
      () => b.house(hx, hz, 0, 12, 9, 4, PALETTE.plaster, PALETTE.roofTile));
  }
  // Railway embankment house and shed near the gate (outside).
  kit('pl_cottage_brick', W.gate.x + 60, W.wallZ + 60, 0.4, true,
    () => b.house(W.gate.x + 60, W.wallZ + 60, 0.4, 14, 8, 4, PALETTE.brick, 0x3f3b36));
  kit('pl_barn', W.gate.x - 72, W.wallZ + 58, -0.3, false,
    () => b.house(W.gate.x - 70, W.wallZ + 55, -0.3, 12, 8, 4, PALETTE.wood, PALETTE.roofTile, 'wood'));

  // More guardhouses and the outposts (layout inspired by the depot's guardhouses and outposts).
  const G3 = W.guardhouse3, G4 = W.guardhouse4;
  // Guardhouse No. 4: forward of it to the east, laid south on the wall and the gate
  guns.push(gunNest(b, 'ckm_wz08', G4.x + 36, G4.z + 24, W.gate, 'Guardhouse No. 4: the inside of the wall and the gate'));
  wartownia(G3.x, G3.z, 0.05, 8, 7, 'e');
  wartownia(G4.x, G4.z, -0.15, 8, 7, 'n');
  b.sandbags(G3.x - 9, G3.z + 11, G3.x + 9, G3.z + 11, south);
  b.sandbags(G4.x - 9, G4.z + 11, G4.x + 9, G4.z + 11, south);
  crates(b, G3.x + 8, G3.z - 8, 4);
  crates(b, G4.x - 8, G4.z - 8, 4);
  // "Wał": a sandbagged MG nest behind an earth rampart close to the wall.
  const OW = W.outpostWall;
  b.berm(OW.x - 14, OW.z + 8, OW.x + 14, OW.z + 8, south);
  // the outpost's gun in a nest before the rampart, laid along the inside of the wall toward the gate: flanking
  // fire down the whole stretch of wall the assault must come over or through (the breach and the gate)
  guns.push(gunNest(b, 'ckm_wz30', OW.x, OW.z + 17, 95, '"Wal" outpost: along the inside of the wall to the gate'));
  b.sandbags(OW.x - 14, OW.z + 6, OW.x - 14, OW.z - 6, { x: OW.x - 60, z: OW.z });
  b.sandbags(OW.x + 14, OW.z + 6, OW.x + 14, OW.z - 6, { x: OW.x + 60, z: OW.z });
  crates(b, OW.x, OW.z - 6, 3);
  // "Kolejowa": by the railway embankment, facing the gate.
  const OR = W.outpostRail;
  b.sandbags(OR.x - 8, OR.z + 6, OR.x - 3, OR.z + 8, { x: W.gate.x, z: W.gate.z + 40 });
  guns.push(gunNest(b, 'ckm_wz08', OR.x + 3, OR.z + 6, W.gate, '"Kolejowa" outpost: the railway gate, from the side'));
  // "Łazienki": beach outpost on the north-east shore.
  const OB = W.outpostBeach;
  kit('pl_cottage_wood', OB.x - 11, OB.z - 7, 0.2, false,
    () => b.house(OB.x - 10, OB.z - 6, 0.2, 8, 5, 2.8, PALETTE.wood, PALETTE.roofTile, 'wood'));
  b.sandbags(OB.x - 6, OB.z + 8, OB.x + 8, OB.z + 8, south);
  b.sandbags(OB.x + 10, OB.z - 6, OB.x + 10, OB.z + 6, { x: OB.x + 80, z: OB.z });
  // The NCO house by the barracks, wrecked by shellfire.
  kit('pl_cottage_brick', W.ncoHouse.x, W.ncoHouse.z, Math.PI + 0.1, true,
    () => b.ruin(W.ncoHouse.x, W.ncoHouse.z, 0.1, 14, 10, 6, PALETTE.plaster));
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

  // German machine guns supporting the assault: outside the wall, laid through the gate and the breach
  guns.push(gunNest(b, 'mg34_lafette', W.gate.x + 2, W.wallZ + 8, 335, 'German MG 34: through the railway gate'));
  guns.push(gunNest(b, 'mg34_lafette', 145, W.wallZ + 12, 355, 'German MG 34: through the breach in the wall at the "Wal" outpost'));

  // Forest and scattered trees.
  b.forest(9, -540, 520, -320, W.wallZ - 20, 0.55);
  for (let i = 0; i < 60; i++) {
    const x = b.rng.range(-500, 480), z = b.rng.range(W.wallZ + 20, 780);
    if (guns.some((g) => Math.hypot(x - g.x, z - g.z) < 12)) continue; // the machine guns' fields of fire
    if (Math.hypot(x - GB.x, z - GB.z) > 60 && w.col.heightAt(x, z) > 1.5) b.tree(x, z, b.rng.range(9, 18), 'leaf');
  }

  console.info('[westerplatte] buildings', JSON.stringify(stats));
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
    emplacements: guns,
    bombardFrom: new Vector3(s.x, 14, s.z - 40),
    bombardArea: { minX: -350, maxX: 120, minZ: -150, maxZ: 300 },
  };
}
