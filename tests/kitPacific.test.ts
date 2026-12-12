import { afterEach, describe, expect, it } from 'vitest';
import { Faction, findMunition } from '../src/sim/ballistics';
import { profileOf, radioFrom, setActiveNations, soldierVariant, PACIFIC_VARIANTS } from '../src/sim/nations';
import { crateOptions, findGrenade, findLoadout, findWeapon, InfantryClass, INFANTRY_CLASSES, kitOf, rankName } from '../src/sim/infantry';
import { CATALOG } from '../src/sim/countries';
import { compatible, crateStock, itemInfo } from '../src/sim/items';
import { antiTankIssue } from '../src/sim/atGrenade';
import { headgearFor, uniformsFor } from '../src/sim/uniforms';

// node:fs through a computed specifier (the project has no node typings; vitest runs in node)
const fsName = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsName)) as { existsSync(p: URL): boolean };

const US = Faction.Poland, JP = Faction.Germany;
const TARAWA = { [US]: 'US', [JP]: 'JP' } as const;
const IDS = ['type38', 'type99', 'type97_sniper', 'type96', 'nambu14', 'type89', 'm1carbine'];

afterEach(() => setActiveNations());

describe('Tarawa kit: US Marines against the Special Naval Landing Force', () => {
  it('gives the US team the Marine Corps and the Japanese team the SNLF', () => {
    setActiveNations(TARAWA);
    expect(profileOf(US).army).toBe('US Marine Corps');
    expect(profileOf(JP).army).toBe('Special Naval Landing Force');
    expect(soldierVariant(US)).toBe('usmc');
    expect(soldierVariant(JP)).toBe('jp');
    expect(PACIFIC_VARIANTS.has(soldierVariant(US)) && PACIFIC_VARIANTS.has(soldierVariant(JP))).toBe(true);
    expect(kitOf(US)).toBe('USMC');
    expect(kitOf(JP)).toBe('JP');
    expect(rankName(US, InfantryClass.SquadLeader)).toBe('Sergeant');
    expect(rankName(JP, InfantryClass.SquadLeader)).toBe('Nitō Heisō');
    expect(radioFrom(JP)).toBe('Musen-han');
    expect(profileOf(US).voice?.medic).toContain('Corpsman!');
    expect(uniformsFor(US)[0].name).toBe('P41 utilities');
    expect(uniformsFor(JP)[0].name).toBe('Type 3 landing uniform');
    expect(headgearFor(JP).every((h) => h.kind === 'helmetJP')).toBe(true);
    expect(headgearFor(US).some((h) => h.cover)).toBe(true);
  });

  it('keeps the US Army against Germany', () => {
    setActiveNations({ [US]: 'US', [JP]: 'DE' });
    expect(profileOf(US).army).toBe('US Army');
    expect(soldierVariant(US)).toBe('us');
    expect(kitOf(US)).toBe('US');
  });

  it('has a model, a catalogue entry and the right side for every new weapon', () => {
    for (const id of IDS) {
      const w = findWeapon(id);
      expect(fs.existsSync(new URL(`../public/models/weapons/${id}.glb`, import.meta.url))).toBe(true);
      expect(CATALOG.find((c) => c.id === id)).toMatchObject({ inGame: true, country: w.nation });
      expect(w.side).toBe(w.nation === 'US' ? US : JP);
      expect(w.short).toBeTruthy();
      expect(findMunition(w.munition)).toBeTruthy();
      expect(itemInfo('weapon', id).description.length).toBeGreaterThan(20);
    }
    expect(fs.existsSync(new URL('../public/models/weapons/type97.glb', import.meta.url))).toBe(true);
    expect(findGrenade('type97').side).toBe(JP);
  });

  it('uses the documented calibres and magazines', () => {
    expect(findWeapon('type38')).toMatchObject({ munition: '65_arisaka', magazine: 5, mode: 'bolt' });
    expect(findWeapon('type99')).toMatchObject({ munition: '77_arisaka', magazine: 5, mode: 'bolt' });
    expect(findWeapon('type96')).toMatchObject({ munition: '65_arisaka', magazine: 30, mode: 'auto' });
    expect(findWeapon('type97_sniper')).toMatchObject({ scoped: true, munition: '65_arisaka' });
    expect(findWeapon('m1carbine')).toMatchObject({ munition: '30_carbine', magazine: 15, mode: 'semi' });
    // the carbine round does not fit the M1 rifle, nor the 7.7 mm the 7.92 mm Mauser
    expect(compatible(findWeapon('m1garand'), '30_carbine')).toBe(false);
    expect(compatible(findWeapon('type99'), '792_ss')).toBe(false);
    expect(compatible(findWeapon('type96'), '65_arisaka')).toBe(true);
  });

  it('issues every class a loadout, crate options and stock from its own nation', () => {
    setActiveNations(TARAWA);
    for (const side of [US, JP]) {
      for (const cls of INFANTRY_CLASSES) {
        const l = findLoadout(side, cls);
        expect(l.side).toBe(side);
        expect(findWeapon(l.primary).nation).toBe(side === JP ? 'JP' : 'US');
        const o = crateOptions(side, cls);
        for (const id of [...o.primary, ...o.secondary]) findWeapon(id);
        for (const g of o.grenades) findGrenade(g);
      }
      for (const s of crateStock(side, true)) {
        if (s.kind === 'weapon') findWeapon(s.id);
        if (s.kind === 'ammo') findMunition(s.id);
        if (s.kind === 'grenade') findGrenade(s.id);
      }
    }
    expect(findLoadout(JP, InfantryClass.MachineGunner).primary).toBe('type96');
    expect(findLoadout(US, InfantryClass.Medic).primary).toBe('m1carbine');
    expect(crateOptions(JP, InfantryClass.Rifleman).grenades).toEqual(['type97']);
    expect(antiTankIssue(JP, InfantryClass.AntiTank)).toEqual({ id: 'type99_mine', count: 1 });
    expect(antiTankIssue(US, InfantryClass.AntiTank)).toBeNull();
  });
});
