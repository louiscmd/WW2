// Story mode: "The September Campaign – Poland 1939". Seven infantry missions in historical order,
// played from the Polish side. The people are fictional; dates, places and events in the historical
// notes are real. Missions that invent an action are labelled as dramatised in the game.
import { campaignSave, saveCampaign } from '../core/settings';
import { Faction } from '../sim/ballistics';
import { Vector3 } from 'three';
import { BZURA, COUNTRYSIDE, KOCK, kockRoadX, MOKRA, mokraRoadX, WARSAW, WESTERPLATTE, WIZNA, wiznaRoadX } from '../sim/terrain';
import { barrage, distantGuns, ScriptedEvent, smoke } from './events';
import { jordanowBattle } from './battles/jordanow';
import { mlawaBattle } from './battles/mlawa';
import { omahaBattle } from './battles/omaha';
import { stalingradBattle } from './battles/stalingrad';
import { tarawaBattle } from './battles/tarawa';
import { alameinBattle } from './battles/alamein';
import { tomaszowBattle } from './battles/tomaszow';
import { AFTERNOON, DAWN, findScenario, OVERCAST, ScenarioDef, SMOKE } from './scenarios';

const PL = Faction.Poland;
const DE = Faction.Germany;

export interface Character {
  id: string;
  name: string;
  role: string;
  bio: string;
}

/** All characters are fictional. */
export const CHARACTERS: Record<string, Character> = {
  sobczak: { id: 'sobczak', name: 'Plut. Henryk Sobczak', role: 'Platoon sergeant, border infantry', bio: 'Thirty-one, a regular from Kalisz. Knows every street of the town his platoon was sent to hold.' },
  mazur: { id: 'mazur', name: 'Sierż. Tadeusz Mazur', role: 'Section leader at the depot', bio: 'Regular NCO, fifteen years in the army. Calm voice, short sentences.' },
  kalinowski: { id: 'kalinowski', name: 'Por. Adam Kalinowski', role: 'Platoon commander', bio: 'Young officer from Kraków. Writes to his mother every evening.' },
  rudnicki: { id: 'rudnicki', name: 'Kpt. Witold Rudnicki', role: 'Rifle company commander', bio: 'Reserve officer, a schoolteacher from Łódź in peacetime. Believes in speed and surprise.' },
  nowicki: { id: 'nowicki', name: 'Kpr. Józef Nowicki', role: 'Machine gunner', bio: 'Railway worker from Kutno, called up in August. Carries the section through the Bzura, the forest and Warsaw.' },
  lis: { id: 'lis', name: 'Zofia Lis', role: 'Volunteer first-aid worker, Warsaw', bio: 'Medical student. Runs a dressing station in a cellar on the avenue.' },
  wrona: { id: 'wrona', name: 'Mjr. Stefan Wrona', role: 'Battalion commander', bio: 'Veteran of 1920. Knows how this ends and fights anyway.' },
};

export interface Line {
  who: string;
  text: string;
}

export interface CampaignMission {
  id: string;
  title: string;
  date: string;
  place: string;
  faction: Faction;
  scenario: ScenarioDef;
  /** Real background, kept to facts. */
  history: string;
  /** Shown when the mission invents people or actions. */
  dramatised: string;
  characters: string[];
  intro: Line[];
  outro: { win: string; lose: string };
}

export const CAMPAIGN_ID = 'september1939';
export const CAMPAIGN_TITLE = 'The September Campaign – Poland 1939';

/** Radio line from a character (by id) as a timed or conditional event. */
const say = (id: string, who: string, text: string, at?: number, when?: ScriptedEvent['when']): ScriptedEvent => ({
  id, at, when, run: (b) => b.say(CHARACTERS[who]?.name ?? who, text),
});


function make(base: string, over: Partial<ScenarioDef> & { id: string }): ScenarioDef {
  return { ...findScenario(base), ...over, campaign: { id: CAMPAIGN_ID, mission: over.id } };
}

// ---------------------------------------------------------------------------------------------
const W = WESTERPLATTE;
const B = BZURA;
const K = KOCK;
const A = WARSAW;
const T = COUNTRYSIDE.town;

