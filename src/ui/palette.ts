/**
 * Pure command-palette item builder, smart query parser, and filter/ranker.
 * Runs only while the palette is open; nothing here executes during page load.
 */

import type { Page } from '../hn/types';
import { DEFAULT_QUERY, toUrl } from '../search/query';
import { FONTS, INDEX_VIEWS, THEMES, THREAD_LINES, type Settings, type State, type Theme } from '../store/schema';
import { detectHiringThread } from './hiring';
import type { Panel } from './panels';

export type PaletteGroup = 'Shortcuts' | 'This thread' | 'Library' | 'Go to' | 'Appearance' | 'Search';

export type PaletteAction =
  | { kind: 'nav'; href: string; newTab?: boolean }
  | { kind: 'panel'; panel: Exclude<Panel, null | 'palette'> }
  | { kind: 'setting'; patch: Partial<Settings>; feedback?: string }
  | { kind: 'event'; name: string; detail?: unknown }
  | { kind: 'click'; selector: string };

export type PaletteItem = {
  id: string;
  group: PaletteGroup;
  label: string;
  detail?: string;
  badge?: string;
  keywords?: string;
  action: PaletteAction;
};

const THEME_LABELS: Record<Theme, string> = {
  system: 'System',
  light: 'Light',
  classic: 'Classic',
  slate: 'Slate',
  dark: 'Dark',
  black: 'Black',
};

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const isValidDay = (s: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  const d = new Date(Date.UTC(y, mo - 1, da));
  return d.getUTCFullYear() === y && d.getUTCMonth() === mo - 1 && d.getUTCDate() === da;
};

/** Detect structured quick jumps directly from the typed query (dates, @user, site:, item IDs). */
export const quickJumps = (rawQuery: string, now = new Date()): PaletteItem[] => {
  const q = rawQuery.trim();
  if (!q) return [];
  const items: PaletteItem[] = [];

  if (isValidDay(q)) {
    items.push({
      id: `jump:day:${q}`,
      group: 'Shortcuts',
      label: `Front page for ${q}`,
      detail: `front?day=${q}`,
      badge: 'Past',
      action: { kind: 'nav', href: `front?day=${q}` },
    });
  } else if (q.toLowerCase() === 'yesterday') {
    const y = new Date(now.getTime() - 86_400_000);
    const day = isoDay(y);
    items.push({
      id: `jump:yesterday`,
      group: 'Shortcuts',
      label: `Yesterday's front page (${day})`,
      detail: `front?day=${day}`,
      badge: 'Past',
      action: { kind: 'nav', href: `front?day=${day}` },
    });
  }

  if (/^\d{4,10}$/.test(q)) {
    items.push({
      id: `jump:item:${q}`,
      group: 'Shortcuts',
      label: `Open HN item #${q}`,
      detail: `item?id=${q}`,
      badge: 'Item',
      action: { kind: 'nav', href: `item?id=${q}` },
    });
  }

  const userMatch = /^(?:@|u:|user:)([A-Za-z0-9_-]{2,20})$/i.exec(q);
  if (userMatch) {
    const name = userMatch[1]!;
    items.push(
      {
        id: `jump:user:${name}`,
        group: 'Shortcuts',
        label: `Open profile: ${name}`,
        detail: `user?id=${name}`,
        badge: 'User',
        action: { kind: 'nav', href: `user?id=${encodeURIComponent(name)}` },
      },
      {
        id: `jump:user-search:${name}`,
        group: 'Shortcuts',
        label: `Search ${name}'s posts`,
        detail: `All posts and comments by ${name}`,
        badge: 'Search',
        action: { kind: 'nav', href: toUrl({ ...DEFAULT_QUERY, author: name, type: 'all' }) },
      },
    );
  }

  const siteMatch = /^site:([A-Za-z0-9.-]+\.[A-Za-z]{2,})$/i.exec(q);
  if (siteMatch) {
    const site = siteMatch[1]!.toLowerCase();
    items.push(
      {
        id: `jump:site:${site}`,
        group: 'Shortcuts',
        label: `Stories from ${site}`,
        detail: `from?site=${site}`,
        badge: 'Site',
        action: { kind: 'nav', href: `from?site=${encodeURIComponent(site)}` },
      },
      {
        id: `jump:site-search:${site}`,
        group: 'Shortcuts',
        label: `Search ${site} on HN`,
        detail: `Filter HN search by ${site}`,
        badge: 'Search',
        action: { kind: 'nav', href: toUrl({ ...DEFAULT_QUERY, site }) },
      },
    );
  }

  return items;
};

