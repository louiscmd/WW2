// Drives the loading screen defined inline in index.html (#boot): shown from the first paint until the
// menu is ready, and again while a battle loads. Does nothing if the element is missing.
//
// With a picture of the map (src/ui/loadingPictures.ts) the screen shows it in greyscale and a bright vertical line
// sweeps from left to right as loading progresses, leaving everything to its left in full colour. When loading is
// done the whole picture is in colour, then the screen fades out. Without a picture (or if it fails to load) the
// plain stencil design with its progress bar stays. prefers-reduced-motion: no sweep, just the progress bar.

import { MISSIONS, battleModeScenarios } from '../game/campaign';
import { SCENARIOS, type ScenarioDef } from '../game/scenarios';
import { loadingPicture, MAP_TIPS, revealPercent } from './loadingPictures';

const $ = (id: string): HTMLElement | null => document.getElementById(id);
let hideTimer = 0;
let hiding = false;
/** Bumped on every show(): a late image load/error from an earlier battle is ignored. */
let token = 0;

/** Lets the browser paint the loading screen before a long synchronous step (max 60 ms, also in hidden tabs). */
export const nextPaint = (): Promise<void> => new Promise((r) => {
  setTimeout(r, 60);
  requestAnimationFrame(() => setTimeout(r, 0));
});

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

let known: ScenarioDef[] | null = null;
/** The scenario whose title is shown (loader.show gets the title), for its map picture, date and subtitle. */
function scenarioByTitle(title: string): ScenarioDef | undefined {
  known ??= [...SCENARIOS, ...battleModeScenarios(), ...MISSIONS.map((m) => m.scenario)];
  return known.find((s) => s.title === title);
}

const setText = (id: string, text: string): void => {
  const e = $(id);
  if (e) e.textContent = text;
};

/** Puts the picture on both layers (greyscale base, colour copy) once it has loaded; plain design if it fails. */
function usePicture(el: HTMLElement, url: string | null): void {
  const t = ++token;
  el.classList.remove('pic-ready');
  // Drop the previous battle's picture so it cannot show while the new one loads.
  for (const id of ['boot-grey', 'boot-col']) {
    const layer = $(id);
    if (layer) layer.style.backgroundImage = '';
  }
  if (!url) {
    el.classList.remove('has-pic');
    return;
  }
  el.classList.add('has-pic');
  const img = new Image();
  img.onload = () => {
    if (t !== token) return;
    for (const id of ['boot-grey', 'boot-col']) {
      const layer = $(id);
      if (layer) layer.style.backgroundImage = `url("${url}")`;
    }
    el.classList.add('pic-ready');
  };
  img.onerror = () => {
    if (t === token) el.classList.remove('has-pic', 'battle');
  };
  img.src = url;
}

export const loader = {
  /** Shows the screen (instantly) for a battle; `subtitle` is the battle's title. */
  show(subtitle: string): void {
    const el = $('boot');
    if (!el) return;
    window.clearTimeout(hideTimer);
    hiding = false;
    el.classList.remove('done', 'gone');
    const sc = scenarioByTitle(subtitle);
    const url = loadingPicture(sc?.map, import.meta.env.BASE_URL);
    // Battle layout (name and date over the picture) only with a picture; otherwise the plain design.
    el.classList.toggle('battle', !!url);
    setText('boot-title', subtitle);
    setText('boot-date', sc?.date ?? '');
    setText('boot-sub', url ? sc?.subtitle ?? '' : subtitle);
    // the map's own "From the history" lines (index.html rotates window.__bootTips when it is set)
    const tips = (sc && MAP_TIPS[sc.map]) || null;
    (window as unknown as { __bootTips?: readonly string[] | null }).__bootTips = tips;
    if (tips) setText('boot-tip', tips[Math.floor(Math.random() * tips.length)]);
    // Start the reveal from the left edge without animating back from the last battle's full colour.
    el.classList.add('instant');
    this.progress(0.05, 'Loading');
    void el.offsetWidth;
    el.classList.remove('instant');
    usePicture(el, url);
  },
  /** Progress 0..1 and the current step name. */
  progress(p: number, step?: string): void {
    const pct = revealPercent(Math.max(0.05, p));
    const bar = $('boot-bar');
    if (bar) bar.style.width = `${Math.round(pct)}%`;
    const col = $('boot-col');
    if (col) col.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
    const sweep = $('boot-sweep');
    if (sweep) sweep.style.transform = `translateX(${pct}%)`;
    $('boot')?.classList.toggle('complete', pct >= 100);
    const s = $('boot-step');
    if (s && step) s.textContent = step === 'Ready' || pct >= 100 ? step : `${step} · ${Math.round(pct)}%`;
  },
  /** Fills the bar (sweeps the picture fully into colour) and fades the screen out. */
  hide(): void {
    const el = $('boot');
    if (!el || hiding || el.classList.contains('done')) return;
    hiding = true;
    this.progress(1, 'Ready');
    window.clearTimeout(hideTimer);
    // Let the line finish its sweep and the colour settle before fading.
    const delay = el.classList.contains('has-pic') && !reducedMotion() ? 900 : 0;
    hideTimer = window.setTimeout(() => {
      el.classList.add('done');
      hideTimer = window.setTimeout(() => {
        el.classList.add('gone');
        hiding = false;
      }, 520);
    }, delay);
  },
};
