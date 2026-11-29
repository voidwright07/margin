import type { Comment, Story, UserProfile } from '../hn/types';
import { capCollapsed, capHistory, capInboxSeen, capJobIds, INBOX_CAP, type Bookmark, type HistoryEntry, type Highlight, type InboxReply, type InboxState, type State } from './schema';

/** Pure state transitions. The store applies them; tests call them directly. */

export const newCommentIds = (entry: HistoryEntry | undefined, ids: number[]): Set<number> => {
  if (!entry) return new Set();
  const seen = new Set(entry.seen);
  return new Set(ids.filter((id) => !seen.has(id)));
};

/** New comments since the last visit, as a count for story rows. */
export const newCommentCount = (entry: HistoryEntry | undefined, current: number | null): number =>
  entry && current !== null ? Math.max(0, current - entry.commentCount) : 0;

export const recordVisit = (s: State, story: Story, commentIds: number[], now: number): State => {
  const key = String(story.id);
  const prev = s.history[key];
  const seen = prev ? [...new Set([...prev.seen, ...commentIds])] : commentIds;
  const entry: HistoryEntry = {
    title: story.title,
    url: story.url,
    lastVisit: now,
    commentCount: Math.max(story.comments ?? 0, commentIds.length),
    seen,
    collapsed: prev?.collapsed ?? [],
  };
  return { ...s, history: capHistory({ ...s.history, [key]: entry }) };
};

/**
 * Remember which comments are collapsed in a story's threads. The ids live on the story's history entry, so
 * they are capped and pruned with history; a story with no history entry keeps nothing.
 */
export const saveCollapsed = (s: State, storyId: number, ids: readonly number[]): State => {
  const key = String(storyId);
  const prev = s.history[key];
  if (!prev) return s;
  const collapsed = capCollapsed(ids);
  if (collapsed.length === prev.collapsed.length && collapsed.every((id, i) => id === prev.collapsed[i])) return s;
  return { ...s, history: { ...s.history, [key]: { ...prev, collapsed } } };
};

export const forgetVisit = (s: State, storyId: number): State => {
  const { [String(storyId)]: _, ...rest } = s.history;
  return { ...s, history: rest };
};

export const clearHistory = (s: State): State => ({ ...s, history: {} });

type BookmarkKey = { type: Bookmark['type']; id: number | string };

export const isBookmarked = (bookmarks: Bookmark[], key: BookmarkKey): boolean =>
  bookmarks.some((b) => b.type === key.type && b.id === key.id);

export const toggleBookmark = (s: State, b: Bookmark): State =>
  isBookmarked(s.bookmarks, b)
    ? { ...s, bookmarks: s.bookmarks.filter((x) => !(x.type === b.type && x.id === b.id)) }
    : { ...s, bookmarks: [b, ...s.bookmarks] };

export const storyBookmark = (story: Story, now: number): Bookmark => ({
  type: 'story',
  id: story.id,
  savedAt: now,
  snapshot: { title: story.title, url: story.url, by: story.by, site: story.site },
});

const plain = (html: string): string => {
  const t = html.replace(/<p>/g, ' ').replace(/<[^>]+>/g, '');
  const el = globalThis.document?.createElement('textarea');
  if (el) {
    el.innerHTML = t;
    return el.value.trim();
  }
  return t.trim();
};

export const commentBookmark = (c: Comment, story: { id: number; title: string } | null, now: number): Bookmark => ({
  type: 'comment',
  id: c.id,
  savedAt: now,
  snapshot: { by: c.by, excerpt: plain(c.html).slice(0, 280), storyId: story?.id ?? null, storyTitle: story?.title ?? null },
});

export const userBookmark = (u: Pick<UserProfile, 'id'> & { karma: number | null }, now: number): Bookmark => ({
  type: 'user',
  id: u.id,
  savedAt: now,
  snapshot: { karma: u.karma },
});

export const addHighlight = (s: State, h: Highlight): State =>
  s.highlights.some((x) => x.commentId === h.commentId && x.itemId === h.itemId && x.text === h.text)
    ? s
    : { ...s, highlights: [h, ...s.highlights] };

export const removeHighlight = (s: State, id: string): State => ({ ...s, highlights: s.highlights.filter((h) => h.id !== id) });

/**
 * Merge freshly fetched replies to the viewer's comments. The first sync for an account seeds existing replies
 * as already read so the badge starts quiet and only lights up for genuinely new replies going forward.
 */
export const syncInbox = (s: State, user: string, replies: readonly InboxReply[], now: number): State => {
  const sameUser = s.inbox.user === user;
  const seeded = sameUser && s.inbox.seeded;
  const items = replies.slice(0, INBOX_CAP);
  const seen = seeded ? capInboxSeen(s.inbox.seen) : capInboxSeen(items.map((r) => r.id));
  return {
    ...s,
    inbox: { user, checkedAt: now, seeded: true, seen, items },
  };
};

export const markRepliesRead = (s: State, ids: readonly number[]): State => {
  if (ids.length === 0) return s;
  const prev = new Set(s.inbox.seen);
  if (ids.every((id) => prev.has(id))) return s;
  return { ...s, inbox: { ...s.inbox, seen: capInboxSeen([...s.inbox.seen, ...ids]) } };
};

export const markAllRepliesRead = (s: State): State => markRepliesRead(s, s.inbox.items.map((i) => i.id));

export const unreadReplies = (inbox: InboxState, viewer: string | null): InboxReply[] => {
  if (!viewer || inbox.user !== viewer) return [];
  const seen = new Set(inbox.seen);
  return inbox.items.filter((i) => !seen.has(i.id));
};

export const toggleJobApplied = (s: State, id: number): State => {
  const has = s.jobs.applied.includes(id);
  const applied = has ? s.jobs.applied.filter((x) => x !== id) : capJobIds([...s.jobs.applied, id]);
  return { ...s, jobs: { ...s.jobs, applied } };
};

export const toggleJobHidden = (s: State, id: number): State => {
  const has = s.jobs.hidden.includes(id);
  const hidden = has ? s.jobs.hidden.filter((x) => x !== id) : capJobIds([...s.jobs.hidden, id]);
  return { ...s, jobs: { ...s.jobs, hidden } };
};

export const unhideJobs = (s: State, ids: readonly number[]): State => {
  const drop = new Set(ids);
  const hidden = s.jobs.hidden.filter((x) => !drop.has(x));
  return hidden.length === s.jobs.hidden.length ? s : { ...s, jobs: { ...s.jobs, hidden } };
};
