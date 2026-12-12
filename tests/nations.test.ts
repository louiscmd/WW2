import { afterEach, describe, expect, it } from 'vitest';
import { Faction, findMunition } from '../src/sim/ballistics';
import { activeNations, DEFAULT_NATIONS, kit1939, nationOf, nativeKit, profileOf, scenarioNations, setActiveNations, sideArmy, sideLabel, sideName, soldierVariant } from '../src/sim/nations';
import { crateOptions, findLoadout, findWeapon, INFANTRY_CLASSES, InfantryClass, rankName } from '../src/sim/infantry';
import { CATALOG } from '../src/sim/countries';
import { deployTanks } from '../src/game/tankDeploy';
import { spawnVehicles } from '../src/sim/vehicles';
import { headgearFor, uniformsFor } from '../src/sim/uniforms';
import { SCENARIOS } from '../src/game/scenarios';
import { battleModeScenarios, omahaTestBattle } from '../src/game/campaign';
import { BATTLES } from '../src/game/battles';
import { COUNTRY_TABS, infantryBattles, loadCountryTab, plannedBattles, saveCountryTab, tabScenarios } from '../src/game/countryTabs';

const PL = Faction.Poland, DE = Faction.Germany;

afterEach(() => setActiveNations());

describe('nations per side', () => {
  it('defaults to Poland vs Germany', () => {
    expect(activeNations()).toEqual(DEFAULT_NATIONS);
    expect(nationOf(PL)).toBe('PL');
    expect(nationOf(DE)).toBe('DE');
    expect(sideName(PL)).toBe('Poland');
    expect(sideName(DE)).toBe('Germany');
    expect(sideName(Faction.None)).toBe('Neutral');
    expect(sideLabel(PL)).toBe('POLSKA');
    expect(nativeKit(PL) && nativeKit(DE) && kit1939(PL) && kit1939(DE)).toBe(true);
    expect(profileOf(PL).cavalry).toBe(true);
    // every existing battle keeps its 1939 pairing
    for (const sc of [...SCENARIOS, ...battleModeScenarios()].filter((s) => !s.test && !s.nations)) expect(scenarioNations(sc)).toEqual(DEFAULT_NATIONS);
  });

  it('keeps the 1939 kit on the default pairing', () => {
    expect(findLoadout(PL, InfantryClass.Rifleman).primary).toBe('kbk_wz29');
    expect(findLoadout(DE, InfantryClass.MachineGunner).primary).toBe('mg34');
    expect(crateOptions(PL, InfantryClass.SquadLeader).primary).toEqual(['mors_wz39', 'kbk_wz29', 'kb_wz98a']);
    expect(crateOptions(DE, InfantryClass.MachineGunner).ammo).toEqual(['792_ss', '792_smk']);
    expect(rankName(PL, InfantryClass.SquadLeader)).toBe('Kapral');
    expect(rankName(DE, InfantryClass.Rifleman)).toBe('Schütze');
    expect(uniformsFor(PL)[0].name).toBe('Mundur wz. 36');
  });
});

