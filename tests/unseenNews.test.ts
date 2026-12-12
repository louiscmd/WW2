import { describe, expect, it } from 'vitest';
import { unseenNews } from '../src/ui/menus';
import type { NewsItem } from '../src/ui/news';

const n = (id: string, date: string): NewsItem => ({ id, date, title: id, text: '' } as NewsItem);
const NEWS = [n('c', '2026-12-12'), n('b', '2026-12-12'), n('a', '2026-12-11'), n('z', '2026-12-01')];

describe('unseenNews', () => {
  it('returns every unseen update, newest first', () => {
    expect(unseenNews(NEWS, new Set(['z'])).map((x) => x.id)).toEqual(['c', 'b', 'a']);
  });
  it('first visit shows only the newest day', () => {
    expect(unseenNews(NEWS, new Set()).map((x) => x.id)).toEqual(['c', 'b']);
  });
  it('nothing when all seen', () => {
    expect(unseenNews(NEWS, new Set(['a', 'b', 'c', 'z']))).toEqual([]);
  });
});
