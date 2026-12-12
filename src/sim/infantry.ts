// Small arms, infantry classes, loadouts and the injury model.
// Adding a weapon = one WeaponSpec entry; the weapon system, HUD, AI and loadout screen read from here.
import { clamp01 } from '../core/math';
import { Faction } from './ballistics';
import type { CountryId } from './countries';
import { DEFAULT_NATIONS, nationOf, nationRank, soldierVariant } from './nations';

export type FireMode = 'bolt' | 'single' | 'semi' | 'auto';
export type WeaponCategory = 'rifle' | 'pistol' | 'smg' | 'lmg' | 'mg' | 'sniper' | 'atRifle' | 'launcher' | 'aircraftGun' | 'tankGun';

export interface WeaponSpec {
  id: string;
  name: string;
  side: Faction;
  category: WeaponCategory;
  mode: FireMode;
  munition: string;
  muzzleVelocity: number;
  /** Practical cycle rate (bolt cycling for bolt actions). */
  rpm: number;
  magazine: number;
  reserve: number;
  reloadS: number;
  recoilPitchDeg: number;
  recoilYawDeg: number;
  hipSpreadDeg: number;
  aimSpreadDeg: number;
  aimFov: number;
  weightKg: number;
  lengthM: number;
  tracerEvery: number;
  /** Optional sight magnification (scoped rifles). */
  scoped?: boolean;
  /** Nation that made and issued it (default: the team's 1939 nation, Poland or Germany). */
  nation?: CountryId;
  /** Short name for the HUD slots ('M1 Garand', 'MG 42'). */
  short?: string;
  /**
   * Selectable cyclic rates (rounds a minute), switched with the fire-mode key: the BAR M1918A2's rate reducer
   * (slow and fast). `rpm` is the rate it is carried on.
   */
  rates?: number[];
  /**
   * En-bloc clip (M1 Garand): loaded as a whole clip, thrown out with its "ping" after the last round; a part
   * used clip is ejected (the rounds go back in the pouch) before a full one goes in.
   */
  enBloc?: boolean;
  /**
   * Range marks of the sight (metres), first = the one it is carried on; the fire-mode key steps through them and
   * the bore is elevated for the mark set (launchers: bazooka studs, the Panzerfaust's 30 m aperture).
   */
  sightRanges?: number[];
  /** Vertical field of view (degrees) through a telescope (default 15). */
  scopeFov?: number;
  /** Telescope reticle: a crosshair (US M73B1) or the German post with side bars (default). */
  reticle?: 'cross' | 'post';
  /** Rocket or recoilless launcher: depth (m) of the danger zone of the blast behind the shooter. */
  backblastM?: number;
  /** Single-shot disposable launcher (Panzerfaust): each spare round is a whole new launcher. */
  disposable?: boolean;
  /**
   * How a launcher throws its round (default 'rocket': a rocket or a Panzerfaust bomb, whoosh and smoke trail).
   * 'mortar': a shell thrown from a tube by a propellant charge (the Type 89 knee mortar): a short hollow thunk,
   * and the shell is not seen in flight.
   */
  launch?: 'rocket' | 'mortar';
}

const PL = Faction.Poland;
const DE = Faction.Germany;
/** The US Army of 1944 plays on the Allied team (Faction.Poland in the code). */
const US = PL;
/** So does the British Eighth Army of 1942. */
const UK = PL;

const W = (
  id: string, name: string, side: Faction, category: WeaponCategory, mode: FireMode, munition: string,
  muzzleVelocity: number, rpm: number, magazine: number, reserve: number, reloadS: number,
  recoilPitchDeg: number, recoilYawDeg: number, hipSpreadDeg: number, aimSpreadDeg: number, aimFov: number,
  weightKg: number, lengthM: number, tracerEvery: number, scoped = false,
): WeaponSpec => ({ id, name, side, category, mode, munition, muzzleVelocity, rpm, magazine, reserve, reloadS, recoilPitchDeg, recoilYawDeg, hipSpreadDeg, aimSpreadDeg, aimFov, weightKg, lengthM, tracerEvery, scoped });

export const WEAPONS: readonly WeaponSpec[] = [
  // Poland
  W('kbk_wz29', 'Karabinek wz. 29', PL, 'rifle', 'bolt', '792_s_pl', 845, 50, 5, 45, 3.2, 3.4, 0.8, 2.2, 0.055, 55, 4.0, 1.1, 0),
  W('kb_wz98a', 'Karabin wz. 98a', PL, 'rifle', 'bolt', '792_s_pl', 870, 48, 5, 45, 3.3, 3.2, 0.7, 2.3, 0.05, 55, 4.2, 1.25, 0),
  W('kbk_wz29_scoped', 'Karabinek wz. 29 (scoped)', PL, 'sniper', 'bolt', '792_s_pl', 845, 40, 5, 40, 4.0, 3.6, 0.8, 2.6, 0.035, 15, 4.6, 1.1, 0, true),
  W('vis_wz35', 'Vis wz. 35', PL, 'pistol', 'semi', '9x19', 345, 240, 8, 24, 2.2, 2.4, 0.9, 1.6, 0.3, 65, 1.0, 0.21, 0),
  // Mors wz. 39: 9 x 19 mm, 24-round magazine (Polish sources give 25), about 400 rpm theoretical in Polish sources
  // and 500-550 in English ones (480 here), 400 m/s, 4.25 kg empty (one Polish source has 3.25), 970 mm. Only some
  // three dozen were made; they fought in September 1939 (39th Infantry Division, the Rembertow rifle battalion).
  W('mors_wz39', 'Mors wz. 39', PL, 'smg', 'auto', '9x19', 400, 480, 24, 120, 3.0, 0.8, 0.45, 2.0, 0.5, 60, 4.25, 0.97, 0),
  W('rkm_wz28', 'Browning wz. 28 (rkm)', PL, 'lmg', 'auto', '792_s_pl', 853, 600, 20, 140, 3.4, 1.5, 0.7, 3.2, 0.28, 55, 9.0, 1.11, 0),
  W('kb_ppanc_wz35', 'Karabin ppanc. wz. 35', PL, 'atRifle', 'bolt', '792_ds', 1275, 25, 4, 16, 4.0, 6.5, 1.0, 3.5, 0.08, 50, 9.5, 1.76, 0),
  W('ckm_wz30', 'ckm wz. 30', PL, 'mg', 'auto', '792_s_pl', 845, 600, 250, 750, 6.0, 0.6, 0.3, 1.0, 0.25, 50, 13.6, 1.22, 4),
  // Tank machine guns. The ckm wz. 30 (Polish Browning M1917 copy) is the coaxial gun of the 7TP and the Polish Vickers E.
  // The ckm wz. 25 is the Hotchkiss M1914 rebuilt for the 7.92 mm Mauser round: the ball-mounted gun of the 1939 TKS,
  // gas-operated, air-cooled with the finned barrel, fed by metal strips (the strip size is not used by the tank, which
  // only counts its rounds), about 450-500 rounds a minute, 23.6 kg, 1.27 m. Neither is carried by infantry here (no
  // reserve); a crewed tripod ckm is a later step, so neither has a hand-held 3D model.
  W('ckm_wz25', 'ckm wz. 25 (Hotchkiss)', PL, 'mg', 'auto', '792_s_pl', 840, 470, 30, 0, 4.0, 0.6, 0.3, 1.1, 0.25, 50, 23.6, 1.27, 4),
  W('km_wz33', 'KM wz. 33', PL, 'aircraftGun', 'auto', '792_s_pl', 845, 1100, 500, 0, 0, 0, 0, 0.25, 0.25, 50, 11, 1.2, 3),
  W('km_wz37', 'KM wz. 37 (flexible)', PL, 'aircraftGun', 'auto', '792_s_pl', 845, 1000, 91, 364, 3.0, 0, 0, 0.6, 0.6, 50, 9, 1.15, 3),
  // Germany
  W('kar98k', 'Karabiner 98k', DE, 'rifle', 'bolt', '792_ss', 760, 50, 5, 45, 3.2, 3.3, 0.8, 2.2, 0.055, 55, 3.9, 1.11, 0),
  W('gew98', 'Gewehr 98', DE, 'rifle', 'bolt', '792_ss', 785, 48, 5, 45, 3.3, 3.1, 0.7, 2.3, 0.05, 55, 4.1, 1.25, 0),
  W('kar98k_zf', 'Karabiner 98k (ZF)', DE, 'sniper', 'bolt', '792_ss', 760, 40, 5, 40, 4.0, 3.5, 0.8, 2.6, 0.035, 15, 4.5, 1.11, 0, true),
  W('p08', 'Pistole 08', DE, 'pistol', 'semi', '9x19', 350, 240, 8, 24, 2.2, 2.3, 0.9, 1.6, 0.3, 65, 0.9, 0.22, 0),
  W('mp38', 'MP 38', DE, 'smg', 'auto', '9x19', 400, 500, 32, 160, 2.8, 0.9, 0.5, 2.0, 0.55, 60, 4.2, 0.83, 0),
  W('mg34', 'MG 34', DE, 'mg', 'auto', '792_ss', 755, 850, 50, 200, 5.0, 1.1, 0.6, 4.0, 0.3, 55, 12.1, 1.22, 4),
  W('pzb38', 'Panzerbuechse 38', DE, 'atRifle', 'single', '792_p318', 1210, 20, 1, 30, 2.2, 6.0, 1.0, 3.5, 0.08, 50, 16.2, 1.62, 0),
  W('mg13', 'MG 13 (tank)', DE, 'mg', 'auto', '792_ss', 760, 650, 25, 1500, 3.5, 0.6, 0.3, 1.0, 0.25, 50, 13.3, 1.45, 4),
  W('mg17', 'MG 17', DE, 'aircraftGun', 'auto', '792_smk', 785, 1200, 500, 0, 0, 0, 0, 0.25, 0.25, 50, 10.2, 1.21, 3),
  W('mg15', 'MG 15 (flexible)', DE, 'aircraftGun', 'auto', '792_smk', 785, 1000, 75, 375, 3.0, 0, 0, 0.6, 0.6, 50, 8.1, 1.08, 3),
  W('mg_ff', 'MG FF 20 mm', DE, 'aircraftGun', 'auto', '20_mgff_he', 600, 520, 60, 0, 0, 0, 0, 0.35, 0.35, 50, 26.3, 1.37, 1),
  ...WEAPONS_1944(),
  ...WEAPONS_SU42(),
  ...WEAPONS_PACIFIC(),
  ...WEAPONS_1942(),
];

