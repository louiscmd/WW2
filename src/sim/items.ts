// Items, supply-crate stock and what a soldier can carry.
//
// A crate holds counted stacks (rifles, cartridges, grenades, dressings...). Taking an item moves one
// unit from the crate to the soldier and changes nothing else he carries: a new rifle replaces only
// the rifle (the old one goes back in the crate), a packet of cartridges goes into the pouches of the
// weapon that fires them. Limits are physical: one long arm and one pistol, pouch capacity per
// weapon, grenade and dressing pouches, and total weight.
import { Faction, findMunition } from './ballistics';
import { findGrenade, findWeapon, InfantryClass, kitOf, type KitId, WEAPONS, type WeaponSpec } from './infantry';
import { COUNTRIES } from './countries';
import { WeaponState } from '../entities/weapon';
import { isAntiTankGrenade, MAX_AT_GRENADES } from './atGrenade';

export type ItemKind = 'weapon' | 'ammo' | 'grenade' | 'bandage' | 'medkit' | 'repairkit' | 'binoculars';

export interface Stack {
  kind: ItemKind;
  /** Weapon id, munition id or grenade id ('' for the others). */
  id: string;
  count: number;
  /** Count when full (base crates are restocked towards it). */
  full: number;
}

/** What the inventory rules need from a soldier. */
export interface Carrier {
  cls: InfantryClass;
  faction: Faction;
  weapons: WeaponState[];
  weaponIndex: number;
  slot: number;
  grenadeId: string;
  grenades: number;
  bandages: number;
  medKits: number;
  repairKits: number;
  binoculars: boolean;
}

export interface ItemInfo {
  name: string;
  /** What one unit is ("15 rounds in three chargers"). */
  unit: string;
  weightKg: number;
  description: string;
}

/** Cartridges are handed out in packets. */
export const AMMO_PACK: Record<string, { rounds: number; kg: number; unit: string }> = {
  '792_s_pl': { rounds: 15, kg: 0.38, unit: '15 rounds in three 5-round chargers' },
  '792_ss': { rounds: 15, kg: 0.38, unit: '15 rounds in three 5-round chargers' },
  '792_smk': { rounds: 15, kg: 0.37, unit: '15 armour-piercing rounds in three chargers' },
  '9x19': { rounds: 16, kg: 0.2, unit: 'carton of 16 rounds' },
  '792_ds': { rounds: 4, kg: 0.28, unit: '4 rounds (one magazine load)' },
  '792_p318': { rounds: 5, kg: 0.45, unit: '5 rounds in a cardboard packet' },
  // 1944. The M1 rifleman's cloth bandoleer: six 8-round en-bloc clips (48 rounds, about 1.4 kg).
  '3006_m2': { rounds: 48, kg: 1.45, unit: '48 rounds in six 8-round clips (bandoleer)' },
  '3006_ap': { rounds: 48, kg: 1.5, unit: '48 armour-piercing rounds in six clips' },
  '45acp': { rounds: 30, kg: 0.65, unit: '30 rounds (one Thompson magazine load)' },
  '792_kurz': { rounds: 30, kg: 0.55, unit: '30 rounds (one magazine load)' },
  // A rocket in its fibre carrying tube; a Panzerfaust is a whole new launcher (the spare one carried).
  m6a1: { rounds: 1, kg: 1.9, unit: 'one M6A1 rocket in its carrying tube' },
  pzf30: { rounds: 1, kg: 5.1, unit: 'one Panzerfaust 30 (a whole launcher)' },
  // Soviet 1942: Mosin chargers in a paper packet, Tokarev rounds to fill a drum, the PTRD's 14.5 mm in a cloth bandoleer
  '762x54r': { rounds: 15, kg: 0.36, unit: '15 rounds in three 5-round chargers' },
  '762x54r_b30': { rounds: 15, kg: 0.37, unit: '15 armour-piercing rounds in three chargers' },
  '762x25': { rounds: 35, kg: 0.42, unit: '35 rounds in a paper packet' },
  '145x114': { rounds: 4, kg: 0.8, unit: '4 rounds of 14.5 mm' },
  // Tarawa 1943
  '65_arisaka': { rounds: 30, kg: 0.65, unit: '30 rounds in six 5-round chargers' },
  '77_arisaka': { rounds: 15, kg: 0.42, unit: '15 rounds in three 5-round chargers' },
  '8_nambu': { rounds: 16, kg: 0.18, unit: 'carton of 16 rounds' },
  '30_carbine': { rounds: 30, kg: 0.5, unit: '30 rounds (two carbine magazines)' },
  '50_type89_he': { rounds: 2, kg: 1.6, unit: 'two Type 89 shells in a canvas carrier' },
  // 1942, British: the 50-round cotton bandolier (ten 5-round chargers), Boys magazines, revolver rounds by the dozen
  '303_mk7': { rounds: 50, kg: 1.45, unit: '50 rounds in ten chargers (cotton bandolier)' },
  '303_ap': { rounds: 20, kg: 0.6, unit: '20 armour-piercing rounds in four chargers' },
  '55_boys': { rounds: 5, kg: 1.1, unit: 'one 5-round Boys magazine' },
  '38_200': { rounds: 12, kg: 0.2, unit: '12 rounds (two cylinder loads)' },
};
const pack = (munition: string) => AMMO_PACK[munition] ?? { rounds: 10, kg: 0.25, unit: '10 rounds' };