describe('US vs Germany test battle', () => {
  const sc = omahaTestBattle();

  it('is a hidden infantry test battle with US against Germany', () => {
    expect(sc.id).toBe('battle-omaha-test');
    expect(sc.test).toBe(true);
    expect(sc.mode).toBe('infantry');
    expect(scenarioNations(sc)).toEqual({ [PL]: 'US', [DE]: 'DE' });
    expect(sideName(PL, scenarioNations(sc))).toBe('United States');
    expect(battleModeScenarios().some((s) => s.id === sc.id)).toBe(true);
    expect(infantryBattles(battleModeScenarios(), false).some((s) => s.id === sc.id)).toBe(false);
    expect(infantryBattles(battleModeScenarios(), true).some((s) => s.id === sc.id)).toBe(true);
  });

  it('shows American names, ranks, uniforms and kit for the US team', () => {
    setActiveNations(sc.nations);
    expect(sideName(PL)).toBe('United States');
    expect(sideArmy(PL)).toBe('US Army');
    expect(sideLabel(PL)).toBe('USA');
    expect(sideName(DE)).toBe('Germany');
    expect(nativeKit(PL)).toBe(false);
    expect(nativeKit(DE)).toBe(true);
    // no 1939 vehicles, tanks or aircraft for either team outside Poland vs Germany
    expect(kit1939(PL) || kit1939(DE)).toBe(false);
    expect(deployTanks(DE)).toEqual([]);
    expect(spawnVehicles(DE, 'base')).toEqual([]);
    expect(profileOf(PL).cavalry).toBe(false);
    expect(profileOf(PL).names).toContain('Miller');
    expect(profileOf(PL).squad(1)).toBe('1st Squad');
    expect(profileOf(PL).squad(2)).toBe('2nd Squad');
    expect(profileOf(PL).squad(11)).toBe('11th Squad');
    expect(rankName(PL, InfantryClass.SquadLeader)).toBe('Staff Sergeant');
    expect(rankName(DE, InfantryClass.SquadLeader)).toBe('Unteroffizier');
    expect(uniformsFor(PL)[0].name).toBe('M1941 field jacket');
    expect(headgearFor(PL).every((h) => h.kind === 'helmetUS')).toBe(true);
    // Germany in Normandy: the 1944 look (M43 blouse, M42 helmet)
    expect(uniformsFor(DE)[0].name).toBe('Feldbluse M43');
    expect(headgearFor(DE).every((h) => h.kind === 'helmetDE44')).toBe(true);
    expect(soldierVariant(PL)).toBe('us');
    expect(soldierVariant(DE)).toBe('de44');
  });

  it('keeps the 1939 soldiers for Poland vs Germany', () => {
    expect(soldierVariant(PL)).toBe('pl');
    expect(soldierVariant(DE)).toBe('de');
    expect(uniformsFor(DE)[0].name).toBe('Feldbluse M36');
    expect(headgearFor(DE)[0].kind).toBe('helmetDE');
  });

  it('gives every US class its 1944 weapons and crate', () => {
    setActiveNations(sc.nations);
    const want: Record<InfantryClass, string> = {
      [InfantryClass.Rifleman]: 'm1garand', [InfantryClass.Medic]: 'm1911', [InfantryClass.MachineGunner]: 'bar', [InfantryClass.Sniper]: 'm1903a4',
      [InfantryClass.Engineer]: 'm1garand', [InfantryClass.AntiTank]: 'bazooka', [InfantryClass.SquadLeader]: 'thompson',
    };
    for (const cls of INFANTRY_CLASSES) {
      const l = findLoadout(PL, cls);
      expect(l.side).toBe(PL);
      expect(l.primary).toBe(want[cls]);
      expect(findWeapon(l.primary).nation).toBe('US');
      if (l.secondary) expect(findWeapon(l.secondary).nation).toBe('US');
      // every US weapon is a catalogue entry of the United States that exists in game
      expect(CATALOG.find((w) => w.id === l.primary)).toMatchObject({ country: 'US', inGame: true });
      const c = crateOptions(PL, cls);
      for (const w of [...c.primary, ...c.secondary]) expect(findWeapon(w).nation).toBe('US');
      for (const a of c.ammo) expect(() => findMunition(a)).not.toThrow();
      expect(c.primary).toContain(l.primary);
      expect(c.grenades).toEqual(['mk2']);
    }
    // the German team in Normandy carries its 1944 kit
    expect(findLoadout(DE, InfantryClass.Rifleman).primary).toBe('kar98k');
    expect(findLoadout(DE, InfantryClass.MachineGunner).primary).toBe('mg42');
    expect(findLoadout(DE, InfantryClass.SquadLeader).primary).toBe('mp40');
    expect(findLoadout(DE, InfantryClass.AntiTank).primary).toBe('panzerfaust');
    expect(findLoadout(DE, InfantryClass.Medic).primary).toBe('p38');
    expect(crateOptions(DE, InfantryClass.Sniper).primary).toEqual(['kar98k_zf', 'g43_zf4']);
    expect(findLoadout(PL, InfantryClass.MachineGunner).notes).toMatch(/BAR/);
  });
});

