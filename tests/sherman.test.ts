import { describe, expect, it } from 'vitest';
import { DEFAULT_FORD_M, evaluateArmorHit, findTank, fordDepth, tankEra, tankNation, TANKS, tanks1939, WADE_SWIM_DEPTH } from '../src/sim/armor';
import { Faction, findMunition, penetrationAt } from '../src/sim/ballistics';
import { findWeapon } from '../src/sim/infantry';
import { deployTanks, isDeployTank, setBattleTanks } from '../src/game/tankDeploy';
import { setActiveNations } from '../src/sim/nations';
import { sightFor, usRangeMarks } from '../src/ui/gunsight';
import { tankSchemes } from '../src/world/liveries';
import { omahaTerrain, shingleZ, OMAHA } from '../src/sim/terrains/omaha';

const US = Faction.Poland;
const DE = Faction.Germany;
const OMAHA_NATIONS = { [US]: 'US' as const, [DE]: 'DE' as const };

describe('M4A1 Sherman (75 mm)', () => {
  it('has the 1944 specification of the 743rd Tank Battalion\'s M4A1', () => {
    const t = findTank('m4a1');
    expect(t.side).toBe(US); // the Allied team
    expect(tankNation(t)).toBe('US');
    expect(tankEra(t)).toBe(1944);
    expect(t.massT).toBeCloseTo(30.3, 1);
    expect(t.powerKw).toBeCloseTo(298, 0); // Continental R975 C1, 400 hp
    expect(t.maxRoadKmh).toBeGreaterThanOrEqual(38);
    expect(t.maxRoadKmh).toBeLessThanOrEqual(40);
    expect(t.crew).toEqual(['commander', 'gunner', 'loader', 'driver', 'radio']);
    expect(t.armor.hullFront).toBe(51);
    expect(t.frontSlopeDeg).toBe(56);
    expect(t.armor.hullSide).toBe(38);
    expect(t.armor.turretFront).toBe(76);
    expect(t.armor.turretSide).toBe(51);
    expect(t.gunName).toBe('75 mm Gun M3');
    expect(t.gunElevMin).toBe(-10);
    expect(t.gunElevMax).toBe(25);
    expect(t.ammo.map((a) => a.munition)).toEqual(['75_m3_m61', '75_m3_m48']);
    expect(t.ammo.reduce((s, a) => s + a.count, 0)).toBe(90);
    expect(findWeapon(t.mg).name).toContain('M1919A4');
    expect(findWeapon(t.mg).munition).toBe('3006_m2');
    expect([t.length, t.width, t.height]).toEqual([5.84, 2.62, 2.74]);
    expect(fordDepth(t)).toBe(1.8); // deep-wading trunks
  });

  it('has a DD variant that swims', () => {
    const dd = findTank('m4a1dd');
    expect(dd.armor).toEqual(findTank('m4a1').armor);
    expect(dd.gunName).toBe('75 mm Gun M3');
    expect(dd.swimKmh).toBeGreaterThan(5);
    expect(dd.swimKmh).toBeLessThan(9); // about 4 knots
    expect(fordDepth(dd)).toBeGreaterThan(WADE_SWIM_DEPTH + 1);
    expect(findTank('m4a1').swimKmh).toBeUndefined();
    expect(fordDepth(findTank('pz4c'))).toBe(DEFAULT_FORD_M);
  });

  it('fires the M61 APC and the M48 HE', () => {
    const apc = findMunition('75_m3_m61');
    const he = findMunition('75_m3_m48');
    expect(apc.kind).toBe('shellAPHE');
    expect(apc.diameterMm).toBe(75);
    expect(apc.massKg).toBeCloseTo(6.79, 2);
    expect(apc.muzzleVelocity).toBe(619);
    expect(he.kind).toBe('shellHE');
    expect(he.explosiveKg).toBeGreaterThan(0.6);
    expect(he.explosiveKg).toBeLessThan(0.7);
    // the M61 goes through the front of a Pz IV C at 500 m; the short 7.5 cm's AP does not get through the glacis
    const v500 = apc.muzzleVelocity * 0.93;
    expect(evaluateArmorHit(apc, v500, findTank('pz4c').armor.hullFront, 9, 0.99).outcome).toBe('penetrated');
    const kwk = findMunition('75_kwk37_ap');
    expect(evaluateArmorHit(kwk, kwk.muzzleVelocity, 51, 56, 0.99).outcome).toBe('blocked');
    // a Panzerfaust 30 does
    const pzf = findMunition('pzf30');
    expect(evaluateArmorHit(pzf, 30, 51, 56, 0.99).outcome).toBe('penetrated');
    expect(penetrationAt(apc, apc.muzzleVelocity)).toBeGreaterThan(80);
  });

  it('is only offered to the US team, in battles of the US', () => {
    setActiveNations(OMAHA_NATIONS);
    expect(deployTanks(US)).toEqual(['m4a1', 'm4a1dd']);
    expect(isDeployTank(US, 'm4a1dd')).toBe(true);
    expect(isDeployTank(US, '7tp')).toBe(false);
    expect(deployTanks(DE)).toEqual([]); // no German tanks on Omaha
    setActiveNations();
    expect(deployTanks(US)).toEqual(['7tp', 'vickers_e', 'tks']);
    expect(isDeployTank(US, 'm4a1')).toBe(false);
    // the 1939 menus never list the Shermans
    expect(tanks1939(US).some((t) => tankNation(t) === 'US')).toBe(false);
    expect(TANKS.filter((t) => tankNation(t) === 'US').map((t) => t.id)).toEqual(['m4a1', 'm4a1dd', 'm4a2']);
  });

  it('offers the Marines\' M4A2 only where a battle lists it (Tarawa), and nothing to a side listed empty', () => {
    setActiveNations({ [US]: 'US', [DE]: 'JP' });
    setBattleTanks({ [US]: ['m4a2'], [DE]: [] });
    expect(deployTanks(US)).toEqual(['m4a2']);
    expect(deployTanks(DE)).toEqual([]);
    expect(findTank('m4a2').model).toBe('m4a1');
    setBattleTanks();
    setActiveNations(OMAHA_NATIONS);
    expect(deployTanks(US)).not.toContain('m4a2');
    setActiveNations();
  });

  it('uses the M70F telescope with the US graticule', () => {
    const s = sightFor('m4a1', 'us');
    expect(s.nation).toBe('us');
    expect(s.magnification).toBe(3);
    expect(sightFor('m4a1dd', 'us').label).toBe(s.label);
    // range lines fall further below the aiming point for every 100 yards
    const el = (r: number): number => 0.001 * r + 0.0000005 * r * r;
    const marks = usRangeMarks(el, 0, 2700, 3000);
    expect(marks[0]).toEqual({ yd: 0, dy: 0 });
    for (let i = 1; i < marks.length; i++) expect(marks[i].dy).toBeGreaterThan(marks[i - 1].dy);
    expect(marks[marks.length - 1].yd * 0.9144).toBeLessThanOrEqual(2700);
    // set to 500 m: the 500 m line is on the aiming point
    const at500 = usRangeMarks(el, 500, 2700, 3000);
    expect(at500.find((m) => m.yd === 0)!.dy).toBeLessThan(0);
  });

  it('wears olive drab', () => {
    const schemes = tankSchemes(findTank('m4a1'));
    expect(schemes[0].name).toBe('Olive drab');
    expect(tankSchemes(findTank('7tp'))[0].name).toBe('1936 three-tone');
  });

  it('crawls on the Omaha shingle and drives on the tidal flat', () => {
    const x = -170;
    const going = omahaTerrain.tankGoing!;
    const zFlat = OMAHA.lowWaterZ + 100;
    expect(going(x, zFlat, omahaTerrain.height(x, zFlat))).toBe(1);
    const zSh = shingleZ(x) - 5;
    expect(going(x, zSh, omahaTerrain.height(x, zSh))).toBeLessThan(0.4);
  });
});
