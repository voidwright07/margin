/**
 * Pure extraction of direct replies to a user's comments from an HN `threads?id=<user>` comment array.
 * Keeps DOM parsing inert via `collapsedPreview`, so unit tests run directly under linkedom.
 */

import type { Comment } from '../hn/types';
import type { InboxReply } from '../store/schema';
import { collapsedPreview } from './commentText';

/** How long between automatic background checks of `threads?id=<user>` while browsing HN. */
export const INBOX_POLL_MS = 5 * 60 * 1000;

/**
 * Walk a depth-ordered `threads?id=<viewer>` listing and collect direct replies by other users to any of
 * `viewer`'s own comments, sorted newest-first.
 */
export const extractInboxReplies = (comments: readonly Comment[], viewer: string, doc: Document): InboxReply[] => {
  const stack: Comment[] = [];
  const byId = new Map<number, InboxReply>();

  for (const c of comments) {
    stack.length = Math.min(stack.length, c.depth);
    const parent = c.depth > 0 ? stack[c.depth - 1] : undefined;
    stack[c.depth] = c;

    if (!parent || c.dead || c.deleted || !c.by) continue;
    if (parent.by !== viewer || c.by === viewer) continue;
    if (byId.has(c.id)) continue;

    const href = c.actions.context ?? (c.story ? `item?id=${c.story.id}#${c.id}` : `item?id=${c.id}`);
    byId.set(c.id, {
      id: c.id,
      by: c.by,
      time: c.time,
      ageText: c.ageText,
      excerpt: collapsedPreview(c.html, doc, 180),
      parentId: parent.id,
      parentExcerpt: collapsedPreview(parent.html, doc, 100),
      storyId: c.story?.id ?? null,
      storyTitle: c.story?.title ?? null,
      href,
      replyHref: c.actions.reply ?? null,
    });
  }

  return [...byId.values()].sort((a, b) => b.time.localeCompare(a.time) || b.id - a.id);
};
