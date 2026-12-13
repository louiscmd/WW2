// "What's new" posters. To announce an update, add an entry at the TOP of NEWS with a new unique id:
// the menu shows the newest one the player has not seen yet as a pop-up, once. Dismissing it marks every
// current entry as seen, so a new player gets one poster, not a queue of old ones (they stay in the list).

/** What the poster's main button does: start a battle (opens its briefing) or open a menu section. */
export type NewsAction = { play: string } | { open: 'shop' | 'story' | 'infantry' | 'tanks' | 'aircraft' };

export interface NewsItem {
  /** Unique, never reused (stored as seen in the player's browser). */
  id: string;
  /** ISO date, e.g. '2026-11-30'. */
  date: string;
  title: string;
  text: string;
  /** CSS-drawn poster art: a big stencil word over a sunburst in the given colour. */
  art?: { word: string; tone: 'red' | 'olive' | 'steel' | 'paper' };
  action?: NewsAction;
}

export const NEWS: NewsItem[] = [
  {
    id: '2026-12-13-lighter-soldiers', date: '2026-12-13', title: 'Faster loading for every battle',
    text: 'The British Eighth Army and Afrika Korps soldiers now have their own file, loaded only for El Alamein. Every other battle downloads about 3.7 MB less before it starts. Your first-person arms also always match the army you play in that battle.',
    art: { word: 'FASTER', tone: 'steel' },
  },
  {
    id: '2026-12-12-fixes', date: '2026-12-12', title: 'Fixes: sharper soldiers, cleaner battles',
    text: 'A big round of fixes. Riflemen, anti-tank riflemen and bazooka men no longer fall silent after one shot, and soldiers no longer walk into minefields or walls at the end of a route. The reload bar starts from zero. Soldiers are lighter to draw, the last battle is cleared from memory when a new one starts, and some battles load faster. Stalingrad: Soviet reinforcements now arrive behind Pavlov\'s House and the wire in front of it has wider gaps. El Alamein: the British spawn after the strongpoint is closer to Miteirya Ridge. Tarawa: the Japanese sea-wall spawn sits further back. Omaha: no more doubled MG nests on the bluffs. Battle sounds, the Stuka siren and the ambience now stop when you leave a battle, pause is quiet in single player, and the Type 89 knee mortar sounds like a mortar. Cloud saves merge properly, never mix two accounts and retry failed uploads. Back on a briefing returns where you came from, and a battle that fails to load now takes you back to the menu.',
    art: { word: 'FIXES', tone: 'steel' },
  },
  {
    id: '2026-12-12-alamein', date: '2026-12-12', title: 'El Alamein: through the minefields',
    text: 'A new battle for Great Britain: the Second Battle of El Alamein, October 1942. The Eighth Army attacks at first light after the night of the great barrage. Follow the swept lanes Boat, Bottle and Hat, marked with white tape and lamps, through the Axis minefields (step off the lane and you may set off a mine), take the outpost line and the strongpoint with its 88, then climb Miteirya Ridge against the Afrika Korps dug in behind wire and rock sangars. Burnt-out tanks smoke on the plain, flares and searchlights still hang over the ridge, and the old telegraph line and the railway mark the way west.',
    art: { word: 'ALAMEIN', tone: 'paper' }, action: { play: 'battle-alamein' },
  },
  {
    id: '2026-12-12-tarawa', date: '2026-12-12', title: 'New battle: Tarawa, November 1943',
    text: 'The first battle in the Pacific. On Betio, a tiny coral island in the Tarawa Atoll, the 2nd Marine Division lands against the Japanese Special Naval Landing Forces. The tide is too low: the landing boats run aground on the reef far out, and the Marines have to wade hundreds of metres through turquoise water under fire from the bunkers behind a log sea wall. Fight your way along the long Central Pier, past burning amtracs and wrecked landing craft, take the sea wall, cross the airstrip and take the big concrete command bunker. You play the Japanese defenders by default, holding the bunkers and the 8-inch guns, or switch sides and storm the beach with the Marines. The island is built from the real map: Red Beach 1, 2 and 3, the pier, the Burns-Philp wharf, the airstrip, the shattered coconut palms and the coconut-log pillboxes.',
    art: { word: 'TARAWA', tone: 'olive' },
    action: { play: 'battle-tarawa' },
  },
  {
    id: '2026-12-12-stalingrad', date: '2026-12-12', title: "Stalingrad: Pavlov's House",
    text: "The Soviet Union has its first battle. October 1942, 9 January Square in the ruins of Stalingrad: the Germans attack across the square to take the forward trench, Pavlov's House and the gutted Gerhardt mill, with the Volga three hundred metres behind the defenders. The Red Army comes with its own soldiers, made new for it (khaki gymnastyorka, SSh-40 helmet or side cap with the red star, rolled greatcoat over the shoulder) and its own weapons: the Mosin-Nagant rifle and its sniper version, the PPSh-41 with its 71-round drum, the DP machine gun, the two-metre PTRD anti-tank rifle, the Tokarev pistol, F-1 and RGD-33 grenades and the Maxim machine gun. The Germans fight in their 1942 kit (MP 40, MG 34, no Panzerfaust yet). Every block is built from its own plan, and in Pavlov's House you can climb the stairwells floor by floor up to the roof.",
    art: { word: 'STALINGRAD', tone: 'red' }, action: { play: 'battle-stalingrad' },
  },
  {
    id: '2026-12-12-news-cards',
    date: '2026-12-12',
    title: 'Every new update at once',
    text: 'When a big update brings several new things, all their cards now show together when you open the game. Press OK to close them all.',
    art: { word: 'NEW', tone: 'olive' },
  },
  {
    id: '2026-12-12-omaha-crackle', date: '2026-12-12', title: 'Omaha sound: no more crackling',
    text: 'The crackle and choking on a busy beach are gone. The whole battle was mixed too hot and pushed through the safety limiter and clipper all the time, which bent every gunshot into a crunchy, breaking-up sound. It now sits at a proper level with room to spare, so close shots stay clean and only the very loudest blasts are held back. A machine-gun round cut short to make room for a louder one now fades out instead of popping, bursts stay on their rhythm even when a frame comes late, and the sound engine does about a third less work on Omaha, with a slightly larger buffer so it never runs dry while the beach is at its busiest. Distant gunfire still on its way to you (sound takes a few seconds to cross the beach) no longer sits ready in the sound engine the whole time, which halves what it carries at once, the loudest peaks now stay below the point where the clipper bends them, and every sound ends in a tiny fade instead of a click.',
    art: { word: 'CLEAN', tone: 'steel' },
  },
  {
    id: '2026-12-12-omaha-sound-smooth', date: '2026-12-12', title: 'Clear sound on Omaha, smooth from the first second',
    text: 'Omaha no longer turns into a wall of distorted noise: far fire blends into a distant battle rumble, your own gun and the hits close by cut through, the MG 42 nests on the bluffs tear in fast bursts you can hear round by round all the way from the boats, and the warships boom from far offshore. Battles now take a little longer to load, because shaders, textures and the first seconds of the fight are prepared on the loading screen, so there is no stutter once you are in. A freeze of several seconds when a soldier aimed a Panzerfaust at a target out of reach is gone too.',
    art: { word: 'SMOOTH', tone: 'steel' },
  },
  {
    id: '2026-12-12-coin-sync',
    date: '2026-12-12',
    title: 'Coins never get lost when you sign in',
    text: 'Coins and rewards you receive on your account are now always kept, even if this device had a newer save. Coins earned on another device are added too.',
    art: { word: 'COINS', tone: 'paper' },
  },
  {
    id: '2026-12-12-warbound', date: '2026-12-12', title: 'The game is now Warbound',
    text: 'World War II: Poland 1939 has a new name: Warbound. The game has grown from September 1939 to Omaha Beach, so the name grows with it. Battles also load on a new screen: a picture of the map you are about to fight on, in black and white, that a line of light sweeps into colour as the battle loads.',
    art: { word: 'WARBOUND', tone: 'red' },
  },
  {
    id: '2026-12-12-omaha-chaos', date: '2026-12-12', title: 'The longest day',
    text: 'Omaha opens offshore: the transports lower their LCVPs from the davits and the first wave runs in abreast, with more boats coming all battle and no respawn on the sand. Hundreds of men on the beach, dozens of German MG 42s and mortars sweeping it (run upright across the open and you will be cut down), Texas and Arkansas firing on the bluffs, and shells that dig real craters in the sand you can shelter in.',
    art: { word: 'H-HOUR', tone: 'red' }, action: { play: 'battle-omaha' },
  },
  {
    id: '2026-12-12-menu-coins', date: '2026-12-12', title: 'A new main menu',
    text: 'Your coins now sit in a big banner on the right of the main menu, with the Shop and What\'s new below it, and your soldier stands in the middle of the barracks.',
    art: { word: 'MENU', tone: 'olive' }, action: { open: 'shop' },
  },
  {
    id: '2026-12-12-coins', date: '2026-12-12', title: 'Earn coins',
    text: 'Every battle now pays: 10 coins a kill (+5 for a headshot), 50 for a tank or an aircraft, 25 for fighting a battle to the end and 100 more for a victory. Your coins are saved to your profile (and your account, if you are signed in) and shown in the menu. Spend them later in the shop, on uniforms and kit for your own soldier.',
    art: { word: 'COINS', tone: 'paper' }, action: { open: 'shop' },
  },
  {
    id: '2026-12-11-landing-craft', date: '2026-12-11', title: 'Higgins boats on Omaha',
    text: 'Ride in on a landing craft. Pick a boat wave (Dog Green, Charlie or Dog White) and you start crouched in the well of an LCVP offshore with your squad; the men waiting in the other boats join yours. She runs in at nine knots while bullets ring off the steel ramp and shells throw up water around you, grounds, and the ramp drops on the beach (F at the ramp drops it at once). Then out into the surf. Later waves wait offshore until they have a boatload. The waterline spawns are still there.',
    art: { word: 'RAMP', tone: 'steel' }, action: { play: 'battle-omaha' },
  },
  {
    id: '2026-12-11-shermans', date: '2026-12-11', title: 'Shermans on Omaha',
    text: 'The M4A1 Sherman of the 743rd Tank Battalion lands at Dog Green: drive one ashore from the waterline on its deep-wading trunks, or swim in from the shallows in a DD with its canvas screen up. 75 mm gun with APC and HE, the M70 telescope, olive drab and white stars. AI Shermans land with the waves, the shingle slows every tank to a crawl, and the Vierville draw opens once the engineers blow the wall. The beach sand is now a proper damp tan, darker where the tide has just gone out.',
    art: { word: 'SHERMAN', tone: 'olive' }, action: { play: 'battle-omaha' },
  },
  {
    id: '2026-12-11-omaha-sand', date: '2026-12-11', title: 'Sand that looks like sand',
    text: 'The Omaha tidal flat and every beach in the game are now warm golden sand instead of grey-green, and the D-Day morning light is a little warmer.',
    art: { word: 'SAND', tone: 'paper' }, action: { play: 'battle-omaha' },
  },
  {
    id: '2026-12-11-omaha-beach', date: '2026-12-11', title: 'New map: Omaha Beach',
    text: 'D-Day, 6 June 1944. Wade ashore at Dog Green with the 116th Infantry and the Rangers, cross the open sand and the obstacles to the sea wall, take WN 72 at the Vierville draw and climb to WN 70 on the bluff. Or hold the bluffs as the Germans. Landing craft and tanks come next.',
    art: { word: 'OMAHA', tone: 'steel' }, action: { play: 'battle-omaha' },
  },
  {
    id: '2026-12-11-omaha-weapons', date: '2026-12-11', title: 'Garand, Thompson, MG 42',
    text: 'The weapons of D-Day: the Americans carry the M1 Garand (listen for the ping of the empty clip), the Thompson, the BAR with its slow and fast rates, the M1911, the scoped M1903A4, Mk 2 grenades and the bazooka. The Germans of 1944 answer with the MG 42, the MP 40, the Gewehr 43, the P 38 and the Panzerfaust; a rare StG 44 waits in their crates. N changes the BAR\'s rate and the bazooka\'s sight range.',
    art: { word: 'GARAND', tone: 'olive' }, action: { open: 'infantry' },
  },
  {
    id: '2026-12-11-us-de-1944-soldiers', date: '2026-12-11', title: 'GIs and the 1944 Wehrmacht',
    text: 'New soldiers for the first step to D-Day: American assault infantry of Omaha Beach in M1 helmets, life belts and leggings with the 29th Division patch, facing German soldiers of 1944 in M43 uniforms and M42 helmets.',
    art: { word: 'D-DAY', tone: 'steel' }, action: { open: 'infantry' },
  },
  {
    id: '2026-12-11-countries', date: '2026-12-11', title: 'Choose your country',
    text: 'Infantry mode is now grouped by country. Poland has its six battles; the USA, the Soviet Union, the United Kingdom and Japan are coming, starting with the Americans on Omaha Beach. Germany stays the enemy, and you can still fight on the German side.',
    art: { word: 'NATIONS', tone: 'paper' }, action: { open: 'infantry' },
  },
  {
    id: '2026-12-11-infantry-list', date: '2026-12-11', title: 'A shorter Polish map list',
    text: 'Infantry mode now offers six Polish battles: Railway Town, Warsaw, Last Resistance, Mokra, Wizna and Mława. Westerplatte and the Bzura stay in Story Mode. More countries are coming, starting with the Americans on Omaha Beach.',
    art: { word: 'POLSKA', tone: 'red' }, action: { open: 'infantry' },
  },
  {
    id: '2026-12-08-armour-hit-marker', date: '2026-12-08', title: 'Hit markers on tanks',
    text: 'Every hit on an enemy tank now shows on the crosshair like a hit on a soldier, with a metal clink and a "Tank hit" note when rifle or machine-gun rounds bounce off the armour. Grenades, bundles and shells show what they did.',
    art: { word: 'CLINK', tone: 'steel' }, action: { open: 'tanks' },
  },
  {
    id: '2026-12-08-tank-ai', date: '2026-12-08', title: 'Smarter tank crews',
    text: 'AI tanks no longer shoot their own men or empty vehicles, stop briefly to fire at enemy tanks, back out when stuck, and climb steep fields. Defenders fall back to the next position when one is lost.',
    art: { word: 'CREWS', tone: 'steel' }, action: { open: 'tanks' },
  },
  {
    id: '2026-12-07-tomaszow', date: '2026-12-07', title: 'New map: Tomaszów Lubelski',
    text: '17-20 September 1939: lead Col. Rowecki\'s 7TP tanks out of the Roztocze forest, take the German outpost at the forester\'s lodge, the hill north of the town and the market square in the largest Polish tank battle of the campaign. Or hold the town for Germany.',
    art: { word: 'TOMASZÓW', tone: 'paper' }, action: { play: 'battle-tomaszow' },
  },
  {
    id: '2026-12-07-mlawa', date: '2026-12-07', title: 'New map: Mława',
    text: '1-3 September 1939: storm or hold the Uniszki bunkers behind rows of rails and an anti-tank ditch that stop the panzers. German pioneers can blow the roadblock on the road to let the tanks through.',
    art: { word: 'MŁAWA', tone: 'steel' }, action: { play: 'battle-mlawa' },
  },
  {
    id: '2026-12-07-jordanow', date: '2026-12-07', title: 'New map: Jordanów',
    text: '1-2 September 1939: hold the Wysoka pass, the wooded Wysoka hill and Jordanów\'s market square with Maczek\'s motorised 10th Cavalry Brigade, or break through with the 2nd Panzer Division coming up from Slovakia.',
    art: { word: 'JORDANÓW', tone: 'olive' }, action: { play: 'battle-jordanow' },
  },
  {
    id: '2026-12-07-tank-health', date: '2026-12-07', title: 'Tank health bars',
    text: 'Tanks now show a health bar, with engine, track, gun, crew and optics icons for your own. Rifles and machine guns barely scratch armour but can crack vision blocks or hit a commander in his hatch; hand grenades on the engine deck hurt.',
    art: { word: 'PANZER', tone: 'red' }, action: { open: 'tanks' },
  },
  {
    id: '2026-12-05-mors-horses', date: '2026-12-05', title: 'Mors and cavalry horses',
    text: 'The Polish squad leader now carries the rare Mors wz. 39 sub-machine gun. On the cavalry maps saddled horses wait at the Polish spawns: press F to mount, ride with W/S and A/D, Shift to gallop.',
    art: { word: 'KAWALERIA', tone: 'olive' }, action: { play: 'battle-mokra' },
  },
  {
    id: '2026-12-04-wizna', date: '2026-12-04', title: 'New map: Wizna',
    text: '7-10 September 1939, "the Polish Thermopylae": about 720 men under Capt. Raginis in concrete bunkers above the Narew against the panzer corps of General Guderian. Take or hold the bridgehead, the bunker line and Góra Strękowa.',
    art: { word: 'WIZNA', tone: 'steel' }, action: { play: 'battle-wizna' },
  },
  {
    id: '2026-12-04-mokra', date: '2026-12-04', title: 'New map: Mokra',
    text: '1 September 1939: the Wołyńska Cavalry Brigade on foot behind a railway embankment against the 4th Panzer Division. Take or hold Mokra III, the level crossing and the church of Mokra II.',
    art: { word: 'MOKRA', tone: 'olive' }, action: { play: 'battle-mokra' },
  },
  {
    id: '2026-11-30-tank-spawn', date: '2026-11-30', title: 'Deploy in a tank',
    text: 'In infantry battles you can now pick a tank of your side on the deploy screen, as often as you like: 7TP, Vickers E or TKS for Poland, Panzer I to IV for Germany.',
    art: { word: 'TANK', tone: 'olive' }, action: { open: 'infantry' },
  },
  {
    id: '2026-11-30-panzer-iv', date: '2026-11-30', title: 'Panzer IV joins the fight',
    text: 'The Panzer IV Ausf. C and its short 7.5 cm gun: one HE shell blows a hole of about 2.6 m in a brick wall. Artillery and bombs now break buildings too.',
    art: { word: 'PZ IV', tone: 'steel' }, action: { play: 'battle-warsaw' },
  },
  {
    id: '2026-11-30-crews-metal', date: '2026-11-30', title: 'Fairer gun duels',
    text: 'Machine gunners now walk their bursts onto the target instead of hitting at once, and a fallen gunner is replaced by his assistant. Gun metal no longer shines pale in the low sun.',
    art: { word: 'CKM', tone: 'paper' }, action: { play: 'battle-last-resistance' },
  },
  {
    id: '2026-11-30-bzura-bridge', date: '2026-11-30', title: 'Cross the Bzura',
    text: 'The Bzura bridge can now be crossed on foot, by truck and by tank, with earth ramps at both ends. Take the village on the far bank.',
    art: { word: 'BZURA', tone: 'olive' }, action: { play: 'battle-bzura-crossing' },
  },
  {
    id: '2026-11-30-breach', date: '2026-11-30', title: 'Walls give way',
    text: 'Tank HE shells now blow holes in buildings and burst inside. Windows shatter, and the fallen drop and settle like real men.',
    art: { word: 'BREACH', tone: 'red' }, action: { play: 'battle-warsaw' },
  },
  {
    id: '2026-11-29-guns-stukas', date: '2026-11-29', title: 'Heavy guns and Stuka raids',
    text: 'Crewed ckm wz. 30, ckm wz. 08 and MG 34 machine guns, Bofors and Flak 30 anti-aircraft guns. Ju 87 dive bombers now hit the infantry: man a gun and shoot them down.',
    art: { word: 'FLAK', tone: 'steel' }, action: { play: 'battle-railway-town' },
  },
  {
    id: '2026-11-29-random-ai', date: '2026-11-29', title: 'A different enemy every game',
    text: 'The AI is randomised per battle, side and squad: skill, courage, flanking or waiting. Barrages and air raids fall at random times.',
    art: { word: 'RANDOM', tone: 'paper' },
  },
];

/** Newest entry (by date, then list order) whose id is not in `seen`, or null. */
export function newestUnseen(news: readonly NewsItem[], seen: ReadonlySet<string>): NewsItem | null {
  let best: NewsItem | null = null;
  for (const n of news) if (!seen.has(n.id) && (!best || n.date > best.date)) best = n;
  return best;
}

const KEY = 'ww2-news-seen';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const defaultStore = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** Ids the player has seen; empty when storage is missing, blocked or corrupt. */
export function loadSeen(store: Store | null = defaultStore()): Set<string> {
  try {
    const raw = store?.getItem(KEY);
    const arr: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** Remembers one or more ids as seen; silently does nothing when storage fails. */
export function markSeen(ids: string | readonly string[], store: Store | null = defaultStore()): void {
  try {
    const seen = loadSeen(store);
    for (const id of typeof ids === 'string' ? [ids] : ids) seen.add(id);
    store?.setItem(KEY, JSON.stringify([...seen]));
  } catch {
    /* private mode or blocked storage: the poster may show again next time */
  }
}

/** "30 Nov 2026" for a news date. */
export function newsDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return y && m && d ? `${d} ${months[m - 1]} ${y}` : iso;
}