/** Carrying limits. */
export const CARRY = {
  /** Total load a soldier can fight with, including uniform, helmet, belt, pack and spade (9 kg). */
  maxKg: 32,
  baseKg: 9,
  grenades: 4,
  bandages: 6,
  medKits: (cls: InfantryClass): number => (cls === InfantryClass.Medic ? 12 : 2),
  repairKits: (cls: InfantryClass): number => (cls === InfantryClass.Engineer ? 6 : 1),
};

/** How many of a grenade type fit: four hand grenades in the pouches, or two 3 kg anti-tank bundles. */
export const maxGrenadesOf = (id: string): number => (isAntiTankGrenade(findGrenade(id)) ? MAX_AT_GRENADES : CARRY.grenades);

/** Pouch (or belt box) capacity for a weapon's spare rounds: half again the standard issue. */
export const maxReserve = (spec: WeaponSpec): number => Math.round(spec.reserve * 1.5);

const WEAPON_NOTES: Record<string, string> = {
  kbk_wz29: 'Polish short rifle made at Radom from 1930, a Mauser 98 design. The standard rifle of the Polish infantry in 1939. Five rounds loaded from a charger.',
  kb_wz98a: 'Polish-made copy of the long Gewehr 98, produced in Warsaw in the 1920s and still issued in 1939 alongside the shorter wz. 29.',
  kbk_wz29_scoped: 'A wz. 29 fitted with a telescopic sight. Scoped rifles were rare in the Polish Army in 1939.',
  vis_wz35: 'Polish 9 mm semi-automatic pistol designed by Wilniewczyc and Skrzypiński, made at Radom from 1936. Eight-round magazine.',
  rkm_wz28: 'Polish licence-built Browning Automatic Rifle, the light machine gun of the infantry section. 20-round magazine; fires from the bipod or the hip.',
  kb_ppanc_wz35: 'Polish anti-tank rifle firing the high-velocity 7.92 mm DS round. Kept secret until the war; it could pierce light tank armour at close range.',
  kar98k: 'German service rifle from 1935, the Mauser 98 in its shortened form. Five-round internal magazine loaded from chargers.',
  gew98: 'The long Mauser rifle of the First World War, still issued to many German units in 1939.',
  kar98k_zf: 'Kar 98k with a telescopic sight, issued to designated marksmen.',
  p08: 'The Luger pistol, German Army sidearm since 1908, then being replaced by the P 38. Eight-round magazine.',
  mors_wz39: 'Polish 9 mm submachine gun by Wilniewczyc and Skrzypiński, made at the State Rifle Factory in Warsaw in 1939. Only some three dozen were built; a few fought in September 1939. Wooden stock, perforated barrel jacket, forward grip, two triggers (automatic and single shots). 24-round magazine.',
  mp38: 'German submachine gun with a folding stock, issued from 1938 to section leaders and vehicle crews. 32-round magazine.',
  mg34: 'German general-purpose machine gun fed by 50-round belts. The base of fire of every German infantry section.',
  pzb38: 'German single-shot anti-tank rifle firing the 7.92 mm Patrone 318. Few were in service in 1939.',
  m1garand: 'US Rifle, Caliber .30, M1: the first semi-automatic rifle issued as an army\'s standard rifle (1936). Loaded with an eight-round en-bloc clip that flies out with a "ping" after the last shot; a part-used clip cannot be topped up.',
  m1903a4: 'The Springfield M1903A3 fitted with the 2.5x Weaver M73B1 telescope for snipers, from 1943. No iron sights; with the scope over the action it is loaded a round at a time. Five rounds.',
  thompson: 'Thompson submachine gun M1A1 (1942), the simplified wartime Thompson: .45 ACP, about 700 rounds a minute, 20- or 30-round box magazines, cocking knob on the right side.',
  bar: 'Browning Automatic Rifle M1918A2, the US rifle squad\'s automatic weapon. Fires from a 20-round magazine at a slow or a fast rate (rate reducer in the butt), bipod on the flash hider.',
  m1911: 'Pistol M1911A1, the US Army\'s .45 sidearm. Seven-round magazine; heavy recoil, a big slow bullet.',
  bazooka: '2.36-inch rocket launcher M1A1. Fires the M6A1 hollow-charge rocket (about 90 mm of armour) at 83 m/s; good against tanks to about 100 m, bunkers and buildings further. Range studs on the front sight for 100, 200 and 300 yards; a two-man weapon, slow to reload alone. Mind the backblast.',
  mp40: 'German submachine gun MP 40, the MP 38 simplified for mass production. 9 mm, 32-round magazine, about 500 rounds a minute.',
  mg42: 'Maschinengewehr 42: stamped and riveted, about 1,200 rounds a minute ("Hitler\'s buzz saw"). The light machine gun of the German rifle squad in 1944; 50-round belt drums.',
  p38: 'Walther P 38, the German Army\'s 9 mm pistol from 1940, double action. Eight-round magazine.',
  g43: 'Gewehr 43, the German semi-automatic rifle of 1943, gas-operated with a 10-round detachable magazine. Issued a few to a company.',
  g43_zf4: 'Gewehr 43 with the 4x Zielfernrohr 4 on the rail on the right of the receiver, the German sniper and marksman rifle of 1944.',
  stg44: 'Sturmgewehr 44: the first assault rifle, firing the short 7.92 x 33 mm cartridge from a 30-round magazine. Few reached Normandy in June 1944.',
  mosin9130: 'Mosin-Nagant rifle model 1891/30, the Red Army\'s rifle: 7.62 x 54R, five rounds from a charger, a long barrel and a hooded front sight. Over 17 million were made.',
  mosin9130_pu: 'Sniper rifle 91/30 with the 3.5x PU telescope (1942), mounted on the left so the rifle still loads from chargers; the bolt handle is bent down. The rifle of Vasily Zaitsev at Stalingrad.',
  ppsh41: 'Shpagin submachine gun PPSh-41: stamped steel and a birch stock, 7.62 x 25 at about 1,000 rounds a minute from a 71-round drum. "Papasha", the weapon of the storm groups.',
  dp28: 'Degtyaryov DP light machine gun: the 47-round pan on top, gas-operated, only six moving parts. About 550 rounds a minute; the section\'s automatic weapon.',
  ptrd41: 'Degtyaryov anti-tank rifle PTRD-41: one 14.5 mm armour-piercing incendiary round at a time, 2 metres long, through some 35 mm of armour at 100 m. Fire from the bipod, aim for the sides.',
  tt33: 'Tokarev TT-33, the Red Army\'s pistol: 7.62 x 25, eight rounds, a fast, flat-shooting cartridge.',
  pzb39: 'Panzerbuechse 39: the German anti-tank rifle of 1940-42, the PzB 38 made simpler. A 7.92 mm tungsten-cored round at 1,210 m/s; it bounced off the T-34.',
  type38: 'Arisaka Type 38 (1905), the Japanese rifle of two wars: 6.5 mm, five rounds from a charger, long and heavy but accurate with little recoil. The sliding dust cover over the bolt rattled, so many men took it off.',
  type99: 'Arisaka Type 99 (1939): the shorter 7.7 mm successor of the Type 38, with a folding wire monopod and anti-aircraft lead arms on the rear sight. Five rounds.',
  type97_sniper: 'Type 97 sniper rifle: a Type 38 with a turned-down bolt and a 2.5x scope offset to the left so the rifle can still be loaded from chargers. The 6.5 mm round made little smoke or flash, hard to spot in the palms.',
  type96: 'Type 96 light machine gun (1936): 6.5 mm, 30-round curved magazine on top, sights offset to the left, finned barrel and carrying handle. The section\'s automatic weapon.',
  nambu14: 'Nambu Type 14 pistol (1925), 8 mm, eight-round magazine. Weak cartridge; carried by petty officers and corpsmen.',
  type89: 'Type 89 grenade discharger, the "knee mortar": a 50 mm tube on a curved base plate set on the ground. Throws the Type 89 shell to some 670 m; deadly in the hands of a practised crew. The range marks here go to 150 m.',
  m1carbine: 'US Carbine, Caliber .30, M1: light (2.4 kg) and handy, 15-round magazine, semi-automatic. Carried by Marine officers, NCOs, corpsmen and crews.',
  smle: 'Rifle No. 1 Mk III*, the Short Magazine Lee-Enfield: the British Army\'s rifle since 1907. A ten-round magazine and a smooth bolt that cocks on closing: a trained rifleman fired fifteen aimed rounds a minute. Sights in yards.',
  smle_t: 'The SMLE fitted with a 3x Aldis or PPCo telescope on a side mount, the "(T)": the sniper rifle of the Eighth Army in the desert.',
  bren: 'Bren light machine gun Mk I, the Czech ZB vz. 26 made at Enfield for the .303 round: 30-round top magazine, about 500 rounds a minute, accurate enough to snipe with. The base of fire of every British section.',
  thompson_1928: 'Thompson M1928A1 bought from the United States in 1940: .45 ACP, about 700 rounds a minute, finned barrel, Cutts compensator and fore grip; 20-round box magazines. Carried by section commanders and patrols.',
  enfield_no2: 'Pistol, Revolver, No. 2 Mk I*: .38/200, six rounds, double action only (the hammer spur was taken off so it would not snag inside tanks). Breaks open to reload.',
  boys: 'Boys anti-tank rifle Mk I: .55 in, bolt action, 5-round top magazine, monopod and muzzle brake. Punches through about 23 mm of armour at 100 m: light tanks, armoured cars and the sides of Italian tanks. Brutal recoil. Sights for 300 and 500 yards.',
  panzerfaust: 'Panzerfaust 30: a throw-away launcher with a 149 mm hollow-charge warhead that goes through about 200 mm of armour. Effective at 30 m; fire it from under the arm, nobody behind you.',
};