/** Context-aware commands for the current page, plus global navigation and settings. */
export const staticCommands = (page: Page, settings: Settings, hasLinks: boolean): PaletteItem[] => {
  const items: PaletteItem[] = [];

  if (page.kind === 'item') {
    if (page.root.type === 'story' && detectHiringThread(page.root)) {
      items.push({
        id: 'thread:job-board',
        group: 'This thread',
        label: 'Toggle Job Board / Classic Thread view',
        detail: 'Switch between structured job cards and classic HN comments',
        badge: 'Jobs',
        keywords: 'hiring jobs remote salary filter board',
        action: { kind: 'event', name: 'margin:toggle-job-board' },
      });
    }
    if (hasLinks) {
      items.push({
        id: 'thread:links',
        group: 'This thread',
        label: 'Links mentioned in this thread',
        detail: 'Browse deduplicated links and citations',
        badge: 'Shift+L',
        keywords: 'urls digest references papers github archive',
        action: { kind: 'click', selector: '[data-mg-links]' },
      });
    }
    if (page.root.type === 'story' && /^https?:/.test(page.root.url)) {
      items.push({
        id: 'thread:open-article',
        group: 'This thread',
        label: 'Open article link',
        detail: page.root.site ?? page.root.url,
        keywords: 'source external url',
        action: { kind: 'nav', href: page.root.url, newTab: settings.openLinksInNewTab },
      });
    }
    items.push(
      {
        id: 'thread:next-new',
        group: 'This thread',
        label: 'Jump to next new comment',
        badge: 'n',
        keywords: 'unread replies',
        action: { kind: 'event', name: 'margin:next-new' },
      },
      {
        id: 'thread:collapse-all',
        group: 'This thread',
        label: 'Collapse all top-level threads',
        keywords: 'fold hide comments',
        action: { kind: 'event', name: 'margin:collapse-all', detail: true },
      },
      {
        id: 'thread:expand-all',
        group: 'This thread',
        label: 'Expand all threads',
        keywords: 'unfold show comments',
        action: { kind: 'event', name: 'margin:collapse-all', detail: false },
      },
    );
    if (page.root.type === 'story') {
      items.push({
        id: 'thread:bookmark',
        group: 'This thread',
        label: 'Toggle bookmark on this story',
        badge: 'b',
        keywords: 'save favorite',
        action: { kind: 'click', selector: '.mg-item-head [data-mg-bookmark]' },
      });
    }
  }

  // Sections & panels.
  const nav: Array<[string, string, string?]> = [
    ['Top stories', 'news', 'home frontpage'],
    ['New stories', 'newest', 'latest recent'],
    ['Best stories', 'best', 'popular top'],
    ['Show HN', 'show', 'projects launches'],
    ['Ask HN', 'ask', 'questions discussions'],
    ['Past front pages', 'front', 'yesterday archive date'],
    ['New comments', 'newcomments', 'live'],
    ['Best comments', 'bestcomments', 'top comments'],
    ['Active discussions', 'active', 'hot'],
    ['Jobs', 'jobs', 'hiring yc'],
    ['Lists', 'lists', 'directory'],
  ];
  for (const [label, href, keywords] of nav) {
    items.push({ id: `nav:${href}`, group: 'Go to', label, detail: href, keywords, action: { kind: 'nav', href } });
  }

  if (page.meta.viewer && page.meta.viewer !== 'unknown') {
    const me = page.meta.viewer.name;
    items.push(
      { id: 'panel:inbox', group: 'Go to', label: 'Open Reply Inbox', detail: 'Replies to your comments', keywords: 'notifications bell unread alerts', action: { kind: 'panel', panel: 'inbox' } },
      { id: 'nav:profile', group: 'Go to', label: `Your profile (${me})`, detail: `user?id=${me}`, keywords: 'account bio', action: { kind: 'nav', href: `user?id=${me}` } },
      { id: 'nav:threads', group: 'Go to', label: 'Your threads', detail: `threads?id=${me}`, keywords: 'my comments replies', action: { kind: 'nav', href: `threads?id=${me}` } },
      { id: 'nav:submitted', group: 'Go to', label: 'Your submissions', detail: `submitted?id=${me}`, keywords: 'my posts stories', action: { kind: 'nav', href: `submitted?id=${me}` } },
      { id: 'nav:favorites', group: 'Go to', label: 'Your favorites', detail: `favorites?id=${me}`, keywords: 'upvoted saved', action: { kind: 'nav', href: `favorites?id=${me}` } },
      { id: 'nav:submit', group: 'Go to', label: 'Submit a story', detail: 'submit', keywords: 'post new link', action: { kind: 'nav', href: 'submit' } },
    );
  }

  items.push(
    { id: 'panel:library', group: 'Go to', label: 'Open Library', detail: 'History, bookmarks and highlights', badge: 'l', keywords: 'saved reading', action: { kind: 'panel', panel: 'library' } },
    { id: 'panel:settings', group: 'Go to', label: 'Open Settings', detail: 'Themes, typography and layout', keywords: 'preferences options', action: { kind: 'panel', panel: 'settings' } },
    { id: 'panel:help', group: 'Go to', label: 'Keyboard shortcuts', detail: 'View every keybinding', badge: '?', keywords: 'keys help', action: { kind: 'panel', panel: 'help' } },
  );

  // Appearance & settings.
  for (const theme of THEMES) {
    items.push({
      id: `theme:${theme}`,
      group: 'Appearance',
      label: `Theme: ${THEME_LABELS[theme]}`,
      badge: settings.theme === theme ? 'Current' : undefined,
      keywords: `color appearance dark light ${theme}`,
      action: { kind: 'setting', patch: { theme }, feedback: `Theme set to ${THEME_LABELS[theme]}.` },
    });
  }
  for (const indexView of INDEX_VIEWS) {
    items.push({
      id: `view:${indexView}`,
      group: 'Appearance',
      label: `Story view: ${cap(indexView)}`,
      badge: settings.indexView === indexView ? 'Current' : undefined,
      keywords: `layout density stories ${indexView}`,
      action: { kind: 'setting', patch: { indexView }, feedback: `Story view set to ${cap(indexView)}.` },
    });
  }
  for (const font of FONTS) {
    items.push({
      id: `font:${font}`,
      group: 'Appearance',
      label: `Font: ${cap(font)}`,
      badge: settings.font === font ? 'Current' : undefined,
      keywords: `typeface typography ${font}`,
      action: { kind: 'setting', patch: { font }, feedback: `Font set to ${cap(font)}.` },
    });
  }
  for (const threadLines of THREAD_LINES) {
    items.push({
      id: `lines:${threadLines}`,
      group: 'Appearance',
      label: `Thread lines: ${cap(threadLines)}`,
      badge: settings.threadLines === threadLines ? 'Current' : undefined,
      keywords: `rails indent color ${threadLines}`,
      action: { kind: 'setting', patch: { threadLines }, feedback: `Thread lines set to ${cap(threadLines)}.` },
    });
  }

  items.push(
    {
      id: 'toggle:infinite',
      group: 'Appearance',
      label: settings.infiniteScroll ? 'Turn off infinite scroll' : 'Turn on infinite scroll',
      detail: settings.infiniteScroll ? 'Bring back HN More links' : 'Load pages as you scroll',
      keywords: 'pagination more',
      action: {
        kind: 'setting',
        patch: { infiniteScroll: !settings.infiniteScroll },
        feedback: settings.infiniteScroll ? 'Infinite scroll off.' : 'Infinite scroll on.',
      },
    },
    {
      id: 'toggle:radar',
      group: 'Appearance',
      label: settings.threadRadar ? 'Hide Thread Radar minimap' : 'Show Thread Radar minimap',
      detail: 'Visual comment map on the right margin of long threads',
      keywords: 'minimap radar scrollbar map',
      action: {
        kind: 'setting',
        patch: { threadRadar: !settings.threadRadar },
        feedback: settings.threadRadar ? 'Thread Radar hidden.' : 'Thread Radar shown.',
      },
    },
    {
      id: 'toggle:newtab',
      group: 'Appearance',
      label: settings.openLinksInNewTab ? 'Open links in same tab' : 'Open links in new tab',
      keywords: 'target blank external',
      action: {
        kind: 'setting',
        patch: { openLinksInNewTab: !settings.openLinksInNewTab },
        feedback: settings.openLinksInNewTab ? 'Links open in the same tab.' : 'Links open in a new tab.',
      },
    },
    {
      id: 'toggle:original',
      group: 'Appearance',
      label: 'Switch to original Hacker News design',
      detail: 'You can return with one click',
      keywords: 'disable margin classic raw',
      action: { kind: 'setting', patch: { enabled: false } },
    },
  );

  return items;
};