/**
 * Autumn 1942 (Stalingrad): the Red Army's weapons (models from tools/blender/weapons_su.py) and the German
 * Panzerbuechse 39. Figures from the Soviet manuals (NSD 1938, the PPSh-41 and DP manuals) and standard references.
 */
function WEAPONS_SU42(): WeaponSpec[] {
  const su = (w: WeaponSpec, extra: Partial<WeaponSpec>): WeaponSpec => ({ ...w, nation: 'SU', ...extra });
  const de = (w: WeaponSpec, extra: Partial<WeaponSpec>): WeaponSpec => ({ ...w, nation: 'DE', ...extra });
  return [
    // Mosin-Nagant 91/30: 7.62 x 54R, five rounds from a charger, 4.0 kg, 1.232 m without the bayonet, 865 m/s.
    // The bolt is stiffer than the Mauser's (a little slower cycle); sights in metres from 1930 (the arshin before).
    su(W('mosin9130', 'Mosin-Nagant 91/30', PL, 'rifle', 'bolt', '762x54r', 865, 45, 5, 45, 3.5, 3.4, 0.8, 2.2, 0.055, 55, 4.0, 1.232, 0), { short: 'Mosin 91/30' }),
    // Sniper 91/30 with the PU (3.5x, 1942): the bolt handle bent down, loaded with chargers past the side-mounted
    // scope. The PU's reticle is the post with side bars; field about 4.5 deg true, ~20 deg in game terms.
    su(W('mosin9130_pu', 'Mosin 91/30 PU (sniper)', PL, 'sniper', 'bolt', '762x54r', 865, 38, 5, 40, 4.0, 3.5, 0.8, 2.6, 0.03, 15, 4.3, 1.232, 0, true), { short: 'Mosin PU', scopeFov: 20, reticle: 'post' }),
    // PPSh-41: 7.62 x 25, the 71-round drum (the 35-round box came in 1942-43), about 1,000 rpm, 490 m/s, 5.45 kg with
    // a loaded drum, 843 mm. Two drums were the issue (one in the gun); the drum is slow to load.
    su(W('ppsh41', 'PPSh-41', PL, 'smg', 'auto', '762x25', 490, 1000, 71, 142, 4.0, 0.7, 0.5, 2.2, 0.6, 60, 5.45, 0.843, 0), { short: 'PPSh-41' }),
    // DP (DP-27/28): 7.62 x 54R, the 47-round pan on top, about 550 rpm, 840 m/s, 9.1 kg empty, 1.27 m, bipod. The
    // gunner's crew carried the pans in a steel box (three spare here).
    su(W('dp28', 'Degtyaryov DP', PL, 'lmg', 'auto', '762x54r', 840, 550, 47, 141, 4.2, 1.4, 0.6, 3.2, 0.26, 55, 9.1, 1.27, 0), { short: 'DP' }),
    // PTRD-41: single shot, 14.5 x 114, 17.3 kg, 2.0 m, the breech opens itself on recoil. Two-man crew; 35-40 mm at
    // 100 m: side armour of the Panzer III and IV, the tracks and vision slits of anything.
    su(W('ptrd41', 'PTRD-41', PL, 'atRifle', 'single', '145x114', 1012, 10, 1, 24, 2.6, 7.5, 1.2, 4.0, 0.07, 50, 17.3, 2.0, 0), { short: 'PTRD' }),
    // Tokarev TT-33: 7.62 x 25, eight rounds, 420 m/s, 0.85 kg, 196 mm; one spare magazine.
    su(W('tt33', 'Tokarev TT-33', PL, 'pistol', 'semi', '762x25', 420, 240, 8, 8, 2.2, 2.2, 0.9, 1.6, 0.3, 65, 0.85, 0.196, 0), { short: 'TT-33' }),
    // Panzerbuechse 39: the PzB 38 simplified (dropping breech worked by the pistol grip), the German infantry's anti-
    // tank rifle of 1940-42; no model of its own yet (the PzB 38's stands in, they look much alike).
    de(W('pzb39', 'Panzerbuechse 39', DE, 'atRifle', 'single', '792_p318', 1210, 20, 1, 30, 2.4, 6.0, 1.0, 3.5, 0.08, 50, 12.6, 1.62, 0), { short: 'PzB 39' }),
  ];
}

/**
 * Tarawa, November 1943: the Special Naval Landing Force's weapons and the US Marines' M1 carbine (the Marines'
 * other arms are the US Army's of WEAPONS_1944). Figures from TM-E 30-480 (Handbook on Japanese Military Forces),
 * Special Series 19 (Japanese Infantry Weapons, 1943), TM 9-1276 and standard references.
 */
