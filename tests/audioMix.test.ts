import { describe, expect, it } from 'vitest';
import { admitVoice, bedLevel, CLIP_KNEE, LIMITER_TRIM, MAX_VOICES, nearestSend, softClipCurve, stereoPan } from '../src/core/audio';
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

describe('master clipper', () => {
  it('is exactly linear below the knee and never passes 1', () => {
    const c = softClipCurve(2049);
    for (let i = 0; i < c.length; i++) {
      const x = (i / (c.length - 1)) * 2 - 1;
      if (Math.abs(x) <= CLIP_KNEE) expect(c[i]).toBeCloseTo(x, 6);
      expect(Math.abs(c[i])).toBeLessThanOrEqual(1);
    }
    // monotonic: no fold-back
    for (let i = 1; i < c.length; i++) expect(c[i]).toBeGreaterThanOrEqual(c[i - 1]);
  });
});

describe('one-shot stereo panning', () => {
  it('follows the equal-power panner law for a listener facing -z', () => {
    expect(stereoPan(0, 0, 0, 0, -1, 10, 0, 0)).toBeCloseTo(1, 6); // right
    expect(stereoPan(0, 0, 0, 0, -1, -10, 0, 0)).toBeCloseTo(-1, 6); // left
    expect(stereoPan(0, 0, 0, 0, -1, 0, 0, -10)).toBeCloseTo(0, 6); // ahead
    expect(stereoPan(0, 0, 0, 0, -1, 0, 5, 0)).toBe(0); // straight above
    expect(stereoPan(0, 0, 0, 0, -1, 10, 0, -10)).toBeCloseTo(0.5, 6); // 45 degrees right
    expect(stereoPan(0, 0, 0, 0, -1, 10, 0, 10)).toBeCloseTo(0.5, 6); // behind right: mirrored in front
  });
  it('turns with the listener', () => {
    // facing +x: a sound at +z is on the right
    expect(stereoPan(0, 0, 0, 1, 0, 0, 0, 10)).toBeCloseTo(1, 6);
  });
});

describe('reverb send buses', () => {
  it('picks the nearest bus', () => {
    expect(nearestSend(0.0001)).toBe(0);
    expect(nearestSend(100)).toBe(10);
    expect(nearestSend(0.5)).toBe(5);
    expect(nearestSend(0.55)).toBe(5);
  });
});

describe('sight setting for a range out of reach', () => {
  it('returns at once for a slow rocket aimed far beyond its range', () => {
    const t = performance.now();
    zeroElevation(findMunition('pzf30'), 30, 600, 0.75);
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe('sound bank tails', () => {
  it('every one-shot ends at exactly zero, the body untouched', async () => {
    const { fadeTail } = await import('../src/core/soundbank');
    const a = fadeTail(new Float32Array(2000).fill(0.5));
    expect(a[a.length - 1]).toBe(0);
    expect(a[0]).toBe(0.5);
    expect(a[1000]).toBe(0.5);
    for (let i = 1800; i < 1999; i++) expect(Math.abs(a[i + 1] - a[i])).toBeLessThan(0.01);
  });
});

describe('master ceiling', () => {
  it('the limiter output (about 0.9 peak with Chrome make-up gain, measured) stays under the clipper knee', () => {
    expect(0.9 * LIMITER_TRIM).toBeLessThan(CLIP_KNEE);
    expect(LIMITER_TRIM).toBeGreaterThan(0.8);
  });
});