const MODE_NAME: Record<string, string> = { bolt: 'Bolt action', semi: 'Semi-automatic', auto: 'Automatic', single: 'Single shot' };
export const fireModeName = (spec: WeaponSpec): string => MODE_NAME[spec.mode] ?? spec.mode;
export const countryOf = (spec: WeaponSpec): string => (spec.nation ? COUNTRIES[spec.nation].name : spec.side === Faction.Poland ? 'Poland' : 'Germany');
/** A pistol is carried as the sidearm; everything else is the long arm. */
export const isSidearm = (spec: WeaponSpec): boolean => spec.category === 'pistol';

export function itemInfo(kind: ItemKind, id: string): ItemInfo {
  switch (kind) {
    case 'weapon': {
      const w = findWeapon(id);
      const feed = w.enBloc ? 'en-bloc clip' : w.category === 'mg' ? 'belt' : w.category === 'launcher' ? 'rocket' : 'magazine';
      const unit = w.category === 'launcher' ? (w.disposable ? 'Single shot, disposable' : 'Single shot, loaded from the rear') : `${fireModeName(w)}, ${w.magazine}-round ${feed}`;
      return { name: w.name, unit, weightKg: w.weightKg, description: WEAPON_NOTES[id] ?? '' };
    }
    case 'ammo': {
      const m = findMunition(id);
      const p = pack(id);
      return { name: m.name, unit: p.unit, weightKg: p.kg, description: `Cartridges for: ${WEAPONS.filter((w) => w.munition === id || compatible(w, id)).filter((w) => w.reserve > 0 && w.category !== 'aircraftGun').map((w) => w.name).join(', ')}.` };
    }
    case 'grenade': {
      const g = findGrenade(id);
      return { name: g.name, unit: isAntiTankGrenade(g) ? 'one bundle' : 'one grenade', weightKg: g.massKg, description: `${g.note} Fuse ${g.fuse} s.` };
    }
    case 'bandage':
      return { name: 'Field dressing', unit: 'one dressing', weightKg: 0.08, description: 'Personal field dressing to stop bleeding. Takes a few seconds to apply.' };
    case 'medkit':
      return { name: 'Medical kit', unit: 'one kit', weightKg: 0.25, description: 'Dressings, splints and morphine. Medics use it to treat wounded comrades.' };
    case 'repairkit':
      return { name: 'Repair kit', unit: 'one kit', weightKg: 0.9, description: 'Tools and spare parts to get a damaged vehicle moving again.' };
    case 'binoculars':
      return { name: 'Binoculars', unit: 'one pair', weightKg: 0.9, description: '6×30 field glasses for spotting the enemy.' };
  }
}

