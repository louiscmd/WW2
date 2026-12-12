// Mission definitions: briefing, map, mode, forces and objectives. Data only; Battle sets them up.
import { Faction } from '../sim/ballistics';
import type { CountryId } from '../sim/countries';
import { BZURA, COUNTRYSIDE, WESTERPLATTE } from '../sim/terrain';
import type { Atmosphere } from '../world/world';
import type { Vec2 } from '../sim/terrain';
import type { ScriptedEvent } from './events';

export type BattleMode = 'infantry' | 'aircraft' | 'tank';
export type MapId = 'westerplatte' | 'bzura' | 'countryside' | 'warsaw' | 'kock' | 'mokra' | 'wizna' | 'jordanow' | 'mlawa' | 'tomaszow' | 'omaha' | 'stalingrad' | 'tarawa' | 'alamein';

export type SpawnKind = 'base' | 'fob' | 'position' | 'village' | 'airfield' | 'staging' | 'boat';

/**
 * A boat lane of a landing (Omaha): landing craft load offshore at `fromZ` and run in to the beach at (x, z), where
 * they ground on the sandbar short of it. Boats keep coming in every lane (src/game/landing.ts).
 */
export interface LandingLane {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Where the boats load and set off (z), out at sea. */
  fromZ: number;
  /** Boats of a lane land up to this far either side of x (m). */
  spread: number;
}

/**
 * The ships off an assault beach (Omaha, src/game/fleet.ts): the transports that lower the landing craft from their
 * davits, the warships that fire on the bluffs. With a fleet the landing side's AI comes ashore only by boat, from the
 * transports (a pool sized from its tickets): a first wave already formed up and running in at the start, then a boat
 * whenever the force ashore has room, each `boatLoad` men.
 */
export interface FleetDef {
  transports: { name: string; x: number; z: number; yaw: number }[];
  warships: { kind: 'battleship' | 'destroyer'; name: string; x: number; z: number; yaw: number; target: 'bluffs' | 'draw' }[];
  /** The first wave: `boats` boats of `men` each, line abreast from xFrom to xTo, `startOut` m out from where they land. */
  firstWave: { boats: number; men: number; xFrom: number; xTo: number; startOut: number };
  /** Where the later boats land: anywhere along this stretch (x), at the lanes' z. */
  landFrom: number;
  landTo: number;
  boatLoad: number;
  /** Men in boats (loading and under way) may exceed the force ashore by this share of it. */
  afloatShare: number;
  /** Seconds between two boats lowered. */
  launchGap: number;
}

export interface SpawnDef {
  id: string;
  name: string;
  kind: SpawnKind;
  /** Owning faction; if zone is set, the spawn is usable only while that faction holds the zone. */
  faction: Faction;
  zone?: string;
  x: number;
  z: number;
  /** Allowed infantry classes (undefined = all). */
  classes?: number[];
  /** Vehicles available here (tank or aircraft ids). */
  vehicles?: string[];
  /** A supply crate stands here. */
  crate: boolean;
  /** kind 'boat': the boat lane (ScenarioDef.landing) whose landing craft the soldier rides in. */
  lane?: string;
}