function WEAPONS_PACIFIC(): WeaponSpec[] {
  const jp = (w: WeaponSpec, extra: Partial<WeaponSpec>): WeaponSpec => ({ ...w, nation: 'JP', ...extra });
  const us = (w: WeaponSpec, extra: Partial<WeaponSpec>): WeaponSpec => ({ ...w, nation: 'US', ...extra });
  return [
    // Arisaka Type 38 (1905): 6.5 x 50 mm SR, 5 rounds from a charger, 762 m/s, 3.95 kg, 1.275 m. Still the rifle of
    // most of the Rikusentai on Betio; mild recoil, long and heavy.
    jp(W('type38', 'Arisaka Type 38', DE, 'rifle', 'bolt', '65_arisaka', 762, 50, 5, 60, 3.2, 2.6, 0.6, 2.3, 0.05, 55, 3.95, 1.275, 0), { short: 'Type 38' }),
    // Arisaka Type 99 (1939): 7.7 x 58 mm, 5 rounds, 730 m/s, 3.8 kg, 1.118 m; folding monopod and anti-aircraft
    // sight arms on the early rifles.
    jp(W('type99', 'Arisaka Type 99', DE, 'rifle', 'bolt', '77_arisaka', 730, 50, 5, 60, 3.2, 3.4, 0.8, 2.2, 0.055, 55, 3.8, 1.118, 0), { short: 'Type 99' }),
    // Type 97 sniper rifle (1937): the Type 38 with a turned-down bolt and a 2.5x scope mounted offset to the left
    // (loaded from chargers past it), monopod; 5.1 kg with the scope. Field of the 2.5x scope about 10 degrees (game
    // value 26 as for the M73B1).
    jp(W('type97_sniper', 'Type 97 sniper rifle', DE, 'sniper', 'bolt', '65_arisaka', 762, 40, 5, 45, 3.6, 2.7, 0.6, 2.6, 0.03, 15, 5.1, 1.275, 0, true), { short: 'Type 97', scopeFov: 26, reticle: 'cross' }),
    // Type 96 light machine gun (1936): 6.5 mm, 30-round curved box on top (sights offset to the left), about 550
    // rpm, 9 kg, 1.07 m, bipod. Carried with the same cartridges as the Type 38 rifle.
    jp(W('type96', 'Type 96 light machine gun', DE, 'lmg', 'auto', '65_arisaka', 735, 550, 30, 210, 3.4, 1.2, 0.6, 3.2, 0.24, 55, 9.0, 1.07, 0), { short: 'Type 96' }),
    // Nambu Type 14 (1925): 8 mm Nambu, 8 rounds, 290 m/s, 0.9 kg, 229 mm; one spare magazine in the holster.
    jp(W('nambu14', 'Nambu Type 14', DE, 'pistol', 'semi', '8_nambu', 290, 200, 8, 8, 2.4, 1.8, 0.8, 1.6, 0.32, 65, 0.9, 0.229, 0), { short: 'Type 14' }),
    // Type 89 grenade discharger ("knee mortar"; it was fired with the curved base plate on the ground, never off
    // the thigh): 50 mm Type 89 shell, about 670 m, 4.7 kg, 610 mm. Range marks 50-150 m here (the trigger housing's
    // range scale set the firing pin travel; the game elevates the bore).
    jp(W('type89', 'Type 89 grenade discharger', DE, 'launcher', 'single', '50_type89_he', 85, 12, 1, 7, 3.0, 1.4, 0.5, 3.0, 0.3, 55, 4.7, 0.61, 0), { short: 'Type 89', sightRanges: [50, 100, 150], launch: 'mortar' }),
    // M1 carbine: .30 Carbine, 15-round magazine, semi-automatic, 2.36 kg, 904 mm. Carried by Marine officers, NCOs,
    // BAR assistants and corpsmen on Tarawa.
    us(W('m1carbine', 'M1 Carbine', US, 'rifle', 'semi', '30_carbine', 600, 300, 15, 75, 2.4, 1.8, 0.5, 2.0, 0.07, 57, 2.36, 0.904, 0), { short: 'M1 Carbine' }),
  ];
}

/**
 * October 1942 (El Alamein): the British Eighth Army's small arms. Figures from the War Office manuals and Small
 * Arms Training pamphlets of the time and the usual references (Skennerton for the rifles, Dugelby for the Bren).
 * The Afrikakorps fought with the Wehrmacht's 1939-42 weapons (Kar 98k, MG 34, MP 40, P 08).
 */
function WEAPONS_1942(): WeaponSpec[] {
  const uk = (w: WeaponSpec, extra: Partial<WeaponSpec>): WeaponSpec => ({ ...w, nation: 'UK', ...extra });
  return [
    // Rifle No. 1 Mk III* (SMLE): .303, 10-round box magazine filled from two 5-round chargers, the fast cock-on-closing
    // bolt (some 15 aimed rounds a minute, the "mad minute"), 3.96 kg, 1.13 m, 744 m/s. A rifleman carried 50 rounds in
    // his basic pouches and another 50 in a cotton bandolier (reserve: 9 magazine loads).
    uk(W('smle', 'Lee-Enfield No. 1 Mk III*', UK, 'rifle', 'bolt', '303_mk7', 744, 60, 10, 90, 4.2, 3.4, 0.8, 2.2, 0.055, 55, 3.96, 1.13, 0), { short: 'SMLE' }),
    // The same rifle fitted by Holland & Holland with the Aldis or PPCo 3x telescope on a side mount (the "(T)"),
    // the British sniper rifle of the desert. Loaded a round at a time or from chargers under the scope.
    uk(W('smle_t', 'Lee-Enfield No. 1 Mk III* (T)', UK, 'sniper', 'bolt', '303_mk7', 744, 45, 10, 50, 4.6, 3.5, 0.8, 2.6, 0.033, 15, 4.6, 1.13, 0, true), { short: 'SMLE (T)', scopeFov: 22, reticle: 'post' }),
    // Bren Mk I: .303, 30-round curved top magazine (loaded with 28 to spare the spring; 30 here), 500 rounds a minute,
    // 10.15 kg, 1.156 m, the drum rear sight on the left of the body, gentle recoil from the long return spring. The
    // section carried some 25 magazines; the gunner and his No. 2 hold eight of them here.
    uk(W('bren', 'Bren Mk I', UK, 'lmg', 'auto', '303_mk7', 744, 500, 30, 240, 3.2, 1.2, 0.5, 3.0, 0.2, 55, 10.15, 1.156, 5), { short: 'Bren' }),
    // Thompson M1928A1 bought from the United States in 1940-41: finned barrel, Cutts compensator, vertical fore grip,
    // Lyman adjustable rear sight; the British used the 20-round box (the 50-round drum was heavy and rattled).
    uk(W('thompson_1928', 'Thompson M1928A1', UK, 'smg', 'auto', '45acp', 285, 700, 20, 140, 3.0, 1.1, 0.55, 2.0, 0.5, 60, 4.9, 0.851, 0), { short: 'Tommy gun' }),
    // Pistol, Revolver, No. 2 Mk I*: .38/200, six chambers, double action only (no hammer spur, for tank crews), break
    // open with the automatic extractor; 0.77 kg, 260 mm. Officers, signallers, Bren and Boys gunners, orderlies.
    uk(W('enfield_no2', 'Enfield No. 2 Mk I* revolver', UK, 'pistol', 'semi', '38_200', 190, 120, 6, 12, 4.2, 2.6, 1.0, 1.8, 0.36, 65, 0.77, 0.26, 0), { short: 'Enfield No. 2' }),
    // Rifle, Anti-Tank, .55 in, Boys Mk I: bolt action, 5-round top magazine, monopod and muzzle brake, padded butt;
    // 16.3 kg, 1.575 m, 884 m/s, about 23 mm of plate at 100 m (enough for the Italian M13/40's sides, not a Panzer III's
    // front). Sights for 300 and 500 yards on a bracket on the left of the barrel.
    uk(W('boys', 'Boys anti-tank rifle Mk I', UK, 'atRifle', 'bolt', '55_boys', 884, 10, 5, 20, 4.4, 7.0, 1.2, 3.5, 0.08, 50, 16.3, 1.575, 0), { short: 'Boys', sightRanges: [274, 457] }),
  ];
}

/**
 * June 1944 (Omaha Beach): the US Army's weapons and the German Army's of 1944. Figures from the field manuals of
 * the time (FM 23-5, 23-7, 23-15, 23-35; TM 9-294; German D-manuals) and standard references.
 */