export const MISSIONS: CampaignMission[] = [
  {
    id: 'first-day',
    title: 'First Day',
    date: '1 September 1939',
    place: 'A railway town behind the western border',
    faction: PL,
    characters: ['sobczak', 'nowicki'],
    history:
      'At dawn on 1 September 1939 German forces crossed the Polish border along its whole length, without a declaration of war. ' +
      'From the first hours the Luftwaffe bombed railway lines, junctions, bridges and towns behind the front; the town of Wieluń was bombed at about 04:40. ' +
      'Polish infantry divisions fought delaying actions in the border zone and were then ordered back to the main defensive positions.',
    dramatised: 'Fictional town and characters. The mission compresses a delaying action at a railway town on the first day; the German attack across the border and the air raids on towns and railways are historical.',
    intro: [
      { who: 'sobczak', text: 'Every supply train for the division comes through that station. We hold the town until the last one is out. Then, and only then, we go.' },
      { who: 'nowicki', text: 'Aircraft over the junction, Sergeant. If they come down on us, into the cellars, then straight back to the windows.' },
    ],
    outro: {
      win: 'The last train leaves under fire and the platoon slips out east at dusk, as ordered. Within days the whole army is falling back from the border.',
      lose: 'The station falls before the trains are out. Try again.',
    },
    scenario: make('intercept', {
      id: 'first-day', title: 'First Day', subtitle: 'Hold the railway town', date: '1 September 1939', mode: 'infantry',
      attacker: DE, playable: [PL], timeLimitS: 720, baseEvents: false, motorPool: [], convoys: [],
      tickets: { [PL]: 80, [DE]: 110 },
      infantry: { [PL]: 14, [DE]: 18 },
      // a Panzer IV supports the attack on the town (its 7.5 cm HE breaches the houses the defenders hold)
      extraTanks: { [DE]: ['pz4c'] },
      atmosphere: DAWN,
      briefing: {
        [PL]: 'Hold the west end of the town, the church square and the railway station until the last train has left. Use the houses: walls stop rifle bullets, windows do not.',
      },
      historical: 'The border battles of 1 September 1939 and the bombing of towns and railways behind the front are historical; this town is not a real place.',
      navArea: { minX: T.x - 900, maxX: T.x + 500, minZ: T.z - 450, maxZ: T.z + 700 },
      zones: [
        { id: 'west', name: 'West end of the town', x: T.x - 216, z: T.z + 21, radius: 32, captureTime: 30 },
        { id: 'church', name: 'Church square', x: T.x, z: T.z + 34, radius: 36, captureTime: 35 },
        { id: 'station', name: 'Railway station', x: T.x + 40, z: T.z + 398, radius: 40, captureTime: 45 },
      ],
      spawns: [
        { id: 'pl_yard', name: 'Goods yard (main base)', kind: 'base', faction: PL, x: T.x + 152, z: T.z + 352, crate: true },
        { id: 'pl_church', name: 'Church square', kind: 'position', faction: PL, zone: 'church', x: T.x + 24, z: T.z + 63, crate: true },
        { id: 'pl_west', name: 'West end houses', kind: 'position', faction: PL, zone: 'west', x: T.x - 168, z: T.z + 63, crate: false, classes: [0, 1, 2, 4] },
        { id: 'de_fields', name: 'Farmstead west of the town (assembly area)', kind: 'base', faction: DE, x: T.x - 406, z: T.z + 46, crate: true },
        { id: 'de_west', name: 'West end (captured)', kind: 'fob', faction: DE, zone: 'west', x: T.x - 260, z: T.z + 105, crate: false, classes: [0, 1, 2] },
      ],
      extraEvents: [
        say('fd-1', 'sobczak', 'Section to the west end. Cellars and upper windows. Nobody fires until I do.', 4),
        {
          id: 'fd-raid-1', at: 22, jitter: 15,
          run: (b) => {
            b.say(CHARACTERS.nowicki.name, 'Aircraft! Dive bombers coming in!');
            b.airRaid(DE, 'ju87b1', 3, new Vector3(T.x + 40, 0, T.z + 420), 420);
          },
        },
        { id: 'fd-smoke', at: 70, run: (b) => smoke(b, T.x + 30, T.z + 430, 2) },
        say('fd-2', 'nowicki', 'Infantry in the fields to the west! Two groups and a machine gun.', 85),
        say('fd-3', 'sobczak', 'West end is lost! Back to the church square. Keep them in the street.', undefined, (b) => b.zoneOwner('west') === DE),
        {
          id: 'fd-guns', at: 160, repeat: 140,
          run: (b) => {
            const z = b.mission.activeCapture?.zone?.def;
            if (!z) return;
            b.say('Radio', `German guns firing near ${z.name}!`);
            barrage(b, z, z.radius + 25, 4, 6, null, 16);
          },
        },
        {
          id: 'fd-raid-2', at: 360, jitter: 60,
          run: (b) => {
            b.say(CHARACTERS.sobczak.name, 'Stukas again! Down!');
            b.airRaid(DE, 'ju87b1', 3, new Vector3(T.x, 0, T.z + 30), 420);
          },
        },
        say('fd-4', 'sobczak', 'The second train is out. One more. Hold them!', 420),
        say('fd-5', 'nowicki', 'Last train is moving! A few more minutes and we can go.', 620),
        { id: 'fd-distant', at: 10, repeat: 40, run: (b) => distantGuns(b, 250 + b.rng.range(0, 40), 5000) },
      ],
    }),
  },
  {
    id: 'westerplatte',
    title: 'Westerplatte',
    date: '1 September 1939, 04:45',
    place: 'Military Transit Depot, Free City of Danzig',
    faction: PL,
    characters: ['kalinowski', 'mazur'],
    history:
      'The Polish Military Transit Depot on the Westerplatte peninsula in the Free City of Danzig had a garrison of about two hundred men. ' +
      'At about 04:45 on 1 September 1939 the old German battleship Schleswig-Holstein opened fire on it, among the first shots of the Second World War. ' +
      'The garrison held out for seven days against naval gunfire, artillery, dive bombers and repeated assaults, and surrendered on 7 September.',
    dramatised: 'Fictional characters. The depot is inspired by, not a survey of, the real site, and several days are compressed into one mission.',
    intro: [
      { who: 'kalinowski', text: 'The ship has been lying in the canal for a week. If it starts, it starts at dawn. Every man at his post.' },
      { who: 'mazur', text: 'Guardhouses first, then the barracks. Nobody falls back without an order. Hold until relieved.' },
    ],
    outro: {
      win: 'The first assaults break down in front of the guardhouses. The real garrison held Westerplatte until 7 September, when, with its wounded untended and supplies gone, it surrendered.',
      lose: 'The line breaks. History went differently: the garrison held for seven days. Try again.',
    },
    scenario: make('westerplatte', {
      id: 'westerplatte', timeLimitS: 720, playable: [PL],
      tickets: { [PL]: 90, [DE]: 120 },
      extraEvents: [
        say('wp-1', 'kalinowski', 'Everyone to his post! They are shelling the gate!', 9),
        say('wp-2', 'mazur', 'Here they come, south of the wall. Wait for them. Short bursts.', 75),
        say('wp-3', 'mazur', 'Gate is lost! Back to Guardhouse One, keep firing as you go!', undefined, (b) => b.zoneOwner('gate') === DE),
        say('wp-4', 'kalinowski', 'Medic to the barracks! Get the wounded into the cellar.', 320),
        say('wp-5', 'mazur', 'They are pulling back to reorganise. Ammunition forward, now.', 560),
      ],
    }),
  },
  {
    id: 'railway-gate',
    title: 'Railway Gate',
    date: '1 September 1939, afternoon',
    place: 'Westerplatte',
    faction: PL,
    characters: ['mazur', 'kalinowski'],
    history:
      'The first German assault on the morning of 1 September came in through the railway gate area in the depot wall and was repulsed with heavy losses. ' +
      'Throughout the siege the defenders held their outposts and guardhouses as long as they could and fought small actions around them.',
    dramatised: 'Dramatised: this counter-attack to clear the railway gate is invented for the game.',
    intro: [
      { who: 'kalinowski', text: 'They have a machine gun dug in at the railway gate. From there they can see straight into Guardhouse One.' },
      { who: 'mazur', text: 'We go along the embankment and through the trees, two groups, one fires while the other moves. Grenades at the end.' },
    ],
    outro: {
      win: 'The gate is clear and the machine gun silent. For tonight, the depot is whole again.',
      lose: 'The attack stalls in the open. Pull back, reorganise and go again.',
    },
    scenario: make('westerplatte', {
      id: 'railway-gate', title: 'Railway Gate', subtitle: 'Counter-attack at the gate', date: '1 September 1939',
      attacker: PL, playable: [PL], timeLimitS: 600,
      tickets: { [PL]: 60, [DE]: 50 },
      infantry: { [PL]: 14, [DE]: 10 },
      atmosphere: AFTERNOON,
      zones: [{ id: 'gate', name: 'Railway Gate', x: W.gate.x, z: W.gate.z - 15, radius: 22, captureTime: 25 }],
      baseEvents: false,
      extraEvents: [
        say('rg-1', 'mazur', 'First group, to the embankment. Second group, cover them. Go!', 6),
        say('rg-2', 'kalinowski', 'Machine gun on the left of the gate! Keep its head down!', 60),
        say('rg-3', 'mazur', 'Grenades! Then in, all of you!', undefined, (b) => b.soldiers.some((s) => s.faction === PL && s.alive && Math.hypot(s.pos.x - W.gate.x, s.pos.z - W.gate.z) < 50)),
        { id: 'rg-distant', at: 15, repeat: 35, run: (b) => distantGuns(b, 200, 3000) },
        { id: 'rg-guns', at: 20, repeat: 40, run: (b) => barrage(b, { x: W.guardhouse1.x, z: W.guardhouse1.z - 40 }, 60, 2, 6, null, 6) },
      ],
    }),
  },
  {
    id: 'bzura',
    title: 'Bzura',
    date: '9 September 1939',
    place: 'The Bzura river, west of Warsaw',
    faction: PL,
    characters: ['rudnicki', 'nowicki'],
    history:
      'On 9 September 1939 the Polish Armies Poznań and Pomorze attacked southwards across the Bzura into the flank of the German 8th Army marching on Warsaw. ' +
      'The Battle of the Bzura, which lasted until 22 September, was the largest battle of the campaign. The first days brought real gains before German forces, ' +
      'including armour and aircraft turned back from the drive on Warsaw, encircled the Polish armies.',
    dramatised: 'Fictional characters, bridge and village. The counter-offensive across the Bzura is historical.',
    intro: [
      { who: 'rudnicki', text: 'For the first time in nine days we are attacking. Our guns open first; we go in behind them. The bridge, then the village.' },
      { who: 'nowicki', text: 'I will set the gun up on the bank by the bridge. When they put their heads up, I keep them down. You run.' },
    ],
    outro: {
      win: 'The village is ours and the bridge holds. For a few days the whole German front on the Bzura is in trouble.',
      lose: 'The attack bogs down at the river. Regroup and try again.',
    },
    scenario: make('bzura', {
      id: 'bzura', title: 'Bzura', subtitle: 'Counter-attack across the river', mode: 'infantry', playable: [PL], timeLimitS: 900,
      motorPool: [], convoys: [], baseEvents: false,
      tickets: { [PL]: 110, [DE]: 80 },
      infantry: { [PL]: 18, [DE]: 14 },
      briefing: {
        [PL]: 'Cross the Bzura bridge behind the artillery and take the village beyond it. Move by bounds along the hedges; the open fields by the river are covered by machine guns.',
      },
      spawns: findScenario('bzura').spawns.map((sp) => ({ ...sp, vehicles: undefined })),
      extraEvents: [
        { id: 'bz-0', at: 1, run: (b) => b.say('Radio', 'The counter-offensive across the Bzura has begun. Take the bridge, then the village.') },
        {
          id: 'bz-art', at: 3,
          run: (b) => {
            b.say(CHARACTERS.rudnicki.name, 'Our guns! Heads down, then forward on the whistle.');
            barrage(b, { x: B.bridge.x, z: B.bridge.z + 60 }, 60, 6, 10, null, 18);
            barrage(b, B.village, 70, 6, 10, null, 24);
          },
        },
        say('bz-1', 'rudnicki', 'Company, advance! Platoon by platoon, use the hedges.', 26),
        say('bz-2', 'nowicki', 'Machine gun in the house by the bridge, far bank! I have him, go now!', 75),
        say('bz-3', 'rudnicki', 'Bridge taken! Second platoon across, on to the village!', undefined, (b) => b.zoneOwner('bridge') === PL),
        {
          id: 'bz-mortars', at: 140, repeat: 110,
          run: (b) => {
            const z = b.mission.activeCapture?.zone?.def;
            if (!z) return;
            b.say('Radio', 'Mortars! Keep moving, do not bunch up!');
            barrage(b, z, z.radius + 30, 4, 3, null, 12);
          },
        },
        { id: 'bz-distant', at: 10, repeat: 35, run: (b) => distantGuns(b, Math.random() * 360, 4000) },
      ],
    }),
  },
  {
    id: 'retreat',
    title: 'Retreat',
    date: '16 September 1939',
    place: 'The Bzura crossings',
    faction: PL,
    characters: ['nowicki', 'rudnicki'],
    history:
      'By mid-September the Polish armies on the Bzura were encircled. Part of them broke out eastwards through the Kampinos Forest and reached Warsaw and Modlin ' +
      'between 17 and 21 September; many others were destroyed or taken prisoner.',
    dramatised: 'Dramatised composite of the rearguard actions during the withdrawal. This bridge and this convoy are invented.',
    intro: [
      { who: 'rudnicki', text: 'Orders: the army goes east through the forest, to Warsaw. The last column crosses here.' },
      { who: 'nowicki', text: 'Then we hold the bridge until the lorries are over. Do not let them get at the lorries.' },
    ],
    outro: {
      win: 'The last lorries cross the bridge and vanish into the forest. Nowicki\'s section follows them. Warsaw is three days away.',
      lose: 'The column is cut off at the bridge. Try again.',
    },
    scenario: make('bzura', {
      id: 'retreat', title: 'Retreat', subtitle: 'Hold the crossing', date: '16 September 1939', mode: 'infantry',
      attacker: DE, playable: [PL], timeLimitS: 600,
      tickets: { [PL]: 70, [DE]: 110 },
      infantry: { [PL]: 12, [DE]: 16 },
      atmosphere: OVERCAST,
      zones: [{ id: 'bridge', name: 'Bzura Bridge', x: B.bridge.x, z: B.bridge.z - 30, radius: 30, captureTime: 30 }],
      extraTanks: { [DE]: ['pz2c', 'pz4c'] },
      protect: [{ id: 'convoy', label: 'Get the column across: lose no more than 2 lorries', side: PL, maxLosses: 2 }],
      motorPool: [],
      convoys: [{ faction: PL, ids: ['pf621', 'pf621', 'pf621', 'pf621'], route: [{ x: 40, z: 250 }, { x: 20, z: 120 }, { x: 0, z: 40 }, { x: 0, z: -60 }, { x: -40, z: -600 }, { x: -60, z: -1100 }], cargo: 0, kmh: 24, tag: 'convoy' }],
      baseEvents: false,
      extraEvents: [
        say('rt-1', 'nowicki', 'Lorries coming up from the village. Cover the road!', 5),
        say('rt-2', 'rudnicki', 'German tanks behind the village. Anti-tank rifles to the bridge!', 90),
        say('rt-3', 'nowicki', 'Last lorry is over! Now we go too, one group at a time.', undefined, (b) => b.vehicles.filter((v) => v.tag === 'convoy' && v.alive).every((v) => v.pos.z < -200)),
        { id: 'rt-distant', at: 10, repeat: 30, run: (b) => distantGuns(b, Math.random() * 360, 3500) },
        { id: 'rt-art', at: 120, repeat: 150, run: (b) => barrage(b, { x: 0, z: -80 }, 80, 4, 12, null, 15) },
      ],
    }),
  },
  {
    id: 'warsaw',
    title: 'Defend Warsaw',
    date: 'Late September 1939',
    place: 'Warsaw, western districts',
    faction: PL,
    characters: ['nowicki', 'lis'],
    history:
      'German troops reached Warsaw on 8 September. On 8 and 9 September an attack by the 4th Panzer Division into the western districts was beaten back by ' +
      'soldiers and civilians fighting from barricades. The city was then besieged and bombarded from the air and by artillery, most heavily on 25 September. ' +
      'Warsaw capitulated on 28 September 1939.',
    dramatised: 'Dramatised: fictional characters and an invented street plan. The defence of the western districts and the barricades are historical.',
    intro: [
      { who: 'nowicki', text: 'We came through the forest to fight in the streets. The barricade on the avenue is ours. Behind it, the square and the tram depot.' },
      { who: 'lis', text: 'My dressing station is in the cellar by the square. Bring the wounded there. Do not let them reach it.' },
    ],
    outro: {
      win: 'The attack dies at the barricades. The city held out until 28 September, when, without water, food or ammunition and with thousands of civilians dead, it capitulated.',
      lose: 'The tanks are through to the square. Try again.',
    },
    scenario: make('westerplatte', {
      id: 'warsaw', title: 'Defend Warsaw', subtitle: 'Barricades in the western districts', date: 'Late September 1939', map: 'warsaw',
      mode: 'infantry', attacker: DE, playable: [PL], timeLimitS: 840,
      tickets: { [PL]: 90, [DE]: 130 },
      infantry: { [PL]: 16, [DE]: 18 },
      atmosphere: SMOKE,
      zones: [
        { id: 'barricade', name: 'Avenue barricade', x: A.barricade.x + 10, z: A.barricade.z, radius: 26, captureTime: 30 },
        { id: 'square', name: 'The square', x: A.square.x, z: A.square.z, radius: 38, captureTime: 35 },
        { id: 'depot', name: 'Tram depot', x: A.depot.x, z: A.depot.z, radius: 34, captureTime: 40 },
      ],
      spawns: [
        { id: 'pl_city', name: 'City centre (main base)', kind: 'base', faction: PL, x: A.polishBase.x, z: A.polishBase.z, crate: true },
        { id: 'pl_depot', name: 'Tram depot', kind: 'position', faction: PL, zone: 'depot', x: A.depot.x - 20, z: A.depot.z + 40, crate: true },
        { id: 'pl_square', name: 'Dressing station by the square', kind: 'position', faction: PL, zone: 'square', x: A.square.x + 50, z: A.square.z + 40, crate: true },
        { id: 'pl_barricade', name: 'Behind the avenue barricade', kind: 'position', faction: PL, zone: 'barricade', x: A.barricade.x + 45, z: A.barricade.z + 20, crate: true, classes: [0, 1, 2, 5, 6] },
        { id: 'de_west', name: 'Allotments (assembly area)', kind: 'base', faction: DE, x: A.germanBase.x, z: A.germanBase.z, crate: true },
        { id: 'de_barricade', name: 'Captured barricade', kind: 'fob', faction: DE, zone: 'barricade', x: A.barricade.x - 30, z: A.barricade.z + 30, crate: false },
        { id: 'de_square', name: 'Square (west side)', kind: 'position', faction: DE, zone: 'square', x: A.square.x - 60, z: A.square.z + 50, crate: false },
      ],
      extraTanks: { [DE]: ['pz1b', 'pz2c', 'pz4c'] },
      baseEvents: false,
      extraEvents: [
        say('wa-1', 'nowicki', 'Tanks on the avenue! Anti-tank rifles to the barricade, aim for the sides!', 15),
        say('wa-2', 'lis', 'Three wounded here already. Keep them away from the square!', 200),
        say('wa-3', 'nowicki', 'Barricade lost! Back to the square, every house is a fort!', undefined, (b) => b.zoneOwner('barricade') === DE),
        { id: 'wa-shell', at: 40, repeat: 70, run: (b) => { const z = b.mission.activeCapture?.zone?.def; if (z) barrage(b, { x: z.x + 120, z: z.z }, 120, 3, 14, null, 10); } },
        { id: 'wa-smoke', at: 1, run: (b) => { for (const [x, z] of [[-200, -260], [300, 200], [-60, 330], [480, -330], [900, 100]]) smoke(b, x, z, 2.5); } },
        { id: 'wa-guns', at: 10, repeat: 25, run: (b) => distantGuns(b, 240 + Math.random() * 80, 2500) },
      ],
    }),
  },
  {
    id: 'kock',
    title: 'Last Resistance',
    date: '2-5 October 1939',
    place: 'Near Kock, Lublin region',
    faction: PL,
    characters: ['wrona', 'nowicki'],
    history:
      'The Independent Operational Group "Polesie" under General Franciszek Kleeberg fought the last battle of the campaign near Kock from 2 to 5 October 1939. ' +
      'Undefeated in the field but out of ammunition and food, it capitulated on 6 October, the last large Polish formation to lay down its arms.',
    dramatised: 'Dramatised: fictional characters and a fictional village, modelled on the villages round Kock where the fighting took place (timber cottages gable-end to the street, a church on a rise, loess gullies). The battle and the capitulation are historical.',
    intro: [
      { who: 'wrona', text: 'Warsaw has fallen and Modlin too. We are the last ones still fighting. Hold the farms, the church and the village.' },
      { who: 'nowicki', text: 'Forty rounds a man, Major. We make every one count.' },
    ],
    outro: {
      win: 'The last German attack is beaten off. On 6 October, with no ammunition left, the group capitulated. The campaign was over. The war was not: Polish soldiers fought on in France, Britain, Norway, North Africa, Italy and at home until 1945.',
      lose: 'The village falls. Try again.',
    },
    scenario: make('bzura', {
      id: 'kock', title: 'Last Resistance', subtitle: 'The last battle', date: '2-5 October 1939', mode: 'infantry',
      map: 'kock',
      attacker: DE, playable: [PL], timeLimitS: 900,
      tickets: { [PL]: 70, [DE]: 120 },
      infantry: { [PL]: 14, [DE]: 18 },
      atmosphere: OVERCAST,
      zones: [
        { id: 'farms', name: 'North farms', x: K.northFarms.x, z: K.northFarms.z - 8, radius: 38, captureTime: 30 },
        { id: 'church', name: 'Church and churchyard', x: K.church.x - 4, z: K.church.z, radius: 34, captureTime: 40 },
        { id: 'village', name: 'Village', x: K.village.x, z: K.village.z, radius: 45, captureTime: 40 },
      ],
      spawns: [
        { id: 'pl_hq', name: 'Group headquarters (farm, south)', kind: 'base', faction: PL, x: K.polishBase.x, z: K.polishBase.z, crate: true },
        { id: 'pl_village', name: 'Village street', kind: 'village', faction: PL, zone: 'village', x: kockRoadX(230) + 3, z: 230, crate: true },
        { id: 'pl_church', name: 'Behind the church', kind: 'position', faction: PL, zone: 'church', x: K.church.x + 14, z: K.church.z + 18, crate: true },
        { id: 'pl_farms', name: 'North farms', kind: 'position', faction: PL, zone: 'farms', x: K.northFarms.x - 2, z: K.northFarms.z + 34, crate: false },
        { id: 'de_north', name: 'Assembly area (forest edge)', kind: 'base', faction: DE, x: K.germanBase.x, z: K.germanBase.z, crate: true },
        { id: 'de_gully', name: 'Sunken lane (west)', kind: 'fob', faction: DE, x: -196, z: -110, crate: false },
        { id: 'de_farms', name: 'Captured farms', kind: 'fob', faction: DE, zone: 'farms', x: K.northFarms.x + 4, z: K.northFarms.z - 30, crate: false },
      ],
      motorPool: [
        { faction: PL, id: 'pf621', x: kockRoadX(K.polishBase.z) + 14, z: K.polishBase.z + 12, yaw: 0 },
        { faction: PL, id: 'pf508', x: kockRoadX(K.polishBase.z) + 14, z: K.polishBase.z + 24, yaw: 0 },
        { faction: DE, id: 'opelblitz', x: K.germanBase.x + 30, z: K.germanBase.z - 30, yaw: Math.PI },
        { faction: DE, id: 'horch901', x: K.germanBase.x + 40, z: K.germanBase.z + 2, yaw: Math.PI },
        { faction: DE, id: 'bmwr12', x: K.germanBase.x - 14, z: K.germanBase.z + 12, yaw: Math.PI },
      ],
      convoys: [],
      // No German tanks: the XIV Motorized Corps' 13th and 29th Motorized Divisions had no tank units of their
      // own (armoured cars in their reconnaissance battalions), and two tanks against riflemen with no
      // anti-tank weapon decided the battle in the first minute.
      extraTanks: {},
      baseEvents: false,
      extraEvents: [
        say('kk-1', 'wrona', 'They are coming down the sunken lane from the forest again. Let them get close.', 6),
        say('kk-2', 'nowicki', 'Ammunition is running low! Take it from the crates, take it from the fallen.', 240),
        say('kk-3', 'wrona', 'The farms are lost. Back to the trench, the churchyard wall and the houses. This is where we stop them.', undefined, (b) => b.zoneOwner('farms') === DE),
        say('kk-4', 'nowicki', 'They are in the churchyard! Hold the village street, every house.', undefined, (b) => b.zoneOwner('church') === DE),
        { id: 'kk-smoke', at: 1, run: (b) => { smoke(b, kockRoadX(108) + 16, 108, 2); smoke(b, kockRoadX(-20) - 16, -20, 1.6); smoke(b, K.northFarms.x + 18, K.northFarms.z - 10, 1.4); } },
        { id: 'kk-art', at: 60, repeat: 110, run: (b) => barrage(b, { x: kockRoadX(-40), z: -40 }, 90, 3, 12, null, 12) },
      ],
    }),
  },
];

