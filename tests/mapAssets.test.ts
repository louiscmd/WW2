import { describe, expect, it } from 'vitest';
import { SCENARIOS } from '../src/game/scenarios';
import { stalingradBattle } from '../src/game/battles/stalingrad';
import { omahaBattle } from '../src/game/battles/omaha';
import { MAPS_WITHOUT_BUILDING_KIT, needsBuildingKit, SOLDIER_VARIANT_FILES } from '../src/world/models';
import { Faction } from '../src/sim/ballistics';
import { scenarioNations, soldierVariant } from '../src/sim/nations';

// node:fs through a computed specifier (the project has no node typings; vitest runs in node)
const fsName = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsName)) as { readFileSync(p: URL, enc: string): string; existsSync(p: URL): boolean };
const mapSource = (name: string): string => fs.readFileSync(new URL(`../src/world/maps/${name}.ts`, import.meta.url), 'utf8');

/** Anything that reads the building kit (authored buildings, their materials and textures). */
const KIT_USE = /buildingAsset|buildingIds|kitMaterial|buildingLOD|\.building\(/;

/** The top-level function `name` of a source file (up to the closing brace at column 0). */
function functionBody(src: string, name: string): string {
  const start = src.search(new RegExp(`\\nexport function ${name}\\b`));
  if (start < 0) return '';
  const end = src.indexOf('\n}', start);
  return src.slice(start, end < 0 ? undefined : end);
}

describe('battle assets loaded per map', () => {
  it('skips the building kit only for maps that use none of it (helpers they borrow from other maps included)', () => {
    expect(MAPS_WITHOUT_BUILDING_KIT.size).toBeGreaterThan(0);
    for (const map of MAPS_WITHOUT_BUILDING_KIT) {
      expect(fs.existsSync(new URL(`../src/world/maps/${map}.ts`, import.meta.url)), map).toBe(true);
      const src = mapSource(map);
      expect(KIT_USE.test(src), `${map} uses the building kit`).toBe(false);
      // functions imported from sibling map files (railwayTown's poles, kock's crater, ...)
      for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'\.\/(\w+)'/g)) {
        if (m[2] === 'common') continue;
        const other = mapSource(m[2]);
        for (const raw of m[1].split(',')) {
          const name = raw.replace(/^\s*type\s+/, '').trim();
          if (!name) continue;
          expect(KIT_USE.test(functionBody(other, name)), `${map} borrows ${m[2]}.${name}, which uses the building kit`).toBe(false);
        }
      }
    }
  });

  it('loads the building kit for the maps that place kit buildings or kit textures', () => {
    for (const map of ['omaha', 'stalingrad', 'warsaw', 'westerplatte', 'bzura', 'countryside']) expect(needsBuildingKit(map), map).toBe(true);
    for (const sc of [...SCENARIOS, stalingradBattle(), omahaBattle()]) if (KIT_USE.test(mapSource(sc.map))) expect(needsBuildingKit(sc.map), sc.map).toBe(true);
  });

  it('has a soldier variant file only for variants that are not in soldier.glb, and Stalingrad needs it', () => {
    const n = scenarioNations(stalingradBattle());
    expect([Faction.Poland, Faction.Germany].some((f) => SOLDIER_VARIANT_FILES[soldierVariant(f, n)])).toBe(true);
    // the 1939 battles (and the menu, which shows the default nations) need no extra soldier file
    expect([Faction.Poland, Faction.Germany].some((f) => SOLDIER_VARIANT_FILES[soldierVariant(f, scenarioNations({}))])).toBe(false);
  });
});
