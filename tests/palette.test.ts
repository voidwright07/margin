import { describe, expect, it } from 'vitest';
import type { Href, Page, Story } from '../src/hn/types';
import { defaultState, type State } from '../src/store/schema';
import { buildPaletteResults, quickJumps, searchLibrary } from '../src/ui/palette';

const storyPage = (loggedIn = false): Page => ({
  kind: 'item',
  meta: {
    viewer: loggedIn ? { name: 'pratzc07', karma: 42, logout: 'logout?auth=a' as Href } : null,
    url: new URL('https://news.ycombinator.com/item?id=50442736'),
    section: 'item',
    notice: null,
  },
  root: {
    type: 'story',
    id: 50442736,
    rank: null,
    title: '.name Grandfathered',
    url: 'https://neil.fraser.name/news/2026/11/10/' as Href,
    site: 'neil.fraser.name',
    score: 421,
    by: 'p4bl0',
    time: '2026-11-10T16:37:44Z',
    ageText: '3 hours ago',
    comments: 78,
    text: null,
    dead: false,
    flagged: false,
    actions: {},
  } as Story,
  form: null,
  comments: [],
  more: null,
});

describe('quickJumps', () => {
  it('parses dates, yesterday, item IDs, @user, and site:domain', () => {
    const now = new Date('2026-11-28T12:00:00Z');
    expect(quickJumps('2024-06-15', now)[0]).toMatchObject({ action: { kind: 'nav', href: 'front?day=2024-06-15' } });
    expect(quickJumps('2024-02-30', now)).toEqual([]);
    expect(quickJumps('yesterday', now)[0]).toMatchObject({ action: { kind: 'nav', href: 'front?day=2026-11-27' } });
    expect(quickJumps('50442736', now)[0]).toMatchObject({ action: { kind: 'nav', href: 'item?id=50442736' } });
    expect(quickJumps('@dang', now).map((x) => x.action)).toEqual([
      { kind: 'nav', href: 'user?id=dang' },
      { kind: 'nav', href: 'search?type=all&author=dang' },
    ]);
    expect(quickJumps('site:github.com', now).map((x) => x.action)).toEqual([
      { kind: 'nav', href: 'from?site=github.com' },
      { kind: 'nav', href: 'search?site=github.com' },
    ]);
  });
});

describe('searchLibrary', () => {
  const state: State = {
    ...defaultState(),
    bookmarks: [
      { type: 'story', id: 101, savedAt: 1000, snapshot: { title: 'SQLite internals deep dive', url: 'https://sqlite.org', by: 'alice', site: 'sqlite.org' } },
      { type: 'user', id: 'simonw', savedAt: 900, snapshot: { karma: 25000 } },
    ],
    highlights: [{ id: 'h1', itemId: 102, commentId: 9001, text: 'WAL mode dramatically improves concurrent reads', createdAt: 1100 }],
    history: {
      '101': { title: 'SQLite internals deep dive', url: 'https://sqlite.org', lastVisit: 2000, commentCount: 40, seen: [], collapsed: [] },
      '102': { title: 'Postgres vs SQLite in production', url: 'https://example.com/pg', lastVisit: 3000, commentCount: 88, seen: [], collapsed: [] },
    },
  };

  it('finds bookmarks, highlights, and deduplicated history entries', () => {
    const hits = searchLibrary(state, 'sqlite');
    expect(hits.map((h) => [h.badge, h.label])).toEqual([
      ['Bookmark', 'SQLite internals deep dive'],
      ['History', 'Postgres vs SQLite in production'],
      ['Highlight', 'WAL mode dramatically improves concurrent reads'],
    ]);
    expect(searchLibrary(state, 'wal mode')[0]).toMatchObject({
      badge: 'Highlight',
      action: { kind: 'nav', href: 'item?id=102#9001' },
    });
  });
});

describe('buildPaletteResults', () => {
  it('shows thread actions on item pages, account links when logged in, and search fallbacks when typing', () => {
    const empty = buildPaletteResults(storyPage(true), defaultState(), '', true);
    expect(empty.some((i) => i.id === 'thread:links')).toBe(true);
    expect(empty.some((i) => i.id === 'nav:threads')).toBe(true);

    const typed = buildPaletteResults(storyPage(false), defaultState(), 'dark', false);
    expect(typed[0]).toMatchObject({ id: 'theme:dark' });
    expect(typed.some((i) => i.group === 'Search' && i.label.includes('dark'))).toBe(true);
  });
});