// The scenario's own texts follow the mission's.
for (const m of MISSIONS) {
  m.scenario.historical = m.history;
  m.scenario.briefing = { [PL]: m.intro.map((l) => `${CHARACTERS[l.who]?.name ?? l.who}: ${l.text}`).join(' '), [DE]: '' };
}

// ---------------------------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------------------------
export function completed(): string[] {
  return campaignSave.completed[CAMPAIGN_ID] ?? [];
}

export function isUnlocked(i: number): boolean {
  return i === 0 || completed().includes(MISSIONS[i - 1].id);
}

export function markCompleted(id: string): void {
  const list = completed();
  if (!list.includes(id)) campaignSave.completed[CAMPAIGN_ID] = [...list, id];
  campaignSave.lastPlayed = id;
  saveCampaign();
}

export const findMission = (id: string): CampaignMission | undefined => MISSIONS.find((m) => m.id === id);

// ---------------------------------------------------------------------------------------------
// Battle Mode versions of the story maps: the same terrain, positions and objectives, playable
// from either side against AI (and online), without the story characters' radio lines.
// ---------------------------------------------------------------------------------------------
const AMBIENT = /-(shell|smoke|guns|art|distant|mortars)$/;

function asBattle(missionId: string, over: Partial<ScenarioDef> & { id: string; title: string; subtitle: string; briefing: Record<number, string> }): ScenarioDef {
  const sc = findMission(missionId)!.scenario;
  return {
    ...sc,
    playable: [PL, DE],
    campaign: undefined,
    extraEvents: (sc.extraEvents ?? []).filter((e) => AMBIENT.test(e.id)),
    ...over,
  };
}