export interface ScenarioDef {
  id: string;
  title: string;
  subtitle: string;
  date: string;
  mode: BattleMode;
  map: MapId;
  attacker: Faction;
  /** Factions the player may choose. */
  playable: Faction[];
  briefing: Record<number, string>;
  timeLimitS: number;
  tickets: Record<number, number>;
  /** Number of AI soldiers alive at once per faction (infantry). */
  infantry: Record<number, number>;
  atmosphere: Atmosphere;
  /** Capture zones in order. */
  zones: { id: string; name: string; x: number; z: number; radius: number; captureTime: number }[];
  spawns: SpawnDef[];
  historical: string;
  /** The battle's own list of tanks on call on the deploy screen, per side (default: the side's nation's tanks). */
  deployTanks?: Partial<Record<number, string[]>>;
  // ---- Optional (story mode) ----
  /** Mission-specific scripted events (dialogue, barrages). */
  extraEvents?: ScriptedEvent[];
  /** false = drop the map's default event script. */
  baseEvents?: boolean;
  /**
   * Runs every simulation step on every machine (host and online clients, which run no scripted events): changes to
   * the map that both must see, such as a wall blown open once a zone is taken (zone ownership is synced).
   */
  everyStep?: (b: import('./battle').Battle, dt: number) => void;
  /**
   * An assault landing: the side's soldiers (players who choose a boat spawn, and `aiShare` of the AI reinforcements)
   * come in by landing craft along the lanes.
   */
  landing?: { faction: Faction; lanes: LandingLane[]; aiShare: number; cap?: number; fleet?: FleetDef };
  /** Shells, mortar bombs and bombs dig craters in the ground (the height grid and the terrain follow; Omaha). */
  craters?: boolean;
  /** The defender's emplaced guns fire on registered lines: their crews' laying error times this (Omaha 0.5). */
  registeredFire?: number;
  /** Seconds between two AI reinforcements of each side (default 2.5 for the attacker, 4 for the defender). */
  reinforceS?: Partial<Record<number, number>>;
  /** Infantry missions: AI tanks per side, starting at the side's main base. */
  extraTanks?: Record<number, string[]>;
  /** Replaces the map's default AI convoys (empty = none). */
  convoys?: { faction: Faction; ids: string[]; route: Vec2[]; cargo: number; kmh: number; tag?: string }[];
  /** Replaces the map's default parked vehicles (empty = none). */
  motorPool?: { faction: Faction; id: string; x: number; z: number; yaw: number }[];
  /** "Do not lose more than n" objectives (tagged combatants). */
  protect?: { id: string; label: string; side: Faction; maxLosses: number }[];
  /** Infantry battle on part of a very large map: the navigation grid covers only this area. */
  navArea?: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Set for story-mode missions. */
  campaign?: { id: string; mission: string };
  /**
   * Which nation plays each team, keyed by Faction.Poland (Allied team) and Faction.Germany (Axis team); missing =
   * Poland vs Germany. Part of the scenario, so both machines of an online game load the same mapping.
   */
  nations?: Partial<Record<number, CountryId>>;
  /** Engine test battle: kept out of the menus except in a development build. */
  test?: boolean;
}

const DAWN: Atmosphere = {
  sunAzimuth: 82, sunElevation: 9, sunColor: 0xffc58a, sunIntensity: 2.6, fogColor: 0xa9aaa2, fogDensity: 0.0019,
  turbidity: 9, rayleigh: 2.2, exposure: 0.55, shadowRange: 70,
  // September 1939 was dry and sunny; dawn by the sea or the rivers often brought mist.
  weather: ['clear', 'clear', 'mist'],
};
const MORNING: Atmosphere = {
  sunAzimuth: 120, sunElevation: 26, sunColor: 0xfff0dc, sunIntensity: 2.8, fogColor: 0xa7b3bb, fogDensity: 0.0008,
  turbidity: 6, rayleigh: 1.6, exposure: 0.5, shadowRange: 90,
  weather: ['clear', 'clear', 'clear', 'overcast', 'mist'],
};
export const OVERCAST: Atmosphere = {
  sunAzimuth: 200, sunElevation: 18, sunColor: 0xe6e2da, sunIntensity: 1.7, fogColor: 0x9a9e9f, fogDensity: 0.0012,
  turbidity: 10, rayleigh: 3, exposure: 0.55, shadowRange: 80,
  // Late September and October: the weather broke; cloud, drizzle and rain.
  weather: ['clear', 'clear', 'rain'],
};
/** A burning city: low sun through smoke. */
export const SMOKE: Atmosphere = {
  sunAzimuth: 250, sunElevation: 14, sunColor: 0xffb070, sunIntensity: 2.2, fogColor: 0x8f8478, fogDensity: 0.0024,
  turbidity: 12, rayleigh: 2.6, exposure: 0.58, shadowRange: 70,
};
const AFTERNOON: Atmosphere = {
  sunAzimuth: 220, sunElevation: 34, sunColor: 0xfff4e4, sunIntensity: 3.0, fogColor: 0xa9bacb, fogDensity: 0.000045,
  turbidity: 4, rayleigh: 1.4, exposure: 0.5, shadowRange: 120,
};

