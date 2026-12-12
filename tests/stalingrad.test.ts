import { afterEach, describe, expect, it } from 'vitest';
import { Faction, findMunition } from '../src/sim/ballistics';
import { scenarioNations, setActiveNations, sideName, soldierVariant } from '../src/sim/nations';
import { crateOptions, findGrenade, findLoadout, findWeapon, INFANTRY_CLASSES, InfantryClass, kitOf, rankName } from '../src/sim/infantry';
import { compatible, crateStock } from '../src/sim/items';
import { headgearFor, uniformsFor } from '../src/sim/uniforms';
import { battleModeScenarios } from '../src/game/campaign';
import { BATTLES } from '../src/game/battles';
import { COUNTRY_TABS, infantryBattles, plannedBattles, tabScenarios } from '../src/game/countryTabs';
import { findEmplaced } from '../src/sim/emplaced';
import { TERRAINS } from '../src/sim/terrain';
import { inPlot, STALINGRAD } from '../src/sim/terrains/stalingrad';

const SU = Faction.Poland, DE = Faction.Germany;
const sc = battleModeScenarios().find((s) => s.id === 'battle-stalingrad')!;

afterEach(() => setActiveNations());

describe('Stalingrad 1942', () => {
  it('is a Soviet battle under the Soviet tab, no longer "coming soon"', () => {
    expect(sc).toBeDefined();
    expect(scenarioNations(sc)).toEqual({ [SU]: 'SU', [DE]: 'DE' });
    expect(sc.attacker).toBe(DE);
    const all = battleModeScenarios();
    const shown = tabScenarios('SU', infantryBattles(all, false));
    expect(shown.map((s) => s.id)).toContain('battle-stalingrad');
    const tab = COUNTRY_TABS.find((t) => t.id === 'SU')!;
    expect(plannedBattles(tab, shown).map((p) => p.battle)).not.toContain('stalingrad');
    const lib = BATTLES.find((b) => b.id === 'stalingrad')!;
    expect(lib.status).toBe('playable');
    expect(lib.battles).toEqual(['battle-stalingrad']);
  });

  it('dresses the Red Army of 1942 and the Germans in their M36 look', () => {
    setActiveNations(sc.nations);
    expect(sideName(SU)).toBe('Soviet Union');
    expect(soldierVariant(SU)).toBe('su');
    expect(soldierVariant(DE)).toBe('de');
    expect(uniformsFor(SU)[0].name).toMatch(/Gymnastyorka/);
    expect(headgearFor(SU).map((h) => h.kind)).toEqual(['helmetSU', 'capSU']);
    expect(rankName(SU, InfantryClass.Rifleman)).toBe('Krasnoarmeyets');
  });

  it('gives every Soviet class its weapons and the Germans their 1942 kit', () => {
    setActiveNations(sc.nations);
    expect(kitOf(SU)).toBe('SU');
    expect(kitOf(DE)).toBe('DE42');
    const su: Record<InfantryClass, string> = {
      [InfantryClass.Rifleman]: 'mosin9130', [InfantryClass.Medic]: 'tt33', [InfantryClass.MachineGunner]: 'dp28', [InfantryClass.Sniper]: 'mosin9130_pu',
      [InfantryClass.Engineer]: 'mosin9130', [InfantryClass.AntiTank]: 'ptrd41', [InfantryClass.SquadLeader]: 'ppsh41',
    };
    for (const cls of INFANTRY_CLASSES) {
      const l = findLoadout(SU, cls);
      expect(l.primary).toBe(su[cls]);
      expect(l.side).toBe(SU);
      expect(findWeapon(l.primary).nation).toBe('SU');
      const de = findLoadout(DE, cls);
      expect(findWeapon(de.primary).id).not.toBe('panzerfaust'); // no Panzerfaust before 1943
    }
    expect(findLoadout(DE, InfantryClass.SquadLeader).primary).toBe('mp40');
    expect(findLoadout(DE, InfantryClass.AntiTank).primary).toBe('pzb39');
    expect(crateOptions(SU, InfantryClass.Rifleman).grenades).toEqual(['rgd33', 'f1']);
    expect(findGrenade('f1').fragmentation).toBe(true);
    for (const [kind, id] of crateStock(SU, true).map((i) => [i.kind, i.id])) if (kind === 'weapon') expect(findWeapon(id).side).toBe(SU);
  });

  it('keeps the Tokarev round out of the Mosin and the DP', () => {
    expect(findMunition('762x54r').diameterMm).toBeCloseTo(7.92);
    expect(compatible(findWeapon('mosin9130'), '762x25')).toBe(false);
    expect(compatible(findWeapon('ppsh41'), '762x54r')).toBe(false);
    expect(compatible(findWeapon('dp28'), '762x54r_b30')).toBe(true);
    expect(compatible(findWeapon('tt33'), '762x25')).toBe(true);
    expect(compatible(findWeapon('mosin9130'), '792_ss')).toBe(false);
    expect(findEmplaced('maxim1910').munition).toBe('762x54r');
  });

  it('keeps spawns and objectives on dry, open ground', () => {
    const t = TERRAINS.stalingrad;
    const S = STALINGRAD;
    const plots = [S.pavlov, S.zabolotny, S.mill, S.millAnnex, S.milkHouse, S.voentorg, S.lHouseA, S.lHouseB, S.railwaymen];
    for (const s of sc.spawns) {
      expect(t.height(s.x, s.z), s.id).toBeGreaterThan(t.waterLevel + 2);
      for (const p of plots) expect(inPlot(p, s.x, s.z, 2), s.id).toBe(false);
    }
    for (const z of sc.zones) for (const p of plots) expect(inPlot(p, z.x, z.z, 1), z.id).toBe(false);
    // the Volga: water east of the bank, dry ground on the city terrace
    expect(t.height(440, 0)).toBeLessThan(t.waterLevel);
    expect(t.height(S.pavlov.x, S.pavlov.z)).toBeGreaterThan(20);
  });
});