function WEAPONS_1944(): WeaponSpec[] {
  const us = (w: WeaponSpec, extra: Partial<WeaponSpec>): WeaponSpec => ({ ...w, nation: 'US', ...extra });
  const de = (w: WeaponSpec, extra: Partial<WeaponSpec>): WeaponSpec => ({ ...w, nation: 'DE', ...extra });
  return [
    // M1 Garand: .30-06, 8-round en-bloc clip, semi-automatic, 4.31 kg, 1.107 m, 853 m/s. The rifleman's belt held
    // ten clips and most men landed with one or two cloth bandoleers more (reserve: 11 clips). Reloading a clip is
    // quick (about 2 s); rpm is the fastest the trigger can be worked (aimed fire was some 40-50 a minute).
    us(W('m1garand', 'M1 Garand', US, 'rifle', 'semi', '3006_m2', 853, 300, 8, 88, 2.3, 3.0, 0.8, 2.2, 0.05, 55, 4.31, 1.107, 0), { short: 'M1 Garand', enBloc: true }),
    // M1903A4: the M1903A3 with the Weaver M73B1 (2.5x, crosshair); 5 rounds loaded singly with the scope over the
    // action (slow reload). Vertical field through a 2.5x scope about 26 degrees (the M73B1's true field is ~9.6 deg).
    us(W('m1903a4', 'M1903A4 Springfield', US, 'sniper', 'bolt', '3006_m2', 853, 40, 5, 40, 6.0, 3.4, 0.8, 2.6, 0.03, 15, 4.4, 1.097, 0, true), { short: 'M1903A4', scopeFov: 26, reticle: 'cross' }),
    // Thompson M1A1: .45 ACP, 20- or 30-round box (the 30 here), about 700 rpm, 285 m/s from the 10.5 in barrel,
    // 4.8 kg empty, 813 mm. Five 30-round magazines in the pouch.
    us(W('thompson', 'Thompson M1A1', US, 'smg', 'auto', '45acp', 285, 700, 30, 150, 3.0, 1.0, 0.55, 2.0, 0.5, 60, 4.8, 0.813, 0), { short: 'Thompson' }),
    // BAR M1918A2: .30-06, 20-round box, two rates (slow ~300-450, fast ~500-650; 300 and 600 here), 8.8 kg,
    // 1.214 m, bipod. Twelve magazines in the BAR belt (one in the rifle).
    us(W('bar', 'M1918A2 BAR', US, 'lmg', 'auto', '3006_m2', 853, 300, 20, 220, 3.2, 1.6, 0.7, 3.2, 0.26, 55, 8.8, 1.214, 0), { short: 'BAR', rates: [300, 600] }),
    // M1911A1: .45 ACP, 7-round magazine, 253 m/s, 1.1 kg, 216 mm; two spare magazines.
    us(W('m1911', 'M1911A1', US, 'pistol', 'semi', '45acp', 253, 240, 7, 14, 2.2, 3.2, 1.1, 1.7, 0.32, 65, 1.1, 0.216, 0), { short: 'M1911A1' }),
    // M1A1 bazooka: the M6A1 rocket at 83 m/s, effective ~100 m against tanks (to 300 yd against area targets).
    // A two-man team (the loader carried the rockets and wired them in); the player loads it alone, slowly. Front
    // sight studs for 100, 200 and 300 yards (91, 183, 274 m). Danger zone behind the tube: some 25 yd (estimated).
    us(W('bazooka', 'M1A1 Bazooka', US, 'launcher', 'single', 'm6a1', 83, 10, 1, 5, 7.5, 1.2, 0.5, 3.0, 0.22, 55, 5.9, 1.38, 0), { short: 'Bazooka', sightRanges: [91, 183, 274], backblastM: 8 }),
    // Browning M1919A4 in the tanks (coaxial and bow guns of the Sherman): .30-06 from 250-round cloth belts, 400-500
    // rpm (450 here), 14 kg, 1.04 m, one tracer in five. Not carried by infantry here (no reserve, no hand-held model).
    us(W('m1919a4_tank', 'M1919A4 (tank)', US, 'mg', 'auto', '3006_m2', 853, 450, 250, 0, 6.0, 0.6, 0.3, 1.0, 0.25, 50, 14.0, 1.04, 5), { short: 'M1919A4' }),
    // MP 40: 9 mm, 32 rounds, about 500 rpm, 4.0 kg, 833 mm with the stock out.
    de(W('mp40', 'MP 40', DE, 'smg', 'auto', '9x19', 400, 500, 32, 160, 2.8, 0.9, 0.5, 2.0, 0.55, 60, 4.0, 0.833, 0), { short: 'MP 40' }),
    // MG 42: 7.92 mm, 50-round belt drums (and 250-round belt boxes carried by the No. 2), about 1,200 rpm,
    // 11.6 kg with the bipod, 1.22 m. The light machine gun of the 1944 rifle squad.
    de(W('mg42', 'MG 42', DE, 'mg', 'auto', '792_ss', 755, 1200, 50, 250, 5.0, 1.0, 0.7, 4.5, 0.32, 55, 11.6, 1.22, 5), { short: 'MG 42' }),
    // Walther P 38: 9 mm, 8 rounds, 0.8 kg; one spare magazine in the holster.
    de(W('p38', 'Walther P 38', DE, 'pistol', 'semi', '9x19', 350, 240, 8, 8, 2.2, 2.3, 0.9, 1.6, 0.3, 65, 0.8, 0.216, 0), { short: 'P 38' }),
    // Gewehr 43: 7.92 mm, 10-round magazine (topped up with chargers), semi-automatic, 745 m/s, 4.4 kg, 1.13 m.
    de(W('g43', 'Gewehr 43', DE, 'rifle', 'semi', '792_ss', 745, 240, 10, 60, 3.0, 3.2, 0.8, 2.3, 0.055, 55, 4.4, 1.13, 0), { short: 'G 43' }),
    // Gewehr 43 with the Zielfernrohr 4 (4x): field about 17 degrees vertical in game terms.
    de(W('g43_zf4', 'Gewehr 43 (ZF 4)', DE, 'sniper', 'semi', '792_ss', 745, 200, 10, 50, 3.4, 3.4, 0.8, 2.6, 0.035, 15, 4.9, 1.13, 0, true), { short: 'G 43 ZF 4', scopeFov: 17, reticle: 'post' }),
    // StG 44: 7.92 x 33 mm Kurz, 30 rounds, about 550 rpm, 4.6 kg, 940 mm. Few were in Normandy (crates only, rare).
    de(W('stg44', 'StG 44', DE, 'smg', 'auto', '792_kurz', 685, 550, 30, 120, 3.0, 1.3, 0.6, 2.2, 0.15, 58, 4.6, 0.94, 0), { short: 'StG 44' }),
    // Panzerfaust 30: 30 m/s, effective 30 m, single shot, thrown away after firing; a soldier carried two. The
    // blast reaches some 10 m behind the tube ("Achtung! Feuerstrahl!"), lethal within about 3 m.
    de(W('panzerfaust', 'Panzerfaust 30', DE, 'launcher', 'single', 'pzf30', 30, 10, 1, 1, 3.5, 1.0, 0.4, 3.0, 0.35, 55, 5.1, 1.045, 0), { short: 'Panzerfaust', sightRanges: [30], backblastM: 10, disposable: true }),
  ];
}

export function findWeapon(id: string): WeaponSpec {
  const w = WEAPONS.find((x) => x.id === id);
  if (!w) throw new Error(`Unknown weapon ${id}`);
  return w;
}

export const fireInterval = (w: WeaponSpec, rpm = w.rpm): number => 60 / rpm;

// ---------------------------------------------------------------------------------------------
// Classes and loadouts
// ---------------------------------------------------------------------------------------------
export enum InfantryClass {
  Rifleman = 0,
  Medic,
  MachineGunner,
  Sniper,
  Engineer,
  AntiTank,
  SquadLeader,
}

export const INFANTRY_CLASSES: readonly InfantryClass[] = [
  InfantryClass.Rifleman, InfantryClass.Medic, InfantryClass.MachineGunner, InfantryClass.Sniper,
  InfantryClass.Engineer, InfantryClass.AntiTank, InfantryClass.SquadLeader,
];

export const CLASS_NAMES: Record<InfantryClass, string> = {
  [InfantryClass.Rifleman]: 'Rifleman',
  [InfantryClass.Medic]: 'Medic',
  [InfantryClass.MachineGunner]: 'Machine Gunner',
  [InfantryClass.Sniper]: 'Sniper',
  [InfantryClass.Engineer]: 'Engineer',
  [InfantryClass.AntiTank]: 'Anti-Tank Soldier',
  [InfantryClass.SquadLeader]: 'Squad Leader',
};

/**
 * Rank shown in kill notices: the usual private / NCO rank for the job in the team's nation (sim/nations.ts).
 * Wehrmacht: Schütze, Gefreiter (MG and medical), Obergefreiter (marksman), Pionier, Unteroffizier (Gruppenführer).
 * Polish Army: strzelec, starszy strzelec, saper (engineer private), kapral (section leader).
 */
export function rankName(side: Faction, cls: InfantryClass): string {
  return nationRank(side, cls);
}

export interface Loadout {
  side: Faction;
  cls: InfantryClass;
  primary: string;
  secondary?: string;
  bandages: number;
  medKits: number;
  repairKits: number;
  moveSpeedFactor: number;
  notes: string;
}

