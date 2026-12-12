import { describe, expect, it } from 'vitest';
import { battleModeScenarios } from '../src/game/campaign';
import { crowdedDefenderSpawns, objectiveLegs, SPAWN_SCATTER } from '../src/game/acceptance';
import { ALAMEIN, mined } from '../src/sim/terrains/alamein';

/**
 * Forward spawns of the Polish 1939 maps that still sit at or inside their objective's edge (known, not yet moved:
 * there the defenders' spawn is meant to be in the village or the church itself).
 */
const KNOWN_CLOSE = new Set([
  'battle-railway-town/pl_church', 'battle-omaha-test/pl_church',
  'battle-last-resistance/pl_church', 'battle-last-resistance/pl_farms',
]);

describe('map layouts', () => {
  it('keeps the defenders\' forward spawns back from their own objective', () => {
    const bad: string[] = [];
    for (const sc of battleModeScenarios()) {
      for (const c of crowdedDefenderSpawns(sc)) {
        const key = `${sc.id}/${c.spawn}`;
        if (!KNOWN_CLOSE.has(key)) bad.push(`${key}: ${c.d.toFixed(1)} m < ${c.min.toFixed(1)} m`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('Stalingrad: Soviet reinforcements behind Pavlov\'s House do not spawn into the zone', () => {
    const sc = battleModeScenarios().find((s) => s.id === 'battle-stalingrad')!;
    const sp = sc.spawns.find((s) => s.id === 'su_pavlov')!, zn = sc.zones.find((z) => z.id === 'pavlov')!;
    expect(Math.hypot(sp.x - zn.x, sp.z - zn.z)).toBeGreaterThanOrEqual(50);
  });

  it('Tarawa: the Japanese sea-wall spawn is inland of the sea-wall zone', () => {
    const sc = battleModeScenarios().find((s) => s.id === 'battle-tarawa')!;
    const sp = sc.spawns.find((s) => s.id === 'jp_seawall')!, zn = sc.zones.find((z) => z.id === 'seawall')!;
    expect(Math.hypot(sp.x - zn.x, sp.z - zn.z)).toBeGreaterThanOrEqual(zn.radius + 10);
  });

  it('El Alamein: the strongpoint FOB is on the ridge side of the strongpoint, off the mines', () => {
    const sc = battleModeScenarios().find((s) => s.id === 'battle-alamein')!;
    const legs = objectiveLegs(sc);
    const ridge = legs.find((l) => l.zone === 'ridge')!;
    expect(ridge.spawn).toBe('uk_strongpoint');
    expect(ridge.d).toBeLessThan(250);
    const p = ALAMEIN.spawns.uk_strongpoint;
    expect(p.x).toBeLessThan(ALAMEIN.zones.strongpoint.x);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) expect(mined(p.x + i * SPAWN_SCATTER, p.z + j * SPAWN_SCATTER)).toBe(false);
  });
});
