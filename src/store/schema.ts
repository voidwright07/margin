/**
 * The one persisted shape. Everything in chrome.storage.local is exactly this object, split by top-level key,
 * and a backup file is exactly this object as JSON. `parseState` is the only way raw data becomes a State.
 */

export const THEMES = ['system', 'light', 'classic', 'slate', 'dark', 'black'] as const;
export const FONTS = ['sans', 'serif', 'mono'] as const;
export const INDEX_VIEWS = ['list', 'table', 'compact'] as const;
export const TABLE_COLUMNS = ['rank', 'vote', 'title', 'site', 'score', 'by', 'age', 'comments'] as const;
export const THREAD_LINES = ['rainbow', 'accent', 'mono'] as const;

export type Theme = (typeof THEMES)[number];
export type Font = (typeof FONTS)[number];
export type IndexView = (typeof INDEX_VIEWS)[number];
export type TableColumn = (typeof TABLE_COLUMNS)[number];
export type ThreadLines = (typeof THREAD_LINES)[number];

export type Settings = {
  enabled: boolean;
  theme: Theme;
  font: Font;
  fontSize: number;
  columnWidth: number;
  lineHeight: number;
  justify: boolean;
  indexView: IndexView;
  tableColumns: TableColumn[];
  openLinksInNewTab: boolean;
  keyboard: boolean;
  /** Story and comment lists load the next page as you near the bottom, instead of showing a More link. */
  infiniteScroll: boolean;
  /** Thread rail colours: a hue per depth, one accent hue fading with depth, or plain gray. */
  threadLines: ThreadLines;
  /** Slim visual minimap rail on the right margin of long comment threads. */
  threadRadar: boolean;
};

export type HistoryEntry = {
  title: string;
  url: string;
  lastVisit: number;
  commentCount: number;
  /** Comment ids already rendered on earlier visits. */
  seen: number[];
  /** Comment ids the reader collapsed in this story's threads, oldest first, at most COLLAPSED_CAP. */
  collapsed: number[];
};

export type Bookmark =
  | { type: 'story'; id: number; savedAt: number; snapshot: { title: string; url: string; by: string | null; site: string | null } }
  | { type: 'comment'; id: number; savedAt: number; snapshot: { by: string; excerpt: string; storyId: number | null; storyTitle: string | null } }
  | { type: 'user'; id: string; savedAt: number; snapshot: { karma: number | null } };

export type Highlight = { id: string; itemId: number; commentId: number | null; text: string; createdAt: number };

export type InboxReply = {
  id: number;
  by: string;
  time: string;
  ageText: string;
  excerpt: string;
  /** The viewer's own comment this replies to. */
  parentId: number;
  parentExcerpt: string;
  storyId: number | null;
  storyTitle: string | null;
  /** Link to jump straight to the reply in context. */
  href: string;
  /** Direct reply?id=... href when HN provided one. */
  replyHref: string | null;
};

export type InboxState = {
  user: string | null;
  checkedAt: number;
  seeded: boolean;
  /** Reply ids already read/seen, oldest first, capped at INBOX_SEEN_CAP. */
  seen: number[];
  /** Most recent direct replies to the viewer's comments, newest first. */
  items: InboxReply[];
};

export type JobsState = {
  /** Hiring-thread comment ids marked as Applied by the user, oldest first, capped at JOBS_CAP. */
  applied: number[];
  /** Hiring-thread comment ids dismissed/hidden by the user, oldest first, capped at JOBS_CAP. */
  hidden: number[];
};

export const SCHEMA_VERSION = 1;

export type State = {
  version: typeof SCHEMA_VERSION;
  settings: Settings;
  history: Record<string, HistoryEntry>;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  inbox: InboxState;
  jobs: JobsState;
};

export const STATE_KEYS = ['version', 'settings', 'history', 'bookmarks', 'highlights', 'inbox', 'jobs'] as const;

export const RANGES = {
  fontSize: { min: 13, max: 22, step: 1 },
  columnWidth: { min: 560, max: 1400, step: 20 },
  lineHeight: { min: 1.3, max: 2, step: 0.05 },
} as const;

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  theme: 'system',
  font: 'sans',
  fontSize: 15,
  columnWidth: 800,
  lineHeight: 1.6,
  justify: false,
  indexView: 'list',
  tableColumns: ['rank', 'vote', 'title', 'score', 'by', 'age', 'comments'],
  openLinksInNewTab: false,
  keyboard: true,
  infiniteScroll: true,
  threadLines: 'mono',
  threadRadar: true,
};