const L = (side: Faction, cls: InfantryClass, primary: string, secondary: string | undefined, bandages: number, medKits: number, repairKits: number, moveSpeedFactor: number, notes: string): Loadout =>
  ({ side, cls, primary, secondary, bandages, medKits, repairKits, moveSpeedFactor, notes });

export const LOADOUTS: readonly Loadout[] = [
  L(PL, InfantryClass.Rifleman, 'kbk_wz29', undefined, 2, 0, 0, 1.0, 'Standard Polish infantry carbine.'),
  L(PL, InfantryClass.Medic, 'vis_wz35', undefined, 4, 12, 0, 1.0, 'Sanitariusz: treats wounded comrades (H).'),
  L(PL, InfantryClass.MachineGunner, 'rkm_wz28', 'vis_wz35', 2, 0, 0, 0.88, 'Erkaem gunner, the squad\'s base of fire.'),
  L(PL, InfantryClass.Sniper, 'kbk_wz29_scoped', 'vis_wz35', 2, 0, 0, 1.0, 'Scoped rifles were rare in 1939.'),
  L(PL, InfantryClass.Engineer, 'kbk_wz29', undefined, 2, 0, 6, 1.0, 'Saper: repairs vehicles (H near a vehicle).'),
  L(PL, InfantryClass.AntiTank, 'kb_ppanc_wz35', 'vis_wz35', 2, 0, 0, 0.85, 'The "Ur" rifle defeats 1939 light tanks.'),
  L(PL, InfantryClass.SquadLeader, 'mors_wz39', 'vis_wz35', 2, 0, 0, 1.0, 'Druzynowy with the rare Mors wz. 39; AI squad follows you.'),
  L(DE, InfantryClass.Rifleman, 'kar98k', undefined, 2, 0, 0, 1.0, 'Standard German infantry rifle.'),
  L(DE, InfantryClass.Medic, 'p08', undefined, 4, 12, 0, 1.0, 'Sanitaeter: treats wounded comrades (H).'),
  L(DE, InfantryClass.MachineGunner, 'mg34', 'p08', 2, 0, 0, 0.85, 'MG 34 gunner, the squad\'s base of fire.'),
  L(DE, InfantryClass.Sniper, 'kar98k_zf', 'p08', 2, 0, 0, 1.0, 'Scoped rifles were rare in 1939.'),
  L(DE, InfantryClass.Engineer, 'kar98k', undefined, 2, 0, 6, 1.0, 'Pionier: repairs vehicles (H near a vehicle).'),
  L(DE, InfantryClass.AntiTank, 'pzb38', 'p08', 2, 0, 0, 0.82, 'Panzerbuechse 38: very limited issue in 1939.'),
  L(DE, InfantryClass.SquadLeader, 'mp38', 'p08', 2, 0, 0, 1.0, 'Gruppenfuehrer with MP 38; AI squad follows you.'),
];

/**
 * United States, June 1944 (29th and 1st Infantry Divisions on Omaha Beach). The rifle squad carried M1 rifles and
 * one BAR; the squad leader often a Thompson (officially an M1); the 2.36 in rocket launcher came from the company
 * weapons; aidmen went unarmed under the Geneva Convention, some carried a pistol anyway.
 */
const US_LOADOUTS: readonly Loadout[] = [
  L(US, InfantryClass.Rifleman, 'm1garand', undefined, 2, 0, 0, 1.0, 'Rifleman with the M1 Garand: eight rounds semi-automatic, the clip pings out empty.'),
  L(US, InfantryClass.Medic, 'm1911', undefined, 4, 12, 0, 1.0, 'Aidman: treats wounded comrades (H). Unarmed by the rules; a pistol in the bag.'),
  L(US, InfantryClass.MachineGunner, 'bar', undefined, 2, 0, 0, 0.88, 'BAR man, the squad\'s base of fire. Two rates of fire: change with the fire-mode key.'),
  L(US, InfantryClass.Sniper, 'm1903a4', 'm1911', 2, 0, 0, 1.0, 'Sniper with the M1903A4 and its 2.5x Weaver scope.'),
  L(US, InfantryClass.Engineer, 'm1garand', undefined, 2, 0, 6, 1.0, 'Combat engineer: repairs vehicles (H near a vehicle).'),
  L(US, InfantryClass.AntiTank, 'bazooka', 'm1911', 2, 0, 0, 0.88, 'Bazooka gunner, loading alone: slow to reload. Keep the area behind the tube clear.'),
  L(US, InfantryClass.SquadLeader, 'thompson', 'm1911', 2, 0, 0, 1.0, 'Squad leader with the Thompson M1A1; AI squad follows you.'),
];

/** German infantry of 1944 (Normandy): MG 42, MP 40, Panzerfaust and P 38; the Kar 98k stays the rifle. */
const DE44_LOADOUTS: readonly Loadout[] = [
  L(DE, InfantryClass.Rifleman, 'kar98k', undefined, 2, 0, 0, 1.0, 'Schuetze with the Karabiner 98k.'),
  L(DE, InfantryClass.Medic, 'p38', undefined, 4, 12, 0, 1.0, 'Sanitaeter: treats wounded comrades (H).'),
  L(DE, InfantryClass.MachineGunner, 'mg42', 'p38', 2, 0, 0, 0.85, 'MG 42 gunner, the squad\'s base of fire (some 1,200 rounds a minute).'),
  L(DE, InfantryClass.Sniper, 'kar98k_zf', 'p38', 2, 0, 0, 1.0, 'Scharfschuetze; the Gewehr 43 with the ZF 4 is in the crates.'),
  L(DE, InfantryClass.Engineer, 'kar98k', undefined, 2, 0, 6, 1.0, 'Pionier: repairs vehicles (H near a vehicle).'),
  L(DE, InfantryClass.AntiTank, 'panzerfaust', 'p38', 2, 0, 0, 0.9, 'Two Panzerfaust 30: one shot each, 30 m. Nobody behind you when you fire.'),
  L(DE, InfantryClass.SquadLeader, 'mp40', 'p38', 2, 0, 0, 1.0, 'Gruppenfuehrer with the MP 40; AI squad follows you.'),
];

/**
 * Red Army, autumn 1942 (Stalingrad, 62nd Army). The rifle section had Mosin rifles and a DP; the storm groups in
 * the city carried as many PPSh-41s as they could get; the PTRD came from the battalion's anti-tank rifle company.
 */
const SU_LOADOUTS: readonly Loadout[] = [
  L(PL, InfantryClass.Rifleman, 'mosin9130', undefined, 2, 0, 0, 1.0, 'Krasnoarmeyets with the Mosin-Nagant 91/30: five rounds, a stiff bolt, hits hard.'),
  L(PL, InfantryClass.Medic, 'tt33', undefined, 4, 12, 0, 1.0, 'Sanitar: treats wounded comrades (H). Many of them were women, dragging the wounded out under fire.'),
  L(PL, InfantryClass.MachineGunner, 'dp28', 'tt33', 2, 0, 0, 0.86, 'DP gunner, the section\'s base of fire: 47 rounds in the pan on top.'),
  L(PL, InfantryClass.Sniper, 'mosin9130_pu', 'tt33', 2, 0, 0, 1.0, 'Snayper with the 91/30 and the 3.5x PU scope, as Vasily Zaitsev in the factory district.'),
  L(PL, InfantryClass.Engineer, 'mosin9130', undefined, 2, 0, 6, 1.0, 'Sapyor: repairs vehicles (H near a vehicle).'),
  L(PL, InfantryClass.AntiTank, 'ptrd41', 'tt33', 2, 0, 0, 0.8, 'PTRD-41 anti-tank rifle: one 14.5 mm round at a time, through the side of a Panzer III.'),
  L(PL, InfantryClass.SquadLeader, 'ppsh41', 'tt33', 2, 0, 0, 1.0, 'Section leader with the PPSh-41 and its 71-round drum; AI squad follows you.'),
];

