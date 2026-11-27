// Mission definitions: briefing, map, mode, forces and objectives. Data only; Battle sets them up.
import { Faction } from '../sim/ballistics';
import { BZURA, COUNTRYSIDE, WESTERPLATTE } from '../sim/terrain';
import type { Atmosphere } from '../world/world';

export type BattleMode = 'infantry' | 'aircraft' | 'tank';
export type MapId = 'westerplatte' | 'bzura' | 'countryside';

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
  historical: string;
}

const DAWN: Atmosphere = {
  sunAzimuth: 82, sunElevation: 9, sunColor: 0xffc58a, sunIntensity: 2.6, fogColor: 0xa9aaa2, fogDensity: 0.0019,
  turbidity: 9, rayleigh: 2.2, exposure: 0.55, shadowRange: 70,
};
const MORNING: Atmosphere = {
  sunAzimuth: 120, sunElevation: 26, sunColor: 0xfff0dc, sunIntensity: 2.8, fogColor: 0xa7b3bb, fogDensity: 0.0008,
  turbidity: 6, rayleigh: 1.6, exposure: 0.5, shadowRange: 90,
};
const AFTERNOON: Atmosphere = {
  sunAzimuth: 220, sunElevation: 34, sunColor: 0xfff4e4, sunIntensity: 3.0, fogColor: 0xa9bacb, fogDensity: 0.000045,
  turbidity: 4, rayleigh: 1.4, exposure: 0.5, shadowRange: 120,
};

const W = WESTERPLATTE;

export const SCENARIOS: ScenarioDef[] = [
  {
    id: 'westerplatte',
    title: 'Westerplatte',
    subtitle: 'Defence of the Military Transit Depot',
    date: '1 September 1939, 04:45',
    mode: 'infantry',
    map: 'westerplatte',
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
    historical:
      'Around 200 defenders of Westerplatte under Major Henryk Sucharski held out for seven days against naval bombardment, artillery, ' +
      'dive bombers and repeated assaults. The map is inspired by, not a survey of, the real depot.',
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
    historical:
      'Polish fighter units flying outdated PZL P.11c and P.7a fighters claimed over a hundred German aircraft in September 1939. ' +
      'The town and airfield are fictional.',
  },
];

export const findScenario = (id: string): ScenarioDef => SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];

export const COUNTRY = COUNTRYSIDE;
