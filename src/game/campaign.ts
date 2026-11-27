// Story mode: "The September Campaign – Poland 1939". Seven missions in historical order, played
// from the Polish side. The people are fictional; dates, places and events in the historical notes
// are real. Missions that invent an action are labelled as dramatised in the game.
import { campaignSave, saveCampaign } from '../core/settings';
import { Faction } from '../sim/ballistics';
import { BZURA, WARSAW, WESTERPLATTE } from '../sim/terrain';
import { barrage, distantGuns, ScriptedEvent, smoke } from './events';
import { AFTERNOON, findScenario, OVERCAST, ScenarioDef, SMOKE } from './scenarios';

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
  zielinski: { id: 'zielinski', name: 'Ppor. pil. Marek Zieliński', role: 'Fighter pilot, flight leader', bio: 'Twenty-four, from Poznań. Flies the P.11c and knows exactly how outclassed it is.' },
  mazur: { id: 'mazur', name: 'Sierż. Tadeusz Mazur', role: 'Section leader at the depot', bio: 'Regular NCO, fifteen years in the army. Calm voice, short sentences.' },
  kalinowski: { id: 'kalinowski', name: 'Por. Adam Kalinowski', role: 'Platoon commander', bio: 'Young officer from Kraków. Writes to his mother every evening.' },
  rudnicki: { id: 'rudnicki', name: 'Kpt. Witold Rudnicki', role: 'Light tank company commander', bio: 'Cavalryman turned tanker. Believes in speed and surprise.' },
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

const destroyed = (id: string, n: number): ScriptedEvent['when'] => (b) => (b.mission.objectives.find((o) => o.id === id)?.progress ?? 0) >= n;

function make(base: string, over: Partial<ScenarioDef> & { id: string }): ScenarioDef {
  return { ...findScenario(base), ...over, campaign: { id: CAMPAIGN_ID, mission: over.id } };
}

// ---------------------------------------------------------------------------------------------
const W = WESTERPLATTE;
const B = BZURA;
const A = WARSAW;

