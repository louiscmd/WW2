// Items, supply-crate stock and what a soldier can carry.
//
// A crate holds counted stacks (rifles, cartridges, grenades, dressings...). Taking an item moves one
// unit from the crate to the soldier and changes nothing else he carries: a new rifle replaces only
// the rifle (the old one goes back in the crate), a packet of cartridges goes into the pouches of the
// weapon that fires them. Limits are physical: one long arm and one pistol, pouch capacity per
// weapon, grenade and dressing pouches, and total weight.
import { Faction, findMunition } from './ballistics';
import { findGrenade, findWeapon, InfantryClass, WEAPONS, type WeaponSpec } from './infantry';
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
};

const MODE_NAME: Record<string, string> = { bolt: 'Bolt action', semi: 'Semi-automatic', auto: 'Automatic', single: 'Single shot' };
export const fireModeName = (spec: WeaponSpec): string => MODE_NAME[spec.mode] ?? spec.mode;
export const countryOf = (spec: WeaponSpec): string => (spec.side === Faction.Poland ? 'Poland' : 'Germany');
/** A pistol is carried as the sidearm; everything else is the long arm. */
export const isSidearm = (spec: WeaponSpec): boolean => spec.category === 'pistol';

export function itemInfo(kind: ItemKind, id: string): ItemInfo {
  switch (kind) {
    case 'weapon': {
      const w = findWeapon(id);
      return { name: w.name, unit: `${fireModeName(w)}, ${w.magazine}-round ${w.mode === 'bolt' ? 'magazine' : 'magazine'}`, weightKg: w.weightKg, description: WEAPON_NOTES[id] ?? '' };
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
  return a.diameterMm === b.diameterMm && at(spec.munition) === at(munition) && (spec.munition === '9x19') === (munition === '9x19');
}

// ---------------------------------------------------------------------------------------------
// Crate stock
// ---------------------------------------------------------------------------------------------
const BASE_STOCK: Record<number, [ItemKind, string, number][]> = {
  [Faction.Poland]: [
    ['weapon', 'kbk_wz29', 6], ['weapon', 'kb_wz98a', 4], ['weapon', 'rkm_wz28', 1], ['weapon', 'kbk_wz29_scoped', 1], ['weapon', 'kb_ppanc_wz35', 1], ['weapon', 'vis_wz35', 3], ['weapon', 'mors_wz39', 2],
    ['ammo', '792_s_pl', 40], ['ammo', '9x19', 16], ['ammo', '792_ds', 8],
    ['grenade', 'wz33', 10], ['grenade', 'wz24', 8], ['grenade', 'wiazka_wz33', 2],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
  [Faction.Germany]: [
    ['weapon', 'kar98k', 6], ['weapon', 'gew98', 3], ['weapon', 'mp38', 2], ['weapon', 'mg34', 1], ['weapon', 'kar98k_zf', 1], ['weapon', 'pzb38', 1], ['weapon', 'p08', 3],
    ['ammo', '792_ss', 40], ['ammo', '792_smk', 10], ['ammo', '9x19', 20], ['ammo', '792_p318', 8],
    ['grenade', 'stg24', 16], ['grenade', 'geballte_ladung', 2],
    ['bandage', '', 24], ['medkit', '', 12], ['repairkit', '', 6], ['binoculars', '', 2],
  ],
};

/** Contents of a new crate: a main base holds the full stock, a forward position about half. */
export function crateStock(faction: Faction, main: boolean): Stack[] {
  return (BASE_STOCK[faction] ?? BASE_STOCK[Faction.Poland]).map(([kind, id, n]) => {
    const count = main ? n : Math.ceil(n / 2);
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
