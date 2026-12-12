import { describe, expect, it } from 'vitest';
import { Faction } from '../src/sim/ballistics';
import { findGrenade, findWeapon, InfantryClass } from '../src/sim/infantry';
import { findTank, newTankDamage } from '../src/sim/armor';
import { WeaponState } from '../src/entities/weapon';
import { antiTankIssue, applyChargeToTank, AT_GRENADES, breachMm, isAntiTankGrenade } from '../src/sim/atGrenade';
import { cannotTake, CARRY, carriedKg, type Carrier, crateStock, takeOne, trimToLimit } from '../src/sim/items';

const rng = (seed = 1) => {
  let s = seed;
  return { next: () => ((s = (s * 16807) % 2147483647) / 2147483647) };
};

describe('anti-tank bundles', () => {
  it('are known to the grenade table and marked anti-tank', () => {
    expect(findGrenade('geballte_ladung').side).toBe(Faction.Germany);
    expect(findGrenade('wiazka_wz33').side).toBe(Faction.Poland);
    for (const g of AT_GRENADES) {
      expect(isAntiTankGrenade(findGrenade(g.id))).toBe(true);
      // the 1939 bundles weigh some 3 kg; the Type 99 magnetic mine of 1943 is a purpose-made 1.25 kg charge
      expect(g.massKg).toBeGreaterThanOrEqual(g.id === 'type99_mine' ? 1.2 : 2.5);
      // short throw: 45-degree flat range v^2/g within 10-13 m
      expect(g.throwSpeed ** 2 / 9.81).toBeGreaterThan(9);
      expect(g.throwSpeed ** 2 / 9.81).toBeLessThan(13);
    }
    expect(isAntiTankGrenade(findGrenade('stg24'))).toBe(false);
  });

  it('anti-tank soldiers are issued bundles (two Polish, one German), others none', () => {
    expect(antiTankIssue(Faction.Germany, InfantryClass.AntiTank)).toEqual({ id: 'geballte_ladung', count: 1 });
    expect(antiTankIssue(Faction.Poland, InfantryClass.AntiTank)).toEqual({ id: 'wiazka_wz33', count: 2 });
    expect(antiTankIssue(Faction.Poland, InfantryClass.Rifleman)).toBeNull();
  });

  it('an anti-tank rifleman with his issued bundles is at most at the carrying limit', () => {
    for (const [f, rifle, pistol, id] of [[Faction.Poland, 'kb_ppanc_wz35', 'vis_wz35', 'wiazka_wz33'], [Faction.Germany, 'pzb38', 'p08', 'geballte_ladung']] as const) {
      const c: Carrier = {
        cls: InfantryClass.AntiTank, faction: f, weapons: [new WeaponState(findWeapon(rifle)), new WeaponState(findWeapon(pistol))],
        weaponIndex: 0, slot: 1, grenadeId: id, grenades: antiTankIssue(f, InfantryClass.AntiTank)!.count, bandages: 3, medKits: 0, repairKits: 0, binoculars: false,
      };
      // The German PzB 38 (16 kg) with one 3 kg bundle would be a few hundred grams over: he leaves some rounds.
      const before = c.weapons[0].reserve;
      trimToLimit(c);
      expect(carriedKg(c)).toBeLessThanOrEqual(CARRY.maxKg + 1e-6);
      expect(c.weapons[0].reserve).toBeGreaterThan(before * 0.6);
    }
  });

  it('crates hold bundles and a soldier carries at most two', () => {
    const stock = crateStock(Faction.Germany, true);
    const i = stock.findIndex((s) => s.kind === 'grenade' && s.id === 'geballte_ladung');
    expect(i).toBeGreaterThanOrEqual(0);
    stock[i].count = 5;
    const c: Carrier = {
      cls: InfantryClass.Rifleman, faction: Faction.Germany, weapons: [new WeaponState(findWeapon('kar98k'))],
      weaponIndex: 0, slot: 1, grenadeId: 'stg24', grenades: 0, bandages: 3, medKits: 0, repairKits: 0, binoculars: false,
    };
    expect(takeOne(c, stock, i).ok).toBe(true);
    expect(takeOne(c, stock, i).ok).toBe(true);
    expect(cannotTake(c, stock[i])).toMatch(/more than 2/);
  });

  it('breach falls off fast with any gap', () => {
    expect(breachMm(1, 0)).toBeCloseTo(22, 0);
    expect(breachMm(1.2, 0)).toBeGreaterThan(20);
    expect(breachMm(1.2, 1)).toBeLessThan(7);
  });

  it('on the engine deck of a Panzer II it breaks through and wrecks the engine', () => {
    const t = findTank('pz2c');
    const d = newTankDamage(t);
    const top = t.height - t.turret[2];
    const r = applyChargeToTank(t, d, 1.2, { x: 0.3, y: top + 0.1, z: t.length * 0.3 }, rng(3));
    expect(r.face).toBe('top');
    expect(r.breached).toBe(true);
    expect(d.engine).toBeLessThan(0.6);
  });

  it('the Polish bundle also breaks the deck of a Panzer I and II but not the 21 mm rear of a Panzer III', () => {
    for (const id of ['pz1b', 'pz2c']) {
      const t = findTank(id);
      const r = applyChargeToTank(t, newTankDamage(t), 0.3, { x: 0, y: t.height - t.turret[2] + 0.08, z: t.length * 0.3 }, rng(5));
      expect(r.breached).toBe(true);
    }
    const p3 = findTank('pz3e');
    const r3 = applyChargeToTank(p3, newTankDamage(p3), 0.3, { x: 0, y: 0.9, z: p3.length / 2 + 0.1 }, rng(5));
    expect(r3.face).toBe('rear');
    expect(r3.breached).toBe(false);
  });

  it('under a track it breaks the track; ten metres away it does nothing', () => {
    const t = findTank('pz2c');
    let broken = 0;
    for (let k = 0; k < 20; k++) {
      const d = newTankDamage(t);
      const r = applyChargeToTank(t, d, 1.2, { x: -t.width / 2 + 0.1, y: 0.1, z: 0.5 }, rng(k + 1));
      if (r.track === 'L') broken++;
      expect(d.trackR).toBe(1);
    }
    expect(broken).toBeGreaterThan(14);
    const d = newTankDamage(t);
    const far = applyChargeToTank(t, d, 1.2, { x: 10, y: 0.1, z: 0 }, rng(2));
    expect(far.none).toBe(true);
    expect(d).toEqual(newTankDamage(t));
  });
});
