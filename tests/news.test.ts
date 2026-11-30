import { describe, expect, it } from 'vitest';
import { loadSeen, markSeen, NEWS, type NewsItem, newestUnseen, newsDate } from '../src/ui/news';
import { buildStamp, formatBuildTime } from '../src/ui/buildInfo';
import { SCENARIOS } from '../src/game/scenarios';
import { battleModeScenarios } from '../src/game/campaign';

const item = (id: string, date: string): NewsItem => ({ id, date, title: id, text: '' });

class MemStore {
  data = new Map<string, string>();
  getItem(k: string): string | null { return this.data.get(k) ?? null; }
  setItem(k: string, v: string): void { this.data.set(k, v); }
}

describe('what\'s new', () => {
  const news = [item('b', '2026-11-29'), item('c', '2026-11-30'), item('a', '2026-11-28')];

  it('picks the newest unseen entry', () => {
    expect(newestUnseen(news, new Set())?.id).toBe('c');
    expect(newestUnseen(news, new Set(['c']))?.id).toBe('b');
    expect(newestUnseen(news, new Set(['a', 'b', 'c']))).toBeNull();
  });

  it('remembers seen ids in storage', () => {
    const s = new MemStore();
    markSeen('c', s);
    markSeen('b', s);
    expect(newestUnseen(news, loadSeen(s))?.id).toBe('a');
    markSeen(['a', 'b', 'c'], s);
    expect(newestUnseen(news, loadSeen(s))).toBeNull();
  });

  it('tolerates failing, missing or corrupt storage', () => {
    const broken = { getItem: (): string | null => { throw new Error('blocked'); }, setItem: (): void => { throw new Error('blocked'); } };
    expect(() => markSeen('c', broken)).not.toThrow();
    expect(loadSeen(broken).size).toBe(0);
    expect(loadSeen(null).size).toBe(0);
    const s = new MemStore();
    s.setItem('ww2-news-seen', '{not json');
    expect(loadSeen(s).size).toBe(0);
    expect(() => markSeen('x', s)).not.toThrow();
  });

  it('has unique ids, valid dates and play actions that point at real battles', () => {
    expect(new Set(NEWS.map((n) => n.id)).size).toBe(NEWS.length);
    const ids = [...SCENARIOS, ...battleModeScenarios()].map((s) => s.id);
    for (const n of NEWS) {
      expect(n.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (n.action && 'play' in n.action) expect(ids).toContain(n.action.play);
    }
    expect(newsDate('2026-11-30')).toBe('30 Nov 2026');
  });
});

describe('build stamp', () => {
  it('formats the build time in local time', () => {
    const local = new Date(2026, 10, 30, 18, 5);
    expect(formatBuildTime(local.toISOString())).toBe('30 Nov 2026, 18:05');
    expect(formatBuildTime(new Date(2026, 0, 3, 7, 9).toISOString())).toBe('3 Jan 2026, 07:09');
    expect(formatBuildTime('nonsense')).toBe('');
  });

  it('adds the commit hash when known', () => {
    const iso = new Date(2026, 10, 30, 18, 5).toISOString();
    expect(buildStamp(iso, 'abc1234')).toBe('Last updated: 30 Nov 2026, 18:05 · build abc1234');
    expect(buildStamp(iso, '')).toBe('Last updated: 30 Nov 2026, 18:05');
    expect(buildStamp()).toMatch(/^Last updated: /);
  });
});
