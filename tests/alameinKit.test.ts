import { afterEach, describe, expect, it } from 'vitest';
import { Faction, findMunition } from '../src/sim/ballistics';
import { profileOf, setActiveNations, soldierVariant } from '../src/sim/nations';
import { crateOptions, findGrenade, findLoadout, findWeapon, INFANTRY_CLASSES, InfantryClass, kitOf, rankName } from '../src/sim/infantry';
import { CATALOG } from '../src/sim/countries';
import { headgearFor, uniformsFor } from '../src/sim/uniforms';
import { antiTankIssue } from '../src/sim/atGrenade';

// node:fs through a computed specifier (the project has no node typings; vitest runs in node)
const fsName = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsName)) as { existsSync(p: URL): boolean };

const PL = Faction.Poland, DE = Faction.Germany;
const DESERT = { [PL]: 'UK', [DE]: 'DE' } as const;
const IDS_UK = ['smle', 'smle_t', 'bren', 'thompson_1928', 'enfield_no2', 'boys'];

afterEach(() => setActiveNations());

describe('El Alamein 1942: the Eighth Army against the Afrikakorps', () => {
  it('dresses the British as the Eighth Army and the Germans as the Afrikakorps', () => {
    setActiveNations(DESERT);
    expect(soldierVariant(PL)).toBe('uk');
    expect(soldierVariant(DE)).toBe('dak');
    expect(profileOf(PL).army).toBe('Eighth Army');
    expect(profileOf(PL).squad(1)).toBe('1 Section');
    expect(rankName(PL, InfantryClass.SquadLeader)).toBe('Corporal');
    expect(uniformsFor(PL).map((u) => u.name)).toContain('Khaki drill');
    expect(headgearFor(PL).every((h) => h.kind === 'helmetUK')).toBe(true);
    expect(headgearFor(DE).map((h) => h.kind)).toEqual(expect.arrayContaining(['helmetDAK', 'pithDAK', 'capDAK']));
    expect(kitOf(PL)).toBe('UK');
    expect(kitOf(DE)).toBe('DAK');
  });

  it('gives every British class its 1942 weapons, all modelled and in the catalogue', () => {
    setActiveNations(DESERT);
    const want: Record<InfantryClass, string> = {
      [InfantryClass.Rifleman]: 'smle', [InfantryClass.Medic]: 'enfield_no2', [InfantryClass.MachineGunner]: 'bren', [InfantryClass.Sniper]: 'smle_t',
      [InfantryClass.Engineer]: 'smle', [InfantryClass.AntiTank]: 'boys', [InfantryClass.SquadLeader]: 'thompson_1928',
    };
    for (const cls of INFANTRY_CLASSES) {
      const l = findLoadout(PL, cls);
      expect(l.primary).toBe(want[cls]);
      expect(findWeapon(l.primary).nation).toBe('UK');
      expect(CATALOG.find((w) => w.id === l.primary)).toMatchObject({ country: 'UK', inGame: true });
      const c = crateOptions(PL, cls);
      for (const a of c.ammo) expect(() => findMunition(a)).not.toThrow();
      expect(c.grenades).toEqual(['no36']);
    }
    for (const id of IDS_UK) expect(fs.existsSync(new URL(`../public/models/weapons/${id}.glb`, import.meta.url))).toBe(true);
    expect(fs.existsSync(new URL('../public/models/weapons/no36.glb', import.meta.url))).toBe(true);
    expect(findGrenade('no36').side).toBe(PL);
    expect(antiTankIssue(PL, InfantryClass.AntiTank)).toBeNull();
  });

  it('uses the documented British calibres and magazines', () => {
    expect(findWeapon('smle')).toMatchObject({ munition: '303_mk7', magazine: 10, mode: 'bolt' });
    expect(findWeapon('bren')).toMatchObject({ munition: '303_mk7', magazine: 30, rpm: 500 });
    expect(findWeapon('thompson_1928')).toMatchObject({ munition: '45acp', magazine: 20 });
    expect(findWeapon('enfield_no2')).toMatchObject({ munition: '38_200', magazine: 6 });
    expect(findWeapon('boys')).toMatchObject({ munition: '55_boys', magazine: 5 });
    expect(findMunition('303_mk7').diameterMm).toBeCloseTo(7.9, 1);
  });

  it('arms the Afrikakorps with the 1942 German kit, and keeps 1939 and 1944 untouched', () => {
    setActiveNations(DESERT);
    expect(findLoadout(DE, InfantryClass.MachineGunner).primary).toBe('mg34');
    expect(findLoadout(DE, InfantryClass.SquadLeader).primary).toBe('mp40');
    setActiveNations();
    expect(soldierVariant(DE)).toBe('de');
    setActiveNations({ [PL]: 'US', [DE]: 'DE' });
    expect(soldierVariant(DE)).toBe('de44');
  });
});
