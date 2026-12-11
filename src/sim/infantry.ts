// Small arms, infantry classes, loadouts and the injury model.
// Adding a weapon = one WeaponSpec entry; the weapon system, HUD, AI and loadout screen read from here.
import { clamp01 } from '../core/math';
import { Faction } from './ballistics';
import type { CountryId } from './countries';
import { DEFAULT_NATIONS, nationOf, nationRank } from './nations';

export type FireMode = 'bolt' | 'single' | 'semi' | 'auto';
export type WeaponCategory = 'rifle' | 'pistol' | 'smg' | 'lmg' | 'mg' | 'sniper' | 'atRifle' | 'aircraftGun' | 'tankGun';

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
}

const PL = Faction.Poland;
const DE = Faction.Germany;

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
];

export function findWeapon(id: string): WeaponSpec {
  const w = WEAPONS.find((x) => x.id === id);
  if (!w) throw new Error(`Unknown weapon ${id}`);
  return w;
}

export const fireInterval = (w: WeaponSpec): number => 60 / w.rpm;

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
 * United States, PLACEHOLDER kit. TODO part 3: the real US weapons (models and stats). Until they exist each class
 * carries the closest existing weapon: `planned` is the catalogue weapon (sim/countries.ts) it stands in for.
 */
export const US_PLANNED: Record<InfantryClass, { planned: string; plannedName: string; fallback: string }> = {
  [InfantryClass.Rifleman]: { planned: 'm1garand', plannedName: 'M1 Garand', fallback: 'kb_wz98a' },
  [InfantryClass.Medic]: { planned: 'm1911', plannedName: 'M1911A1', fallback: 'vis_wz35' },
  [InfantryClass.MachineGunner]: { planned: 'bar', plannedName: 'M1918A2 BAR', fallback: 'rkm_wz28' },
  [InfantryClass.Sniper]: { planned: 'm1903', plannedName: 'M1903A4 Springfield', fallback: 'kbk_wz29_scoped' },
  [InfantryClass.Engineer]: { planned: 'm1garand', plannedName: 'M1 Garand', fallback: 'kb_wz98a' },
  [InfantryClass.AntiTank]: { planned: 'bazooka', plannedName: 'M1 Bazooka', fallback: 'kb_ppanc_wz35' },
  [InfantryClass.SquadLeader]: { planned: 'thompson', plannedName: 'Thompson M1A1', fallback: 'mp38' },
};
/** TODO part 3: Browning M1919A4 (crewed MG), M1911A1 sidearm (stand-in Vis wz. 35), Mk 2 grenade (stand-in wz. 33). */
export const US_PLANNED_EXTRA = { mg: 'm1919', pistol: 'm1911', grenade: 'mk2' } as const;

const US = PL; // placeholder side; findLoadout gives each entry the team that uses it
const US_LOADOUTS: readonly Loadout[] = [
  L(US, InfantryClass.Rifleman, US_PLANNED[InfantryClass.Rifleman].fallback, undefined, 2, 0, 0, 1.0, 'Rifleman. M1 Garand coming (stand-in rifle for now).'),
  L(US, InfantryClass.Medic, US_PLANNED[InfantryClass.Medic].fallback, undefined, 4, 12, 0, 1.0, 'Aidman: treats wounded comrades (H). M1911 coming (stand-in pistol).'),
  L(US, InfantryClass.MachineGunner, US_PLANNED[InfantryClass.MachineGunner].fallback, 'vis_wz35', 2, 0, 0, 0.88, 'BAR man, the squad\'s base of fire (the Polish wz. 28 is a BAR).'),
  L(US, InfantryClass.Sniper, US_PLANNED[InfantryClass.Sniper].fallback, 'vis_wz35', 2, 0, 0, 1.0, 'Sniper. M1903A4 coming (stand-in scoped rifle).'),
  L(US, InfantryClass.Engineer, US_PLANNED[InfantryClass.Engineer].fallback, undefined, 2, 0, 6, 1.0, 'Combat engineer: repairs vehicles (H near a vehicle).'),
  L(US, InfantryClass.AntiTank, US_PLANNED[InfantryClass.AntiTank].fallback, 'vis_wz35', 2, 0, 0, 0.85, 'Bazooka team. M1 Bazooka coming (stand-in AT rifle).'),
  L(US, InfantryClass.SquadLeader, US_PLANNED[InfantryClass.SquadLeader].fallback, 'vis_wz35', 2, 0, 0, 1.0, 'Squad leader. Thompson coming (stand-in SMG); AI squad follows you.'),
];

