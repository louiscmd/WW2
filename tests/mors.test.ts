import { describe, expect, it } from 'vitest';
import { Faction } from '../src/sim/ballistics';
import { crateOptions, findLoadout, findWeapon, InfantryClass } from '../src/sim/infantry';
import { WeaponState } from '../src/entities/weapon';
import { crateStock, itemInfo } from '../src/sim/items';
import { Soldier } from '../src/entities/soldier';

// node:fs through a computed specifier (the project has no node typings; vitest runs in node)
const fsName = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsName)) as { existsSync(p: URL): boolean };

describe('Mors wz. 39', () => {
  const mors = findWeapon('mors_wz39');

  it('is a Polish 9 mm submachine gun with its 1939 data', () => {
    expect(mors.name).toBe('Mors wz. 39');
    expect(mors.side).toBe(Faction.Poland);
    expect(mors.category).toBe('smg');
    expect(mors.mode).toBe('auto');
    expect(mors.munition).toBe('9x19');
    expect(mors.magazine).toBe(24);
    expect(mors.rpm).toBeGreaterThanOrEqual(400);
    expect(mors.rpm).toBeLessThanOrEqual(550);
    expect(mors.lengthM).toBeCloseTo(0.97, 2);
  });

  it('is the primary weapon of the Polish squad leader', () => {
    expect(findLoadout(Faction.Poland, InfantryClass.SquadLeader).primary).toBe('mors_wz39');
    const s = new Soldier(Faction.Poland, InfantryClass.SquadLeader);
    expect(s.weapon.spec.id).toBe('mors_wz39');
    expect(s.weapon.ammo).toBe(24);
    const o = crateOptions(Faction.Poland, InfantryClass.SquadLeader);
    expect(o.primary[0]).toBe('mors_wz39');
    expect(o.primary).toContain('kbk_wz29');
    expect(o.ammo).toContain('9x19');
    // only Polish soldiers get it
    expect(crateOptions(Faction.Germany, InfantryClass.SquadLeader).primary).not.toContain('mors_wz39');
  });

  it('fires at its cycle rate and reloads a full magazine', () => {
    const w = new WeaponState(mors);
    w.reserve = 100;
    let shots = 0;
    for (let t = 0; t < 1; t += 0.001) {
      if (w.fire()) shots++;
      w.update(0.001);
    }
    expect(shots).toBeGreaterThanOrEqual(Math.floor(mors.rpm / 60) - 1);
    expect(shots).toBeLessThanOrEqual(Math.ceil(mors.rpm / 60) + 1);
    w.ammo = 0;
    expect(w.startReload()).toBe(true);
    for (let t = 0; t < mors.reloadS + 0.1; t += 0.05) w.update(0.05);
    expect(w.ammo).toBe(24);
    expect(w.reserve).toBe(76);
  });

  it('keeps its cyclic rate at 60 and 120 fps (the frame remainder carries over)', () => {
    for (const fps of [60, 120]) {
      const w = new WeaponState(mors);
      w.ammo = 1000;
      let shots = 0;
      const dt = 1 / fps;
      for (let f = 0; f < fps * 3; f++) {
        if (w.fire()) shots++;
        w.update(dt);
      }
      expect(Math.abs(shots - (mors.rpm / 60) * 3)).toBeLessThanOrEqual(1);
    }
    // a fresh pull after a pause does not fire early
    const w = new WeaponState(mors);
    w.fire();
    for (let t = 0; t < 2; t += 1 / 60) w.update(1 / 60);
    expect(w.fire()).toBe(true);
    expect(w.cooldown).toBeCloseTo(60 / mors.rpm, 5);
  });

  it('a couple are stocked in Polish main-base crates, none in German ones', () => {
    const main = crateStock(Faction.Poland, true).find((s) => s.kind === 'weapon' && s.id === 'mors_wz39');
    expect(main?.count).toBe(2);
    expect(crateStock(Faction.Germany, true).some((s) => s.id === 'mors_wz39')).toBe(false);
    expect(itemInfo('weapon', 'mors_wz39').name).toBe('Mors wz. 39');
  });

  it('has its model file', () => {
    expect(fs.existsSync(new URL('../public/models/weapons/mors_wz39.glb', import.meta.url))).toBe(true);
  });
});
