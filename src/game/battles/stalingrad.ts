// Stalingrad, autumn 1942: 9 January Square. A Battle Mode battle of its own: the Red Army (the Soviet Union on the
// Allied team) against the German 6th Army, either side, against AI or online. The Germans attack from the west
// across the square to take it, Pavlov's House and the Gerhardt mill and reach the Volga; the 13th Guards Rifle
// Division holds. Map: src/world/maps/stalingrad.ts, layout: src/sim/terrains/stalingrad.ts.
import { Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { STALINGRAD } from '../../sim/terrains/stalingrad';
import type { Battle } from '../battle';
import { barrage, distantGuns, raid, ScriptedEvent, smoke } from '../events';
import { rand, XZ } from '../fireplan';
import { OVERCAST, ScenarioDef } from '../scenarios';

/** The Red Army plays on the Allied team (Faction.Poland in the code). */
const SU = Faction.Poland;
const DE = Faction.Germany;

const side = (b: Battle, su: string, de: string): string => (b.playerFaction === SU ? su : de);

export function stalingradBattle(): ScenarioDef {
  const S = STALINGRAD;
  const sp = S.spawns, zn = S.zones;
  return {
    id: 'battle-stalingrad', title: 'Stalingrad', subtitle: "Pavlov's House", date: 'October 1942',
    mode: 'infantry', map: 'stalingrad',
    attacker: DE, playable: [SU, DE],
    nations: { [Faction.Poland]: 'SU', [Faction.Germany]: 'DE' },
    timeLimitS: 1380,
    // the 6th Army attacked the centre again and again with fresh companies; the guardsmen held with what crossed
    // the river at night
    tickets: { [SU]: 182, [DE]: 200 },
    infantry: { [SU]: 18, [DE]: 22 },
    // a grey October day, the city burning: low sun through smoke, the haze of brick dust
    atmosphere: {
      ...OVERCAST, sunAzimuth: 215, sunElevation: 15, sunColor: 0xe9c9a2, sunIntensity: 1.9, fogColor: 0x8a837a, fogDensity: 0.0021,
      turbidity: 11, rayleigh: 2.6, exposure: 0.56, shadowRange: 80, weather: ['overcast', 'overcast', 'overcast', 'rain'],
    },
    zones: [
      { id: 'square', name: '9 January Square', x: zn.square.x, z: zn.square.z, radius: 42, captureTime: 32 },
      { id: 'pavlov', name: "Pavlov's House", x: zn.pavlov.x, z: zn.pavlov.z, radius: 26, captureTime: 38 },
      { id: 'mill', name: 'The Gerhardt mill', x: zn.mill.x, z: zn.mill.z, radius: 34, captureTime: 55 },
    ],
    spawns: [
      { id: 'su_base', name: 'Volga bank (13th Guards Rifle Division)', kind: 'base', faction: SU, x: S.sovietBase.x, z: S.sovietBase.z, crate: true },
      { id: 'su_square', name: 'Forward trench on the square', kind: 'position', faction: SU, zone: 'square', x: sp.su_square.x, z: sp.su_square.z, crate: false, classes: [0, 1, 2, 4, 6] },
      { id: 'su_pavlov', name: "Pavlov's House, the yard", kind: 'position', faction: SU, zone: 'pavlov', x: sp.su_pavlov.x, z: sp.su_pavlov.z, crate: true },
      { id: 'su_mill', name: 'Behind the mill', kind: 'position', faction: SU, zone: 'mill', x: sp.su_mill.x, z: sp.su_mill.z, crate: true },
      { id: 'de_base', name: 'Ruins west of the square (71st Infantry Division)', kind: 'base', faction: DE, x: S.germanBase.x, z: S.germanBase.z, crate: true },
      { id: 'de_fob', name: 'North corner of the square (captured)', kind: 'fob', faction: DE, zone: 'square', x: sp.de_fob.x, z: sp.de_fob.z, crate: true },
      { id: 'de_fob2', name: "North of Pavlov's House (captured)", kind: 'fob', faction: DE, zone: 'pavlov', x: sp.de_fob2.x, z: sp.de_fob2.z, crate: false },
    ],
    // no tanks: the rubble had made the centre a fight for infantry and sappers
    extraTanks: { [SU]: [], [DE]: [] },
    // German sidecar motorcycles and a lorry in the rear; nothing drives on the Soviet side of the square
    motorPool: [
      { faction: DE, id: 'bmwr12', x: S.germanBase.x - 14, z: S.germanBase.z - 18, yaw: Math.PI / 2 },
      { faction: DE, id: 'bmwr12', x: S.germanBase.x - 14, z: S.germanBase.z - 24, yaw: Math.PI / 2 },
      { faction: DE, id: 'opelblitz', x: S.germanBase.x - 26, z: S.germanBase.z + 2, yaw: Math.PI / 2 },
    ],
    convoys: [],
    briefing: {
      [SU]: "Comrades, the Volga is behind us: there is no land beyond it. Sergeant Pavlov's group holds the house on 9 January Square with the trench in front of it and the mill behind. " +
        'Hold the forward trench on the square as long as you can, then the house, then the mill. Every window is a firing slot: the upper floors and the roof see the whole square. ' +
        'The PTRD goes through a German half-track; the DP and the Maxim keep them off the lawns. Ammunition comes up the trench from the river.',
      [DE]: 'The 71st Infantry Division must clear the centre of Stalingrad to the Volga. Across 9 January Square the Russians hold a forward trench, a four-storey apartment block and the old mill behind it. ' +
        'Take the square, then the house, then the mill. The house has a Maxim and anti-tank rifles in its windows and its front is mined and wired: come at it from the north and through the yard, ' +
        'and fight floor by floor up the stairwells. The Luftwaffe and our mortars will support the attack.',
    },
    historical:
      'On 27 September 1942 a group of the 42nd Guards Rifle Regiment of the 13th Guards Rifle Division under Sergeant Yakov Pavlov took a four-storey apartment block on 9 January Square, ' +
      'some 300 m from the Volga. Reinforced to about two dozen men of many nationalities with machine guns, anti-tank rifles and mortars, they mined and wired the approaches, dug a trench back to the river ' +
      'and held the house for 58 days against repeated German attacks, until the Soviet counter-offensive of 19 November encircled the 6th Army. ' +
      'The ruined Gerhardt mill nearby, the battalion\'s strongpoint, was left unrepaired after the war as a memorial; Pavlov\'s House was rebuilt and still stands. The layout is simplified.',
  };
}

/**
 * Stalingrad, October 1942. German mortars and guns on the Soviet positions, Ju 87s over the city, Soviet guns from
 * the east bank of the Volga and a Katyusha salvo on the square, the city burning all round.
 */
export function stalingradEvents(): ScriptedEvent[] {
  const S = STALINGRAD;
  // the objective now contested, or the next one the Germans must take
  const front = (bb: Battle): XZ => {
    const z = bb.mission.activeCapture?.zone?.def;
    return z ? { x: z.x, z: z.z } : { x: S.zones.square.x, z: S.zones.square.z };
  };
  return [
    {
      id: 'opening', at: 4, jitter: 3,
      run: (bb) => bb.say('Radio', side(bb,
        'Germans massing in the ruins west of the square. Hold the trench, hold the house. Not one step back!',
        'Attack! Across the square to the house on the far side, then the mill. The river is three hundred metres behind them.')),
    },
    {
      id: 'recon', at: 50, jitter: 15,
      run: (bb) => bb.say(side(bb, 'Observer', 'Spaehtrupp'), side(bb,
        'An MG in the Milk House yard and another in the L-shaped house. Snipers in the upper floors.',
        "A Maxim at the north corner of the house and another in the mill. Wire and mines in front of the house: go round by the north.")),
    },
    // the city burning: smoke from the ruins all round the square
    {
      id: 'fires', at: 1,
      run: (bb) => {
        smoke(bb, -150, -196, 2.4);
        smoke(bb, 82, -82, 1.8);
        smoke(bb, -240, 148, 2.0);
        smoke(bb, 104, -160, 2.2);
        smoke(bb, 250, 46, 1.6);
        smoke(bb, -30, 230, 2.6);
      },
    },
    {
      id: 'de-mortars', at: 70, repeat: 150, jitter: 50,
      run: (bb) => {
        bb.say('Radio', side(bb, 'Mortars! Keep down in the trench!', 'Our mortars are firing on the objective.'));
        const f = front(bb);
        barrage(bb, { x: f.x + 15, z: f.z }, 45, 6, 4, null, 16, { firing: DE });
      },
    },
    {
      id: 'su-guns', at: 130, repeat: 170, jitter: 60,
      run: (bb) => {
        // the division's guns firing across the Volga from the east bank, on the German side of the contested ground
        bb.say('Radio', side(bb, 'Our guns from across the Volga are firing on the Germans.', 'Russian artillery from across the river!'));
        const f = front(bb);
        barrage(bb, { x: f.x - 70, z: f.z + rand(bb.rng, -30, 30) }, 60, 6, 8, new Vector3(1800, 60, 0), 20, { firing: SU });
      },
    },
    {
      id: 'stuka-raid', at: 360, repeat: 420, jitter: 120,
      run: (bb) => {
        bb.say('Radio', side(bb, 'Stukas! Get into the cellars!', 'Stukas are coming in on the Russian positions.'));
        const f = front(bb);
        raid(bb, DE, 'ju87b1', 3, new Vector3(f.x + 60, 0, f.z), 380, 0, 60, { warn: false });
      },
    },
    {
      id: 'katyusha', at: 540, jitter: 120,
      run: (bb) => {
        // a BM-13 salvo from the east bank: sixteen rockets on the German side of the square in a few seconds
        bb.say('Radio', side(bb, 'Katyushas! Watch the square burn!', '"Stalin organs"! Down!'));
        const f = front(bb);
        barrage(bb, { x: f.x - 90, z: f.z }, 70, 16, 4.9, new Vector3(2400, 80, 0), 6, { firing: SU });
      },
    },
    {
      id: 'night-crossing', at: 700, jitter: 90,
      run: (bb) => bb.say('Radio', side(bb,
        'Ammunition and men came over the river last night. The trench to the house is open: use it.',
        'The Russians brought more men over the river by night. Finish it before they dig in.')),
    },
    {
      id: 'square-lost', when: (bb) => bb.zoneOwner('square') === DE,
      run: (bb) => bb.say('Radio', side(bb,
        'The trench on the square is lost. Everybody into the house, every window!',
        'The square is ours. Now the house: from the north and through the yard, mind the mines in front.')),
    },
    {
      id: 'house-lost', when: (bb) => bb.zoneOwner('pavlov') === DE,
      run: (bb) => {
        bb.say('Radio', side(bb, 'They have the house. Hold the mill, the river is behind it!', 'The house is taken. The mill, and then the Volga!'));
        barrage(bb, { x: S.zones.pavlov.x - 10, z: S.zones.pavlov.z }, 40, 6, 8, new Vector3(1800, 60, 0), 18, { firing: SU });
      },
    },
    // the battle for the city all round: the factory district to the north, the centre to the south
    { id: 'distant-guns', at: 20, repeat: 25, run: (bb) => distantGuns(bb, rand(bb.rng, 300, 400) % 360, rand(bb.rng, 1500, 5000)) },
  ];
}