const raid = (id: string, at: number, x: number, z: number, text: string): ScriptedEvent => ({
  id, at, jitter: Math.min(60, at * 0.5), run: (b) => {
    b.say('Radio', text);
    b.airRaid(DE, 'ju87b1', 3, new Vector3(x, 0, z), 420);
  },
});

/**
 * ENGINE TEST, not a real battle: United States against Germany on the Railway Town map, to check the nations-per-side
 * engine (names, ranks, uniforms, kit, HUD labels) before the Omaha Beach map exists. Hidden from the menus except in
 * a development build. The US look and weapons are placeholders (TODO parts 2 and 3).
 */
export function omahaTestBattle(): ScenarioDef {
  return asBattle('first-day', {
    id: 'battle-omaha-test', title: 'TEST: US vs Germany', subtitle: 'Engine test for Omaha Beach (Railway Town map)',
    date: '6 June 1944 (test)',
    test: true,
    nations: { [PL]: 'US', [DE]: 'DE' },
    timeLimitS: 1200,
    // the map's own attack direction (Germans from the west) is kept: the test checks the engine, not the history
    // no 1939 vehicles, scripted Stuka raids or story radio here
    extraTanks: {}, motorPool: [], convoys: [], extraEvents: [], baseEvents: false,
    historical: 'Engine test only: the US 1st and 29th Infantry Divisions landed on Omaha Beach on 6 June 1944. The real map, US soldiers and weapons come next.',
    briefing: {
      [PL]: 'TEST. US Army against the Wehrmacht on a stand-in map. Hold the west end of the town, the church square and the railway station.',
      [DE]: 'TEST. Take the town from the Americans: the west end, the church square, then the railway station.',
    },
  });
}

