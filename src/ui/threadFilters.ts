/**
 * Pure thread filtering (OP, New, Code/Links, Saved) with ancestor-chain preservation
 * and wraparound quick-jump stepping. Zero DOM dependency.
 */

import type { Comment } from '../hn/types';

export type ThreadFilter = 'all' | 'op' | 'new' | 'code' | 'saved';

export type ThreadFilterContext = {
  op: string | null;
  newIds: ReadonlySet<number>;
  savedIds: ReadonlySet<number>;
  highlightedIds: ReadonlySet<number>;
  /** Comments posted during this session always remain visible under any active filter. */
  pinnedIds?: ReadonlySet<number>;
};

export type ThreadFilterCounts = {
  op: number;
  new: number;
  code: number;
  saved: number;
};

const hasExternalLink = (html: string): boolean => {
  const re = /href="(https?:\/\/[^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (!/^https?:\/\/news\.ycombinator\.com/i.test(m[1]!)) return true;
  }
  return false;
};

const hasCodeOrLink = (html: string): boolean => /<pre\b|<code\b/i.test(html) || hasExternalLink(html);

export const commentMatchesFilter = (
  c: Comment,
  filter: Exclude<ThreadFilter, 'all'>,
  ctx: ThreadFilterContext,
): boolean => {
  if (c.deleted) return false;
  if (filter === 'op') return ctx.op !== null && c.by === ctx.op;
  if (filter === 'new') return ctx.newIds.has(c.id);
  if (filter === 'saved') return ctx.savedIds.has(c.id) || ctx.highlightedIds.has(c.id);
  return hasCodeOrLink(c.html);
};

export const threadFilterCounts = (comments: readonly Comment[], ctx: ThreadFilterContext): ThreadFilterCounts => {
  let op = 0;
  let nw = 0;
  let code = 0;
  let saved = 0;
  for (const c of comments) {
    if (c.deleted) continue;
    if (ctx.op !== null && c.by === ctx.op) op += 1;
    if (ctx.newIds.has(c.id)) nw += 1;
    if (hasCodeOrLink(c.html)) code += 1;
    if (ctx.savedIds.has(c.id) || ctx.highlightedIds.has(c.id)) saved += 1;
  }
  return { op, new: nw, code, saved };
};

/**
 * Filter a depth-ordered flat comment array while keeping each matching comment's ancestor chain intact
 * so replies never lose parent context. Returns the filtered comments and the exact matched comment ids.
 */
export const applyThreadFilter = (
  comments: readonly Comment[],
  filter: ThreadFilter,
  ctx: ThreadFilterContext,
): { comments: Comment[]; matchedIds: number[] } => {
  if (filter === 'all') {
    return { comments: comments as Comment[], matchedIds: [] };
  }

  const matched = new Set<number>();
  const keep = new Set<number>();
  const stack: number[] = []; // ancestor comment ids by depth

  for (const c of comments) {
    stack.length = c.depth;
    const isMatch = commentMatchesFilter(c, filter, ctx);
    if (isMatch || ctx.pinnedIds?.has(c.id)) {
      if (isMatch) matched.add(c.id);
      keep.add(c.id);
      for (const anc of stack) keep.add(anc);
    }
    stack[c.depth] = c.id;
  }

  const filtered = comments.filter((c) => keep.has(c.id));
  const matchedIds = filtered.filter((c) => matched.has(c.id)).map((c) => c.id);
  return { comments: filtered, matchedIds };
};

/** Cycle forward or backward through matched comment ids, returning target id and 1-based position. */
export const stepFilterMatch = (
  matchedIds: readonly number[],
  currentId: number | null,
  dir: 1 | -1,
): { id: number; pos: number; total: number } | null => {
  const total = matchedIds.length;
  if (total === 0) return null;
  if (currentId === null) {
    const idx = dir === 1 ? 0 : total - 1;
    return { id: matchedIds[idx]!, pos: idx + 1, total };
  }
  const cur = matchedIds.indexOf(currentId);
  if (cur < 0) return { id: matchedIds[0]!, pos: 1, total };
  const next = (cur + dir + total) % total;
  return { id: matchedIds[next]!, pos: next + 1, total };
};

/**
 * Surface the logged-in user's own comments to the top of the thread while keeping every parent-child
 * subtree intact. Among siblings at any depth:
 *   0. Fresh inline replies in `inPlaceIds` (placed directly beneath their parent)
 *   1. Subtrees rooted at a comment authored by `me`
 *   2. Subtrees containing a nested reply authored by `me` (excluding `inPlaceIds`)
 *   3. All other subtrees
 * Relative order within each tier is preserved.
 *
 * Passing `inPlaceIds` keeps newly posted inline replies immediately under their parent without hoisting
 * ancestor threads out from under the reader's viewport.
 */
export const surfaceOwnComments = (
  comments: readonly Comment[],
  me: string | null | undefined,
  inPlaceIds?: ReadonlySet<number>,
): Comment[] => {
  if (!me || comments.length === 0) return comments as Comment[];
  if (!comments.some((c) => !c.deleted && c.by === me)) return comments as Comment[];

  type Node = { comment: Comment; children: Node[]; isMe: boolean; inPlace: boolean; hasHoistedMe: boolean; hasAnyMe: boolean };
  const roots: Node[] = [];
  const stack: Node[] = [];

  for (const comment of comments) {
    const isMe = !comment.deleted && comment.by === me;
    const inPlace = isMe && (inPlaceIds?.has(comment.id) ?? false);
    const node: Node = { comment, children: [], isMe, inPlace, hasHoistedMe: isMe && !inPlace, hasAnyMe: isMe };
    while (stack.length > 0 && stack[stack.length - 1]!.comment.depth >= comment.depth) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1]!.children.push(node);
    }
    if (isMe) {
      for (const anc of stack) {
        anc.hasAnyMe = true;
        if (!inPlace) anc.hasHoistedMe = true;
      }
    }
    stack.push(node);
  }

  const rank = (n: Node) => (n.inPlace ? 0 : n.isMe ? 1 : n.hasHoistedMe ? 2 : 3);
  const sortNodes = (list: Node[]) => {
    if (list.length > 1) list.sort((a, b) => rank(a) - rank(b));
    for (const n of list) {
      if (n.hasAnyMe && n.children.length > 0) sortNodes(n.children);
    }
  };
  sortNodes(roots);

  const out: Comment[] = [];
  const flatten = (list: Node[]) => {
    for (const n of list) {
      out.push(n.comment);
      if (n.children.length > 0) flatten(n.children);
    }
  };
  flatten(roots);
  return out;
};