export const HISTORY_CAP = 2000;
export const COLLAPSED_CAP = 200;
export const INBOX_CAP = 50;
export const INBOX_SEEN_CAP = 500;
export const JOBS_CAP = 500;

export const defaultInbox = (): InboxState => ({
  user: null,
  checkedAt: 0,
  seeded: false,
  seen: [],
  items: [],
});

export const defaultJobs = (): JobsState => ({
  applied: [],
  hidden: [],
});

export const defaultState = (): State => ({
  version: SCHEMA_VERSION,
  settings: { ...DEFAULT_SETTINGS, tableColumns: [...DEFAULT_SETTINGS.tableColumns] },
  history: {},
  bookmarks: [],
  highlights: [],
  inbox: defaultInbox(),
  jobs: defaultJobs(),
});

// ---- boundary validation -------------------------------------------------------------------------------

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const oneOf = <T extends string>(all: readonly T[], v: unknown, fallback: T): T =>
  (all as readonly unknown[]).includes(v) ? (v as T) : fallback;
const clamp = (v: unknown, r: { min: number; max: number }, fallback: number) =>
  isNum(v) ? Math.min(r.max, Math.max(r.min, v)) : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const strOrNull = (v: unknown) => (isStr(v) ? v : null);
const numOrNull = (v: unknown) => (isNum(v) ? v : null);

export const parseSettings = (raw: unknown): Settings => {
  const r = isObj(raw) ? raw : {};
  const d = DEFAULT_SETTINGS;
  const cols = Array.isArray(r.tableColumns)
    ? [...new Set(r.tableColumns.filter((c): c is TableColumn => (TABLE_COLUMNS as readonly unknown[]).includes(c)))]
    : null;
  return {
    enabled: bool(r.enabled, d.enabled),
    theme: oneOf(THEMES, r.theme, d.theme),
    font: oneOf(FONTS, r.font, d.font),
    fontSize: clamp(r.fontSize, RANGES.fontSize, d.fontSize),
    columnWidth: clamp(r.columnWidth, RANGES.columnWidth, d.columnWidth),
    lineHeight: clamp(r.lineHeight, RANGES.lineHeight, d.lineHeight),
    justify: bool(r.justify, d.justify),
    indexView: oneOf(INDEX_VIEWS, r.indexView, d.indexView),
    tableColumns: cols && cols.includes('title') ? cols : [...d.tableColumns],
    openLinksInNewTab: bool(r.openLinksInNewTab, d.openLinksInNewTab),
    keyboard: bool(r.keyboard, d.keyboard),
    infiniteScroll: bool(r.infiniteScroll, d.infiniteScroll),
    threadLines: oneOf(THREAD_LINES, r.threadLines, d.threadLines),
    threadRadar: bool(r.threadRadar, d.threadRadar),
  };
};

const parseHistoryEntry = (v: unknown): HistoryEntry | null => {
  if (!isObj(v) || !isStr(v.title) || !isNum(v.lastVisit)) return null;
  return {
    title: v.title,
    url: isStr(v.url) ? v.url : '',
    lastVisit: v.lastVisit,
    commentCount: isNum(v.commentCount) ? v.commentCount : 0,
    seen: Array.isArray(v.seen) ? v.seen.filter(isNum) : [],
    collapsed: capCollapsed(Array.isArray(v.collapsed) ? v.collapsed.filter(isNum) : []),
  };
};

/** Distinct ids, keeping the most recently collapsed ones. */
export const capCollapsed = (ids: readonly number[]): number[] => [...new Set(ids)].slice(-COLLAPSED_CAP);

export const capHistory =(h: Record<string, HistoryEntry>): Record<string, HistoryEntry> => {
  const entries = Object.entries(h);
  if (entries.length <= HISTORY_CAP) return h;
  entries.sort((a, b) => b[1].lastVisit - a[1].lastVisit);
  return Object.fromEntries(entries.slice(0, HISTORY_CAP));
};

const parseHistory = (raw: unknown): Record<string, HistoryEntry> => {
  if (!isObj(raw)) return {};
  const out: Record<string, HistoryEntry> = {};
  for (const [k, v] of Object.entries(raw)) {
    const e = /^\d+$/.test(k) ? parseHistoryEntry(v) : null;
    if (e) out[k] = e;
  }
  return capHistory(out);
};