/** German infantry of 1942 in the east (6th Army at Stalingrad): MP 40, MG 34, PzB 39; no Panzerfaust until 1943. */
const DE42_LOADOUTS: readonly Loadout[] = [
  L(DE, InfantryClass.Rifleman, 'kar98k', undefined, 2, 0, 0, 1.0, 'Schuetze with the Karabiner 98k.'),
  L(DE, InfantryClass.Medic, 'p08', undefined, 4, 12, 0, 1.0, 'Sanitaeter: treats wounded comrades (H).'),
  L(DE, InfantryClass.MachineGunner, 'mg34', 'p08', 2, 0, 0, 0.85, 'MG 34 gunner, the squad\'s base of fire.'),
  L(DE, InfantryClass.Sniper, 'kar98k_zf', 'p08', 2, 0, 0, 1.0, 'Scharfschuetze with the Karabiner 98k and a telescope.'),
  L(DE, InfantryClass.Engineer, 'kar98k', undefined, 2, 0, 6, 1.0, 'Pionier: repairs vehicles (H near a vehicle).'),
  L(DE, InfantryClass.AntiTank, 'pzb39', 'p08', 2, 0, 0, 0.84, 'Panzerbuechse 39: little use against a T-34 by 1942, but it still kills light tanks and crews.'),
  L(DE, InfantryClass.SquadLeader, 'mp40', 'p08', 2, 0, 0, 1.0, 'Gruppenfuehrer with the MP 40; AI squad follows you.'),
];

/**
 * British Eighth Army, El Alamein (October 1942). The rifle section: SMLE riflemen, the Bren group (a lance corporal
 * as No. 1), the section commander with the Tommy gun; the platoon's Boys rifle; RAMC orderlies went unarmed (a
 * revolver here, as for the other specialists); Royal Engineers sappers cleared the gaps in the minefields.
 */
const UK_LOADOUTS: readonly Loadout[] = [
  L(UK, InfantryClass.Rifleman, 'smle', undefined, 2, 0, 0, 1.0, 'Rifleman with the Lee-Enfield: ten rounds and the fastest bolt of the war.'),
  L(UK, InfantryClass.Medic, 'enfield_no2', undefined, 4, 12, 0, 1.0, 'Stretcher bearer: treats wounded comrades (H).'),
  L(UK, InfantryClass.MachineGunner, 'bren', 'enfield_no2', 2, 0, 0, 0.88, 'Bren gunner, the section\'s base of fire: accurate, short bursts.'),
  L(UK, InfantryClass.Sniper, 'smle_t', 'enfield_no2', 2, 0, 0, 1.0, 'Sniper with the No. 1 Mk III* (T) and its 3x telescope.'),
  L(UK, InfantryClass.Engineer, 'smle', undefined, 2, 0, 6, 1.0, 'Sapper: clears the gaps in the minefields and repairs vehicles (H near a vehicle).'),
  L(UK, InfantryClass.AntiTank, 'boys', 'enfield_no2', 2, 0, 0, 0.82, 'Boys anti-tank rifle: hits light armour and the sides of tanks at short range.'),
  L(UK, InfantryClass.SquadLeader, 'thompson_1928', 'enfield_no2', 2, 0, 0, 1.0, 'Section commander with the Tommy gun; AI section follows you.'),
];

/** Deutsches Afrikakorps, 1942: the MG 34 and MP 40, the P 08 still the usual pistol. */
const DAK_LOADOUTS: readonly Loadout[] = [
  L(DE, InfantryClass.Rifleman, 'kar98k', undefined, 2, 0, 0, 1.0, 'Schuetze with the Karabiner 98k.'),
  L(DE, InfantryClass.Medic, 'p08', undefined, 4, 12, 0, 1.0, 'Sanitaeter: treats wounded comrades (H).'),
  L(DE, InfantryClass.MachineGunner, 'mg34', 'p08', 2, 0, 0, 0.85, 'MG 34 gunner, the squad\'s base of fire.'),
  L(DE, InfantryClass.Sniper, 'kar98k_zf', 'p08', 2, 0, 0, 1.0, 'Scharfschuetze with the scoped Kar 98k.'),
  L(DE, InfantryClass.Engineer, 'kar98k', undefined, 2, 0, 6, 1.0, 'Pionier: lays and lifts mines, repairs vehicles (H near a vehicle).'),
  L(DE, InfantryClass.AntiTank, 'pzb38', 'p08', 2, 0, 0, 0.82, 'Anti-tank rifle and a bundle charge for the tanks coming through the gaps.'),
  L(DE, InfantryClass.SquadLeader, 'mp40', 'p08', 2, 0, 0, 1.0, 'Gruppenfuehrer with the MP 40; AI squad follows you.'),
];

/**
 * Special Naval Landing Force, Betio 1943 (Sasebo 7th SNLF, 3rd Special Base Force). Riflemen with the Type 38 (the
 * 6.5 mm the Type 96 gun fires) or the Type 99; the section's Type 96 light machine gun; the Type 89 discharger and
 * the Type 99 magnetic mine against the amphtracs and Shermans; the corpsman and the petty officer with the Nambu.
 */
const JP_LOADOUTS: readonly Loadout[] = [
  L(DE, InfantryClass.Rifleman, 'type38', undefined, 2, 0, 0, 1.0, 'Rikusentai rifleman with the Arisaka Type 38: long, accurate, mild 6.5 mm recoil.'),
  L(DE, InfantryClass.Medic, 'nambu14', undefined, 4, 12, 0, 1.0, 'Eisei-hei (corpsman): treats wounded comrades (H).'),
  L(DE, InfantryClass.MachineGunner, 'type96', 'nambu14', 2, 0, 0, 0.88, 'Type 96 gunner: 30-round top magazine, the section\'s base of fire.'),
  L(DE, InfantryClass.Sniper, 'type97_sniper', 'nambu14', 2, 0, 0, 1.0, 'Sniper with the Type 97 and its 2.5x scope, offset to the left. Palm trees and pillboxes.'),
  L(DE, InfantryClass.Engineer, 'type99', undefined, 2, 0, 6, 1.0, 'Kosakuhei (engineer) with the Type 99: repairs vehicles (H near a vehicle).'),
  L(DE, InfantryClass.AntiTank, 'type89', 'nambu14', 2, 0, 0, 0.9, 'Type 89 grenade discharger (50 mm shells to 150 m) and a Type 99 magnetic mine for the amtracs and tanks.'),
  L(DE, InfantryClass.SquadLeader, 'type99', 'nambu14', 2, 0, 0, 1.0, 'Nito heiso (petty officer) leading the section with the Type 99; AI squad follows you.'),
];

/**
 * US Marine Corps, Tarawa 1943 (2nd Marine Division). M1 rifles and the BAR; the Thompson with many squad leaders;
 * the carbine for the Navy corpsman; the bazooka (a few landed on Betio) against pillboxes.
 */
const USMC_LOADOUTS: readonly Loadout[] = [
  L(US, InfantryClass.Rifleman, 'm1garand', undefined, 2, 0, 0, 1.0, 'Marine rifleman with the M1 Garand.'),
  L(US, InfantryClass.Medic, 'm1carbine', undefined, 4, 12, 0, 1.0, 'Navy corpsman with the Marines: treats wounded comrades (H). Carries an M1 carbine.'),
  L(US, InfantryClass.MachineGunner, 'bar', undefined, 2, 0, 0, 0.88, 'BAR man, the fire team\'s base of fire. Two rates: change with the fire-mode key.'),
  L(US, InfantryClass.Sniper, 'm1903a4', 'm1911', 2, 0, 0, 1.0, 'Scout-sniper with a scoped Springfield.'),
  L(US, InfantryClass.Engineer, 'm1garand', undefined, 2, 0, 6, 1.0, 'Assault engineer: repairs vehicles (H near a vehicle).'),
  L(US, InfantryClass.AntiTank, 'bazooka', 'm1911', 2, 0, 0, 0.88, 'Bazooka against the pillboxes and the light tanks. Keep the area behind the tube clear.'),
  L(US, InfantryClass.SquadLeader, 'thompson', 'm1911', 2, 0, 0, 1.0, 'Sergeant with the Thompson; AI squad follows you.'),
];

/**
 * Kit of a team: a nation's, Germany's of 1939, 1942 (against the Soviet Union) or 1944 (against anyone but
 * Poland and the Soviet Union, as its uniforms) or of the desert in 1942 (DAK, against Britain), the US Marines'
 * (the United States against Japan) and the British Eighth Army's.
 */
export type KitId = 'PL' | 'DE' | 'DE44' | 'US' | 'SU' | 'DE42' | 'JP' | 'USMC' | 'UK' | 'DAK';

