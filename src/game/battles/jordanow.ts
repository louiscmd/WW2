// Jordanów, 1-2 September 1939: the Battle Mode scenario and its scripted fire.
//
// The Polish 10th Cavalry Brigade, the army's only motorised brigade (Col. Stanisław Maczek), with its tank company
// (Vickers E and TKS), its 37 mm anti-tank guns and its motorised rifle and cavalry squadrons, held the Wysoka pass
// and the heights above Jordanów for two days against the German 2nd Panzer Division coming north from Slovakia,
// then withdrew in order. Map: src/sim/terrains/jordanow.ts (layout), src/world/maps/jordanow.ts (content).
import { Vector3 } from 'three';
import { Faction } from '../../sim/ballistics';
import { JORDANOW, jordanowRoadX } from '../../sim/terrains/jordanow';
import type { Battle } from '../battle';
import { barrage, distantGuns, raid, ScriptedEvent, smoke } from '../events';
import { rand, XZ } from '../fireplan';
import { MORNING, ScenarioDef } from '../scenarios';

const PL = Faction.Poland;
const DE = Faction.Germany;

const side = (b: Battle, pl: string, de: string): string => (b.playerFaction === PL ? pl : de);

/**
 * Jordanów, 1-2 September 1939: the 10th Cavalry Brigade against the 2nd Panzer Division. A Battle Mode battle of
 * its own (no story mission): either side, against AI or online. The Germans attack from the south: the pass, then
 * Wysoka hill, then the town.
 */
