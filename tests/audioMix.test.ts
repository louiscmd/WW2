import { describe, expect, it } from 'vitest';
import { admitVoice, bedLevel, MAX_VOICES } from '../src/core/audio';
import { findMunition, zeroElevation } from '../src/sim/ballistics';

describe('voice limit', () => {
  it('plays while under the caps', () => {
    expect(admitVoice([], 'gun', 0.5)).toBe('play');
    expect(admitVoice([{ cat: 'gun', lvl: 0.1 }], 'gun', 0.05)).toBe('play');
  });
  it('a louder voice takes the place of the quietest of its class when the class is full', () => {
    const v = Array.from({ length: 6 }, (_, i) => ({ cat: 'far', lvl: 0.02 + i * 0.01 }));
    expect(admitVoice(v, 'far', 0.01)).toBe('drop');
    expect(admitVoice(v, 'far', 0.5)).toBe(0);
  });
  it('a key gun (prio-weighted level) takes a place from ordinary distant fire', () => {
    const v = Array.from({ length: 16 }, (_, i) => ({ cat: 'farMg', lvl: 0.02 + i * 0.001 }));
    expect(admitVoice(v, 'farMg', 0.01)).toBe('drop');
    expect(admitVoice(v, 'farMg', 0.01 * 3)).toBe(0);
    expect(admitVoice([], 'farMg', 0.01)).toBe('play');
  });
  it('the total cap holds across classes', () => {
    // classes not full (caps raised), but the total is: only a clearly louder voice gets in
    const mixed = Array.from({ length: MAX_VOICES }, (_, i) => ({ cat: ['gun', 'impact', 'blast', 'crack', 'far', 'blastFar', 'naval'][i % 7], lvl: 0.3 + i * 0.001 }));
    const caps = { gun: 99, far: 99, farMg: 99, impact: 99, crack: 99, blast: 99, blastFar: 99, naval: 99 };
    expect(admitVoice(mixed, 'gun', 0.31, caps)).toBe('drop');
    expect(admitVoice(mixed, 'gun', 2, caps)).toBe(0);
  });
});

describe('distant battle bed', () => {
  it('grows with the far fire and stays a bed', () => {
    expect(bedLevel(0)).toBe(0);
    expect(bedLevel(10)).toBeGreaterThan(bedLevel(2));
    expect(bedLevel(1e6)).toBeLessThanOrEqual(0.18);
    // a heavy beach (activity ~150) still swells and ebbs instead of sitting pinned at the ceiling
    expect(bedLevel(250)).toBeGreaterThan(bedLevel(150) + 0.003);
    expect(bedLevel(150)).toBeLessThan(0.18);
  });
});

describe('sight setting for a range out of reach', () => {
  it('returns at once for a slow rocket aimed far beyond its range', () => {
    const t = performance.now();
    zeroElevation(findMunition('pzf30'), 30, 600, 0.75);
    expect(performance.now() - t).toBeLessThan(500);
  });
});
