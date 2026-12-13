// Nations per side. A battle always has two teams (Faction.Poland = the Allied team, Faction.Germany = the Axis
// team, the enum names are kept from the 1939 game); each scenario says which NATION plays each team, e.g. US vs DE.
// Everything the player sees (side names, flags, armies, AI names, ranks, uniforms, kit) comes from the nation.
// The active mapping is set when a Battle is built (both machines load the same scenario id online) and reset
// to Poland vs Germany when it is disposed. Data and lookups only (no rendering).
import { Faction } from './ballistics';
import { COUNTRIES, type CountryId } from './countries';

/** Nation of each team, keyed by Faction.Poland and Faction.Germany. */
export type SideNations = Record<number, CountryId>;

/** The 1939 pairing: every scenario without `nations` is Poland vs Germany. */
export const DEFAULT_NATIONS: Readonly<SideNations> = { [Faction.Poland]: 'PL', [Faction.Germany]: 'DE' };

export interface NationProfile {
  /** Short army name for side cards, e.g. 'US Army'. */
  army: string;
  /** Team label over the ticket counter, in the nation's own words: 'POLSKA', 'DEUTSCHLAND', 'USA'. */
  label: string;
  /** AI soldier surnames. */
  names: string[];
  /** Name of the n-th AI squad. */
  squad: (n: number) => string;
  /** Rank shown in kill notices, indexed by InfantryClass (0 Rifleman .. 6 Squad Leader). */
  ranks: string[];
  /**
   * Soldier model family (tools/blender/soldier.py): PL and DE are the 1939 soldiers, US the US Army of 1944,
   * UK the British 8th Army of 1942 (El Alamein).
   * Nations without a model of their own borrow one. Germany's 1939 or 1944 look depends on the battle
   * (soldierVariant).
   */
  body: 'PL' | 'DE' | 'US' | 'SU' | 'JP' | 'UK';
  /** Colour overrides for the soldier's model materials (helmet, legwear, boots, leather, canvas, metal_paint). */
  colours?: Partial<Record<'helmet' | 'legwear' | 'boots' | 'leather' | 'canvas' | 'metal_paint', number>>;
  /** Cavalry horses at the team's spawns (only the Polish Army of 1939). */
  cavalry: boolean;
  /**
   * Radio and voice: who the team's radio messages come from ('Radio', 'Musen-han') and short battle shouts in the
   * nation's own words (for battle scripts and soldiers' calls). Optional: nations without them use 'Radio' and none.
   */
  voice?: {
    radio: string;
    /** Shouts of an attack or a charge. */
    charge: string[];
    /** Calls for a medic or corpsman. */
    medic: string[];
    /** A grenade coming in. */
    grenade: string[];
  };
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 21st ... */
export const ordinal = (n: number): string => {
  const t = n % 100;
  const suf = t >= 11 && t <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suf}`;
};

export const NATION_PROFILES: Partial<Record<CountryId, NationProfile>> = {
  PL: {
    label: 'POLSKA',
    army: 'Wojsko Polskie',
    names: ['Kowalski', 'Nowak', 'Wisniewski', 'Wojcik', 'Kaminski', 'Lewandowski', 'Zielinski', 'Szymanski', 'Wozniak', 'Dabrowski', 'Kozlowski', 'Mazur', 'Krawczyk', 'Grabowski'],
    squad: (n) => `${n}. drużyna`,
    // Polish Army: strzelec, starszy strzelec, saper (engineer private), kapral (section leader)
    ranks: ['Strzelec', 'Strzelec', 'Starszy strzelec', 'Starszy strzelec', 'Saper', 'Strzelec', 'Kapral'],
    body: 'PL',
    cavalry: true,
  },
  DE: {
    label: 'DEUTSCHLAND',
    army: 'Wehrmacht',
    names: ['Mueller', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Meyer', 'Wagner', 'Becker', 'Schulz', 'Hoffmann', 'Koch', 'Richter', 'Klein', 'Wolf'],
    squad: (n) => `${n}. Gruppe`,
    // Wehrmacht: Schütze, Gefreiter (MG and medical), Obergefreiter (marksman), Pionier, Unteroffizier (Gruppenführer)
    ranks: ['Schütze', 'Gefreiter', 'Gefreiter', 'Obergefreiter', 'Pionier', 'Schütze', 'Unteroffizier'],
    body: 'DE',
    cavalry: false,
  },
  US: {
    label: 'USA',
    army: 'US Army',
    names: ['Miller', 'Johnson', 'Smith', 'Brown', 'Davis', 'Wilson', 'Anderson', 'Taylor', 'Thomas', 'Moore', 'Martin', 'Jackson', 'Kowalczyk', 'Sullivan', 'Rossi', 'Garcia', 'O\'Brien', 'Schultz'],
    squad: (n) => `${ordinal(n)} Squad`,
    // 1944 rifle squad: privates and PFCs, the BAR man a PFC, a staff sergeant leading
    ranks: ['Private', 'Private First Class', 'Private First Class', 'Private First Class', 'Private', 'Private', 'Staff Sergeant'],
    // US Army, Omaha Beach (29th and 1st Infantry Divisions): its own soldier model
    body: 'US',
    cavalry: false,
    voice: { radio: 'Radio', charge: ['Let\'s go! Move!', 'Get off the beach!', 'Follow me!'], medic: ['Medic!', 'Aidman!'], grenade: ['Grenade!'] },
  },
  SU: {
    label: 'SSSR',
    army: 'Red Army',
    // the 62nd Army at Stalingrad drew its men from the whole Union: Russian, Ukrainian, Belarusian, Kazakh,
    // Georgian, Uzbek and Tatar names (Sgt Pavlov's group in the house on 9 January Square was of eleven nationalities)
    names: ['Ivanov', 'Smirnov', 'Kuznetsov', 'Popov', 'Vasiliev', 'Petrov', 'Sokolov', 'Mikhailov', 'Fedorov', 'Morozov', 'Volkov', 'Alekseev',
      'Shevchenko', 'Bondarenko', 'Kovalenko', 'Abdullayev', 'Nurpeisov', 'Gogidze', 'Sabgaida', 'Glushchenko', 'Turgunov', 'Ramazanov'],
    squad: (n) => `${n}-ye otdeleniye`,
    // 1942 ranks: krasnoarmeyets (private), yefreytor (lance corporal: the DP gunner and the medic orderly),
    // mladshiy serzhant leading a section
    ranks: ['Krasnoarmeyets', 'Yefreytor', 'Yefreytor', 'Krasnoarmeyets', 'Krasnoarmeyets', 'Krasnoarmeyets', 'Mladshiy serzhant'],
    // Red Army, autumn 1942 (Stalingrad): its own soldier model (public/models/soldier_su.glb)
    body: 'SU',
    cavalry: false,
  },
  UK: {
    label: 'BRITAIN',
    army: 'Eighth Army',
    names: ['Smith', 'Jones', 'Williams', 'Taylor', 'Davies', 'Evans', 'Thomas', 'Roberts', 'Walker', 'Wright', 'Robinson', 'Hughes',
      'MacDonald', 'Campbell', 'Stewart', 'Fraser', 'Murray', 'Ross', 'Cameron', 'Grant', 'Atkins', 'Clarke', 'Hall', 'Wood'],
    squad: (n) => `${n} Section`,
    // British infantry section, 1942: privates, the Bren No. 1 a lance corporal, a sapper of the Royal Engineers
    // clearing the minefield gaps, a corporal commanding (the section's insignia are on the soldier model)
    ranks: ['Private', 'Private', 'Lance Corporal', 'Private', 'Sapper', 'Private', 'Corporal'],
    // Eighth Army at El Alamein, October 1942: its own soldier model (battledress, 37 pattern webbing, Brodie helmet)
    body: 'UK',
    cavalry: false,
  },
  // Imperial Japanese Navy, Special Naval Landing Force (Rikusentai): the Sasebo 7th SNLF and the 3rd Special Base
  // Force on Betio under Rear Admiral Shibasaki Keiji, November 1943. Navy ranks (the Navy's own, not the Army's):
  // ittō heisō / jōtō heisō (seaman first class / superior seaman), heichō (leading seaman), nitō heisō (petty officer
  // second class) leading the section (buntai); the corpsman an ittō eisei-hei, the engineer a kōsakuhei.
  JP: {
    label: 'NIPPON',
    army: 'Special Naval Landing Force',
    names: ['Sato', 'Suzuki', 'Takahashi', 'Tanaka', 'Watanabe', 'Ito', 'Yamamoto', 'Nakamura', 'Kobayashi', 'Kato', 'Yoshida', 'Yamada', 'Sasaki', 'Matsumoto', 'Inoue', 'Kimura', 'Hayashi', 'Shimizu'],
    squad: (n) => `Dai ${n} buntai`,
    ranks: ['Ittō Heisō', 'Ittō Eisei-hei', 'Jōtō Heisō', 'Heichō', 'Kōsakuhei', 'Jōtō Heisō', 'Nitō Heisō'],
    body: 'JP',
    cavalry: false,
    voice: { radio: 'Musen-han', charge: ['Totsugeki! (Charge!)', 'Susume! (Forward!)', 'Tennōheika banzai!'], medic: ['Eisei-hei! (Corpsman!)'], grenade: ['Shuryūdan! (Grenade!)'] },
  },
};

/**
 * The US Marine Corps (2nd Marine Division on Tarawa, November 1943): the United States against Japan. Rifle squads
 * of privates and PFCs led by a sergeant (the BAR man a PFC, the corpsman a Navy pharmacist's mate).
 */
export const USMC_PROFILE: NationProfile = {
  label: 'USA',
  army: 'US Marine Corps',
  names: ['Miller', 'Johnson', 'Smith', 'Brown', 'Davis', 'Wilson', 'Anderson', 'Taylor', 'Hawkins', 'Bonnyman', 'Kelly', 'Murphy', 'Novak', 'Hernandez', 'Romano', 'Olsen', 'Washington', 'Lee'],
  squad: (n) => `${ordinal(n)} Squad`,
  ranks: ['Private', 'Pharmacist\'s Mate 3c', 'Private First Class', 'Private First Class', 'Private', 'Private', 'Sergeant'],
  body: 'US',
  cavalry: false,
  voice: { radio: 'Radio', charge: ['Let\'s go, Marines!', 'Over the seawall!', 'Gung ho!'], medic: ['Corpsman!', 'Corpsman up!'], grenade: ['Grenade!'] },
};

/** The team a nation's profile falls back to when it has no data of its own. */
const fallbackProfile = (f: Faction): NationProfile => NATION_PROFILES[f === Faction.Germany ? 'DE' : 'PL']!;

/** Nation mapping of a scenario (missing entries default to Poland vs Germany). */
export function scenarioNations(sc: { nations?: Partial<SideNations> }): SideNations {
  return { ...DEFAULT_NATIONS, ...(sc.nations ?? {}) } as SideNations;
}

let active: SideNations = { ...DEFAULT_NATIONS };

/** Sets the nations of the battle being played (Battle constructor), or resets them (no argument). */
export function setActiveNations(n?: Partial<SideNations>): void {
  active = { ...DEFAULT_NATIONS, ...(n ?? {}) } as SideNations;
}

export const activeNations = (): Readonly<SideNations> => active;

/** Nation playing a team in the active battle (Poland/Germany outside battles). */
export const nationOf = (f: Faction, n: SideNations = active): CountryId => n[f] ?? DEFAULT_NATIONS[f] ?? 'PL';

/** The nation is the team's original 1939 nation, so its vehicles, aircraft and horses exist in game. */
export const nativeKit = (f: Faction, n: SideNations = active): boolean => f !== Faction.None && nationOf(f, n) === DEFAULT_NATIONS[f];

/**
 * The 1939 vehicles, tanks and aircraft are used only in a 1939 battle (Poland vs Germany): in a battle of another
 * nation (US vs Germany ...) neither team gets them, the Germans included, until each nation's own exist.
 */
export const kit1939 = (f: Faction, n: SideNations = active): boolean => nativeKit(f, n) && nativeKit(Faction.Poland, n) && nativeKit(Faction.Germany, n);

/** The nation the team fights in a battle. */
const foeOf = (f: Faction, n: SideNations): CountryId => nationOf(f === Faction.Germany ? Faction.Poland : Faction.Germany, n);

/** The United States against Japan is the Marine Corps (Tarawa); against Germany the US Army. */
const marines = (f: Faction, n: SideNations): boolean => nationOf(f, n) === 'US' && foeOf(f, n) === 'JP';

export const profileOf = (f: Faction, n: SideNations = active): NationProfile =>
  (marines(f, n) ? USMC_PROFILE : NATION_PROFILES[nationOf(f, n)]) ?? fallbackProfile(f);

/** Sender of a team's radio messages ('Radio', 'Musen-han'). */
export const radioFrom = (f: Faction, n: SideNations = active): string => profileOf(f, n).voice?.radio ?? 'Radio';

/** Side name shown to the player: 'United States', 'Germany', 'Poland'. */
export const sideName = (f: Faction, n: SideNations = active): string => (f === Faction.None ? 'Neutral' : COUNTRIES[nationOf(f, n)].name);

/** Short army name: 'US Army', 'Wehrmacht', 'Wojsko Polskie'. */
export const sideArmy = (f: Faction, n: SideNations = active): string => profileOf(f, n).army;

/** Rank for a class index (InfantryClass) of a team. */
export const nationRank = (f: Faction, cls: number, n: SideNations = active): string => profileOf(f, n).ranks[cls] ?? '';

/** Label over a team's ticket counter. */
export const sideLabel = (f: Faction, n: SideNations = active): string => profileOf(f, n).label;

/**
 * Soldier model variant of a team (mesh groups in public/models/soldier.glb unless noted): 'pl' and 'de' the 1939 soldiers,
 * 'us' the US Army of June 1944, 'de44' the German infantry of 1944 (M43 blouse, M42 helmet, gaiters), 'su' the Red Army
 * of 1942 (soldier_su.glb), 'uk' the British Eighth Army of October 1942 (battledress, 37 pattern webbing, Brodie
 * Mk II) and 'dak' the Deutsches Afrikakorps of 1942 (tropical tunic, lace-up tropical boots, sand-painted M35, pith
 * helmet or tropical cap), both in soldier_desert.glb. Germany wears its M36 look against Poland and the Soviet Union (Stalingrad, 1942), its
 * desert look against Britain (El Alamein, the only British battle so far; a British battle in Europe will need a
 * scenario setting here) and its 1944 look against anyone else.
 */
export type SoldierVariant = 'pl' | 'de' | 'us' | 'de44' | 'su' | 'jp' | 'usmc' | 'uk' | 'dak';

/**
 * Variants built into public/models/soldier_pacific.glb (Tarawa 1943): 'jp' the Japanese Special Naval Landing
 * Force, 'usmc' the US Marines. Loaded only for battles that need them (world/models.ts loadSoldiersFor).
 */
export const PACIFIC_VARIANTS: ReadonlySet<SoldierVariant> = new Set<SoldierVariant>(['jp', 'usmc']);

export function soldierVariant(f: Faction, n: SideNations = active): SoldierVariant {
  const nation = nationOf(f, n);
  if (nation === 'DE') {
    const foe = nationOf(f === Faction.Germany ? Faction.Poland : Faction.Germany, n);
    // the M36 field blouse and M35 helmet were still the German infantry's dress in the east in 1942 (Stalingrad)
    return foe === 'PL' || foe === 'SU' ? 'de' : foe === 'UK' ? 'dak' : 'de44';
  }
  if (marines(f, n)) return 'usmc';
  const body = profileOf(f, n).body;
  return body === 'US' ? 'us' : body === 'SU' ? 'su' : body === 'JP' ? 'jp' : body === 'UK' ? 'uk' : body === 'DE' ? 'de' : 'pl';
}
