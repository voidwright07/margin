/**
 * Thread Radar pure model: classifies comments (OP, New, Code/Links, Saved), computes bar weights,
 * extracts 2-line previews via Margin's `collapsedPreview()`, and drives quick-jump navigation.
 */

import type { Comment } from '../hn/types';
import { collapsedPreview, plainText } from './commentText';

export type RadarKind = 'saved' | 'op' | 'new' | 'signal' | 'normal';
export type RadarFilter = 'all' | 'op' | 'new' | 'signal' | 'saved';

export type RadarEntry = {
  id: number;
  index: number;
  by: string;
  ageText: string;
  depth: number;
  /** Normalized 0.24..1.0 bar width representing comment length. */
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

const hasExternalLink = (html: string): boolean => {
  const re = /href="(https?:\/\/[^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (!/^https?:\/\/news\.ycombinator\.com/i.test(m[1]!)) return true;
  }
  return false;
};

const commentWeight = (chars: number): number => {
  if (chars <= 30) return 0.24;
  const scaled = Math.log2(chars / 20) / Math.log2(1400 / 20);
  return Math.min(1, Math.max(0.24, Number(scaled.toFixed(3))));
};

/** Fallback plain text when `doc` is not passed (non-DOM test environments). */
const fallbackPlain = (html: string): string =>
  html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export const buildRadarEntries = (
  comments: readonly Comment[],
  ctx: RadarContext,
  doc: Document | null = globalThis.document ?? null,
): RadarEntry[] => {
  const entries: RadarEntry[] = [];
  for (let i = 0; i < comments.length; i++) {
    const c = comments[i]!;
    if (c.deleted) continue;
    const text = doc ? plainText(c.html, doc) : fallbackPlain(c.html);
    const excerpt = doc ? collapsedPreview(c.html, doc, 130) : text.slice(0, 130);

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
    else if (isSignal) kind = 'signal';
    else if (isNew) kind = 'new';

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
      excerpt: excerpt || '[empty]',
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

/** Default category for the quick-jump arrows when no filter pill is explicitly selected. */
export const defaultJumpFilter = (counts: RadarCounts): Exclude<RadarFilter, 'all'> | null => {
  if (counts.op > 0) return 'op';
  if (counts.new > 0) return 'new';
  if (counts.signal > 0) return 'signal';
  if (counts.saved > 0) return 'saved';
  return null;
};

export const RADAR_JUMP_LABEL: Record<Exclude<RadarFilter, 'all'>, string> = {
  op: 'OP',
  new: 'New',
  signal: 'Code',
  saved: 'Saved',
};

/** Pick the next or previous comment id matching the target filter, plus 1-based position in the pool. */
export const nextRadarTarget = (
  entries: readonly RadarEntry[],
  filter: Exclude<RadarFilter, 'all'>,
  currentId: number | null,
  dir: 1 | -1,
): { id: number; pos: number; total: number } | null => {
  const pool = entries.filter((e) => matchesRadarFilter(e, filter));
  if (pool.length === 0) return null;

  if (currentId === null) {
    const idx = dir === 1 ? 0 : pool.length - 1;
    return { id: pool[idx]!.id, pos: idx + 1, total: pool.length };
  }

  const curIdx = entries.findIndex((e) => e.id === currentId);
  if (curIdx < 0) return { id: pool[0]!.id, pos: 1, total: pool.length };

  if (dir === 1) {
    const found = pool.findIndex((e) => entries.indexOf(e) > curIdx);
    const idx = found >= 0 ? found : 0;
    return { id: pool[idx]!.id, pos: idx + 1, total: pool.length };
  }
  for (let i = pool.length - 1; i >= 0; i--) {
    if (entries.indexOf(pool[i]!) < curIdx) return { id: pool[i]!.id, pos: i + 1, total: pool.length };
  }
  const last = pool.length - 1;
  return { id: pool[last]!.id, pos: last + 1, total: pool.length };
};
