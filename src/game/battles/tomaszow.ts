// Tomaszów Lubelski, 17-20 September 1939: the largest Polish tank battle of the campaign. A Battle Mode battle
// of its own (no story mission): either side, against AI or online. Here the Poles attack: the Warsaw
// Armoured-Motorised Brigade comes out of the Roztocze forest in the north, takes the German outpost at the
// forest edge, the hill north of the town and finally the market square. Map: src/world/maps/tomaszow.ts,
// layout: src/sim/terrains/tomaszow.ts.
import { Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { TOMASZOW, tomaszowRoadX } from '../../sim/terrains/tomaszow';
import type { Battle } from '../battle';
import { barrage, distantGuns, raid, ScriptedEvent, smoke } from '../events';
import { rand, XZ } from '../fireplan';
import { OVERCAST, ScenarioDef } from '../scenarios';

const PL = Faction.Poland;
const DE = Faction.Germany;

const side = (b: Battle, pl: string, de: string): string => (b.playerFaction === PL ? pl : de);

export function tomaszowBattle(): ScenarioDef {
  const T = TOMASZOW;
  const pl = T.polishBase, de = T.germanBase;
  const rx = tomaszowRoadX;
  return {
    id: 'battle-tomaszow', title: 'Tomaszów Lubelski', subtitle: 'The great tank battle', date: '17-20 September 1939',
    mode: 'infantry', map: 'tomaszow',
    attacker: PL, playable: [PL, DE],
    timeLimitS: 1320,
    // the attack needs more men: the brigade and the remnants of the Kraków and Lublin Armies against a division
    // dug in on the hill and in the town
    tickets: { [PL]: 230, [DE]: 160 },
    // the light division was stretched thin round the town; the Polish brigade attacked with everything it had
    infantry: { [PL]: 24, [DE]: 16 },
    // a grey mid-September morning over Roztocze (the weather was breaking; clear spells)
    atmosphere: { ...OVERCAST, sunAzimuth: 120, sunElevation: 20, fogDensity: 0.0011, weather: ['overcast', 'overcast', 'clear', 'mist'] },
    zones: [
      { id: 'forest_edge', name: 'German outpost at the forest edge', x: T.forestEdge.x, z: T.forestEdge.z, radius: 45, captureTime: 35 },
      { id: 'hill', name: 'The hill north of the town', x: T.hill.x, z: T.hill.z, radius: 50, captureTime: 45 },
      { id: 'town', name: 'Tomaszów market square', x: T.rynek.x, z: T.rynek.z, radius: 45, captureTime: 50 },
    ],
    spawns: [
      { id: 'pl_base', name: 'Brigade assembly area (forest clearing)', kind: 'base', faction: PL, x: pl.x, z: pl.z, crate: true },
      { id: 'pl_fob', name: 'Forest edge (captured)', kind: 'fob', faction: PL, zone: 'forest_edge', x: -110, z: -330, crate: true },
      { id: 'pl_fob2', name: 'Foot of the hill (captured)', kind: 'fob', faction: PL, zone: 'hill', x: -40, z: -215, crate: false },
      { id: 'de_base', name: 'Assembly area (4th Light Division)', kind: 'base', faction: DE, x: de.x, z: de.z, crate: true },
      { id: 'de_town', name: 'Tomaszów, south of the square', kind: 'position', faction: DE, zone: 'town', x: 30, z: 385, crate: true },
      { id: 'de_hill', name: 'Reverse slope of the hill', kind: 'position', faction: DE, zone: 'hill', x: 40, z: -10, crate: true, classes: [0, 1, 2, 4, 5, 6] },
      { id: 'de_edge', name: 'Outpost by the forester\'s lodge', kind: 'position', faction: DE, zone: 'forest_edge', x: -110, z: -330, crate: false, classes: [0, 1, 2, 4, 5] },
    ],
    // the brigade's 7TP light tanks (1st Light Tank Battalion and the 12th Company) and a TKS of its reconnaissance;
    // the 4th Light Division's tank battalion was mostly Panzer I and Panzer II light tanks
    extraTanks: { [PL]: ['7tp', '7tp', '7tp', 'tks'], [DE]: ['pz1b', 'pz2c', 'pz2c'] },
    // Parked transport: the motorised brigade's lorries, field car and motorcycles in the forest clearing; the
    // German lorries, staff car and sidecar combinations at the assembly area south of the town.
    motorPool: [
      { faction: PL, id: 'pf621', x: pl.x + 34, z: pl.z - 30, yaw: Math.PI },
      { faction: PL, id: 'pf621', x: pl.x + 42, z: pl.z - 30, yaw: Math.PI },
      { faction: PL, id: 'pf508', x: pl.x - 32, z: pl.z - 10, yaw: Math.PI },
      { faction: PL, id: 'sokol1000', x: pl.x - 38, z: pl.z - 4, yaw: Math.PI },
      { faction: DE, id: 'opelblitz', x: rx(de.z) + 20, z: de.z + 14, yaw: 0 },
      { faction: DE, id: 'opelblitz', x: rx(de.z) + 20, z: de.z + 24, yaw: 0 },
      { faction: DE, id: 'horch901', x: rx(de.z) - 18, z: de.z + 8, yaw: 0 },
      { faction: DE, id: 'bmwr12', x: rx(de.z) - 18, z: de.z + 18, yaw: 0 },
    ],
    briefing: {
      [PL]: 'The Warsaw Armoured-Motorised Brigade of Col. Stefan Rowecki must open the road south through Tomaszów for the Kraków and Lublin Armies. ' +
        'Come out of the forest and take the German outpost at the forester\'s lodge, then the hill north of the town where their guns are, then the market square. ' +
        'The 7TPs outgun the Panzer II: keep them with the infantry and use the copses and the dip, the hill sees everything on the open fields.',
      [DE]: 'The 4th Light Division holds Tomaszów Lubelski across the Polish line of retreat. A Polish armoured brigade with 7TP tanks is attacking out of the forest to the north. ' +
        'Hold the outpost at the forest edge, the hill north of the town and the market square. The hill commands the fields: let them come into the open. Reinforcements are on the way.',
    },
    historical:
      'From 17 to 20 September 1939 the Kraków and Lublin Armies, encircled in Roztocze, tried to break through the German ring at Tomaszów Lubelski. ' +
      'The Warsaw Armoured-Motorised Brigade under Col. Stefan Rowecki attacked the town, held by the 4th Light Division, in what became the largest Polish tank battle of the campaign; ' +
      'on 18 September its 7TP tanks broke into the northern part of the town but the infantry could not hold it, and German reinforcements (the 27th Infantry and the 2nd Light Division) closed in. ' +
      'Short of fuel and ammunition and attacked from the east by the Soviet invasion that began on 17 September, the remnants of the Kraków Army capitulated on 20 September. The layout is simplified.',
  };
}

/**
 * Tomaszów Lubelski, 17-20 September 1939. The brigade's guns on the objective under attack; German artillery and
 * Ju 87s on the Polish approach (the forest edge, the open fields, the dip); the German reinforcements reported;
 * the guns of the encircled armies all round (west and north).
 */
export function tomaszowEvents(): ScriptedEvent[] {
  const T = TOMASZOW;
  // the ground the attack must cross to reach the objective now contested (north of it)
  const approach = (bb: Battle): XZ => {
    const z = bb.mission.activeCapture?.zone?.def;
    return z ? { x: z.x - 30, z: z.z - 140 } : { x: T.forestEdge.x, z: T.forestEdge.z - 120 };
  };
  const zoneName = (id: string | undefined): string =>
    id === 'hill' ? 'the hill' : id === 'town' ? 'the town' : 'the forest edge';
  return [
    {
      id: 'opening', at: 4, jitter: 3,
      run: (bb) => bb.say('Radio', side(bb,
        'Brigade, attack! Out of the forest, take the outpost at the lodge, then the hill, then the town. The road south must be open by night.',
        'Polish tanks massing in the forest to the north. Hold the outpost, the hill and the town. Nobody falls back.')),
    },
    {
      id: 'recon', at: 45, jitter: 15,
      run: (bb) => bb.say(side(bb, 'Reconnaissance', 'Outpost'), side(bb,
        'Guns and machine guns on the hill north of the town. The town is barricaded. Their tanks are light ones.',
        'Polish 7TP tanks and infantry at the forest edge. Many of them.')),
    },
    { id: 'town-smoke', at: 1, run: (bb) => { smoke(bb, T.rynek.x - 30, T.rynek.z - 45, 2.2); smoke(bb, T.rynek.x + 90, T.rynek.z + 60, 1.6); smoke(bb, -120, 270, 1.4); } },
    {
      id: 'pl-art', at: 60, repeat: 140, jitter: 40,
      run: (bb) => {
        // the brigade's guns fire on the objective under attack
        const z = bb.mission.activeCapture?.zone?.def;
        const name = zoneName(z?.id);
        bb.say('Radio', side(bb, `Our guns are firing on ${name}. Follow the barrage!`, `Polish artillery on ${name}! Keep down!`));
        const tgt = z ? { x: z.x + 10, z: z.z + 10 } : { x: T.forestEdge.x, z: T.forestEdge.z + 20 };
        barrage(bb, tgt, 80, 6, 10, null, 20, { firing: PL });
      },
    },
    {
      id: 'de-art', at: 140, repeat: 180, jitter: 60,
      run: (bb) => {
        bb.say('Radio', side(bb, 'German artillery on our attack! Spread out!', 'Our batteries are firing on the Polish attack.'));
        barrage(bb, approach(bb), 90, 6, 12, null, 22, { firing: DE });
      },
    },
    {
      id: 'stuka-raid', at: 400, jitter: 120,
      run: (bb) => {
        bb.say('Radio', side(bb, 'Stukas! Tanks into the trees, infantry down!', 'Stukas are on the way to the Polish tanks.'));
        const a = approach(bb);
        raid(bb, DE, 'ju87b1', 3, new Vector3(a.x, 0, a.z + 40), 380, 0, 60, { warn: false });
      },
    },
    {
      id: 'reinforcements', at: 600, jitter: 90,
      run: (bb) => bb.say('Radio', side(bb,
        'German columns coming up from the south and the west. We must take the town before they close the ring.',
        'The 27th Infantry Division is coming up. Hold on.')),
    },
    {
      id: 'edge-lost', when: (bb) => bb.zoneOwner('forest_edge') === PL,
      run: (bb) => {
        bb.say('Radio', side(bb, 'The lodge is ours. Now the hill. Tanks forward, infantry behind them!', 'The outpost is lost. Everybody back to the hill.'));
        // the brigade's guns shift onto the crest for the attack across the fields
        barrage(bb, { x: T.hill.x, z: T.hill.z - 20 }, 70, 6, 12, null, 25, { firing: PL });
      },
    },
    {
      id: 'hill-lost', when: (bb) => bb.zoneOwner('hill') === PL,
      run: (bb) => bb.say('Radio', side(bb, 'The hill is ours! Down through the dip and into the town!', 'They have the hill. Hold the square, every house!')),
    },
    {
      id: 'mortars', at: 240, repeat: 230, jitter: 80,
      run: (bb) => {
        // German mortars from the town on the dip once the attack is past the hill
        const z = bb.mission.activeCapture?.zone?.def;
        if (z?.id !== 'town') return;
        barrage(bb, { x: T.rynek.x - 20, z: T.dipZ(T.rynek.x - 20) }, 60, 5, 4, null, 14, { firing: DE });
      },
    },
    // the encircled Kraków and Lublin Armies fighting all round: west and north of the town
    { id: 'distant-guns', at: 20, repeat: 30, run: (bb) => distantGuns(bb, rand(bb.rng, 240, 360), rand(bb.rng, 3000, 6000)) },
  ];
}
