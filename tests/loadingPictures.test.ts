import { describe, expect, it } from 'vitest';
import { LOADING_PICTURES, loadingPicture, revealPercent, STARTUP_PICTURE } from '../src/ui/loadingPictures';

// node:fs through a computed specifier (the project has no node typings; vitest runs in node)
const fsName = 'node:fs';
const { existsSync, statSync } = (await import(/* @vite-ignore */ fsName)) as {
  existsSync(p: URL): boolean; statSync(p: URL): { size: number };
};
const file = (m: string): URL => new URL(`../public/loading/${m}.jpg`, import.meta.url);

describe('loading pictures', () => {
  it('has a picture file (under 250 KB) for every listed map', () => {
    for (const m of LOADING_PICTURES) {
      const f = file(m);
      expect(existsSync(f), m).toBe(true);
      expect(statSync(f).size).toBeLessThan(250 * 1024);
    }
    expect(LOADING_PICTURES).toContain(STARTUP_PICTURE);
  });
  it('builds the URL from the base path, null without a picture', () => {
    expect(loadingPicture('omaha')).toBe('/loading/omaha.jpg');
    expect(loadingPicture('wizna', '/game')).toBe('/game/loading/wizna.jpg');
    expect(loadingPicture('nowhere')).toBeNull();
    expect(loadingPicture(undefined)).toBeNull();
  });
  it('maps progress to the colour reveal, clamped', () => {
    expect(revealPercent(-1)).toBe(0);
    expect(revealPercent(0.456)).toBe(45.6);
    expect(revealPercent(2)).toBe(100);
    expect(revealPercent(Number.NaN)).toBe(0);
  });
});
