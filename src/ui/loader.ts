// Drives the loading screen defined inline in index.html (#boot): shown from the first paint until the
// menu is ready, and again while a battle loads. Does nothing if the element is missing.

const $ = (id: string): HTMLElement | null => document.getElementById(id);
let hideTimer = 0;

/** Lets the browser paint the loading screen before a long synchronous step (max 60 ms, also in hidden tabs). */
export const nextPaint = (): Promise<void> => new Promise((r) => {
  setTimeout(r, 60);
  requestAnimationFrame(() => setTimeout(r, 0));
});

export const loader = {
  /** Shows the screen (instantly) with a subtitle, e.g. the battle name. */
  show(subtitle: string): void {
    const el = $('boot');
    if (!el) return;
    window.clearTimeout(hideTimer);
    el.classList.remove('done', 'gone');
    const sub = $('boot-sub');
    if (sub) sub.textContent = subtitle;
    this.progress(0.05, 'Loading');
  },
  /** Progress 0..1 and the current step name. */
  progress(p: number, step?: string): void {
    const bar = $('boot-bar');
    if (bar) bar.style.width = `${Math.round(Math.min(1, Math.max(0.05, p)) * 100)}%`;
    const s = $('boot-step');
    if (s && step) s.textContent = step;
  },
  /** Fills the bar and fades the screen out. */
  hide(): void {
    const el = $('boot');
    if (!el || el.classList.contains('done')) return;
    this.progress(1, 'Ready');
    el.classList.add('done');
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => el.classList.add('gone'), 480);
  },
};
