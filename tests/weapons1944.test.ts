import { afterEach, describe, expect, it } from 'vitest';
import { Faction, findMunition, penetrationAt, simulateToRange } from '../src/sim/ballistics';
import { evaluateArmorHit } from '../src/sim/armor';
import { setActiveNations } from '../src/sim/nations';
import { findGrenade, findWeapon, InfantryClass } from '../src/sim/infantry';
import { CATALOG } from '../src/sim/countries';
import { crateStock, itemInfo } from '../src/sim/items';
import { antiTankIssue } from '../src/sim/atGrenade';
import { WeaponState } from '../src/entities/weapon';
import { omahaTestBattle } from '../src/game/campaign';

// node:fs through a computed specifier (the project has no node typings; vitest runs in node)
const fsName = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsName)) as { existsSync(p: URL): boolean };

const PL = Faction.Poland, DE = Faction.Germany;
const IDS_1944 = ['m1garand', 'm1903a4', 'thompson', 'bar', 'm1911', 'bazooka', 'mp40', 'mg42', 'p38', 'g43', 'g43_zf4', 'stg44', 'panzerfaust'];

afterEach(() => setActiveNations());

describe('weapons of June 1944', () => {
  it('exist with a model, a catalogue entry and the right nation', () => {
    for (const id of IDS_1944) {
      const w = findWeapon(id);
      expect(fs.existsSync(new URL(`../public/models/weapons/${id}.glb`, import.meta.url))).toBe(true);
      expect(CATALOG.find((c) => c.id === id)).toMatchObject({ inGame: true, country: w.nation });
      expect(w.side).toBe(w.nation === 'US' ? PL : DE);
      expect(w.short).toBeTruthy();
    }
    expect(fs.existsSync(new URL('../public/models/weapons/mk2.glb', import.meta.url))).toBe(true);
    expect(findGrenade('mk2').side).toBe(PL);
  });

  it('use the documented calibres, magazines and rates', () => {
    expect(findWeapon('m1garand')).toMatchObject({ munition: '3006_m2', magazine: 8, mode: 'semi', enBloc: true });
    expect(findWeapon('thompson')).toMatchObject({ munition: '45acp', magazine: 30, rpm: 700 });
    expect(findWeapon('bar')).toMatchObject({ munition: '3006_m2', magazine: 20, rates: [300, 600] });
    expect(findWeapon('m1911')).toMatchObject({ munition: '45acp', magazine: 7 });
    expect(findWeapon('m1903a4')).toMatchObject({ magazine: 5, mode: 'bolt', scoped: true, reticle: 'cross' });
    expect(findWeapon('mp40')).toMatchObject({ munition: '9x19', magazine: 32, rpm: 500 });
    expect(findWeapon('mg42')).toMatchObject({ munition: '792_ss', magazine: 50, rpm: 1200 });
    expect(findWeapon('g43')).toMatchObject({ magazine: 10, mode: 'semi' });
    expect(findWeapon('stg44')).toMatchObject({ munition: '792_kurz', magazine: 30 });
    expect(findWeapon('panzerfaust')).toMatchObject({ category: 'launcher', magazine: 1, disposable: true, sightRanges: [30] });
    expect(findMunition('3006_m2').diameterMm).toBeCloseTo(7.8, 1);
    expect(findMunition('45acp').diameterMm).toBeCloseTo(11.5, 1);
    expect(itemInfo('weapon', 'm1garand').unit).toMatch(/en-bloc/);
  });

  it('throws the M1 clip out after the eighth round, and ejects a part-used clip to reload', () => {
    const w = new WeaponState(findWeapon('m1garand'));
    for (let i = 0; i < 7; i++) {
      w.cooldown = 0;
      expect(w.fire()).toBe(true);
      expect(w.clipEjected).toBe(false);
    }
    w.cooldown = 0;
    w.fire();
    expect(w.ammo).toBe(0);
    expect(w.clipEjected).toBe(true);
    const p = new WeaponState(findWeapon('m1garand'));
    p.cooldown = 0;
    p.fire();
    p.fire();
    const before = p.ammo + p.reserve;
    expect(p.startReload()).toBe(true);
    expect(p.clipEjected).toBe(true);
    expect(p.ammo).toBe(0);
    p.update(10);
    expect(p.ammo).toBe(8);
    expect(p.ammo + p.reserve).toBe(before);
  });

  it('switches the BAR between its slow and fast rates', () => {
    const w = new WeaponState(findWeapon('bar'));
    expect(w.rpm).toBe(300);
    expect(w.cycleMode()).toMatch(/fast 600/);
    w.fire();
    expect(w.cooldown).toBeCloseTo(0.1, 3);
    expect(w.cycleMode()).toMatch(/slow 300/);
  });

  it('sets the launchers\' sights: the rocket lands on the mark set', () => {
    const baz = new WeaponState(findWeapon('bazooka'));
    expect(baz.sightRange).toBe(91);
    const z100 = baz.zero;
    expect(baz.cycleMode()).toBe('200 yd');
    expect(baz.zero).toBeGreaterThan(z100 * 1.8);
    const rocket = findMunition('m6a1');
    const p = simulateToRange(rocket, 83, baz.zero, 183, 0.002);
    expect(Math.abs(p.pos.y)).toBeLessThan(0.3);
    const pf = new WeaponState(findWeapon('panzerfaust'));
    const q = simulateToRange(findMunition('pzf30'), 30, pf.zero, 30, 0.002);
    expect(Math.abs(q.pos.y)).toBeLessThan(0.2);
    expect(pf.zero).toBeGreaterThan(0.12);
    expect(pf.zero).toBeLessThan(0.25);
  });

  it('pierces armour with the hollow charge whatever the striking velocity', () => {
    const baz = findMunition('m6a1');
    const pf = findMunition('pzf30');
    expect(penetrationAt(baz, 20)).toBe(penetrationAt(baz, 83));
    expect(penetrationAt(baz, 83)).toBeGreaterThanOrEqual(80);
    expect(penetrationAt(baz, 83)).toBeLessThanOrEqual(100);
    expect(penetrationAt(pf, 30)).toBe(200);
    expect(evaluateArmorHit(baz, 80, 80, 0, 0.99).outcome).toBe('penetrated');
    expect(evaluateArmorHit(baz, 80, 100, 0, 0.99).outcome).toBe('blocked');
    // 50 mm at 60 degrees is 100 mm along the jet: too much for the bazooka, not for the Panzerfaust
    expect(evaluateArmorHit(baz, 80, 50, 60, 0.99).outcome).toBe('blocked');
    expect(evaluateArmorHit(pf, 30, 50, 60, 0.99).outcome).toBe('penetrated');
    expect(evaluateArmorHit(pf, 30, 120, 0, 0.99).outcome).toBe('penetrated');
  });

  it('stocks the US and German 1944 crates (the StG 44 rare, at a main base only)', () => {
    setActiveNations(omahaTestBattle().nations);
    const us = crateStock(PL, true);
    expect(us.some((s) => s.id === 'm1garand')).toBe(true);
    expect(us.some((s) => s.id === 'kbk_wz29')).toBe(false);
    for (const s of us) if (s.kind === 'weapon') expect(findWeapon(s.id).nation).toBe('US');
    const de = crateStock(DE, true);
    expect(de.find((s) => s.id === 'stg44')?.count).toBe(1);
    expect(crateStock(DE, false).find((s) => s.id === 'stg44')?.count).toBe(0);
    expect(de.some((s) => s.id === 'mg42')).toBe(true);
    expect(de.some((s) => s.id === 'mg34')).toBe(false);
    // 1944 anti-tank men carry launchers, not the 1939 bundles
    expect(antiTankIssue(PL, InfantryClass.AntiTank)).toBeNull();
    expect(antiTankIssue(DE, InfantryClass.AntiTank)).toBeNull();
  });
});