export function jordanowBattle(): ScenarioDef {
  const J = JORDANOW;
  const de = J.germanBase, pl = J.polishBase, S = J.spawns;
  const rx = jordanowRoadX;
  return {
    id: 'battle-jordanow', title: 'Jordanów', subtitle: 'The Black Brigade on the Wysoka heights', date: '1-2 September 1939',
    mode: 'infantry', map: 'jordanow',
    attacker: DE, playable: [PL, DE],
    timeLimitS: 1200,
    tickets: { [PL]: 200, [DE]: 190 },
    infantry: { [PL]: 18, [DE]: 20 },
    // a clear early-September morning in the hills, a little haze in the valleys
    atmosphere: { ...MORNING, sunElevation: 22, fogDensity: 0.0009, weather: ['clear'] },
    zones: [
      { id: 'pass', name: 'Wysoka pass', x: J.pass.x, z: J.pass.z, radius: 45, captureTime: 45 },
      { id: 'hill', name: 'Wysoka hill', x: J.wysoka.x, z: J.wysoka.z, radius: 45, captureTime: 60 },
      { id: 'town', name: 'Jordanów market square', x: J.market.x, z: J.market.z, radius: 40, captureTime: 60 },
    ],
    spawns: [
      { id: 'de_base', name: 'Assembly area (2nd Panzer Division)', kind: 'base', faction: DE, x: de.x, z: de.z, crate: true },
      { id: 'de_fob', name: 'Below the pass (captured)', kind: 'fob', faction: DE, zone: 'pass', x: S.de_fob.x, z: S.de_fob.z, crate: false },
      { id: 'de_fob2', name: 'North slope of Wysoka (captured)', kind: 'fob', faction: DE, zone: 'hill', x: S.de_fob2.x, z: S.de_fob2.z, crate: false },
      { id: 'pl_base', name: 'Brigade rear (road to Myślenice)', kind: 'base', faction: PL, x: pl.x, z: pl.z, crate: true },
      { id: 'pl_town', name: 'Jordanów station', kind: 'position', faction: PL, zone: 'town', x: S.pl_town.x, z: S.pl_town.z, crate: true },
      { id: 'pl_hill', name: 'Reverse slope of Wysoka', kind: 'position', faction: PL, zone: 'hill', x: S.pl_hill.x, z: S.pl_hill.z, crate: true, classes: [0, 1, 2, 4, 5, 6] },
      { id: 'pl_pass', name: 'Behind the pass', kind: 'position', faction: PL, zone: 'pass', x: S.pl_pass.x, z: S.pl_pass.z, crate: false, classes: [0, 1, 2, 4, 5] },
    ],
    // the 2nd Panzer Division's light tanks and a support tank; the brigade's tank company (Vickers E) and a TKS
    extraTanks: { [DE]: ['pz1b', 'pz2c', 'pz2c', 'pz4c'], [PL]: ['vickers_e', 'tks'] },
    // Parked transport: the motorised brigade's lorries, field car and motorcycles at its rear; the German lorries,
    // staff car and sidecar combinations at the assembly area.
    motorPool: [
      { faction: PL, id: 'pf621', x: rx(pl.z) + 16, z: pl.z - 10, yaw: 0 },
      { faction: PL, id: 'pf621', x: rx(pl.z) + 16, z: pl.z - 20, yaw: 0 },
      { faction: PL, id: 'pf508', x: rx(pl.z) - 16, z: pl.z - 8, yaw: 0 },
      { faction: PL, id: 'sokol1000', x: rx(pl.z) - 16, z: pl.z - 16, yaw: 0 },
      { faction: DE, id: 'opelblitz', x: rx(de.z) + 18, z: de.z + 14, yaw: Math.PI },
      { faction: DE, id: 'opelblitz', x: rx(de.z) + 18, z: de.z + 24, yaw: Math.PI },
      { faction: DE, id: 'horch901', x: rx(de.z) - 16, z: de.z + 8, yaw: Math.PI },
      { faction: DE, id: 'bmwr12', x: rx(de.z) - 16, z: de.z + 18, yaw: Math.PI },
    ],
    briefing: {
      [PL]: 'The 10th Cavalry Brigade of Col. Stanisław Maczek, the only motorised brigade, holds the road from Slovakia. Hold the Wysoka pass, ' +
        'then Wysoka hill, then Jordanów itself. The 37 mm anti-tank guns cover the bends below the pass; our Vickers tanks and the TKS are in reserve. ' +
        'Make them pay for every metre, then fall back in order.',
      [DE]: 'The 2nd Panzer Division attacks north from Slovakia. Take the Wysoka pass, clear the Polish positions on Wysoka hill, ' +
        'then take Jordanów and its market square. The road bends are covered by anti-tank guns and the pass is blocked with felled trees: ' +
        'keep the infantry with the tanks and work round through the fields and the woods.',
    },
    historical:
      'On 1 and 2 September 1939 the Polish 10th Cavalry Brigade, the only motorised large unit of the army, under Col. Stanisław Maczek, ' +
      'held the Wysoka heights and the pass above Jordanów in the Beskid foothills against the German 2nd Panzer Division advancing from Slovakia. ' +
      'Its anti-tank guns and tank company knocked out a number of German tanks in heavy fighting for the Wysoka heights; on the evening of 2 September ' +
      'the brigade withdrew in good order toward Myślenice and fought on as a rearguard. For its black leather coats it became known as the Black Brigade. ' +
      'The town, the pass and Wysoka are modelled on the real places; the layout is simplified.',
  };
}

/**
 * Jordanów, 1-2 September 1939. German batteries and Ju 87s on the objective under attack; the brigade's 75 mm guns on
 * the Germans forming up below it; the town burning after the bombing; the border fighting all round.
 */
