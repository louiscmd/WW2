// The historical battle library, 1939-1945. Each battle lists the national matchups that really fought
// there (country A against country B); a matchup is played infantry-only in Story Mode. Battles are
// built and released one at a time: `status` says honestly which can be played now.
import type { CountryId } from '../sim/countries';

export type Environment =
  | 'polish-countryside' | 'coastal-fortress' | 'river-valley' | 'snow-forest' | 'french-town' | 'beach-dunes'
  | 'norwegian-fjord' | 'english-airfield' | 'eastern-plains' | 'besieged-city' | 'winter-forest' | 'pacific-naval-base'
  | 'ruined-city' | 'desert' | 'tropical-island' | 'jungle' | 'steppe' | 'sicilian-hills' | 'italian-mountains'
  | 'normandy-coast' | 'byelorussian-forest' | 'city-uprising' | 'dutch-polder' | 'ardennes-winter' | 'volcanic-island';

export interface Matchup {
  /** Player can pick either side where `both` is true; otherwise only the first. */
  sides: [CountryId, CountryId];
  both: boolean;
  note?: string;
}

export interface BattleDef {
  id: string;
  year: number;
  dates: string;
  name: string;
  place: string;
  environment: Environment;
  matchups: Matchup[];
  /** Short factual background. */
  history: string;
  /** How a lone infantryman fits a battle that was mainly fought at sea or in the air. */
  infantryAngle?: string;
  status: 'playable' | 'planned';
  /** Story missions that already cover this battle. */
  missions?: string[];
  /** Battle Mode battles (scenario ids) for it, playable from either side. */
  battles?: string[];
}

const m = (a: CountryId, b: CountryId, note?: string, both = true): Matchup => ({ sides: [a, b], both, note });