/** Infantry kit by nation. A nation without its own kit uses its team's 1939 kit (Poland or Germany). */
const KITS: Record<KitId, readonly Loadout[]> = {
  PL: LOADOUTS.filter((l) => l.side === PL),
  DE: LOADOUTS.filter((l) => l.side === DE),
  DE44: DE44_LOADOUTS,
  US: US_LOADOUTS,
  SU: SU_LOADOUTS,
  DE42: DE42_LOADOUTS,
  JP: JP_LOADOUTS,
  USMC: USMC_LOADOUTS,
  UK: UK_LOADOUTS,
  DAK: DAK_LOADOUTS,
};

/** Nation whose kit a team carries in the active battle. */
export const kitNation = (side: Faction): CountryId => {
  const n = nationOf(side);
  return n in KITS ? n : DEFAULT_NATIONS[side] ?? 'PL';
};

/** Kit a team carries in the active battle: Germany's 1944 kit goes with its 1944 soldiers (soldierVariant). */
export const kitOf = (side: Faction): KitId => {
  const n = kitNation(side) as KitId;
  if (n === 'DE' && nationOf(side === PL ? DE : PL) === 'SU') return 'DE42';
  if (n === 'US' && soldierVariant(side) === 'usmc') return 'USMC';
  if (n !== 'DE') return n;
  const v = soldierVariant(side);
  return v === 'de44' ? 'DE44' : v === 'dak' ? 'DAK' : n;
};

const sided = new Map<Loadout, Loadout>();
export function findLoadout(side: Faction, cls: InfantryClass): Loadout {
  const l = KITS[kitOf(side)]?.find((x) => x.cls === cls);
  if (!l) throw new Error(`No loadout for ${side}/${cls}`);
  if (l.side === side) return l;
  // the same kit on the other team (e.g. a placeholder table): one copy per entry, with the team that uses it
  let c = sided.get(l);
  if (!c || c.side !== side) sided.set(l, (c = { ...l, side }));
  return c;
}

// ---------------------------------------------------------------------------------------------
// Injury model
// ---------------------------------------------------------------------------------------------
export type BodyZone = 'head' | 'torso' | 'arm' | 'leg';

export const ZONE_MULTIPLIER: Record<BodyZone, number> = { head: 3.0, torso: 1.0, arm: 0.55, leg: 0.6 };

export interface InjuryState {
  health: number;
  maxHealth: number;
  bleedPerSecond: number;
  legWound: boolean;
  armWound: boolean;
  dead: boolean;
  /** 0..1, raised by near misses and hits. */
  suppression: number;
}

export interface InjuryTuning {
  bleeding: boolean;
  bleedFactor: number;
  maxBleed: number;
  suppressionDecay: number;
}

export const DEFAULT_INJURY: InjuryTuning = { bleeding: true, bleedFactor: 0.035, maxBleed: 4, suppressionDecay: 0.25 };

export const newInjuryState = (maxHealth = 100): InjuryState => ({
  health: maxHealth, maxHealth, bleedPerSecond: 0, legWound: false, armWound: false, dead: false, suppression: 0,
});

/** Applies a hit; returns the damage actually dealt. */
export function applyHit(s: InjuryState, zone: BodyZone, rawDamage: number, t: InjuryTuning = DEFAULT_INJURY): number {
  if (s.dead || rawDamage <= 0) return 0;
  const dmg = rawDamage * ZONE_MULTIPLIER[zone];
  s.health -= dmg;
  if (zone === 'leg' && dmg >= 15) s.legWound = true;
  if (zone === 'arm' && dmg >= 15) s.armWound = true;
  if (t.bleeding && zone !== 'head') s.bleedPerSecond = Math.min(t.maxBleed, s.bleedPerSecond + dmg * t.bleedFactor);
  s.suppression = 1;
  if (s.health <= 0) {
    s.health = 0;
    s.dead = true;
  }
  return dmg;
}

export function applyGenericDamage(s: InjuryState, dmg: number): void {
  if (s.dead || dmg <= 0) return;
  s.health -= dmg;
  s.suppression = 1;
  if (s.health <= 0) {
    s.health = 0;
    s.dead = true;
  }
}

/** Returns true if the soldier bled out during this tick. */
export function tickInjury(s: InjuryState, dt: number, t: InjuryTuning = DEFAULT_INJURY): boolean {
  s.suppression = Math.max(0, s.suppression - t.suppressionDecay * dt);
  if (s.dead || s.bleedPerSecond <= 0) return false;
  s.health -= s.bleedPerSecond * dt;
  if (s.health <= 0) {
    s.health = 0;
    s.dead = true;
    return true;
  }
  return false;
}

export const bandage = (s: InjuryState): void => {
  s.bleedPerSecond = 0;
};

export function medicTreat(s: InjuryState, amount: number): void {
  if (s.dead) return;
  s.bleedPerSecond = 0;
  s.health = Math.min(s.maxHealth, s.health + amount);
  if (s.health >= s.maxHealth * 0.75) {
    s.legWound = false;
    s.armWound = false;
  }
}

export const addSuppression = (s: InjuryState, amount: number): void => {
  s.suppression = clamp01(s.suppression + amount);
};

export const moveSpeedFactor = (s: InjuryState): number => (s.legWound ? 0.6 : 1);

/** Multiplies weapon spread and sway. */
export const aimPenalty = (s: InjuryState): number =>
  (s.armWound ? 1.8 : 1) * (1 + 1.5 * s.suppression) * (s.health < 35 ? 1.3 : 1);

// ---------------------------------------------------------------------------------------------
// Grenades
// ---------------------------------------------------------------------------------------------
export interface GrenadeSpec {
  id: string;
  name: string;
  side: Faction;
  /** Fuse delay in seconds. */
  fuse: number;
  explosiveKg: number;
  /** Fragmentation sleeve: large danger radius (defensive grenade). */
  fragmentation: boolean;
  massKg: number;
  /** Stick grenades are thrown further. */
  throwSpeed: number;
  note: string;
}

export const GRENADES: readonly GrenadeSpec[] = [
  { id: 'wz33', name: 'Granat obronny wz. 33', side: PL, fuse: 3.5, explosiveKg: 0.06, fragmentation: true, massKg: 0.6, throwSpeed: 16, note: 'Defensive fragmentation grenade: throw from cover.' },
  { id: 'wz24', name: 'Granat zaczepny wz. 24', side: PL, fuse: 3.5, explosiveKg: 0.1, fragmentation: false, massKg: 0.45, throwSpeed: 17, note: 'Offensive blast grenade for clearing positions.' },
  { id: 'stg24', name: 'Stielhandgranate 24', side: DE, fuse: 4.5, explosiveKg: 0.17, fragmentation: false, massKg: 0.6, throwSpeed: 20, note: 'Stick grenade: long throw, blast effect.' },
  // Mk 2 "pineapple": 595 g, about 57 g of flaked TNT (EC powder in the early ones), M204 or M10A3 fuze of 4-5 s.
  // Grenade, Hand, No. 36M Mk I ("Mills bomb"): cast-iron segmented body, 765 g, about 71 g of Baratol, 4-second fuse
  // (7 s when fired from the rifle cup). Defensive: the fragments carry well beyond the thrower's reach.
  { id: 'no36', name: 'No. 36M Mills bomb', side: UK, fuse: 4, explosiveKg: 0.071, fragmentation: true, massKg: 0.765, throwSpeed: 15.5, note: 'Segmented cast-iron "Mills bomb": pull the pin, keep the lever down, throw from cover.' },
  { id: 'mk2', name: 'Mk 2 fragmentation grenade', side: US, fuse: 4.5, explosiveKg: 0.057, fragmentation: true, massKg: 0.595, throwSpeed: 16.5, note: 'Cast-iron "pineapple" defensive grenade: throw from cover, splinters fly far.' },
  // Soviet, 1942. F-1 "limonka": 600 g, cast-iron body, 60 g of TNT, UZRG fuze of 3.2-4.2 s; splinters to 200 m.
  // RGD-33: stick grenade, 85 g of TNT, 750 g with the notched-steel fragmentation sleeve (as the model; 500 g
  // without it), a fuze of 3.5-4 s armed by a swing of the handle. The handle throws it further than the F-1.
  { id: 'f1', name: 'F-1 grenade', side: PL, fuse: 3.8, explosiveKg: 0.06, fragmentation: true, massKg: 0.6, throwSpeed: 16, note: 'Cast-iron "limonka" defensive grenade: throw it from cover, the splinters fly far.' },
  { id: 'rgd33', name: 'RGD-33 grenade', side: PL, fuse: 3.8, explosiveKg: 0.085, fragmentation: true, massKg: 0.75, throwSpeed: 18, note: 'Stick grenade in its fragmentation sleeve: the handle throws it further than the F-1. Splinters: throw from cover.' },
  // Type 97 (1937): segmented cast-iron body, about 450 g with 65 g of TNT; armed by pulling the pin and striking the
  // fuze cap on a helmet or a rock, 4-5 s delay.
  { id: 'type97', name: 'Type 97 hand grenade', side: DE, fuse: 4.5, explosiveKg: 0.065, fragmentation: true, massKg: 0.45, throwSpeed: 16.5, note: 'Japanese fragmentation grenade: pull the pin, strike the cap on your helmet, throw.' },
];

