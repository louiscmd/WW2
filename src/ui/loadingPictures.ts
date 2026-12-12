// Loading-screen pictures: one establishing shot per playable map in public/loading/<mapId>.jpg (1280x720).
// The loading screen shows the picture in greyscale and a bright line sweeps it into colour as loading
// progresses (src/ui/loader.ts, styles in index.html).

import type { MapId } from '../game/scenarios';

/** Maps that have a picture in public/loading/. */
export const LOADING_PICTURES: readonly MapId[] = [
  'westerplatte', 'bzura', 'countryside', 'warsaw', 'kock', 'mokra', 'wizna', 'jordanow', 'mlawa', 'tomaszow', 'omaha',
];

/** Picture shown on the startup screen (before any battle); also referenced in index.html. */
export const STARTUP_PICTURE: MapId = 'warsaw';

/** URL of the map's loading picture, or null when the map has none (the screen falls back to the plain design). */
export function loadingPicture(map: MapId | string | undefined, base = '/'): string | null {
  if (!map || !(LOADING_PICTURES as readonly string[]).includes(map)) return null;
  return `${base.endsWith('/') ? base : `${base}/`}loading/${map}.jpg`;
}

/** Progress 0..1 as the colour reveal: the percentage of the picture (from the left) shown in colour. */
export function revealPercent(p: number): number {
  if (!Number.isFinite(p)) return 0;
  return Math.round(Math.min(1, Math.max(0, p)) * 1000) / 10;
}