export const MISSIONS: CampaignMission[] = [
  {
    id: 'first-day',
    title: 'First Day',
    date: '1 September 1939',
    place: 'Skies over central Poland',
    faction: PL,
    characters: ['zielinski'],
    history:
      'Germany invaded Poland on 1 September 1939 without a declaration of war. From the first hours the Luftwaffe bombed airfields, railways and towns. ' +
      'Polish fighter units flew PZL P.11 and P.7 fighters, slower than the Messerschmitt Bf 109 and only a little faster than some of the bombers they hunted. ' +
      'Many units had moved to field airstrips before the war, so the opening raids on the main airbases destroyed fewer combat aircraft than intended.',
    dramatised: 'Fictional pilots, airfield and town. The air fighting of the first day is historical.',
    intro: [
      { who: 'zielinski', text: 'Observers report a big formation heading for the railway junction. We climb east of the river and meet them head-on.' },
      { who: 'zielinski', text: 'Go for the bombers, not the Messerschmitts. If a 109 gets on your tail, turn. He cannot follow you round.' },
    ],
    outro: {
      win: 'The formation turns back short of the junction. The flight lands on its strip with empty guns. Tomorrow they will do it again, and again, until there are no aircraft left to fly.',
      lose: 'The bombs fall on the junction. Refuel, rearm and try again.',
    },
    scenario: make('intercept', {
      id: 'first-day', title: 'First Day', date: '1 September 1939', playable: [PL],
      extraEvents: [
        say('fd-1', 'zielinski', 'Flight, start engines and follow me off the strip. Keep radio chatter short.', 3),
        say('fd-2', 'zielinski', 'Bombers at twelve o\'clock low! Through them, then pull up. Do not chase the escort.', undefined, (b) => b.aircraft.some((a) => a.tag === 'bombers' && a.alive && b.playerAircraft && a.pos.distanceTo(b.playerAircraft.pos) < 3000)),
        say('fd-3', 'zielinski', 'One down! Stay with the formation!', undefined, destroyed('bombers', 1)),
        say('fd-4', 'zielinski', 'Three! They are breaking up. One more!', undefined, destroyed('bombers', 3)),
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
    dramatised: 'Fictional characters and a gameplay composition of tanks. The counter-offensive across the Bzura is historical.',
    intro: [
      { who: 'rudnicki', text: 'For the first time in nine days we are attacking. Bridge first, then the village. Infantry follows us across.' },
      { who: 'nowicki', text: 'We are pinned at the river bank, Captain. Their guns are in the village. We need you forward.' },
    ],
    outro: {
      win: 'The village is ours and the bridge holds. For a few days the whole German front on the Bzura is in trouble.',
      lose: 'The attack bogs down at the river. Regroup and try again.',
    },
    scenario: make('bzura', {
      id: 'bzura', playable: [PL],
      extraEvents: [
        say('bz-1', 'rudnicki', 'Company, advance! Platoon by platoon, use the hedges.', 6),
        say('bz-2', 'nowicki', 'Anti-tank gun by the bridge, on the far bank! Watch it!', 70),
        say('bz-3', 'rudnicki', 'Bridge taken! Infantry across, tanks to the village!', undefined, (b) => b.zoneOwner('bridge') === PL),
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
      extraTanks: { [DE]: ['pz1b', 'pz2c'] },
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
      extraTanks: { [DE]: ['pz1b', 'pz2c', 'pz2c'] },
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
    dramatised: 'Dramatised: fictional characters, and the map is the Bzura valley, not Kock. The battle and the capitulation are historical.',
    intro: [
      { who: 'wrona', text: 'Warsaw has fallen and Modlin too. We are the last ones still fighting. Hold the bridge and the village.' },
      { who: 'nowicki', text: 'Forty rounds a man, Major. We make every one count.' },
    ],
    outro: {
      win: 'The last German attack is beaten off. On 6 October, with no ammunition left, the group capitulated. The campaign was over. The war was not: Polish soldiers fought on in France, Britain, Norway, North Africa, Italy and at home until 1945.',
      lose: 'The village falls. Try again.',
    },
    scenario: make('bzura', {
      id: 'kock', title: 'Last Resistance', subtitle: 'The last battle', date: '2-5 October 1939', mode: 'infantry',
      attacker: DE, playable: [PL], timeLimitS: 840,
      tickets: { [PL]: 70, [DE]: 120 },
      infantry: { [PL]: 14, [DE]: 18 },
      atmosphere: OVERCAST,
      zones: [
        { id: 'bridge', name: 'Bridge', x: B.bridge.x, z: B.bridge.z + 30, radius: 30, captureTime: 30 },
        { id: 'village', name: 'Village', x: B.village.x, z: B.village.z, radius: 45, captureTime: 40 },
      ],
      spawns: [
        { id: 'pl_hq', name: 'Group headquarters (south)', kind: 'base', faction: PL, x: B.germanBase.x, z: B.germanBase.z, crate: true },
        { id: 'pl_village', name: 'Village', kind: 'village', faction: PL, zone: 'village', x: B.village.x + 20, z: B.village.z + 40, crate: true },
        { id: 'pl_manor', name: 'Manor', kind: 'position', faction: PL, x: B.manor.x + 30, z: B.manor.z + 10, crate: true },
        { id: 'pl_bridge', name: 'Bridgehead', kind: 'position', faction: PL, zone: 'bridge', x: 15, z: 70, crate: false },
        { id: 'de_north', name: 'Assembly area (north)', kind: 'base', faction: DE, x: B.polishBase.x, z: B.polishBase.z, crate: true },
        { id: 'de_wood', name: 'Forest edge', kind: 'fob', faction: DE, x: -260, z: -420, crate: false },
        { id: 'de_bridge', name: 'Captured bridge', kind: 'fob', faction: DE, zone: 'bridge', x: -15, z: -50, crate: false },
      ],
      motorPool: [
        { faction: PL, id: 'pf621', x: B.germanBase.x + 30, z: B.germanBase.z + 10, yaw: 0 },
        { faction: PL, id: 'pf508', x: B.germanBase.x - 20, z: B.germanBase.z + 12, yaw: 0 },
        { faction: DE, id: 'opelblitz', x: B.polishBase.x + 30, z: B.polishBase.z - 10, yaw: Math.PI },
        { faction: DE, id: 'bmwr12', x: B.polishBase.x - 25, z: B.polishBase.z, yaw: Math.PI },
      ],
      convoys: [],
      extraTanks: { [DE]: ['pz2c', 'pz1b'] },
      baseEvents: false,
      extraEvents: [
        say('kk-1', 'wrona', 'They are coming down from the north again. Let them get close.', 6),
        say('kk-2', 'nowicki', 'Ammunition is running low! Take it from the crates, take it from the fallen.', 240),
        say('kk-3', 'wrona', 'Bridge lost. Everyone to the village. This is where we stop them.', undefined, (b) => b.zoneOwner('bridge') === DE),
        { id: 'kk-smoke', at: 1, run: (b) => { smoke(b, B.village.x + 25, B.village.z + 30, 2); smoke(b, B.manor.x - 20, B.manor.z + 15, 1.6); } },
        { id: 'kk-art', at: 60, repeat: 110, run: (b) => barrage(b, { x: B.village.x, z: B.village.z - 40 }, 90, 3, 12, null, 12) },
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
