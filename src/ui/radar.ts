/**
 * Pure Thread Radar model: classifies each comment in a thread (OP, new, saved/highlighted, high-signal, normal),
 * computes normalized bar weights and excerpts, and handles quick-jump cycling. Zero DOM dependency.
 */

import type { Comment } from '../hn/types';

export type RadarKind = 'saved' | 'op' | 'new' | 'signal' | 'normal';
export type RadarFilter = 'all' | 'op' | 'new' | 'signal' | 'saved';

export type RadarEntry = {
  id: number;
  index: number;
  by: string;
  ageText: string;
  depth: number;
  /** Normalized 0.22..1.0 bar length representing comment substance. */
  weight: number;
  kind: RadarKind;
  isOp: boolean;
  isNew: boolean;
  isSaved: boolean;
  hasCode: boolean;
  hasLink: boolean;
  isLong: boolean;
  excerpt: string;
};

export type RadarContext = {
  op: string | null;
  newIds: ReadonlySet<number>;
  savedIds: ReadonlySet<number>;
  highlightedIds: ReadonlySet<number>;
};

export const RADAR_MIN_COMMENTS = 10;
const DEEP_DIVE_CHARS = 520;

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
  '&#x2F;': '/',
  '&nbsp;': ' ',
};

const plainText = (html: string): string =>
  html
    .replace(/<p\b[^>]*>|<br\s*\/?>|<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:amp|lt|gt|quot|nbsp|#x27|#39|#x2F);/gi, (m) => ENTITIES[m.toLowerCase()] ?? m)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/\s+/g, ' ')
    .trim();

const hasExternalLink = (html: string): boolean => {
  const re = /href="(https?:\/\/[^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (!/^https?:\/\/news\.ycombinator\.com/i.test(m[1]!)) return true;
  }
  return false;
};

/** Log-scaled weight so short one-liners and multi-paragraph deep dives are visually distinct. */
const commentWeight = (chars: number): number => {
  if (chars <= 30) return 0.24;
  const scaled = Math.log2(chars / 20) / Math.log2(1400 / 20);
  return Math.min(1, Math.max(0.24, Number(scaled.toFixed(3))));
};

export const buildRadarEntries = (comments: readonly Comment[], ctx: RadarContext): RadarEntry[] => {
  const entries: RadarEntry[] = [];
  for (let i = 0; i < comments.length; i++) {
    const c = comments[i]!;
    if (c.deleted) continue;
    const text = plainText(c.html);
    const isOp = ctx.op !== null && c.by === ctx.op;
    const isNew = ctx.newIds.has(c.id);
    const isSaved = ctx.savedIds.has(c.id) || ctx.highlightedIds.has(c.id);
    const hasCode = /<pre\b|<code\b/i.test(c.html);
    const hasLink = hasExternalLink(c.html);
    const isLong = text.length >= DEEP_DIVE_CHARS;
    const isSignal = hasCode || hasLink || isLong;

    let kind: RadarKind = 'normal';
    if (isSaved) kind = 'saved';
    else if (isOp) kind = 'op';
    else if (isNew) kind = 'new';
    else if (isSignal) kind = 'signal';

    const excerpt = text.length > 130 ? `${text.slice(0, 127).trimEnd()}…` : text || '[empty]';
    entries.push({
      id: c.id,
      index: i,
      by: c.by || '[deleted]',
      ageText: c.ageText,
      depth: Math.min(c.depth, 6),
      weight: commentWeight(text.length),
      kind,
      isOp,
      isNew,
      isSaved,
      hasCode,
      hasLink,
      isLong,
      excerpt,
    });
  }
  return entries;
};

export const matchesRadarFilter = (e: RadarEntry, filter: RadarFilter): boolean => {
  if (filter === 'all') return true;
  if (filter === 'op') return e.isOp;
  if (filter === 'new') return e.isNew;
  if (filter === 'saved') return e.isSaved;
  return e.hasCode || e.hasLink || e.isLong;
};

export type RadarCounts = { op: number; new: number; signal: number; saved: number };

export const radarCounts = (entries: readonly RadarEntry[]): RadarCounts => {
  let op = 0;
  let nw = 0;
  let signal = 0;
  let saved = 0;
  for (const e of entries) {
    if (e.isOp) op += 1;
    if (e.isNew) nw += 1;
    if (e.hasCode || e.hasLink || e.isLong) signal += 1;
    if (e.isSaved) saved += 1;
  }
  return { op, new: nw, signal, saved };
};

/** Pick the next or previous comment id matching the active filter (wrapping cleanly at edges). */
export const nextRadarTarget = (
  entries: readonly RadarEntry[],
  filter: RadarFilter,
  currentId: number | null,
  dir: 1 | -1,
): number | null => {
  const pool =
    filter !== 'all'
      ? entries.filter((e) => matchesRadarFilter(e, filter))
      : entries.filter((e) => e.isOp || e.isNew || e.isSaved || e.hasCode || e.hasLink || e.isLong);
  if (pool.length === 0) return null;
  if (currentId === null) return dir === 1 ? pool[0]!.id : pool[pool.length - 1]!.id;

  const curIdx = entries.findIndex((e) => e.id === currentId);
  if (curIdx < 0) return pool[0]!.id;

  if (dir === 1) {
    const after = pool.find((e) => entries.indexOf(e) > curIdx);
    return (after ?? pool[0]!).id;
  }
  for (let i = pool.length - 1; i >= 0; i--) {
    if (entries.indexOf(pool[i]!) < curIdx) return pool[i]!.id;
  }
  return pool[pool.length - 1]!.id;
};