export const BATTLES: BattleDef[] = [
  // ---- 1939 ----
  { id: 'poland', year: 1939, dates: '1 September - 6 October 1939', name: 'Invasion of Poland', place: 'Western and central Poland', environment: 'polish-countryside',
    matchups: [m('PL', 'DE')], status: 'playable', missions: ['first-day', 'retreat', 'kock'],
    history: 'Germany invaded on 1 September 1939; the Soviet Union invaded from the east on 17 September. Polish forces fought until early October.' },
  { id: 'mokra', year: 1939, dates: '1 September 1939', name: 'Battle of Mokra', place: 'Mokra, near Kłobuck', environment: 'polish-countryside',
    matchups: [m('PL', 'DE')], status: 'playable', battles: ['battle-mokra'],
    history: 'The Wołyńska Cavalry Brigade, fighting on foot behind a railway embankment with anti-tank guns, horse artillery and the armoured train "Śmiały", held the 4th Panzer Division for a whole day.' },
  { id: 'mlawa', year: 1939, dates: '1-3 September 1939', name: 'Battle of Mława', place: 'Mława, northern Mazovia', environment: 'polish-countryside',
    matchups: [m('PL', 'DE')], status: 'playable', battles: ['battle-mlawa'],
    history: 'The 20th Infantry Division held its bunker line on the Uniszki and Rzęgnowo hills, behind rails driven into the ground and an anti-tank ditch, for three days against the Panzer Division Kempf and the I Army Corps.' },
  { id: 'jordanow', year: 1939, dates: '1-2 September 1939', name: 'Battle of Jordanów', place: 'Jordanów, Beskid foothills', environment: 'polish-countryside',
    matchups: [m('PL', 'DE')], status: 'playable', battles: ['battle-jordanow'],
    history: 'Col. Stanisław Maczek\'s motorised 10th Cavalry Brigade, the "Black Brigade", held the Wysoka heights and the town against the 2nd Panzer Division coming up from Slovakia.' },
  { id: 'westerplatte', year: 1939, dates: '1-7 September 1939', name: 'Battle of Westerplatte', place: 'Westerplatte, Free City of Danzig', environment: 'coastal-fortress',
    matchups: [m('PL', 'DE')], status: 'playable', missions: ['westerplatte', 'railway-gate'],
    history: 'About two hundred Polish soldiers held the Military Transit Depot for seven days against naval gunfire, dive bombers and assaults.' },
  { id: 'wizna', year: 1939, dates: '7-10 September 1939', name: 'Battle of Wizna', place: 'Wizna, on the Narew', environment: 'river-valley',
    matchups: [m('PL', 'DE')], status: 'playable', battles: ['battle-wizna'],
    history: 'About 720 men under Capt. Władysław Raginis held concrete bunkers on the hills south of the Narew for three days against the XIX Army Corps of General Guderian: "the Polish Thermopylae".' },
  { id: 'bzura', year: 1939, dates: '9-22 September 1939', name: 'Battle of the Bzura', place: 'Bzura river, west of Warsaw', environment: 'river-valley',
    matchups: [m('PL', 'DE')], status: 'playable', missions: ['bzura'],
    history: 'The largest battle of the campaign and the only major Polish counter-offensive, into the flank of the German 8th Army.' },
  { id: 'tomaszow', year: 1939, dates: '17-20 September 1939', name: 'Battle of Tomaszów Lubelski', place: 'Tomaszów Lubelski, Roztocze', environment: 'polish-countryside',
    matchups: [m('PL', 'DE')], status: 'playable', battles: ['battle-tomaszow'],
    history: 'Armies Kraków and Lublin tried to break south through the German ring at Tomaszów; Col. Rowecki\'s Warsaw Armoured-Motorised Brigade led the attacks with its 7TP tanks in the largest Polish tank battle of the campaign.' },
  { id: 'winter-war', year: 1939, dates: '30 November 1939 - 13 March 1940', name: 'Winter War', place: 'Karelian Isthmus and eastern Finland', environment: 'snow-forest',
    matchups: [m('FI', 'SU')], status: 'planned',
    history: 'The Soviet Union attacked Finland. Finnish ski troops and the Mannerheim Line held for over three months before Finland ceded territory in the Moscow Peace Treaty.' },
  // ---- 1940 ----
  { id: 'france', year: 1940, dates: '10 May - 25 June 1940', name: 'Battle of France', place: 'Belgium, the Ardennes and northern France', environment: 'french-town',
    matchups: [m('FR', 'DE'), m('UK', 'DE', 'British Expeditionary Force')], status: 'planned',
    history: 'German armour broke through the Ardennes at Sedan and reached the Channel; France signed an armistice on 22 June.' },
  { id: 'dunkirk', year: 1940, dates: '26 May - 4 June 1940', name: 'Dunkirk', place: 'Dunkirk perimeter, France', environment: 'beach-dunes',
    matchups: [m('UK', 'DE'), m('FR', 'DE', 'French rearguard holding the perimeter')], status: 'planned',
    history: 'More than 330 000 Allied soldiers were evacuated while British and French rearguards held the perimeter.' },
  { id: 'narvik', year: 1940, dates: '9 April - 8 June 1940', name: 'Battles of Narvik', place: 'Narvik and Ofotfjord, Norway', environment: 'norwegian-fjord',
    matchups: [m('NO', 'DE'), m('PL', 'DE', 'Polish Independent Highland Brigade'), m('FR', 'DE', 'Chasseurs alpins and the Foreign Legion'), m('UK', 'DE')], status: 'planned',
    history: 'Norwegian, British, French and Polish troops retook Narvik from German mountain troops on 28 May, then withdrew as France fell.' },
  { id: 'britain', year: 1940, dates: '10 July - 31 October 1940', name: 'Battle of Britain', place: 'Southern England', environment: 'english-airfield',
    matchups: [m('UK', 'DE', 'Airfield defence during air raids', false)], status: 'planned',
    infantryAngle: 'Mainly an air battle. Infantry perspective: ground defence and firefighting at a fighter airfield under attack (dramatised).',
    history: 'The Royal Air Force defeated the Luftwaffe\'s attempt to gain air superiority over Britain.' },
  // ---- 1941 ----
  { id: 'barbarossa', year: 1941, dates: '22 June - 5 December 1941', name: 'Operation Barbarossa', place: 'Western Soviet Union', environment: 'eastern-plains',
    matchups: [m('DE', 'SU')], status: 'planned',
    history: 'The largest invasion in history: Axis forces advanced hundreds of kilometres and encircled whole Soviet armies before being stopped short of Moscow.' },
  { id: 'leningrad', year: 1941, dates: '8 September 1941 - 27 January 1944', name: 'Siege of Leningrad', place: 'Leningrad', environment: 'besieged-city',
    matchups: [m('SU', 'DE')], status: 'planned',
    history: 'A siege of nearly 900 days in which hundreds of thousands of civilians died, mostly of starvation.' },
  { id: 'moscow', year: 1941, dates: '2 October 1941 - 7 January 1942', name: 'Battle of Moscow', place: 'Approaches to Moscow', environment: 'winter-forest',
    matchups: [m('SU', 'DE')], status: 'planned',
    history: 'The German offensive stalled in mud and frost; the Soviet counter-offensive of 5 December drove it back.' },
  { id: 'pearl-harbor', year: 1941, dates: '7 December 1941', name: 'Attack on Pearl Harbor', place: 'Oahu, Hawaii', environment: 'pacific-naval-base',
    matchups: [m('US', 'JP', 'Base defence during the air attack', false)], status: 'planned',
    infantryAngle: 'An air and naval attack. Infantry perspective: soldiers and sailors defending the base with small arms and machine guns (dramatised).',
    history: 'Japanese carrier aircraft attacked the US Pacific Fleet; the United States entered the war the next day.' },
  // ---- 1942 ----
  { id: 'stalingrad', year: 1942, dates: '23 August 1942 - 2 February 1943', name: 'Battle of Stalingrad', place: 'Stalingrad on the Volga', environment: 'ruined-city',
    matchups: [m('SU', 'DE', "9 January Square and Pavlov's House playable")], status: 'playable', battles: ['battle-stalingrad'],
    history: 'Street fighting in the ruins, then Operation Uranus encircled the German 6th Army, which surrendered in February 1943.' },
  { id: 'el-alamein', year: 1942, dates: '23 October - 11 November 1942', name: 'Second Battle of El Alamein', place: 'El Alamein, Egypt', environment: 'desert',
    matchups: [m('UK', 'DE'), m('UK', 'IT', 'Italian divisions formed much of the Axis line: coming soon')], status: 'playable', battles: ['battle-alamein'],
    history: 'The British Eighth Army broke the Axis line; Rommel\'s German-Italian army retreated across Libya.' },
  { id: 'midway', year: 1942, dates: '4-7 June 1942', name: 'Battle of Midway', place: 'Midway Atoll', environment: 'tropical-island',
    matchups: [m('US', 'JP', 'Atoll defence during the air raid', false)], status: 'planned',
    infantryAngle: 'A carrier battle. Infantry perspective: Marines defending Midway\'s islands during the Japanese air raid (dramatised).',
    history: 'US carrier aircraft sank four Japanese fleet carriers, a turning point of the Pacific war.' },
  { id: 'guadalcanal', year: 1942, dates: '7 August 1942 - 9 February 1943', name: 'Guadalcanal campaign', place: 'Guadalcanal, Solomon Islands', environment: 'jungle',
    matchups: [m('US', 'JP')], status: 'planned',
    history: 'US Marines and Army troops held Henderson Field through months of jungle fighting; Japan withdrew in February 1943.' },
  // ---- 1943 ----
  { id: 'kursk', year: 1943, dates: '5 July - 23 August 1943', name: 'Battle of Kursk', place: 'Kursk salient', environment: 'steppe',
    matchups: [m('SU', 'DE')], status: 'planned',
    history: 'The last major German offensive in the east broke on deep Soviet defences; the Red Army then went over to the attack.' },
  { id: 'tarawa', year: 1943, dates: '20-23 November 1943', name: 'Battle of Tarawa', place: 'Betio, Tarawa Atoll, Gilbert Islands', environment: 'tropical-island',
    matchups: [m('US', 'JP', 'The 2nd Marine Division against the Special Naval Landing Forces')], status: 'playable', battles: ['battle-tarawa'],
    history: 'The 2nd Marine Division stormed Betio across a coral reef at a low tide; the boats grounded and the Marines waded hundreds of metres under fire. In 76 hours about 1,000 Americans and almost all of the 4,700 defenders were killed.' },
  { id: 'sicily', year: 1943, dates: '10 July - 17 August 1943', name: 'Allied invasion of Sicily', place: 'Sicily', environment: 'sicilian-hills',
    matchups: [m('US', 'IT'), m('US', 'DE'), m('UK', 'IT'), m('UK', 'DE'), m('CA', 'DE', '1st Canadian Infantry Division'), m('CA', 'IT')], status: 'planned',
    history: 'US, British and Canadian forces landed on Sicily and took the island in five weeks; Mussolini was deposed on 25 July.' },
  { id: 'monte-cassino', year: 1944, dates: '17 January - 18 May 1944', name: 'Battle of Monte Cassino', place: 'Cassino, Italy', environment: 'italian-mountains',
    matchups: [m('US', 'DE'), m('UK', 'DE'), m('FR', 'DE', 'French Expeditionary Corps'), m('PL', 'DE', 'Polish II Corps took the monastery on 18 May 1944')], status: 'planned',
    history: 'Four battles for the Gustav Line; the Polish II Corps raised its flag over the ruined monastery on 18 May 1944.' },
  // ---- 1944 ----
  { id: 'd-day', year: 1944, dates: '6 June 1944', name: 'D-Day: the Normandy landings', place: 'Normandy, France', environment: 'normandy-coast',
    matchups: [m('US', 'DE', 'Omaha Beach playable; Utah coming soon'), m('UK', 'DE', 'Gold and Sword beaches: coming soon'), m('CA', 'DE', 'Juno Beach: coming soon')], status: 'playable', battles: ['battle-omaha'],
    history: 'The largest seaborne invasion in history: five beaches, airborne landings, and a foothold in France by nightfall.' },
  { id: 'bagration', year: 1944, dates: '22 June - 19 August 1944', name: 'Operation Bagration', place: 'Byelorussia', environment: 'byelorussian-forest',
    matchups: [m('SU', 'DE')], status: 'planned',
    history: 'The Soviet summer offensive destroyed German Army Group Centre and advanced to the Vistula.' },
  { id: 'warsaw-uprising', year: 1944, dates: '1 August - 2 October 1944', name: 'Warsaw Uprising', place: 'Warsaw', environment: 'city-uprising',
    matchups: [m('PL', 'DE', 'Home Army (Armia Krajowa)')], status: 'planned',
    history: 'The Home Army rose against the German occupation and fought for 63 days; the city was then systematically destroyed.' },
  { id: 'market-garden', year: 1944, dates: '17-25 September 1944', name: 'Operation Market Garden', place: 'Eindhoven, Nijmegen and Arnhem, Netherlands', environment: 'dutch-polder',
    matchups: [m('UK', 'DE', 'Arnhem bridge'), m('US', 'DE', 'Nijmegen and Eindhoven'), m('PL', 'DE', '1st Independent Parachute Brigade at Driel')], status: 'planned',
    history: 'An airborne and ground attack to cross the Rhine; the bridges up to Nijmegen were taken, but the British 1st Airborne Division was destroyed at Arnhem.' },
  { id: 'bulge', year: 1944, dates: '16 December 1944 - 25 January 1945', name: 'Battle of the Bulge', place: 'The Ardennes, Belgium and Luxembourg', environment: 'ardennes-winter',
    matchups: [m('US', 'DE'), m('UK', 'DE', 'XXX Corps on the northern shoulder')], status: 'planned',
    history: 'The last major German offensive in the west, fought in snow and forest; Bastogne held and the offensive collapsed.' },
  // ---- 1945 ----
  { id: 'berlin', year: 1945, dates: '16 April - 2 May 1945', name: 'Battle of Berlin', place: 'Berlin', environment: 'ruined-city',
    matchups: [m('SU', 'DE'), m('PL', 'DE', '1st Polish Army fought alongside the Red Army')], status: 'planned',
    history: 'Soviet forces, with the 1st Polish Army, stormed Berlin; the city surrendered on 2 May 1945.' },
  { id: 'iwo-jima', year: 1945, dates: '19 February - 26 March 1945', name: 'Battle of Iwo Jima', place: 'Iwo Jima', environment: 'volcanic-island',
    matchups: [m('US', 'JP')], status: 'planned',
    history: 'US Marines fought for five weeks against a garrison dug into tunnels and bunkers in volcanic rock.' },
  { id: 'okinawa', year: 1945, dates: '1 April - 22 June 1945', name: 'Battle of Okinawa', place: 'Okinawa', environment: 'tropical-island',
    matchups: [m('US', 'JP')], status: 'planned',
    history: 'The largest amphibious assault of the Pacific war and one of its bloodiest battles, for soldiers and civilians alike.' },
];

export const battlesByYear = (): [number, BattleDef[]][] => {
  const years = [...new Set(BATTLES.map((b) => b.year))].sort();
  return years.map((y) => [y, BATTLES.filter((b) => b.year === y)]);
};
