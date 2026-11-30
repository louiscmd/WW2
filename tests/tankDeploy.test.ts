import { describe, expect, it } from 'vitest';
import { Faction } from '../src/sim/ballistics';
import { deployTanks, isDeployTank, PLAYER_TANK_CAP, tankCooldownLeft, tanksToClear } from '../src/game/tankDeploy';

describe('tank deploy choice (infantry battles)', () => {
  it('offers each side its own tanks, no Maus', () => {
    expect(deployTanks(Faction.Poland)).toEqual(['7tp', 'vickers_e', 'tks']);
    expect(deployTanks(Faction.Germany)).toEqual(['pz1b', 'pz2c', 'pz3e', 'pz4c']);
  });

  it('accepts only a tank of the chosen side', () => {
    expect(isDeployTank(Faction.Poland, '7tp')).toBe(true);
    expect(isDeployTank(Faction.Germany, '7tp')).toBe(false);
    expect(isDeployTank(Faction.Germany, 'pz4c')).toBe(true);
    expect(isDeployTank(Faction.Poland, 'sokol600')).toBe(false); // a motorcycle is transport, not a tank
    expect(isDeployTank(Faction.Poland, undefined)).toBe(false);
  });

  it('has only a short cooldown between tanks', () => {
    expect(tankCooldownLeft(-1, 0)).toBe(0);
    expect(tankCooldownLeft(100, 102, 5)).toBe(3);
    expect(tankCooldownLeft(100, 105, 5)).toBe(0);
    expect(tankCooldownLeft(100, 300)).toBe(0);
  });
});

describe('requested tank cap', () => {
  const tk = (name: string, manned = false): { name: string; manned: boolean } => ({ name, manned });

  it('keeps room for the new tank: oldest unmanned go first', () => {
    expect(PLAYER_TANK_CAP).toBe(2);
    expect(tanksToClear([])).toEqual([]);
    expect(tanksToClear([tk('a')])).toEqual([]);
    expect(tanksToClear([tk('a'), tk('b')]).map((t) => t.name)).toEqual(['a']);
    expect(tanksToClear([tk('a'), tk('b'), tk('c')]).map((t) => t.name)).toEqual(['a', 'b']);
  });

  it('never takes a manned tank (one another player borrowed)', () => {
    expect(tanksToClear([tk('a', true), tk('b'), tk('c')]).map((t) => t.name)).toEqual(['b', 'c']);
    expect(tanksToClear([tk('a', true), tk('b', true)])).toEqual([]);
  });
});