/** Story maps playable in Battle Mode (Infantry). */
export function battleModeScenarios(): ScenarioDef[] {
  return [
    asBattle('first-day', {
      id: 'battle-railway-town', title: 'The Railway Town', subtitle: 'Border battle for a railway junction',
      // 20 minutes for three objectives in turn (the story mission keeps 12: there the player defends). In the
      // AI test the German assault took the west end after 9.5 minutes, so 12 left no time for the rest.
      timeLimitS: 1200,
      historical: 'On 1 September 1939 German forces attacked along the whole border and the Luftwaffe bombed railways and towns behind it. The town is fictional.',
      briefing: {
        [PL]: 'Hold the west end of the town, the church square and the railway station. Fight from the houses: walls stop rifle bullets, windows do not.',
        [DE]: 'Take the town from the west: the first houses, the church square, then the railway station. Dive bombers will hit the station before you arrive.',
      },
      // Parked transport at both main bases (enterable): German trucks, a staff car and sidecar
      // combinations in the farmyard west of the town; Polish lorry, field car and motorcycles in the goods yard.
      motorPool: [
        { faction: DE, id: 'opelblitz', x: T.x - 450, z: T.z + 12, yaw: -Math.PI / 2 },
        { faction: DE, id: 'opelblitz', x: T.x - 450, z: T.z + 5, yaw: -Math.PI / 2 },
        { faction: DE, id: 'horch901', x: T.x - 428, z: T.z + 10, yaw: -Math.PI / 2 },
        { faction: DE, id: 'bmwr12', x: T.x - 420, z: T.z + 12, yaw: -Math.PI / 2 },
        { faction: DE, id: 'bmwr12', x: T.x - 420, z: T.z + 7, yaw: -Math.PI / 2 },
        { faction: PL, id: 'pf621', x: T.x + 120, z: T.z + 355, yaw: Math.PI / 2 },
        { faction: PL, id: 'pf508', x: T.x + 120, z: T.z + 363, yaw: Math.PI / 2 },
        { faction: PL, id: 'sokol1000', x: T.x + 128, z: T.z + 350, yaw: Math.PI / 2 },
        { faction: PL, id: 'sokol1000', x: T.x + 128, z: T.z + 346, yaw: Math.PI / 2 },
      ],
      extraEvents: [
        raid('bt-raid-1', 25, T.x + 40, T.z + 420, 'Dive bombers overhead!'),
        raid('bt-raid-2', 380, T.x, T.z + 30, 'Stukas again! Take cover!'),
        ...(findMission('first-day')!.scenario.extraEvents ?? []).filter((e) => AMBIENT.test(e.id)),
      ],
    }),
    asBattle('bzura', {
      id: 'battle-bzura-crossing', title: 'Bzura: Across the River', subtitle: 'Infantry assault on the bridge and the village',
      historical: 'The Polish counter-offensive on the Bzura (9-22 September 1939) was the largest battle of the campaign. Bridge and village are fictional.',
      briefing: {
        [PL]: 'Cross the Bzura bridge behind the artillery and take the village. Move by bounds along the hedges; the river meadows are covered by machine guns.',
        [DE]: 'Polish infantry is attacking across the Bzura. Hold the bridge and the village. Sandbags and houses are your cover; the open meadows are theirs to cross.',
      },
      // Parked transport: Polish lorries, field car and motorcycles at the farm north of the river;
      // German lorry, staff car and sidecar combinations in the farmyard behind the village.
      motorPool: [
        { faction: PL, id: 'pf621', x: B.polishBase.x + 30, z: B.polishBase.z - 10, yaw: Math.PI },
        { faction: PL, id: 'pf621', x: B.polishBase.x + 38, z: B.polishBase.z - 10, yaw: Math.PI },
        { faction: PL, id: 'pf508', x: B.polishBase.x - 22, z: B.polishBase.z + 4, yaw: Math.PI },
        { faction: PL, id: 'sokol1000', x: B.polishBase.x - 32, z: B.polishBase.z + 2, yaw: Math.PI },
        { faction: DE, id: 'opelblitz', x: B.germanBase.x + 30, z: B.germanBase.z + 14, yaw: 0 },
        { faction: DE, id: 'horch901', x: B.germanBase.x - 18, z: B.germanBase.z + 10, yaw: 0 },
        { faction: DE, id: 'bmwr12', x: B.germanBase.x - 30, z: B.germanBase.z + 4, yaw: 0 },
        { faction: DE, id: 'bmwr12', x: B.germanBase.x - 36, z: B.germanBase.z + 4, yaw: 0 },
      ],
      extraEvents: [
        {
          id: 'bt-art', at: 3, run: (b) => {
            b.say('Radio', 'Polish artillery on the bridge and the village!');
            barrage(b, { x: B.bridge.x, z: B.bridge.z + 60 }, 60, 6, 10, null, 18);
            barrage(b, B.village, 70, 6, 10, null, 24);
          },
        },
        ...(findMission('bzura')!.scenario.extraEvents ?? []).filter((e) => AMBIENT.test(e.id)),
      ],
    }),
    asBattle('warsaw', {
      id: 'battle-warsaw', title: 'Warsaw Barricades', subtitle: 'Street fighting in the western districts',
      // Parked transport: the Polish garrison's lorries, field cars and motorcycles inside the barracks
      // compound; German lorries, staff car and sidecar combinations in the allotments.
      motorPool: [
        { faction: PL, id: 'pf621', x: WARSAW.polishBase.x + 40, z: WARSAW.polishBase.z - 75, yaw: -Math.PI / 2 },
        { faction: PL, id: 'pf621', x: WARSAW.polishBase.x + 48, z: WARSAW.polishBase.z - 75, yaw: -Math.PI / 2 },
        { faction: PL, id: 'pf508', x: WARSAW.polishBase.x + 56, z: WARSAW.polishBase.z - 75, yaw: -Math.PI / 2 },
        { faction: PL, id: 'sokol1000', x: WARSAW.polishBase.x - 10, z: WARSAW.polishBase.z + 40, yaw: Math.PI / 2 },
        { faction: PL, id: 'sokol600', x: WARSAW.polishBase.x - 10, z: WARSAW.polishBase.z + 46, yaw: Math.PI / 2 },
        { faction: DE, id: 'opelblitz', x: WARSAW.germanBase.x + 10, z: WARSAW.germanBase.z + 50, yaw: -Math.PI / 2 },
        { faction: DE, id: 'opelblitz', x: WARSAW.germanBase.x + 10, z: WARSAW.germanBase.z + 58, yaw: -Math.PI / 2 },
        { faction: DE, id: 'horch901', x: WARSAW.germanBase.x - 4, z: WARSAW.germanBase.z - 40, yaw: -Math.PI / 2 },
        { faction: DE, id: 'bmwr12', x: WARSAW.germanBase.x + 2, z: WARSAW.germanBase.z - 50, yaw: -Math.PI / 2 },
      ],
      historical: 'In September 1939 German attacks into the western districts of Warsaw were beaten back at barricades; the city capitulated on 28 September. The street plan is fictional.',
      briefing: {
        [PL]: 'Hold the avenue barricade, the square and the tram depot. Use the cellars and upper floors; let the tanks come into the streets where they cannot see.',
        [DE]: 'Break through the barricade on the avenue, then take the square and the tram depot. Keep the infantry close to the tanks.',
      },
    }),
    asBattle('kock', {
      id: 'battle-last-resistance', title: 'Last Resistance', subtitle: 'Holding the village to the end',
      historical: 'The last battle of the campaign was fought near Kock from 2 to 5 October 1939, in and around villages such as Serokomla, Wola Gułowska and Krasnówka. This village is fictional, modelled on them.',
      briefing: {
        [PL]: 'Hold the farms at the mouth of the sunken lane, then the church and the village, against the German attack from the forest to the north.',
        [DE]: 'Come down the sunken lanes from the forest, take the farms, the walled churchyard and the village. Expect a stubborn defence from the trench, the wall and the houses.',
      },
    }),
    mokraBattle(),
    wiznaBattle(),
    jordanowBattle(),
    mlawaBattle(),
    tomaszowBattle(),
    omahaBattle(),
    stalingradBattle(),
    omahaTestBattle(),
    tarawaBattle(),
    alameinBattle(),
  ];
}