export function jordanowEvents(): ScriptedEvent[] {
  const J = JORDANOW;
  const zoneName = (id: string | undefined): string =>
    id === 'hill' ? 'Wysoka hill' : id === 'town' ? 'Jordanów' : 'the pass';
  // the ground the attack must cross to reach the objective now contested (south of it, or east of the hill)
  const approach = (bb: Battle): XZ => {
    const z = bb.mission.activeCapture?.zone?.def;
    if (!z) return { x: J.pass.x, z: J.pass.z + 180 };
    if (z.id === 'hill') return { x: z.x + 120, z: z.z + 140 };
    return { x: z.x, z: z.z + 160 };
  };
  return [
    {
      id: 'opening', at: 4, jitter: 3,
      run: (bb) => bb.say('Radio', side(bb,
        'Panzers on the road from the south! Brigade, hold the pass and Wysoka. Anti-tank guns, wait until they are on the bends.',
        '2nd Panzer Division, attack. Up the road over the Wysoka pass, clear the hill, then on to Jordanów. Expect anti-tank guns.')),
    },
    {
      id: 'recon', at: 45, jitter: 15,
      run: (bb) => bb.say(side(bb, 'Observation post', 'Reconnaissance'), side(bb,
        'Tanks and lorries in the valley below the pass. Infantry spreading out into the fields.',
        'Felled trees across the road below the pass. Trenches on the saddle and on the edge of the wood on Wysoka.')),
    },
    // Jordanów was bombed by the Luftwaffe and parts of it burnt
    { id: 'jordanow-smoke', at: 1, run: (bb) => { smoke(bb, J.market.x + 30, J.market.z + 34, 2); smoke(bb, J.market.x - 40, J.market.z - 30, 1.6); } },
    { id: 'valley-smoke', at: 1, run: (bb) => smoke(bb, -480, 640, 1.6) },
    {
      id: 'de-art', at: 80, repeat: 165, jitter: 60,
      run: (bb) => {
        // the batteries fire on the objective now being attacked
        const z = bb.mission.activeCapture?.zone?.def;
        const name = zoneName(z?.id);
        bb.say('Radio', side(bb, `German artillery on ${name}! Keep down!`, `Our artillery is firing on ${name}.`));
        const t = z ? { x: z.x + 10, z: z.z - 25 } : { x: J.pass.x, z: J.pass.z + 20 };
        barrage(bb, t, 90, 6, 12, null, 22, { firing: DE });
      },
    },
    {
      id: 'pl-art', at: 140, repeat: 210, jitter: 70,
      run: (bb) => {
        bb.say('Radio', side(bb, 'Our seventy-fives are firing on them below the pass!', 'Polish field guns on our approach!'));
        barrage(bb, approach(bb), 80, 5, 8, null, 18, { firing: PL });
      },
    },
    {
      id: 'stuka-raid', at: 380, jitter: 120,
      run: (bb) => {
        const z = bb.mission.activeCapture?.zone?.def;
        const t = z ?? { x: J.wysoka.x + 40, z: J.wysoka.z + 60 };
        const name = zoneName(z?.id);
        bb.say('Radio', side(bb, `Stukas over ${name}! Take cover!`, `Stukas are on the way to ${name}.`));
        raid(bb, DE, 'ju87b1', 3, new Vector3(t.x, 0, t.z), 380, 0, 60, { warn: false });
      },
    },
    {
      id: 'pass-lost', when: (bb) => bb.zoneOwner('pass') === DE,
      run: (bb) => bb.say('Radio', side(bb, 'They are over the pass! Hold Wysoka!', 'The pass is ours. Now clear the hill to the west.')),
    },
    {
      id: 'hill-lost', when: (bb) => bb.zoneOwner('hill') === DE,
      run: (bb) => bb.say('Radio', side(bb, 'Wysoka has fallen. Back to Jordanów, hold the square!', 'Wysoka taken. On to Jordanów.')),
    },
    {
      id: 'maczek', when: (bb) => bb.mission.activeCapture?.zone?.def.id === 'town',
      run: (bb) => bb.say(side(bb, 'Col. Maczek', 'Radio'), side(bb,
        'Brigade to all squadrons: hold the town until the road north is clear. Then we go back in order, not one step sooner.',
        'The Poles are falling back on Jordanów. Their motorised brigade is covering the road north.')),
    },
    { id: 'distant-guns', at: 20, repeat: 30, run: (bb) => distantGuns(bb, rand(bb.rng, 120, 240), rand(bb.rng, 3000, 5000)) },
  ];
}