/** Same calibre and cartridge family (anti-tank rifle rounds do not fit a rifle and vice versa). */
/**
 * Cartridges that can share a pouch: the same id, or Polish and German 7.92x57 mm ball (the same Mauser
 * cartridge, loaded in the same 5-round chargers; a soldier would not keep them apart). Armour-piercing and
 * other special loads stay apart.
 */
export function interchangeable(a: string, b: string): boolean {
  return a === b || (BALL_792.has(a) && BALL_792.has(b));
}
const BALL_792 = new Set(['792_s_pl', '792_ss']);

export function compatible(spec: WeaponSpec, munition: string): boolean {
  const a = findMunition(spec.munition), b = findMunition(munition);
  const at = (id: string): boolean => id === '792_ds' || id === '792_p318';
  // the same bore is not enough where the cases differ: 7.92 x 57 and the StG 44's 7.92 x 33 Kurz
  const kurz = (id: string): boolean => id === '792_kurz';
  // nor between the Soviet rifle round and the Tokarev pistol round (both 7.62 mm)
  const tok = (id: string): boolean => id === '762x25';
  // the .30 Carbine is the .30-06's bore in a short pistol-like case
  const carbine = (id: string): boolean => id === '30_carbine';
  return a.diameterMm === b.diameterMm && at(spec.munition) === at(munition) && (spec.munition === '9x19') === (munition === '9x19') && kurz(spec.munition) === kurz(munition)
    && tok(spec.munition) === tok(munition) && carbine(spec.munition) === carbine(munition);
}