const parseBookmark = (v: unknown): Bookmark | null => {
  if (!isObj(v) || !isNum(v.savedAt) || !isObj(v.snapshot)) return null;
  const s = v.snapshot;
  switch (v.type) {
    case 'story':
      return isNum(v.id) && isStr(s.title)
        ? { type: 'story', id: v.id, savedAt: v.savedAt, snapshot: { title: s.title, url: isStr(s.url) ? s.url : `item?id=${v.id}`, by: strOrNull(s.by), site: strOrNull(s.site) } }
        : null;
    case 'comment':
      return isNum(v.id) && isStr(s.by)
        ? { type: 'comment', id: v.id, savedAt: v.savedAt, snapshot: { by: s.by, excerpt: isStr(s.excerpt) ? s.excerpt : '', storyId: numOrNull(s.storyId), storyTitle: strOrNull(s.storyTitle) } }
        : null;
    case 'user':
      return isStr(v.id) ? { type: 'user', id: v.id, savedAt: v.savedAt, snapshot: { karma: numOrNull(s.karma) } } : null;
    default:
      return null;
  }
};

const parseHighlight = (v: unknown): Highlight | null =>
  isObj(v) && isStr(v.id) && isNum(v.itemId) && isStr(v.text) && v.text.trim() && isNum(v.createdAt)
    ? { id: v.id, itemId: v.itemId, commentId: numOrNull(v.commentId), text: v.text, createdAt: v.createdAt }
    : null;

export const capInboxSeen = (ids: readonly number[]): number[] => [...new Set(ids)].slice(-INBOX_SEEN_CAP);

const parseInboxReply = (v: unknown): InboxReply | null =>
  isObj(v) && isNum(v.id) && isStr(v.by) && isStr(v.href) && isNum(v.parentId)
    ? {
        id: v.id,
        by: v.by,
        time: isStr(v.time) ? v.time : '',
        ageText: isStr(v.ageText) ? v.ageText : '',
        excerpt: isStr(v.excerpt) ? v.excerpt : '',
        parentId: v.parentId,
        parentExcerpt: isStr(v.parentExcerpt) ? v.parentExcerpt : '',
        storyId: numOrNull(v.storyId),
        storyTitle: strOrNull(v.storyTitle),
        href: v.href,
        replyHref: strOrNull(v.replyHref),
      }
    : null;

const parseInbox = (raw: unknown): InboxState => {
  if (!isObj(raw)) return defaultInbox();
  return {
    user: strOrNull(raw.user),
    checkedAt: isNum(raw.checkedAt) ? raw.checkedAt : 0,
    seeded: bool(raw.seeded, false),
    seen: capInboxSeen(Array.isArray(raw.seen) ? raw.seen.filter(isNum) : []),
    items: list(raw.items, parseInboxReply).slice(0, INBOX_CAP),
  };
};

export const capJobIds = (ids: readonly number[]): number[] => [...new Set(ids)].slice(-JOBS_CAP);

const parseJobs = (raw: unknown): JobsState => {
  if (!isObj(raw)) return defaultJobs();
  return {
    applied: capJobIds(Array.isArray(raw.applied) ? raw.applied.filter(isNum) : []),
    hidden: capJobIds(Array.isArray(raw.hidden) ? raw.hidden.filter(isNum) : []),
  };
};

const list = <T>(raw: unknown, parse: (v: unknown) => T | null): T[] =>
  Array.isArray(raw) ? raw.map(parse).filter((x): x is T => x !== null) : [];

/** Raw object from older schema versions, keyed by the version it upgrades *from*. */
const MIGRATIONS: Record<number, (raw: Raw) => Raw> = {};

export class BackupError extends Error {}

/** Parse anything (storage contents, a backup file) into a valid State, migrating older versions. */
export const parseState = (raw: unknown): State => {
  let r: Raw = isObj(raw) ? raw : {};
  let version = isNum(r.version) ? r.version : SCHEMA_VERSION;
  if (version > SCHEMA_VERSION) throw new BackupError(`This data was written by a newer Margin (schema ${version}).`);
  while (version < SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) throw new BackupError(`No migration from schema ${version}.`);
    r = step(r);
    version += 1;
  }
  return {
    version: SCHEMA_VERSION,
    settings: parseSettings(r.settings),
    history: parseHistory(r.history),
    bookmarks: list(r.bookmarks, parseBookmark),
    highlights: list(r.highlights, parseHighlight),
    inbox: parseInbox(r.inbox),
    jobs: parseJobs(r.jobs),
  };
};

/** A backup must at least look like Margin data; storage contents may be empty. */
export const parseBackup = (json: string): State => {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new BackupError('That file is not valid JSON.');
  }
  if (!isObj(raw) || !isNum(raw.version) || !isObj(raw.settings)) {
    throw new BackupError('That file is not a Margin backup: it has no version or settings.');
  }
  return parseState(raw);
};