const matchScore = (tokens: string[], label: string, extra: string): number => {
  const l = label.toLowerCase();
  const full = `${l} ${extra.toLowerCase()}`;
  let score = 0;
  for (const t of tokens) {
    if (!full.includes(t)) return -1;
    if (l.startsWith(t)) score += 6;
    else if (l.includes(` ${t}`) || l.includes(`:${t}`) || l.includes(`/${t}`)) score += 4;
    else if (l.includes(t)) score += 3;
    else score += 1;
  }
  return score;
};

/** Search local bookmarks, highlights, and history entries. Only runs when the user has typed a query. */
export const searchLibrary = (state: State, rawQuery: string, limit = 8): PaletteItem[] => {
  const tokens = rawQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const matches: Array<{ score: number; item: PaletteItem }> = [];

  for (const b of state.bookmarks) {
    if (b.type === 'story') {
      const score = matchScore(tokens, b.snapshot.title, `${b.snapshot.site ?? ''} ${b.snapshot.by ?? ''} bookmark`);
      if (score >= 0) {
        matches.push({
          score: score + 2,
          item: {
            id: `bm:story:${b.id}`,
            group: 'Library',
            label: b.snapshot.title,
            detail: b.snapshot.site ?? `item?id=${b.id}`,
            badge: 'Bookmark',
            action: { kind: 'nav', href: `item?id=${b.id}` },
          },
        });
      }
    } else if (b.type === 'comment') {
      const label = b.snapshot.excerpt || `Comment by ${b.snapshot.by}`;
      const score = matchScore(tokens, label, `${b.snapshot.by} ${b.snapshot.storyTitle ?? ''} bookmark comment`);
      if (score >= 0) {
        matches.push({
          score: score + 2,
          item: {
            id: `bm:comment:${b.id}`,
            group: 'Library',
            label,
            detail: b.snapshot.storyTitle ? `${b.snapshot.by} on ${b.snapshot.storyTitle}` : b.snapshot.by,
            badge: 'Bookmark',
            action: { kind: 'nav', href: b.snapshot.storyId ? `item?id=${b.snapshot.storyId}#${b.id}` : `item?id=${b.id}` },
          },
        });
      }
    } else {
      const score = matchScore(tokens, b.id, 'user bookmark');
      if (score >= 0) {
        matches.push({
          score: score + 2,
          item: {
            id: `bm:user:${b.id}`,
            group: 'Library',
            label: b.id,
            detail: b.snapshot.karma !== null ? `${b.snapshot.karma.toLocaleString()} karma` : 'HN user',
            badge: 'User',
            action: { kind: 'nav', href: `user?id=${encodeURIComponent(b.id)}` },
          },
        });
      }
    }
  }

  for (const h of state.highlights) {
    const title = state.history[String(h.itemId)]?.title ?? '';
    const score = matchScore(tokens, h.text, `${title} highlight`);
    if (score >= 0) {
      matches.push({
        score: score + 1,
        item: {
          id: `hl:${h.id}`,
          group: 'Library',
          label: h.text,
          detail: title || `item?id=${h.itemId}`,
          badge: 'Highlight',
          action: { kind: 'nav', href: `item?id=${h.itemId}${h.commentId ? `#${h.commentId}` : ''}` },
        },
      });
    }
  }

  const seenStory = new Set(state.bookmarks.filter((b) => b.type === 'story').map((b) => String(b.id)));
  const historyEntries = Object.entries(state.history).sort((a, b) => b[1].lastVisit - a[1].lastVisit);
  for (const [id, entry] of historyEntries) {
    if (seenStory.has(id)) continue;
    const score = matchScore(tokens, entry.title, `${entry.url} history`);
    if (score >= 0) {
      matches.push({
        score,
        item: {
          id: `hist:${id}`,
          group: 'Library',
          label: entry.title,
          detail: `${entry.commentCount} comments`,
          badge: 'History',
          action: { kind: 'nav', href: `item?id=${id}` },
        },
      });
    }
    if (matches.length >= limit * 3) break;
  }

  return matches
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((m) => m.item);
};

/** Filter commands, merge quick jumps + library hits + HN search fallbacks, in display order. */
export const buildPaletteResults = (
  page: Page,
  state: State,
  rawQuery: string,
  hasLinks: boolean,
  now = new Date(),
): PaletteItem[] => {
  const q = rawQuery.trim();
  const base = staticCommands(page, state.settings, hasLinks);

  if (!q) return base;

  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const jumps = quickJumps(q, now);
  const lib = searchLibrary(state, q, 8);
  const matched = base
    .map((item, i) => ({ item, i, score: matchScore(tokens, item.label, `${item.detail ?? ''} ${item.keywords ?? ''} ${item.group}`) }))
    .filter((m) => m.score >= 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((m) => m.item);

  const search: PaletteItem[] = [
    {
      id: `search:stories:${q}`,
      group: 'Search',
      label: `Search HN for “${q}”`,
      detail: 'Stories and discussions',
      badge: 'Search',
      action: { kind: 'nav', href: toUrl({ ...DEFAULT_QUERY, q }) },
    },
    {
      id: `search:comments:${q}`,
      group: 'Search',
      label: `Search comments for “${q}”`,
      detail: 'Comments matching your query',
      badge: 'Comments',
      action: { kind: 'nav', href: toUrl({ ...DEFAULT_QUERY, q, type: 'comment' }) },
    },
  ];

  return [...jumps, ...matched.slice(0, 14), ...lib, ...search];
};