export { DAWN, MORNING, AFTERNOON };
const W = WESTERPLATTE;

export const SCENARIOS: ScenarioDef[] = [
  {
    id: 'westerplatte',
    title: 'Westerplatte',
    subtitle: 'Defence of the Military Transit Depot',
    date: '1 September 1939, 04:45',
    mode: 'infantry',
    map: 'westerplatte',
    // Parked transport. The depot had one lorry and its soldiers' bicycles (the quickest way from the
    // headquarters to the gate, 750 m); the German assault group came with lorries and motorcycles.
    motorPool: [
      { faction: Faction.Poland, id: 'pf621', x: WESTERPLATTE.polishBase.x + 14, z: WESTERPLATTE.polishBase.z + 10, yaw: 0.4 },
      { faction: Faction.Poland, id: 'rower_pl', x: WESTERPLATTE.polishBase.x - 8, z: WESTERPLATTE.polishBase.z + 14, yaw: Math.PI },
      { faction: Faction.Poland, id: 'rower_pl', x: WESTERPLATTE.polishBase.x - 9.2, z: WESTERPLATTE.polishBase.z + 14, yaw: Math.PI },
      { faction: Faction.Poland, id: 'rower_pl', x: WESTERPLATTE.polishBase.x - 10.4, z: WESTERPLATTE.polishBase.z + 14, yaw: Math.PI },
      { faction: Faction.Poland, id: 'rower_pl', x: WESTERPLATTE.polishBase.x - 11.6, z: WESTERPLATTE.polishBase.z + 14, yaw: Math.PI },
      { faction: Faction.Germany, id: 'opelblitz', x: WESTERPLATTE.germanBase.x - 15, z: WESTERPLATTE.germanBase.z + 12, yaw: Math.PI / 2 + 0.2 },
      { faction: Faction.Germany, id: 'opelblitz', x: WESTERPLATTE.germanBase.x + 8, z: WESTERPLATTE.germanBase.z + 16, yaw: Math.PI / 2 - 0.1 },
      { faction: Faction.Germany, id: 'bmwr12', x: WESTERPLATTE.germanBase.x - 14, z: WESTERPLATTE.germanBase.z - 10, yaw: Math.PI / 2 },
      { faction: Faction.Germany, id: 'horch901', x: WESTERPLATTE.germanBase.x + 18, z: WESTERPLATTE.germanBase.z + 8, yaw: Math.PI / 2 },
    ],
    attacker: Faction.Germany,
    playable: [Faction.Poland, Faction.Germany],
    briefing: {
      [Faction.Poland]:
        'The battleship Schleswig-Holstein has opened fire on the depot. German assault troops are coming through the railway gate in the brick wall. ' +
        'Hold the gate, Guardhouse No. 1 and the barracks. Every hour we hold here buys time for the country. Use the guardhouse embrasures, the trench parapets and the sandbag positions.',
      [Faction.Germany]:
        'After the naval bombardment, break through the railway gate, take Guardhouse No. 1 and then the barracks. The Polish garrison is small but dug in. ' +
        'Move between cover, suppress the embrasures before you advance and do not bunch up on the open ground behind the wall.',
    },
    timeLimitS: 1200,
    tickets: { [Faction.Poland]: 90, [Faction.Germany]: 160 },
    infantry: { [Faction.Poland]: 12, [Faction.Germany]: 18 },
    atmosphere: DAWN,
    zones: [
      { id: 'gate', name: 'Railway Gate', x: W.gate.x, z: W.gate.z - 15, radius: 22, captureTime: 25 },
      { id: 'wartownia1', name: 'Guardhouse No. 1', x: W.guardhouse1.x, z: W.guardhouse1.z, radius: 18, captureTime: 30 },
      { id: 'koszary', name: 'Barracks', x: W.barracks.x, z: W.barracks.z + 12, radius: 26, captureTime: 40 },
    ],
    spawns: [
      { id: 'pl_hq', name: 'Depot HQ (main base)', kind: 'base', faction: Faction.Poland, x: W.polishBase.x, z: W.polishBase.z, crate: true },
      { id: 'pl_barracks', name: 'Barracks (defensive position)', kind: 'position', faction: Faction.Poland, zone: 'koszary', x: W.barracks.x - 20, z: W.barracks.z - 14, crate: true, classes: [0, 1, 2, 4, 6] },
      { id: 'pl_wart2', name: 'Guardhouse No. 2', kind: 'position', faction: Faction.Poland, x: W.guardhouse2.x + 6, z: W.guardhouse2.z - 12, crate: true, classes: [0, 1, 2, 3] },
      { id: 'pl_fort', name: 'The Fort (north shore)', kind: 'position', faction: Faction.Poland, x: W.fort.x + 8, z: W.fort.z + 22, crate: false, classes: [0, 2, 3] },
      { id: 'pl_wart4', name: 'Guardhouse No. 4', kind: 'position', faction: Faction.Poland, x: W.guardhouse4.x - 8, z: W.guardhouse4.z - 14, crate: false, classes: [0, 2, 3, 6] },
      { id: 'pl_wart1', name: 'Guardhouse No. 1', kind: 'position', faction: Faction.Poland, zone: 'wartownia1', x: W.guardhouse1.x - 10, z: W.guardhouse1.z - 16, crate: true, classes: [0, 2, 1] },
      { id: 'de_base', name: 'Assembly area (main base)', kind: 'base', faction: Faction.Germany, x: W.germanBase.x, z: W.germanBase.z, crate: true },
      { id: 'de_gate', name: 'Railway gate breach', kind: 'fob', faction: Faction.Germany, zone: 'gate', x: W.gate.x + 12, z: W.gate.z + 40, crate: true, classes: [0, 1, 2, 4, 6] },
      { id: 'de_wart1', name: 'Captured Guardhouse No. 1', kind: 'position', faction: Faction.Germany, zone: 'wartownia1', x: W.guardhouse1.x + 10, z: W.guardhouse1.z + 18, crate: false, classes: [0, 1, 2] },
    ],
    historical:
      'Around 200 defenders of Westerplatte under Major Henryk Sucharski held out for seven days against naval bombardment, artillery, ' +
      'dive bombers and repeated assaults. The map is inspired by, not a survey of, the real depot. The mission compresses several days ' +
      'into one: the opening salvo was fired at 04:45 on 1 September, the heavy dive-bomber raid came on 2 September.',
  },
  {
    id: 'bzura',
    title: 'Battle of the Bzura',
    subtitle: 'Armoured counter-attack across the river',
    date: '9 September 1939',
    mode: 'tank',
    map: 'bzura',
    attacker: Faction.Poland,
    playable: [Faction.Poland, Faction.Germany],
    briefing: {
      [Faction.Poland]:
        'Army "Poznan" is striking south into the flank of the German 8th Army. Your 7TP platoon must cross the Bzura bridge and take the village. ' +
        'The 37 mm Bofors defeats every German tank here at normal ranges. Use AP against tanks and HE against infantry and guns.',
      [Faction.Germany]:
        'Polish armour is attacking across the Bzura. Hold the bridgehead and the village. Your 2 cm gun struggles against the 7TP frontally: ' +
        'aim for the sides and keep your distance.',
    },
    timeLimitS: 1200,
    tickets: { [Faction.Poland]: 30, [Faction.Germany]: 30 },
    infantry: { [Faction.Poland]: 6, [Faction.Germany]: 6 },
    atmosphere: MORNING,
    zones: [
      { id: 'bridge', name: 'Bzura Bridge', x: BZURA.bridge.x, z: BZURA.bridge.z + 40, radius: 30, captureTime: 25 },
      { id: 'village', name: 'Village', x: BZURA.village.x, z: BZURA.village.z, radius: 45, captureTime: 35 },
    ],
    spawns: [
      { id: 'pl_staging', name: 'North bank staging area', kind: 'staging', faction: Faction.Poland, x: BZURA.polishBase.x, z: BZURA.polishBase.z, crate: true, vehicles: ['7tp', 'vickers_e', 'tks'] },
      { id: 'pl_wood', name: 'Willows by the meadow ditch (forward)', kind: 'fob', faction: Faction.Poland, x: -150, z: -150, crate: true, classes: [0, 2, 5, 1] },
      { id: 'pl_bridge', name: 'Bridgehead', kind: 'position', faction: Faction.Poland, zone: 'bridge', x: 20, z: 60, crate: false, vehicles: ['7tp', 'tks'] },
      { id: 'de_village', name: 'Village HQ', kind: 'base', faction: Faction.Germany, x: BZURA.germanBase.x, z: BZURA.germanBase.z, crate: true, vehicles: ['pz2c', 'pz1b', 'pz3e', 'pz4c'] },
      { id: 'de_manor', name: 'Manor', kind: 'position', faction: Faction.Germany, zone: 'village', x: BZURA.manor.x + 30, z: BZURA.manor.z - 20, crate: true, classes: [0, 1, 2, 5] },
    ],
    historical:
      'The Battle of the Bzura (9-22 September 1939) was the largest battle of the campaign and the only major Polish counter-offensive. ' +
      'The 7TP was among the best light tanks of 1939. The tank line-up in this mission is a gameplay composition, not an order of battle.',
  },
  {
    id: 'intercept',
    title: 'Over the Countryside',
    subtitle: 'Intercept the bomber formation',
    date: '2 September 1939',
    mode: 'aircraft',
    map: 'countryside',
    attacker: Faction.Germany,
    playable: [Faction.Poland, Faction.Germany],
    briefing: {
      [Faction.Poland]:
        'A German bomber formation with fighter escort is heading for the railway junction and bridge. Take off with your flight, gain altitude and ' +
        'shoot down at least four bombers before they release over the town. Your P.11c is slower than the Bf 109 but turns tighter: do not dogfight in the vertical.',
      [Faction.Germany]:
        'Escort the bombers to the railway junction. Polish P.11c fighters are scrambling from a forward airfield. Keep them off the bombers: ' +
        'no more than two bombers may be lost. Use your speed advantage, attack from above and do not try to out-turn them.',
    },
    timeLimitS: 900,
    tickets: { [Faction.Poland]: 99, [Faction.Germany]: 99 },
    infantry: { [Faction.Poland]: 0, [Faction.Germany]: 0 },
    atmosphere: AFTERNOON,
    zones: [],
    spawns: [
      { id: 'pl_forward', name: 'Forward field airfield', kind: 'airfield', faction: Faction.Poland, x: COUNTRYSIDE.airfield.x, z: COUNTRYSIDE.airfield.z, crate: false, vehicles: ['pzl_p11c', 'pzl_p7a', 'pzl_23b'] },
      { id: 'pl_main', name: 'Main air base', kind: 'airfield', faction: Faction.Poland, x: COUNTRYSIDE.airbase.x, z: COUNTRYSIDE.airbase.z, crate: false, vehicles: ['pzl_p11c', 'pzl_23b', 'pzl_37b'] },
      { id: 'de_field', name: 'Luftwaffe airfield', kind: 'airfield', faction: Faction.Germany, x: COUNTRYSIDE.germanAirfield.x, z: COUNTRYSIDE.germanAirfield.z, crate: false, vehicles: ['bf109e1', 'bf110c', 'ju87b1'] },
    ],
    historical:
      'Polish fighter units flying outdated PZL P.11c and P.7a fighters claimed over a hundred German aircraft in September 1939. ' +
      'The town and airfield are fictional.',
  },
];

export const findScenario = (id: string): ScenarioDef => SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];

export const COUNTRY = COUNTRYSIDE;