// ---------------------------------------------------------------------------------------------
// Crate stock
// ---------------------------------------------------------------------------------------------
const BASE_STOCK: Record<KitId, [ItemKind, string, number][]> = {
  PL: [
    ['weapon', 'kbk_wz29', 6], ['weapon', 'kb_wz98a', 4], ['weapon', 'rkm_wz28', 1], ['weapon', 'kbk_wz29_scoped', 1], ['weapon', 'kb_ppanc_wz35', 1], ['weapon', 'vis_wz35', 3], ['weapon', 'mors_wz39', 2],
    ['ammo', '792_s_pl', 40], ['ammo', '9x19', 16], ['ammo', '792_ds', 8],
    ['grenade', 'wz33', 10], ['grenade', 'wz24', 8], ['grenade', 'wiazka_wz33', 2],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
  DE: [
    ['weapon', 'kar98k', 6], ['weapon', 'gew98', 3], ['weapon', 'mp38', 2], ['weapon', 'mg34', 1], ['weapon', 'kar98k_zf', 1], ['weapon', 'pzb38', 1], ['weapon', 'p08', 3],
    ['ammo', '792_ss', 40], ['ammo', '792_smk', 10], ['ammo', '9x19', 20], ['ammo', '792_p318', 8],
    ['grenade', 'stg24', 16], ['grenade', 'geballte_ladung', 2],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
  // Germany, Normandy 1944: one StG 44 at a main base only (rare there in June 1944)
  DE44: [
    ['weapon', 'kar98k', 6], ['weapon', 'g43', 2], ['weapon', 'mp40', 2], ['weapon', 'mg42', 1], ['weapon', 'kar98k_zf', 1], ['weapon', 'g43_zf4', 1],
    ['weapon', 'panzerfaust', 2], ['weapon', 'p38', 3], ['weapon', 'stg44', 1],
    ['ammo', '792_ss', 40], ['ammo', '792_smk', 10], ['ammo', '9x19', 20], ['ammo', '792_kurz', 4], ['ammo', 'pzf30', 4],
    ['grenade', 'stg24', 16],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
  // Red Army, Stalingrad 1942
  SU: [
    ['weapon', 'mosin9130', 7], ['weapon', 'ppsh41', 3], ['weapon', 'dp28', 1], ['weapon', 'mosin9130_pu', 1], ['weapon', 'ptrd41', 1], ['weapon', 'tt33', 3],
    ['ammo', '762x54r', 40], ['ammo', '762x54r_b30', 8], ['ammo', '762x25', 16], ['ammo', '145x114', 8],
    ['grenade', 'f1', 12], ['grenade', 'rgd33', 10],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
  // Germany, 6th Army 1942
  DE42: [
    ['weapon', 'kar98k', 7], ['weapon', 'mp40', 3], ['weapon', 'mg34', 1], ['weapon', 'kar98k_zf', 1], ['weapon', 'pzb39', 1], ['weapon', 'p08', 3],
    ['ammo', '792_ss', 40], ['ammo', '792_smk', 10], ['ammo', '9x19', 20], ['ammo', '792_p318', 8],
    ['grenade', 'stg24', 16], ['grenade', 'geballte_ladung', 2],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
  // Special Naval Landing Force, Betio 1943
  JP: [
    ['weapon', 'type38', 6], ['weapon', 'type99', 4], ['weapon', 'type96', 1], ['weapon', 'type97_sniper', 1], ['weapon', 'type89', 1], ['weapon', 'nambu14', 3],
    ['ammo', '65_arisaka', 30], ['ammo', '77_arisaka', 16], ['ammo', '8_nambu', 10], ['ammo', '50_type89_he', 6],
    ['grenade', 'type97', 18], ['grenade', 'type99_mine', 2],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
  // US Marines, Tarawa 1943
  USMC: [
    ['weapon', 'm1garand', 8], ['weapon', 'm1carbine', 3], ['weapon', 'thompson', 2], ['weapon', 'bar', 2], ['weapon', 'm1903a4', 1], ['weapon', 'bazooka', 1], ['weapon', 'm1911', 3],
    ['ammo', '3006_m2', 20], ['ammo', '3006_ap', 4], ['ammo', '30_carbine', 8], ['ammo', '45acp', 16], ['ammo', 'm6a1', 6],
    ['grenade', 'mk2', 18],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
  // British Eighth Army, October 1942
  UK: [
    ['weapon', 'smle', 8], ['weapon', 'bren', 1], ['weapon', 'thompson_1928', 2], ['weapon', 'smle_t', 1], ['weapon', 'boys', 1], ['weapon', 'enfield_no2', 3],
    ['ammo', '303_mk7', 20], ['ammo', '303_ap', 4], ['ammo', '45acp', 12], ['ammo', '55_boys', 6], ['ammo', '38_200', 6],
    ['grenade', 'no36', 16],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
  // Afrikakorps, 1942
  DAK: [
    ['weapon', 'kar98k', 7], ['weapon', 'mp40', 2], ['weapon', 'mg34', 1], ['weapon', 'kar98k_zf', 1], ['weapon', 'pzb38', 1], ['weapon', 'p08', 3],
    ['ammo', '792_ss', 40], ['ammo', '792_smk', 10], ['ammo', '9x19', 20], ['ammo', '792_p318', 8],
    ['grenade', 'stg24', 16], ['grenade', 'geballte_ladung', 2],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
  // US Army, June 1944
  US: [
    ['weapon', 'm1garand', 8], ['weapon', 'thompson', 2], ['weapon', 'bar', 1], ['weapon', 'm1903a4', 1], ['weapon', 'bazooka', 1], ['weapon', 'm1911', 3],
    ['ammo', '3006_m2', 20], ['ammo', '3006_ap', 4], ['ammo', '45acp', 16], ['ammo', 'm6a1', 8],
    ['grenade', 'mk2', 16],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
};

/** Contents of a new crate: a main base holds the full stock, a forward position about half. */
export function crateStock(faction: Faction, main: boolean): Stack[] {
  return BASE_STOCK[kitOf(faction)].map(([kind, id, n]) => {
    // the rare StG 44 is only at a main base
    const count = main ? n : id === 'stg44' ? 0 : Math.ceil(n / 2);
    return { kind, id, count, full: count };
  });
}

// ---------------------------------------------------------------------------------------------
// Weight
// ---------------------------------------------------------------------------------------------
export function carriedKg(c: Carrier): number {
  let kg = CARRY.baseKg;
  for (const w of c.weapons) {
    kg += w.spec.weightKg;
    const p = pack(w.munition.id);
    kg += (w.reserve / p.rounds) * p.kg;
  }
  if (c.grenades > 0) kg += c.grenades * findGrenade(c.grenadeId).massKg;
  kg += c.bandages * 0.08 + c.medKits * 0.25 + c.repairKits * 0.9 + (c.binoculars ? 0.9 : 0);
  return kg;
}

/**
 * Brings a kit down to the carrying limit by leaving reserve rounds behind, heaviest rounds first
 * (the German anti-tank rifleman's PzB 38 cartridges: the rest rode with his No. 2).
 */
export function trimToLimit(c: Carrier): void {
  const order = [...c.weapons].sort((a, b) => {
    const pa = pack(a.munition.id), pb = pack(b.munition.id);
    return pb.kg / pb.rounds - pa.kg / pa.rounds;
  });
  for (const w of order) {
    while (w.reserve > 0 && carriedKg(c) > CARRY.maxKg + 1e-6) w.reserve--;
  }
}

// ---------------------------------------------------------------------------------------------
// Taking and returning
// ---------------------------------------------------------------------------------------------
export interface Result {
  ok: boolean;
  /** Why not (shown to the player). */
  reason?: string;
  /** Units moved. */
  moved?: number;
}

const fail = (reason: string): Result => ({ ok: false, reason });

function addToStock(stock: Stack[], kind: ItemKind, id: string, n: number): void {
  if (n <= 0) return;
  const s = stock.find((x) => x.kind === kind && x.id === id);
  if (s) s.count += n;
  else stock.push({ kind, id, count: n, full: 0 });
}

/** Spare rounds of a weapon handed back as whole packets (loose rounds stay with the soldier). */
function returnRounds(stock: Stack[], w: WeaponState): void {
  const p = pack(w.munition.id);
  const packets = Math.floor(w.reserve / p.rounds);
  addToStock(stock, 'ammo', w.munition.id, packets);
  w.reserve -= packets * p.rounds;
}

/** Why one unit of this stack cannot be taken now, or null if it can. */
export function cannotTake(c: Carrier, st: Stack): string | null {
  if (st.count <= 0) return 'None left';
  const kg = carriedKg(c);
  const heavy = (add: number): string | null => (kg + add > CARRY.maxKg + 1e-6 ? `Too heavy: ${(kg + add).toFixed(1)} of ${CARRY.maxKg} kg` : null);
  switch (st.kind) {
    case 'weapon': {
      const spec = findWeapon(st.id);
      if (c.weapons.some((w) => w.spec.id === st.id)) return 'Already carried';
      const old = c.weapons.find((w) => isSidearm(w.spec) === isSidearm(spec));
      return heavy(spec.weightKg - (old ? old.spec.weightKg : 0));
    }
    case 'ammo': {
      const p = pack(st.id);
      const fits = c.weapons.filter((w) => compatible(w.spec, st.id) && w.spec.reserve > 0);
      if (!fits.length) return 'No weapon for this ammunition';
      const room = fits.some((w) => (w.munition.id === st.id || w.reserve === 0) && w.reserve < maxReserve(w.spec));
      if (!room) {
        const other = fits.find((w) => w.munition.id !== st.id && w.reserve > 0);
        if (other) return `${other.spec.name} pouches hold ${findMunition(other.munition.id).name}: put those back first`;
        return 'Ammunition pouches full';
      }
      return heavy(p.kg);
    }
    case 'grenade': {
      if (c.grenades > 0 && c.grenadeId !== st.id) return `Put back your ${findGrenade(c.grenadeId).name} first`;
      const limit = maxGrenadesOf(st.id);
      if (c.grenades >= limit) return limit < CARRY.grenades ? `Too bulky to carry more than ${limit}` : `Grenade pouches full (${limit})`;
      return heavy(findGrenade(st.id).massKg);
    }
    case 'bandage':
      return c.bandages >= CARRY.bandages ? `Dressing pouch full (${CARRY.bandages})` : heavy(0.08);
    case 'medkit':
      return c.medKits >= CARRY.medKits(c.cls) ? (c.cls === InfantryClass.Medic ? 'Medical bag full' : 'Only medics carry more medical kits') : heavy(0.25);
    case 'repairkit':
      return c.repairKits >= CARRY.repairKits(c.cls) ? (c.cls === InfantryClass.Engineer ? 'Tool bag full' : 'Only engineers carry more repair kits') : heavy(0.9);
    case 'binoculars':
      return c.binoculars ? 'Already carried' : heavy(0.9);
  }
}

/**
 * Takes one unit of stock[index]. A weapon goes to its slot (long arm or pistol) and the weapon it
 * replaces goes back into the crate; spare rounds move to the new weapon if they fit it, otherwise
 * they go back as packets.
 */
export function takeOne(c: Carrier, stock: Stack[], index: number): Result {
  const st = stock[index];
  if (!st) return fail('Nothing there');
  const why = cannotTake(c, st);
  if (why) return fail(why);
  st.count--;
  switch (st.kind) {
    case 'weapon': {
      const spec = findWeapon(st.id);
      const nw = new WeaponState(spec);
      nw.reserve = 0;
      const side = isSidearm(spec);
      const oldIdx = c.weapons.findIndex((w) => isSidearm(w.spec) === side);
      if (oldIdx >= 0) {
        const old = c.weapons[oldIdx];
        if (old.munition.id === spec.munition || compatible(spec, old.munition.id) && old.reserve > 0) {
          nw.munition = old.munition;
          const keep = Math.min(old.reserve, maxReserve(spec));
          nw.reserve = keep;
          old.reserve -= keep;
        }
        returnRounds(stock, old);
        addToStock(stock, 'weapon', old.spec.id, 1);
        c.weapons[oldIdx] = nw;
      } else {
        c.weapons.push(nw);
      }
      // long arm first, pistol second
      c.weapons.sort((a, b) => Number(isSidearm(a.spec)) - Number(isSidearm(b.spec)));
      c.weaponIndex = c.weapons.indexOf(nw);
      c.slot = c.weaponIndex + 1;
      break;
    }
    case 'ammo': {
      const p = pack(st.id);
      const fits = c.weapons.filter((w) => compatible(w.spec, st.id) && w.spec.reserve > 0);
      const w = fits.find((x) => x.munition.id === st.id && x.reserve < maxReserve(x.spec)) ?? fits.find((x) => x.reserve === 0)!;
      if (w.munition.id !== st.id) w.munition = findMunition(st.id); // empty pouches: load the new type
      const room = maxReserve(w.spec) - w.reserve;
      w.reserve += Math.min(room, p.rounds);
      break;
    }
    case 'grenade':
      c.grenadeId = st.id;
      c.grenades++;
      break;
    case 'bandage':
      c.bandages++;
      break;
    case 'medkit':
      c.medKits++;
      break;
    case 'repairkit':
      c.repairKits++;
      break;
    case 'binoculars':
      c.binoculars = true;
      break;
  }
  return { ok: true, moved: 1 };
}

/** Takes as many units as fit (shift-click). */
export function takeMany(c: Carrier, stock: Stack[], index: number): Result {
  let n = 0;
  const kind = stock[index]?.kind;
  const limit = kind === 'weapon' || kind === 'binoculars' ? 1 : 99;
  let last: Result = fail('Nothing there');
  while (n < limit) {
    last = takeOne(c, stock, index);
    if (!last.ok) break;
    n++;
  }
  return n ? { ok: true, moved: n } : last;
}

/** Things the soldier can put back into the crate. */
export type Returnable = { kind: 'weapon'; index: number } | { kind: 'ammo'; index: number } | { kind: Exclude<ItemKind, 'weapon' | 'ammo'> };

/**
 * Puts one unit back into the crate. A weapon can only go back if another weapon remains to fight
 * with; its spare rounds go back with it as packets.
 */
export function putBack(c: Carrier, stock: Stack[], what: Returnable, all = false): Result {
  switch (what.kind) {
    case 'weapon': {
      const w = c.weapons[what.index];
      if (!w) return fail('Nothing there');
      if (c.weapons.length <= 1) return fail('Keep at least one weapon');
      returnRounds(stock, w);
      addToStock(stock, 'weapon', w.spec.id, 1);
      c.weapons.splice(what.index, 1);
      c.weaponIndex = 0;
      c.slot = 1;
      return { ok: true, moved: 1 };
    }
    case 'ammo': {
      const w = c.weapons[what.index];
      if (!w) return fail('Nothing there');
      const p = pack(w.munition.id);
      const packets = all ? Math.floor(w.reserve / p.rounds) : Math.min(1, Math.floor(w.reserve / p.rounds));
      if (packets <= 0) return fail('Less than a full packet left');
      w.reserve -= packets * p.rounds;
      addToStock(stock, 'ammo', w.munition.id, packets);
      return { ok: true, moved: packets };
    }
    case 'grenade': {
      if (c.grenades <= 0) return fail('None carried');
      const n = all ? c.grenades : 1;
      c.grenades -= n;
      addToStock(stock, 'grenade', c.grenadeId, n);
      if (c.grenades === 0 && c.slot === 3) c.slot = c.weaponIndex + 1;
      return { ok: true, moved: n };
    }
    case 'bandage':
    case 'medkit':
    case 'repairkit': {
      const key = what.kind === 'bandage' ? 'bandages' : what.kind === 'medkit' ? 'medKits' : 'repairKits';
      if (c[key] <= 0) return fail('None carried');
      const n = all ? c[key] : 1;
      c[key] -= n;
      addToStock(stock, what.kind, '', n);
      return { ok: true, moved: n };
    }
    case 'binoculars':
      if (!c.binoculars) return fail('None carried');
      c.binoculars = false;
      addToStock(stock, 'binoculars', '', 1);
      if (c.slot === 6) c.slot = c.weaponIndex + 1;
      return { ok: true, moved: 1 };
  }
}

/** Tops up the spare rounds of every carried weapon from the crate (one click resupply). */
export function fillAmmo(c: Carrier, stock: Stack[]): number {
  let n = 0;
  for (const w of c.weapons) {
    const i = stock.findIndex((s) => s.kind === 'ammo' && s.id === w.munition.id);
    if (i < 0) continue;
    while (w.reserve < maxReserve(w.spec) && takeOne(c, stock, i).ok) n++;
  }
  return n;
}

/** Base crates are slowly refilled from the rear: one unit of something that ran short. */
export function restockOne(stock: Stack[], rnd = Math.random): boolean {
  const low = stock.filter((s) => s.count < s.full);
  if (!low.length) return false;
  low[Math.floor(rnd() * low.length)].count++;
  return true;
}
