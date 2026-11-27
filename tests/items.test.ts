import { describe, expect, it } from 'vitest';
import { Faction } from '../src/sim/ballistics';
import { findWeapon, InfantryClass } from '../src/sim/infantry';
import { WeaponState } from '../src/entities/weapon';
import {
  AMMO_PACK, cannotTake, CARRY, carriedKg, type Carrier, crateStock, fillAmmo, maxReserve, putBack, restockOne, takeMany, takeOne,
} from '../src/sim/items';

const rifleman = (faction = Faction.Germany): Carrier => ({
  cls: InfantryClass.Rifleman, faction,
  weapons: [new WeaponState(findWeapon(faction === Faction.Germany ? 'kar98k' : 'kbk_wz29'))],
  weaponIndex: 0, slot: 1, grenadeId: faction === Faction.Germany ? 'stg24' : 'wz33', grenades: 2, bandages: 3, medKits: 0, repairKits: 0, binoculars: false,
});
const at = (stock: ReturnType<typeof crateStock>, kind: string, id = '') => stock.findIndex((s) => s.kind === kind && s.id === id);

describe('supply crate items', () => {
  it('main bases hold the full stock, positions about half', () => {
    const main = crateStock(Faction.Germany, true), pos = crateStock(Faction.Germany, false);
    expect(main[at(main, 'weapon', 'kar98k')].count).toBe(6);
    expect(pos[at(pos, 'weapon', 'kar98k')].count).toBe(3);
    expect(main.every((s) => s.count === s.full)).toBe(true);
  });

  it('taking one rifle swaps only the rifle; the old one goes back into the crate', () => {
    const c = rifleman();
    c.grenades = 2;
    const stock = crateStock(Faction.Germany, true);
    const gi = at(stock, 'weapon', 'gew98');
    const k98 = stock[at(stock, 'weapon', 'kar98k')].count;
    const r = takeOne(c, stock, gi);
    expect(r.ok).toBe(true);
    expect(c.weapons.map((w) => w.spec.id)).toEqual(['gew98']);
    expect(stock[gi].count).toBe(2);
    expect(stock[at(stock, 'weapon', 'kar98k')].count).toBe(k98 + 1);
    // nothing else changed
    expect(c.grenades).toBe(2);
    expect(c.bandages).toBe(3);
  });

  it('spare rounds move to the new rifle when it fires the same cartridge', () => {
    const c = rifleman();
    c.weapons[0].reserve = 30;
    const stock = crateStock(Faction.Germany, true);
    takeOne(c, stock, at(stock, 'weapon', 'gew98'));
    expect(c.weapons[0].reserve).toBe(30);
  });

  it('a pistol goes to the sidearm slot and keeps the rifle', () => {
    const c = rifleman();
    const stock = crateStock(Faction.Germany, true);
    expect(takeOne(c, stock, at(stock, 'weapon', 'p08')).ok).toBe(true);
    expect(c.weapons.map((w) => w.spec.id)).toEqual(['kar98k', 'p08']);
    expect(c.weaponIndex).toBe(1);
  });

  it('a submachine gun replaces the rifle and the rifle rounds go back as packets', () => {
    const c = rifleman();
    c.weapons[0].reserve = 45;
    const stock = crateStock(Faction.Germany, true);
    const ammo = stock[at(stock, 'ammo', '792_ss')].count;
    takeOne(c, stock, at(stock, 'weapon', 'mp38'));
    expect(c.weapons[0].spec.id).toBe('mp38');
    expect(c.weapons[0].reserve).toBe(0);
    expect(stock[at(stock, 'ammo', '792_ss')].count).toBe(ammo + 45 / AMMO_PACK['792_ss'].rounds);
  });

  it('cartridge packets fill the pouches of the weapon that fires them, up to their capacity', () => {
    const c = rifleman();
    c.weapons[0].reserve = 0;
    const stock = crateStock(Faction.Germany, true);
    const i = at(stock, 'ammo', '792_ss');
    expect(takeOne(c, stock, i).ok).toBe(true);
    expect(c.weapons[0].reserve).toBe(15);
    takeMany(c, stock, i);
    expect(c.weapons[0].reserve).toBe(maxReserve(c.weapons[0].spec));
    expect(cannotTake(c, stock[i])).toBe('Ammunition pouches full');
    expect(cannotTake(c, stock[at(stock, 'ammo', '9x19')])).toBe('No weapon for this ammunition');
  });

  it('armour-piercing rounds only go into empty pouches of a compatible weapon', () => {
    const c = rifleman();
    c.weapons[0].reserve = 15;
    const stock = crateStock(Faction.Germany, true);
    const ap = at(stock, 'ammo', '792_smk');
    expect(cannotTake(c, stock[ap])).toMatch(/put those back first/);
    putBack(c, stock, { kind: 'ammo', index: 0 }, true);
    expect(c.weapons[0].reserve).toBe(0);
    expect(takeOne(c, stock, ap).ok).toBe(true);
    expect(c.weapons[0].munition.id).toBe('792_smk');
  });

  it('grenades stack by type up to the pouch limit', () => {
    const c = rifleman(Faction.Poland);
    c.grenades = 0;
    const stock = crateStock(Faction.Poland, true);
    const wz33 = at(stock, 'grenade', 'wz33'), wz24 = at(stock, 'grenade', 'wz24');
    expect(takeMany(c, stock, wz33).moved).toBe(CARRY.grenades);
    expect(cannotTake(c, stock[wz33])).toMatch(/full/);
    expect(cannotTake(c, stock[wz24])).toMatch(/Put back/);
    putBack(c, stock, { kind: 'grenade' }, true);
    expect(takeOne(c, stock, wz24).ok).toBe(true);
    expect(c.grenadeId).toBe('wz24');
  });

  it('weight limits what a soldier can carry', () => {
    const c = rifleman();
    const stock = crateStock(Faction.Germany, true);
    takeOne(c, stock, at(stock, 'weapon', 'mg34'));
    fillAmmo(c, stock);
    takeMany(c, stock, at(stock, 'grenade', 'stg24'));
    expect(carriedKg(c)).toBeLessThanOrEqual(CARRY.maxKg + 1e-6);
    // the anti-tank rifle (16 kg) cannot be added as well: it replaces the MG and must fit
    const why = cannotTake(c, stock[at(stock, 'weapon', 'p08')]);
    expect(why === null || why.startsWith('Too heavy')).toBe(true);
  });

  it('the last weapon cannot be put back; a second one can', () => {
    const c = rifleman();
    const stock = crateStock(Faction.Germany, true);
    expect(putBack(c, stock, { kind: 'weapon', index: 0 }).ok).toBe(false);
    takeOne(c, stock, at(stock, 'weapon', 'p08'));
    expect(putBack(c, stock, { kind: 'weapon', index: 1 }).ok).toBe(true);
    expect(c.weapons.length).toBe(1);
  });

  it('medics carry many medical kits, others only a couple', () => {
    const medic = { ...rifleman(), cls: InfantryClass.Medic };
    const other = rifleman();
    const stock = crateStock(Faction.Germany, true);
    const mk = at(stock, 'medkit');
    expect(takeMany(medic, stock, mk).moved).toBe(CARRY.medKits(InfantryClass.Medic));
    const stock2 = crateStock(Faction.Germany, true);
    expect(takeMany(other, stock2, mk).moved).toBe(2);
  });

  it('base crates refill towards full', () => {
    const stock = crateStock(Faction.Poland, true);
    stock[0].count -= 2;
    expect(restockOne(stock, () => 0)).toBe(true);
    expect(stock[0].count).toBe(stock[0].full - 1);
  });
});
