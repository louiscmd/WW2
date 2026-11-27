// Deterministic terrain for each map: height functions, surface types and key layout points.
// Shared by the renderer, the collision world, AI and tests, so everybody agrees on the ground.
import { clamp, fbm, lerp, pointSegmentDistance, smoothstep, valueNoise } from '../core/math';
import { Vector3 } from 'three';

export type Surface = 'sand' | 'grass' | 'forest' | 'dirt' | 'road' | 'fieldA' | 'fieldB' | 'fieldC' | 'mud' | 'concrete';

export interface Vec2 {
  x: number;
  z: number;
}

export interface TerrainDef {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Grid spacing used for rendering and collision (m). */
  cell: number;
  waterLevel: number;
  height(x: number, z: number): number;
  surface(x: number, z: number, h: number): Surface;
  /** 0..1 tree density. */
  forest(x: number, z: number): number;
  roads: Vec2[][];
}

const nearPolyline = (p: Vec2, lines: Vec2[][], width: number): boolean => {
  const v = new Vector3(p.x, 0, p.z);
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i++) {
      if (pointSegmentDistance(v, new Vector3(line[i].x, 0, line[i].z), new Vector3(line[i + 1].x, 0, line[i + 1].z)) < width) return true;
    }
  }
  return false;
};

// =============================================================================================
// WESTERPLATTE (inspired by the Polish Military Transit Depot, Gdansk, 1-7 September 1939)
// X = east, Z = south. The peninsula has the Gulf of Gdansk to the north and east, the port canal
// (with the far quay of Nowy Port) to the west, and the land approach from the south-east.
// =============================================================================================
export const WESTERPLATTE = {
  polishBase: { x: -110, z: -215 },
  germanBase: { x: 300, z: 650 },
  gate: { x: 360, z: 405 },
  guardhouse1: { x: 175, z: 232 },
  guardhouse2: { x: -420, z: 285 },
  guardhouse5: { x: -70, z: 250 },
  barracks: { x: -50, z: 30 },
  fort: { x: 40, z: -205 },
  powerPlant: { x: -300, z: -40 },
  ferryPost: { x: -505, z: 370 },
  wallZ: 432,
  wallFromX: -545,
  wallToX: 500,
  gateHalfWidth: 9,
  battleship: { x: -640, z: -60 },
  railway: [{ x: 360, z: 760 }, { x: 360, z: 432 }, { x: 250, z: 300 }, { x: 80, z: 150 }, { x: -30, z: 75 }] as Vec2[],
  roads: [
    [{ x: 360, z: 760 }, { x: 360, z: 405 }, { x: 175, z: 232 }, { x: -50, z: 30 }, { x: -110, z: -215 }, { x: 40, z: -205 }],
    [{ x: -50, z: 30 }, { x: -300, z: -40 }],
    [{ x: 175, z: 232 }, { x: -70, z: 250 }, { x: -420, z: 285 }, { x: -505, z: 370 }],
    [{ x: 100, z: 650 }, { x: 360, z: 650 }],
  ] as Vec2[][],
};

function westerplatteShore(x: number, z: number): number {
  const north = z - (-300 + 30 * Math.sin(x / 170) + 14 * Math.sin(x / 53 + 1));
  const east = 760 - 0.35 * (z + 300) - x;
  const canal = x - (-560 + 10 * Math.sin(z / 90));
  return Math.min(north, east, canal);
}

export const westerplatteTerrain: TerrainDef = {
  id: 'westerplatte',
  minX: -900, maxX: 900, minZ: -560, maxZ: 800,
  cell: 4,
  waterLevel: 0,
  height(x, z) {
    if (x < -720) return 2.6 + 0.15 * valueNoise(x / 40, z / 40, 7);
    const shore = westerplatteShore(x, z);
    if (shore < 0) return Math.max(-7, shore * 0.15);
    let h = Math.min(1.6, 0.25 + shore * 0.05);
    h += smoothstep(12, 90, shore) * (1.0 + 1.8 * fbm(x / 110, z / 110, 11, 4));
    return h;
  },
  surface(x, z, h) {
    if (x < -715) return 'concrete';
    if (h < 1.2) return 'sand';
    if (nearPolyline({ x, z }, WESTERPLATTE.roads, 3.2)) return 'road';
    if (nearPolyline({ x, z }, [WESTERPLATTE.railway], 3.5)) return 'dirt';
    return this.forest(x, z) > 0.35 ? 'forest' : 'grass';
  },
  forest(x, z) {
    if (z > WESTERPLATTE.wallZ - 25 || x < -540) return 0;
    const shore = westerplatteShore(x, z);
    if (shore < 30) return 0;
    const clear = [WESTERPLATTE.barracks, WESTERPLATTE.guardhouse1, WESTERPLATTE.polishBase, WESTERPLATTE.gate, WESTERPLATTE.fort,
      WESTERPLATTE.powerPlant, WESTERPLATTE.guardhouse2, WESTERPLATTE.guardhouse5, WESTERPLATTE.ferryPost];
    let d = 1;
    for (const c of clear) d = Math.min(d, smoothstep(30, 70, Math.hypot(x - c.x, z - c.z)));
    return clamp(smoothstep(-0.25, 0.35, fbm(x / 150, z / 150, 21, 3)) * d, 0, 1);
  },
  roads: WESTERPLATTE.roads,
};

