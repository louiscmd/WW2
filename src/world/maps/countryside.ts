// Polish countryside: air theatre, airfields and the railway town (Invasion of Poland).
import { BoxGeometry, CylinderGeometry, Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { COUNTRYSIDE } from '../../sim/terrain';
import { mat, PALETTE } from '../assets';
import { Builder } from '../builder';
import { World } from '../world';
import { MapLayout, flagPole } from './common';
import { buildRailwayTown } from './railwayTown';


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

  // ---- The railway town (Invasion of Poland battle): see railwayTown.ts ----
  buildRailwayTown(b);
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
  w.finalize(null, new Vector3(C.airfield.x, 300, C.airfield.z), 34000, b.trees);
  return {
    spawns: {
      [Faction.Poland]: [{ x: C.airfield.x, z: C.airfield.z }, { x: C.airbase.x, z: C.airbase.z }],
      [Faction.Germany]: [{ x: C.germanAirfield.x, z: C.germanAirfield.z }],
    },
  };
}