/**
 * Mokra, 1 September 1939: the Wołyńska Cavalry Brigade, dismounted behind the railway embankment, against the
 * 4th Panzer Division. A Battle Mode battle of its own (no story mission): either side, against AI or online.
 * Its scripted fire (artillery, Stukas, horse artillery, the armoured train) is the map's script in events.ts.
 */
function mokraBattle(): ScenarioDef {
  const M = MOKRA;
  const crossingZ = M.railZ(10);
  const de = M.germanBase, pl = M.polishBase;
  return {
    id: 'battle-mokra', title: 'Mokra', subtitle: 'Cavalry against the panzers', date: '1 September 1939',
    mode: 'infantry', map: 'mokra',
    attacker: DE, playable: [PL, DE],
    timeLimitS: 1200,
    tickets: { [PL]: 200, [DE]: 150 },
    infantry: { [PL]: 14, [DE]: 18 },
    // early morning of a clear day: the attack began soon after dawn
    atmosphere: { ...DAWN, sunElevation: 14, fogDensity: 0.0012, weather: ['clear'] },
    zones: [
      { id: 'mokra3', name: 'Mokra III farms', x: M.mokra3.x, z: M.mokra3.z, radius: 45, captureTime: 30 },
      { id: 'crossing', name: 'Level crossing and halt', x: mokraRoadX(crossingZ), z: crossingZ + 6, radius: 35, captureTime: 35 },
      { id: 'church', name: 'Mokra II church', x: M.church.x, z: M.church.z, radius: 40, captureTime: 40 },
    ],
    spawns: [
      { id: 'de_base', name: 'Assembly area (4th Panzer Division)', kind: 'base', faction: DE, x: de.x, z: de.z, crate: true },
      { id: 'de_fob', name: 'Mokra III (captured farms)', kind: 'fob', faction: DE, zone: 'mokra3', x: -40, z: -330, crate: false },
      { id: 'pl_base', name: 'Brigade reserve (wood edge)', kind: 'base', faction: PL, x: pl.x, z: pl.z, crate: true },
      { id: 'pl_mokra2', name: 'Mokra II village', kind: 'position', faction: PL, zone: 'church', x: 20, z: 360, crate: true },
      { id: 'pl_mokra3', name: 'Behind Mokra III', kind: 'position', faction: PL, zone: 'mokra3', x: 40, z: -140, crate: false, classes: [0, 1, 2, 4, 5] },
      { id: 'de_crossing', name: 'Before the embankment (captured)', kind: 'fob', faction: DE, zone: 'crossing', x: -45, z: -30, crate: false },
      { id: 'pl_embankment', name: 'Behind the railway embankment', kind: 'position', faction: PL, zone: 'crossing', x: 60, z: 75, crate: true, classes: [0, 1, 2, 4, 5, 6] },
    ],
    // the 4th Panzer Division's tanks with its infantry; two TKS tankettes of the brigade's armoured squadron
    extraTanks: { [DE]: ['pz1b', 'pz2c', 'pz2c', 'pz4c'], [PL]: ['tks', 'tks'] },
    // Parked transport: the brigade's lorry, field car and motorcycles at the wood edge (its horses were
    // led back out of the fire); the German lorries, staff car and sidecar combinations at the assembly area.
    motorPool: [
      { faction: PL, id: 'pf621', x: mokraRoadX(pl.z) + 16, z: pl.z + 10, yaw: Math.PI },
      { faction: PL, id: 'pf508', x: mokraRoadX(pl.z) + 16, z: pl.z + 20, yaw: Math.PI },
      { faction: PL, id: 'sokol1000', x: mokraRoadX(pl.z) - 14, z: pl.z + 6, yaw: Math.PI },
      { faction: DE, id: 'opelblitz', x: mokraRoadX(de.z) + 18, z: de.z - 14, yaw: 0 },
      { faction: DE, id: 'opelblitz', x: mokraRoadX(de.z) + 18, z: de.z - 24, yaw: 0 },
      { faction: DE, id: 'horch901', x: mokraRoadX(de.z) - 16, z: de.z - 8, yaw: 0 },
      { faction: DE, id: 'bmwr12', x: mokraRoadX(de.z) - 16, z: de.z - 18, yaw: 0 },
    ],
    briefing: {
      [PL]: 'The Wołyńska Cavalry Brigade of Col. Julian Filipowicz fights on foot. Hold the farms of Mokra III, then the railway embankment and the level crossing, then the church of Mokra II. ' +
        'The anti-tank rifles stop the panzers; let them come close. The horse artillery and the armoured train Śmiały on the line will support you.',
      [DE]: 'The 4th Panzer Division attacks south at dawn. Take the farms of Mokra III, cross the railway embankment at the level crossing, then take the church of Mokra II. ' +
        'The Polish cavalry is dug in with machine guns and anti-tank rifles: keep the infantry with the tanks and do not drive onto the open field in front of the embankment alone.',
    },
    historical:
      'On 1 September 1939 the Wołyńska Cavalry Brigade under Col. Julian Filipowicz, fighting dismounted behind the railway embankment at Mokra near Kłobuck, ' +
      'held the 4th Panzer Division for the whole day with 37 mm Bofors anti-tank guns, anti-tank rifles, horse artillery and the armoured train "Śmiały", ' +
      'and withdrew that night. The Germans lost dozens of tanks and armoured cars. The villages are modelled on Mokra I-III; the layout is simplified.',
  };
}