describe('infantry country tabs', () => {
  const all = [...SCENARIOS, ...battleModeScenarios()];

  it('has Poland, Soviet Union, USA, United Kingdom and Japan', () => {
    expect(COUNTRY_TABS.map((t) => t.id)).toEqual(['PL', 'SU', 'US', 'UK', 'JP']);
  });

  it('lists the six Polish battles under Poland and keeps hidden ones out', () => {
    const pl = tabScenarios('PL', infantryBattles(all, false)).map((s) => s.id);
    expect(pl).toHaveLength(6);
    expect(pl).toEqual(expect.arrayContaining(['battle-railway-town', 'battle-warsaw', 'battle-last-resistance', 'battle-mokra', 'battle-wizna', 'battle-mlawa']));
    expect(pl).not.toContain('battle-jordanow');
    expect(pl).not.toContain('westerplatte');
  });

  it('plans Omaha Beach first for the USA, and every planned battle exists in the library', () => {
    const us = COUNTRY_TABS.find((t) => t.id === 'US')!;
    expect(us.planned[0].battle).toBe('d-day');
    expect(us.planned[0].name).toMatch(/Omaha/);
    expect(tabScenarios('US', infantryBattles(all, false)).map((s) => s.id)).toEqual(['battle-omaha', 'battle-tarawa']);
    expect(tabScenarios('US', infantryBattles(all, true)).map((s) => s.id)).toEqual(['battle-omaha', 'battle-omaha-test', 'battle-tarawa']);
    // Omaha is playable now: no longer "coming soon" under the USA, still planned for the British beaches
    const usShown = tabScenarios('US', infantryBattles(all, false));
    expect(plannedBattles(us, usShown).map((p) => p.battle)).not.toContain('d-day');
    expect(plannedBattles(COUNTRY_TABS.find((t) => t.id === 'UK')!, []).map((p) => p.battle)).toContain('d-day');
    // Tarawa is playable under both the USA and Japan, and no longer "coming soon" there
    expect(tabScenarios('JP', infantryBattles(all, false)).map((s) => s.id)).toEqual(['battle-tarawa']);
    expect(plannedBattles(us, usShown).map((p) => p.battle)).not.toContain('tarawa');
    // a battle shows under the tab of either team's nation (e.g. Japan as the Axis team)
    const pacific = { ...all.find((x) => x.id === 'battle-omaha-test')!, id: 'x-iwo', nations: { [PL]: 'US', [DE]: 'JP' } } as (typeof all)[number];
    expect(tabScenarios('JP', [pacific]).map((s) => s.id)).toEqual(['x-iwo']);
    expect(tabScenarios('US', [pacific]).map((s) => s.id)).toEqual(['x-iwo']);
    for (const t of COUNTRY_TABS) {
      for (const p of plannedBattles(t)) {
        expect(p.def, p.battle).toBeDefined();
        expect(BATTLES.find((b) => b.id === p.battle)!.matchups.some((m) => m.sides.includes(t.id))).toBe(true);
      }
      if (t.id !== 'PL') expect(t.planned.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('remembers the selected tab and survives blocked storage', () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(loadCountryTab(store)).toBe('PL');
    saveCountryTab('US', store);
    expect(loadCountryTab(store)).toBe('US');
    data.set('ww2-infantry-tab', 'XX');
    expect(loadCountryTab(store)).toBe('PL');
    const broken = { getItem: (): string | null => { throw new Error('blocked'); }, setItem: (): void => { throw new Error('blocked'); } };
    expect(loadCountryTab(broken)).toBe('PL');
    expect(() => saveCountryTab('US', broken)).not.toThrow();
  });
});

describe('Omaha Beach battle', () => {
  const sc = battleModeScenarios().find((s) => s.id === 'battle-omaha')!;

  it('is the US against Germany on the Omaha map, the Americans attacking', () => {
    expect(sc).toBeDefined();
    expect(sc.test).toBeFalsy();
    expect(sc.map).toBe('omaha');
    expect(scenarioNations(sc)).toEqual({ [PL]: 'US', [DE]: 'DE' });
    expect(sc.attacker).toBe(PL);
    expect(sc.zones.map((z) => z.id)).toEqual(['seawall', 'draw', 'bluff']);
    expect(sc.tickets[PL]).toBeGreaterThan(sc.tickets[DE]);
    expect(BATTLES.find((b) => b.id === 'd-day')!.battles).toEqual(['battle-omaha']);
  });
});