// =============================================================================================
// BZURA (inspired by the Polish counter-offensive across the Bzura, September 1939)
// Poles attack from the north across the river; Germans hold the village to the south.
// =============================================================================================
export const BZURA = {
  polishBase: { x: -60, z: -950 },
  germanBase: { x: 60, z: 560 },
  bridge: { x: 0, z: 0 },
  village: { x: 40, z: 260 },
  manor: { x: -380, z: 330 },
  roads: [
    [{ x: -60, z: -1150 }, { x: -40, z: -600 }, { x: 0, z: -60 }, { x: 0, z: 60 }, { x: 40, z: 260 }, { x: 80, z: 1150 }],
    [{ x: 40, z: 260 }, { x: -380, z: 330 }],
    [{ x: 40, z: 260 }, { x: 600, z: 380 }, { x: 1150, z: 420 }],
  ] as Vec2[][],
};

export const bzuraRiverZ = (x: number): number => 0 + 95 * Math.sin(x / 330) * smoothstep(0, 120, Math.abs(x)) + 35 * Math.sin(x / 97);

export const bzuraTerrain: TerrainDef = {
  id: 'bzura',
  minX: -1200, maxX: 1200, minZ: -1200, maxZ: 1200,
  cell: 8,
  waterLevel: 0,
  height(x, z) {
    const d = Math.abs(z - bzuraRiverZ(x));
    let h = 5 + 9 * fbm(x / 520, z / 520, 31, 4) + 2.5 * fbm(x / 130, z / 130, 37, 3);
    h = lerp(1.2, h, smoothstep(25, 260, d));
    if (d < 18) h = lerp(-2.5, 1.2, smoothstep(9, 18, d));
    const vd = Math.hypot(x - BZURA.village.x, z - BZURA.village.z);
    h = lerp(6, h, smoothstep(150, 260, vd));
    return h;
  },
  surface(x, z, h) {
    if (h < 0.9) return 'mud';
    if (nearPolyline({ x, z }, BZURA.roads, 3.5)) return 'road';
    if (this.forest(x, z) > 0.35) return 'forest';
    const f = valueNoise(x / 90, z / 140, 41);
    return f < -0.3 ? 'fieldA' : f < 0.2 ? 'fieldB' : f < 0.5 ? 'fieldC' : 'grass';
  },
  forest(x, z) {
    const d = Math.abs(z - bzuraRiverZ(x));
    if (d < 40) return 0;
    if (Math.hypot(x - BZURA.village.x, z - BZURA.village.z) < 230) return 0;
    if (Math.abs(x) < 60) return 0;
    return smoothstep(0.15, 0.45, fbm(x / 260, z / 260, 53, 3));
  },
  roads: BZURA.roads,
};

// =============================================================================================
// POLISH COUNTRYSIDE (air combat): rolling farmland, villages, a river and a grass airfield.
// =============================================================================================
export const COUNTRYSIDE = {
  airfield: { x: 2600, z: 1500 },
  runwayHeadingDeg: 270,
  runwayLength: 900,
  town: { x: 5200, z: -2450 },
  bridge: { x: 5200, z: -1890 },
  villages: [{ x: -2500, z: 900 }, { x: 4200, z: -800 }, { x: -800, z: -4300 }, { x: 600, z: 3600 }, { x: -4800, z: -2200 }] as Vec2[],
  bomberEntry: { x: -7200, z: -1800 },
  roads: [
    [{ x: -8000, z: -2400 }, { x: -2500, z: 900 }, { x: 5200, z: -2450 }, { x: 8000, z: -3000 }],
    [{ x: 5200, z: -2450 }, { x: 5200, z: -1500 }, { x: 2600, z: 1500 }, { x: 600, z: 3600 }],
  ] as Vec2[][],
};

export const countryRiverZ = (x: number): number => -2200 + 600 * Math.sin(x / 2100) + 160 * Math.sin(x / 530);

export const countrysideTerrain: TerrainDef = {
  id: 'countryside',
  minX: -8000, maxX: 8000, minZ: -8000, maxZ: 8000,
  cell: 80,
  waterLevel: 100,
  height(x, z) {
    let h = 150 + 55 * fbm(x / 4200, z / 4200, 61, 5) + 12 * fbm(x / 700, z / 700, 67, 3);
    const d = Math.abs(z - countryRiverZ(x));
    h = lerp(104, h, smoothstep(60, 900, d));
    if (d < 70) h = lerp(96, 104, smoothstep(35, 70, d));
    const af = Math.max(Math.abs(x - COUNTRYSIDE.airfield.x) / 650, Math.abs(z - COUNTRYSIDE.airfield.z) / 260);
    const afH = 150 + 55 * fbm(COUNTRYSIDE.airfield.x / 4200, COUNTRYSIDE.airfield.z / 4200, 61, 5);
    h = lerp(afH, h, smoothstep(1, 1.6, af));
    return h;
  },
  surface(x, z, h) {
    if (h < 101) return 'mud';
    const af = Math.max(Math.abs(x - COUNTRYSIDE.airfield.x) / 520, Math.abs(z - COUNTRYSIDE.airfield.z) / 60);
    if (af < 1) return 'grass';
    if (this.forest(x, z) > 0.35) return 'forest';
    const f = valueNoise(x / 260, z / 380, 71);
    return f < -0.35 ? 'fieldA' : f < 0.1 ? 'fieldB' : f < 0.45 ? 'fieldC' : 'grass';
  },
  forest(x, z) {
    const af = Math.hypot(x - COUNTRYSIDE.airfield.x, z - COUNTRYSIDE.airfield.z);
    if (af < 1100) return 0;
    return smoothstep(0.2, 0.5, fbm(x / 1500, z / 1500, 79, 3));
  },
  roads: COUNTRYSIDE.roads,
};

export const TERRAINS: Record<string, TerrainDef> = {
  westerplatte: westerplatteTerrain,
  bzura: bzuraTerrain,
  countryside: countrysideTerrain,
};
