import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { parsePage } from '../src/hn/registry';
import type { Comment, Href } from '../src/hn/types';
import { markAllRepliesRead, markRepliesRead, syncInbox, unreadReplies } from '../src/store/ops';
import { defaultState, parseBackup, parseState } from '../src/store/schema';
import { extractInboxReplies } from '../src/ui/inbox';

const blankDoc = () => parseHTML('<html><body></body></html>').document as unknown as Document;

const c = (id: number, by: string, depth: number, html: string, overrides: Partial<Comment> = {}): Comment => ({
  type: 'comment',
  id,
  by,
  time: `2026-11-10T10:0${id % 10}:00Z`,
  ageText: '1 hour ago',
  html,
  depth,
  dead: false,
  deleted: false,
  story: { id: 100, title: 'Test Story' },
  parentId: null,
  actions: { context: `item?id=100#${id}` as Href, reply: `reply?id=${id}` as Href },
  ...overrides,
});

describe('extractInboxReplies', () => {
  const doc = blankDoc();

  it('collects direct replies by others to the viewer comments, skipping self-replies, deeper replies, and dead comments', () => {
    const comments: Comment[] = [
      c(1, 'me', 0, 'My top-level take on SQLite.'),
      c(2, 'alice', 1, 'Great point — WAL mode helps too!', { time: '2026-11-10T11:00:00Z' }),
      c(3, 'bob', 2, 'Replying to alice, not directly to me.', { time: '2026-11-10T11:05:00Z' }),
      c(4, 'me', 1, 'Self follow-up note.', { time: '2026-11-10T11:10:00Z' }),
      c(5, 'carol', 2, 'Direct reply to my follow-up!', { time: '2026-11-10T12:00:00Z' }),
      c(6, 'troll', 1, 'Dead reply', { dead: true }),
    ];

    const replies = extractInboxReplies(comments, 'me', doc);
    expect(replies.map((r) => r.id)).toEqual([5, 2]);
    expect(replies[0]).toMatchObject({
      id: 5,
      by: 'carol',
      parentId: 4,
      parentExcerpt: 'Self follow-up note.',
      excerpt: 'Direct reply to my follow-up!',
      href: 'item?id=100#5',
      replyHref: 'reply?id=5',
      storyId: 100,
      storyTitle: 'Test Story',
    });
    expect(replies[1]).toMatchObject({ id: 2, by: 'alice', parentId: 1 });
  });

  it('extracts replies from the captured dang threads fixture', () => {
    const html = readFileSync(join(import.meta.dirname, '..', 'fixtures', 'threads.html'), 'utf8');
    const page = parsePage(parseHTML(html).document as unknown as Document, new URL('https://news.ycombinator.com/threads?id=dang'));
    if (page.kind !== 'comments') throw new Error('expected comments');
    const replies = extractInboxReplies(page.comments, 'dang', doc);
    expect(replies.length).toBeGreaterThan(0);
    for (const r of replies) {
      expect(r.by).not.toBe('dang');
      expect(r.href).toMatch(/^item\?id=/);
    }
  });
});

describe('inbox store lifecycle', () => {
  const doc = blankDoc();
  const initial = extractInboxReplies(
    [c(1, 'me', 0, 'First'), c(2, 'alice', 1, 'Old reply', { time: '2026-11-10T10:00:00Z' })],
    'me',
    doc,
  );
  const later = extractInboxReplies(
    [
      c(1, 'me', 0, 'First'),
      c(2, 'alice', 1, 'Old reply', { time: '2026-11-10T10:00:00Z' }),
      c(3, 'bob', 1, 'Brand new reply!', { time: '2026-11-10T11:00:00Z' }),
    ],
    'me',
    doc,
  );

  it('seeds first sync as read, flags subsequent new replies as unread, and persists across backup/restore', () => {
    let s = syncInbox(defaultState(), 'me', initial, 1000);
    expect(s.inbox.seeded).toBe(true);
    expect(s.inbox.items).toHaveLength(1);
    expect(unreadReplies(s.inbox, 'me')).toHaveLength(0);

    s = syncInbox(s, 'me', later, 2000);
    expect(unreadReplies(s.inbox, 'me').map((r) => r.id)).toEqual([3]);

    // Older backups without inbox parse safely; full state round-trips cleanly.
    expect(parseBackup(JSON.stringify(s)).inbox).toEqual(s.inbox);
    expect(parseState({ version: 1, settings: {} }).inbox.items).toEqual([]);

    s = markRepliesRead(s, [3]);
    expect(unreadReplies(s.inbox, 'me')).toHaveLength(0);

    // Switching accounts resets unread calculation and re-seeds cleanly.
    s = syncInbox(s, 'other', later, 3000);
    expect(unreadReplies(s.inbox, 'other')).toHaveLength(0);
    expect(unreadReplies(s.inbox, 'me')).toHaveLength(0);

    s = markAllRepliesRead(s);
    expect(unreadReplies(s.inbox, 'other')).toHaveLength(0);
  });
});