export const findGrenade = (id: string): GrenadeSpec => {
  const g = GRENADES.find((x) => x.id === id);
  if (!g) throw new Error(`Unknown grenade ${id}`);
  return g;
};

// ---------------------------------------------------------------------------------------------
// Weapon crate options: what each class may take from a supply crate (faction-correct, 1939).
// ---------------------------------------------------------------------------------------------
export interface CrateOptions {
  primary: string[];
  secondary: string[];
  grenades: string[];
  maxGrenades: number;
  /** Alternative ammunition for the primary weapon (munition ids). */
  ammo: string[];
  bandages: number;
  medKits: number;
  repairKits: number;
  binoculars: boolean;
}

/** What a nation's supply crates hold. */
interface Armoury {
  pistol: string;
  rifles: string[];
  lmg: string;
  lmgAmmo: string[];
  sniper: string[];
  at: string;
  atAmmo: string;
  leader: string[];
  leaderAmmo: string[];
  nades: string[];
  ball: string;
}

const ARMOURY: Record<KitId, Armoury> = {
  PL: {
    pistol: 'vis_wz35', rifles: ['kbk_wz29', 'kb_wz98a'], lmg: 'rkm_wz28', lmgAmmo: ['792_s_pl'], sniper: ['kbk_wz29_scoped'],
    at: 'kb_ppanc_wz35', atAmmo: '792_ds', leader: ['mors_wz39', 'kbk_wz29', 'kb_wz98a'], leaderAmmo: ['9x19', '792_s_pl'], nades: ['wz33', 'wz24'], ball: '792_s_pl',
  },
  DE: {
    pistol: 'p08', rifles: ['kar98k', 'gew98'], lmg: 'mg34', lmgAmmo: ['792_ss', '792_smk'], sniper: ['kar98k_zf'],
    at: 'pzb38', atAmmo: '792_p318', leader: ['mp38', 'kar98k'], leaderAmmo: ['9x19', '792_ss'], nades: ['stg24'], ball: '792_ss',
  },
  // Germany 1944 (Normandy). The StG 44 is not issued here: a rare crate item (few reached Normandy).
  DE44: {
    pistol: 'p38', rifles: ['kar98k', 'g43'], lmg: 'mg42', lmgAmmo: ['792_ss', '792_smk'], sniper: ['kar98k_zf', 'g43_zf4'],
    at: 'panzerfaust', atAmmo: 'pzf30', leader: ['mp40', 'kar98k', 'g43'], leaderAmmo: ['9x19', '792_ss'], nades: ['stg24'], ball: '792_ss',
  },
  // US Army 1944. Still to come: the M1 Carbine, the M1919A4 (crewed) and the M3 "Grease Gun".
  // Red Army 1942: the SVT-40 and PPD-40 are still to come. The RGD-33 was the infantryman's grenade of 1942 (the F-1
  // the defensive one, from the crates)
  SU: {
    pistol: 'tt33', rifles: ['mosin9130'], lmg: 'dp28', lmgAmmo: ['762x54r', '762x54r_b30'], sniper: ['mosin9130_pu'],
    at: 'ptrd41', atAmmo: '145x114', leader: ['ppsh41', 'mosin9130'], leaderAmmo: ['762x25', '762x54r'], nades: ['rgd33', 'f1'], ball: '762x54r',
  },
  // Germany 1942 in the east
  DE42: {
    pistol: 'p08', rifles: ['kar98k'], lmg: 'mg34', lmgAmmo: ['792_ss', '792_smk'], sniper: ['kar98k_zf'],
    at: 'pzb39', atAmmo: '792_p318', leader: ['mp40', 'kar98k'], leaderAmmo: ['9x19', '792_ss'], nades: ['stg24'], ball: '792_ss',
  },
  // British Eighth Army 1942
  UK: {
    pistol: 'enfield_no2', rifles: ['smle'], lmg: 'bren', lmgAmmo: ['303_mk7', '303_ap'], sniper: ['smle_t'],
    at: 'boys', atAmmo: '55_boys', leader: ['thompson_1928', 'smle'], leaderAmmo: ['45acp', '303_mk7'], nades: ['no36'], ball: '303_mk7',
  },
  // Afrikakorps 1942
  DAK: {
    pistol: 'p08', rifles: ['kar98k'], lmg: 'mg34', lmgAmmo: ['792_ss', '792_smk'], sniper: ['kar98k_zf'],
    at: 'pzb38', atAmmo: '792_p318', leader: ['mp40', 'kar98k'], leaderAmmo: ['9x19', '792_ss'], nades: ['stg24'], ball: '792_ss',
  },
  US: {
    pistol: 'm1911', rifles: ['m1garand'], lmg: 'bar', lmgAmmo: ['3006_m2', '3006_ap'], sniper: ['m1903a4'],
    at: 'bazooka', atAmmo: 'm6a1', leader: ['thompson', 'm1garand'], leaderAmmo: ['45acp', '3006_m2'], nades: ['mk2'], ball: '3006_m2',
  },
  // Special Naval Landing Force, Tarawa 1943
  JP: {
    pistol: 'nambu14', rifles: ['type38', 'type99'], lmg: 'type96', lmgAmmo: ['65_arisaka'], sniper: ['type97_sniper'],
    at: 'type89', atAmmo: '50_type89_he', leader: ['type99', 'type38'], leaderAmmo: ['77_arisaka', '65_arisaka'], nades: ['type97'], ball: '65_arisaka',
  },
  // US Marines, Tarawa 1943: the carbine joins the M1 rifle
  USMC: {
    pistol: 'm1911', rifles: ['m1garand', 'm1carbine'], lmg: 'bar', lmgAmmo: ['3006_m2', '3006_ap'], sniper: ['m1903a4'],
    at: 'bazooka', atAmmo: 'm6a1', leader: ['thompson', 'm1garand', 'm1carbine'], leaderAmmo: ['45acp', '3006_m2', '30_carbine'], nades: ['mk2'], ball: '3006_m2',
  },
};

export function crateOptions(side: Faction, cls: InfantryClass): CrateOptions {
  const a = ARMOURY[kitOf(side)];
  const base: CrateOptions = { primary: a.rifles, secondary: [], grenades: a.nades, maxGrenades: 2, ammo: [a.ball], bandages: 3, medKits: 0, repairKits: 0, binoculars: false };
  switch (cls) {
    case InfantryClass.Medic:
      return { ...base, primary: [a.pistol], secondary: [], maxGrenades: 0, ammo: [findWeapon(a.pistol).munition], bandages: 6, medKits: 12 };
    case InfantryClass.MachineGunner:
      return { ...base, primary: [a.lmg], secondary: [a.pistol], maxGrenades: 1, ammo: a.lmgAmmo };
    case InfantryClass.Sniper:
      return { ...base, primary: a.sniper, secondary: [a.pistol], maxGrenades: 1 };
    case InfantryClass.Engineer:
      return { ...base, maxGrenades: 3, repairKits: 6 };
    case InfantryClass.AntiTank:
      return { ...base, primary: [a.at], secondary: [a.pistol], maxGrenades: 2, ammo: [a.atAmmo] };
    case InfantryClass.SquadLeader:
      return { ...base, primary: a.leader, secondary: [a.pistol], maxGrenades: 3, binoculars: true, ammo: a.leaderAmmo };
    default:
      return { ...base, maxGrenades: 2 };
  }
}