/** Infantry kit by nation. A nation without its own kit uses its team's 1939 kit (Poland or Germany). */
const KITS: Partial<Record<CountryId, readonly Loadout[]>> = {
  PL: LOADOUTS.filter((l) => l.side === PL),
  DE: LOADOUTS.filter((l) => l.side === DE),
  US: US_LOADOUTS,
};

/** Nation whose kit a team carries in the active battle. */
export const kitNation = (side: Faction): CountryId => {
  const n = nationOf(side);
  return KITS[n] ? n : DEFAULT_NATIONS[side] ?? 'PL';
};

const sided = new Map<Loadout, Loadout>();
export function findLoadout(side: Faction, cls: InfantryClass): Loadout {
  const l = KITS[kitNation(side)]?.find((x) => x.cls === cls);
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
  sniper: string;
  at: string;
  atAmmo: string;
  leader: string[];
  leaderAmmo: string[];
  nades: string[];
  ball: string;
}

const ARMOURY: Partial<Record<CountryId, Armoury>> = {
  PL: {
    pistol: 'vis_wz35', rifles: ['kbk_wz29', 'kb_wz98a'], lmg: 'rkm_wz28', lmgAmmo: ['792_s_pl'], sniper: 'kbk_wz29_scoped',
    at: 'kb_ppanc_wz35', atAmmo: '792_ds', leader: ['mors_wz39', 'kbk_wz29', 'kb_wz98a'], leaderAmmo: ['9x19', '792_s_pl'], nades: ['wz33', 'wz24'], ball: '792_s_pl',
  },
  DE: {
    pistol: 'p08', rifles: ['kar98k', 'gew98'], lmg: 'mg34', lmgAmmo: ['792_ss', '792_smk'], sniper: 'kar98k_zf',
    at: 'pzb38', atAmmo: '792_p318', leader: ['mp38', 'kar98k'], leaderAmmo: ['9x19', '792_ss'], nades: ['stg24'], ball: '792_ss',
  },
  // PLACEHOLDER, TODO part 3: M1 Garand, M1 Carbine, Thompson, BAR, M1919, M1903A4, bazooka, M1911, Mk 2 grenades.
  US: {
    pistol: 'vis_wz35', rifles: ['kb_wz98a', 'kbk_wz29'], lmg: 'rkm_wz28', lmgAmmo: ['792_s_pl'], sniper: 'kbk_wz29_scoped',
    at: 'kb_ppanc_wz35', atAmmo: '792_ds', leader: ['mp38', 'kb_wz98a'], leaderAmmo: ['9x19', '792_s_pl'], nades: ['wz33'], ball: '792_s_pl',
  },
};

export function crateOptions(side: Faction, cls: InfantryClass): CrateOptions {
  const a = ARMOURY[kitNation(side)] ?? ARMOURY[side === DE ? 'DE' : 'PL']!;
  const base: CrateOptions = { primary: a.rifles, secondary: [], grenades: a.nades, maxGrenades: 2, ammo: [a.ball], bandages: 3, medKits: 0, repairKits: 0, binoculars: false };
  switch (cls) {
    case InfantryClass.Medic:
      return { ...base, primary: [a.pistol], secondary: [], maxGrenades: 0, ammo: ['9x19'], bandages: 6, medKits: 12 };
    case InfantryClass.MachineGunner:
      return { ...base, primary: [a.lmg], secondary: [a.pistol], maxGrenades: 1, ammo: a.lmgAmmo };
    case InfantryClass.Sniper:
      return { ...base, primary: [a.sniper], secondary: [a.pistol], maxGrenades: 1 };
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