/**
 * Wizna, 7-10 September 1939: about 720 men under Capt. Władysław Raginis in concrete bunkers on the hills south of
 * the Narew against Guderian's XIX Army Corps. A Battle Mode battle of its own (no story mission): either side.
 * Its scripted fire (German artillery and Ju 87s on the bunkers, Polish guns on the crossing) is in events.ts.
 */
function wiznaBattle(): ScenarioDef {
  const W = WIZNA;
  const de = W.germanBase, pl = W.polishBase;
  return {
    id: 'battle-wizna', title: 'Wizna', subtitle: 'The Polish Thermopylae', date: '7-10 September 1939',
    mode: 'infantry', map: 'wizna',
    attacker: DE, playable: [PL, DE],
    timeLimitS: 1200,
    tickets: { [PL]: 200, [DE]: 220 },
    // nine machine guns take their crews from the garrison: enough men left over to hold the bunkers too
    infantry: { [PL]: 22, [DE]: 22 },
    // a grey September morning over the Narew meadows
    atmosphere: { ...OVERCAST, sunElevation: 16, fogDensity: 0.0014, weather: ['overcast', 'overcast', 'clear', 'mist'] },
    zones: [
      { id: 'bridgehead', name: 'Narew bridgehead', x: 30, z: -105, radius: 45, captureTime: 50 },
      { id: 'bunker_line', name: 'Forward bunker line', x: -90, z: 110, radius: 50, captureTime: 80 },
      { id: 'gora', name: 'Góra Strękowa command bunker', x: W.goraStrekowa.x, z: W.goraStrekowa.z, radius: 40, captureTime: 100 },
    ],
    spawns: [
      { id: 'de_base', name: 'Assembly area (XIX Army Corps)', kind: 'base', faction: DE, x: de.x, z: de.z, crate: true },
      { id: 'de_fob', name: 'South bank (bridgehead)', kind: 'fob', faction: DE, zone: 'bridgehead', x: 40, z: -60, crate: false },
      { id: 'de_fob2', name: 'Below the bunker line (captured)', kind: 'fob', faction: DE, zone: 'bunker_line', x: -60, z: 40, crate: false },
      { id: 'pl_base', name: 'Reserve behind the ridge', kind: 'base', faction: PL, x: pl.x, z: pl.z, crate: true },
      { id: 'pl_bunkers', name: 'Bunker line trenches', kind: 'position', faction: PL, zone: 'bunker_line', x: -60, z: 170, crate: true, classes: [0, 1, 2, 4, 5, 6] },
      { id: 'pl_gora', name: 'Góra Strękowa', kind: 'position', faction: PL, zone: 'gora', x: 150, z: 290, crate: true },
      { id: 'pl_bank', name: 'Outposts on the Narew', kind: 'position', faction: PL, zone: 'bridgehead', x: -10, z: -50, crate: false, classes: [0, 1, 2, 4, 5] },
    ],
    // Guderian's panzers (10th Panzer Division and the Kempf Panzer Division); the Polish garrison had no tanks
    extraTanks: { [DE]: ['pz1b', 'pz2c', 'pz3e', 'pz4c'] },
    // Parked transport: the garrison's lorry and motorcycle behind the ridge; the German lorries, staff car and
    // sidecar combinations at the assembly area north of the marsh.
    motorPool: [
      { faction: PL, id: 'pf621', x: wiznaRoadX(pl.z) + 16, z: pl.z + 10, yaw: Math.PI },
      { faction: PL, id: 'sokol1000', x: wiznaRoadX(pl.z) - 14, z: pl.z + 6, yaw: Math.PI },
      { faction: DE, id: 'opelblitz', x: wiznaRoadX(de.z) + 18, z: de.z - 14, yaw: 0 },
      { faction: DE, id: 'opelblitz', x: wiznaRoadX(de.z) + 18, z: de.z - 24, yaw: 0 },
      { faction: DE, id: 'horch901', x: wiznaRoadX(de.z) - 16, z: de.z - 8, yaw: 0 },
      { faction: DE, id: 'bmwr12', x: wiznaRoadX(de.z) - 16, z: de.z - 18, yaw: 0 },
    ],
    briefing: {
      [PL]: 'Capt. Władysław Raginis holds the Wizna position with about 720 men. The Narew bridge is blown. Hold the south bank at the crossing, ' +
        'then the forward bunkers, then the command bunker on Góra Strękowa. The ckm in the embrasures cover the marsh; make every bunker cost them.',
      [DE]: 'XIX Army Corps must break through at Wizna. Cross the Narew by the pontoon bridge, take the south bank, then the forward bunker line ' +
        'and the command bunker on Góra Strękowa. Stay off the open meadows; bring the tanks and engineers up to the embrasures.',
    },
    historical:
      'From 7 to 10 September 1939 about 720 Polish soldiers under Capt. Władysław Raginis held a line of concrete bunkers on the hills south of the Narew ' +
      'near Wizna against the XIX Army Corps of General Guderian, with its tanks, artillery and Ju 87s. The Wizna bridge was blown; the Germans crossed the river ' +
      'and the marshes and reduced the bunkers one by one. Raginis died in the command bunker on Góra Strękowa on 10 September. The layout is simplified.',
  };
}
