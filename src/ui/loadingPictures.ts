// Loading-screen pictures: one establishing shot per playable map in public/loading/<mapId>.jpg (1280x720).
// The loading screen shows the picture in greyscale and a bright line sweeps it into colour as loading
// progresses (src/ui/loader.ts, styles in index.html).

import type { MapId } from '../game/scenarios';

/** Maps that have a picture in public/loading/. */
export const LOADING_PICTURES: readonly MapId[] = [
  'westerplatte', 'bzura', 'countryside', 'warsaw', 'kock', 'mokra', 'wizna', 'jordanow', 'mlawa', 'tomaszow', 'omaha', 'stalingrad', 'tarawa', 'alamein',
];

/** Picture shown on the startup screen (before any battle); also referenced in index.html. */
export const STARTUP_PICTURE: MapId = 'warsaw';

/** URL of the map's loading picture, or null when the map has none (the screen falls back to the plain design). */
export function loadingPicture(map: MapId | string | undefined, base = '/'): string | null {
  if (!map || !(LOADING_PICTURES as readonly string[]).includes(map)) return null;
  return `${base.endsWith('/') ? base : `${base}/`}loading/${map}.jpg`;
}

/** Progress 0..1 as the colour reveal: the percentage of the picture (from the left) shown in colour. */
export function revealPercent(p: number): number {
  if (!Number.isFinite(p)) return 0;
  return Math.round(Math.min(1, Math.max(0, p)) * 1000) / 10;
}

/**
 * "From the history" lines shown while a map loads, for maps outside Poland 1939 (the startup screen and the Polish
 * maps keep the 1939 lines in index.html). Each map may add its own.
 */
export const MAP_TIPS: Partial<Record<string, readonly string[]>> = {
  stalingrad: [
    "Sergeant Yakov Pavlov's group took the house on 9 January Square on 27 September 1942 and held it for 58 days.",
    'The defenders of Pavlov\'s House came from many nations of the Soviet Union: Russians, Ukrainians, Georgians, Uzbeks, Kazakhs, Tatars and more.',
    'The 13th Guards Rifle Division crossed the Volga under fire on the night of 14 September 1942, straight into the fight for the centre.',
    'Order No. 227 of 28 July 1942, "Not one step back!", forbade any retreat without orders.',
    'The ruined Gerhardt mill near Pavlov\'s House was left as it was after the war: it still stands as a memorial.',
    'Germans called the house-to-house fighting in Stalingrad "Rattenkrieg", the war of the rats.',
    'On 19 November 1942 Operation Uranus began; four days later the 6th Army was encircled in the city.',
    'Field Marshal Paulus surrendered the southern pocket on 31 January 1943; the last Germans in the city gave up on 2 February.',
  ],
  omaha: [
    'On 6 June 1944 the US 1st and 29th Infantry Divisions landed on Omaha Beach, the most heavily defended of the five beaches.',
    'Most of the amphibious DD tanks launched off Omaha sank in the heavy sea before they reached the shore.',
    'The bombing before H-Hour fell inland, behind the bluffs: the German positions on the beach were untouched.',
    'By nightfall on D-Day the Americans held a strip of Omaha little more than two kilometres deep.',
  ],
  tarawa: [
    'Betio, the main island of Tarawa Atoll, is about 3.5 km long and nowhere more than 3 m above the sea.',
    'On 20 November 1943 a low tide left too little water over the reef: the boats grounded and the Marines waded in.',
    'Rear Admiral Shibasaki was killed on the first day, his command post broken up by naval gunfire.',
    'Of some 4,800 defenders only 17 Japanese and 129 Korean labourers were taken prisoner.',
    'The 2nd Marine Division lost about 1,000 dead and 2,000 wounded in 76 hours.',
    'The amtracs (LVTs) were the only craft that could cross the reef; about half were knocked out on D-Day.',
    'The 8-inch guns on Betio were British Vickers guns, not captured at Singapore as the story went.',
  ],
  alamein: [
    'At 21:40 on 23 October 1942 some 900 British guns opened the barrage that began the Second Battle of El Alamein.',
    'The Axis minefields were so deep that the Germans called them the "Devil\'s Gardens": some half a million mines.',
    'Sappers swept lanes 8 yards wide through the mines, marked them with white tape and lit them with lamps in petrol tins.',
    'The 10th Armoured Division\'s lanes to Miteirya Ridge were named Boat, Bottle and Hat; the 1st Armoured\'s further north Sun, Moon and Star.',
    'The 51st Highland Division went in with pipers playing; the New Zealanders took Miteirya Ridge in the night.',
    'Searchlights shone up into the sky behind the British line so the infantry could keep direction: "Monty\'s moonlight".',
    'The German 88 mm Flak gun, built against aircraft, was the deadliest anti-tank gun in the desert.',
    'On 4 November 1942 Rommel began the retreat; the Axis never came this close to Alexandria again.',
  ],
};
