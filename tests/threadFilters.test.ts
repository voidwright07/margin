import { describe, expect, it } from 'vitest';
import type { Comment } from '../src/hn/types';
import { applyThreadFilter, stepFilterMatch, surfaceOwnComments, threadFilterCounts } from '../src/ui/threadFilters';

const c = (id: number, depth = 0, overrides: Partial<Comment> = {}): Comment => ({
  type: 'comment',
  id,
  by: `user${id}`,
  time: '2026-11-10T18:00:00Z',
  ageText: '1 hour ago',
  html: 'Regular comment.',
  depth,
  dead: false,
  deleted: false,
  story: { id: 1, title: 'Thread' },
  parentId: null,
  actions: {},
  ...overrides,
});

describe('threadFilters', () => {
  const comments: Comment[] = [
    c(1, 0, { by: 'alice', html: 'Root question about SQLite.' }),
    c(2, 1, { by: 'author_op', html: 'OP reply answering Alice.' }),
    c(3, 2, { by: 'bob', html: 'Follow-up with <a href="https://sqlite.org/wal.html">WAL docs</a>.' }),
    c(4, 0, { by: 'carol', html: 'Unrelated top-level comment.' }),
    c(5, 1, { by: 'dave', html: '<pre><code>PRAGMA journal_mode=WAL;</code></pre>' }),
    c(6, 0, { by: 'eve', html: 'Bookmarked standalone takeaway.' }),
    c(7, 0, { by: '', deleted: true, html: '' }),
  ];

  const ctx = {
    op: 'author_op',
    newIds: new Set([3, 6]),
    savedIds: new Set([6]),
    highlightedIds: new Set<number>(),
  };

  it('computes accurate counts per filter category while skipping deleted comments', () => {
    expect(threadFilterCounts(comments, ctx)).toEqual({ op: 1, new: 2, code: 2, saved: 1 });
  });

  it('keeps ancestor chains intact while pruning non-matching branches', () => {
    // Filtering by OP keeps comment 1 (ancestor) + comment 2 (match), drops 3, 4, 5, 6, 7
    const opRes = applyThreadFilter(comments, 'op', ctx);
    expect(opRes.comments.map((x) => x.id)).toEqual([1, 2]);
    expect(opRes.matchedIds).toEqual([2]);

    // Filtering by Code & links keeps (1 -> 2 -> 3) and (4 -> 5), drops 6 and 7
    const codeRes = applyThreadFilter(comments, 'code', ctx);
    expect(codeRes.comments.map((x) => x.id)).toEqual([1, 2, 3, 4, 5]);
    expect(codeRes.matchedIds).toEqual([3, 5]);

    // 'all' returns the full array untouched
    const allRes = applyThreadFilter(comments, 'all', ctx);
    expect(allRes.comments).toHaveLength(7);
    expect(allRes.matchedIds).toEqual([]);
  });

  it('steps forward and backward through matches with wraparound', () => {
    expect(stepFilterMatch([3, 5, 9], null, 1)).toEqual({ id: 3, pos: 1, total: 3 });
    expect(stepFilterMatch([3, 5, 9], 3, 1)).toEqual({ id: 5, pos: 2, total: 3 });
    expect(stepFilterMatch([3, 5, 9], 9, 1)).toEqual({ id: 3, pos: 1, total: 3 });
    expect(stepFilterMatch([3, 5, 9], 3, -1)).toEqual({ id: 9, pos: 3, total: 3 });
    expect(stepFilterMatch([], null, 1)).toBeNull();
  });
});

describe('surfaceOwnComments', () => {
  it('returns the original array untouched when logged out or the user has no comments', () => {
    const list = [c(1, 0, { by: 'alice' }), c(2, 1, { by: 'bob' })];
    expect(surfaceOwnComments(list, null)).toBe(list);
    expect(surfaceOwnComments(list, 'carol')).toBe(list);
  });

  it('surfaces the user top-level subtrees to the top while keeping replies attached and order stable', () => {
    const list = [
      c(1, 0, { by: 'alice' }),
      c(2, 1, { by: 'bob' }),
      c(3, 0, { by: 'me' }),
      c(4, 1, { by: 'carol' }),
      c(5, 0, { by: 'dave' }),
      c(6, 0, { by: 'me' }),
    ];
    expect(surfaceOwnComments(list, 'me').map((x) => x.id)).toEqual([3, 4, 6, 1, 2, 5]);
  });

  it('surfaces threads containing nested replies by the user and lifts their reply among siblings', () => {
    const list = [
      c(1, 0, { by: 'alice' }),
      c(2, 1, { by: 'bob' }),
      c(3, 0, { by: 'carol' }),
      c(4, 1, { by: 'dave' }),
      c(5, 1, { by: 'me' }),
      c(6, 2, { by: 'eve' }),
      c(7, 0, { by: 'me' }),
    ];
    // Top-level order: own root (7), then thread containing own reply (3), then other (1).
    // Inside (3): own reply subtree (5 -> 6) moves ahead of sibling (4).
    expect(surfaceOwnComments(list, 'me').map((x) => x.id)).toEqual([7, 3, 5, 6, 4, 1, 2]);
  });

  it('ignores deleted comments even if author text matches', () => {
    const list = [
      c(1, 0, { by: 'alice' }),
      c(2, 0, { by: 'me', deleted: true, html: '' }),
    ];
    expect(surfaceOwnComments(list, 'me')).toBe(list);
  });

  it('keeps in-place inline replies under their parent without hoisting ancestor threads', () => {
    const list = [
      c(1, 0, { by: 'alice' }),
      c(2, 1, { by: 'bob' }),
      c(3, 0, { by: 'carol' }),
      c(4, 1, { by: 'dave' }),
      c(5, 1, { by: 'eve' }),
      c(6, 2, { by: 'frank' }),
      c(7, 2, { by: 'me' }), // older reply by me under eve
      c(8, 3, { by: 'grace' }),
      c(9, 2, { by: 'me' }), // brand-new inline reply under eve (in-place)
    ];
    // Without older comment 7, thread 3 stays below thread 1, eve stays below dave,
    // and the fresh inline reply 9 lands immediately beneath eve ahead of frank.
    const noOlder = list.filter((x) => x.id !== 7 && x.id !== 8);
    expect(surfaceOwnComments(noOlder, 'me', new Set([9])).map((x) => x.id)).toEqual([1, 2, 3, 4, 5, 9, 6]);

    // When an older reply (7) already existed, 9 still lands immediately beneath eve ahead of 7's subtree.
    expect(surfaceOwnComments(list, 'me', new Set([9])).map((x) => x.id)).toEqual([3, 5, 9, 7, 8, 6, 4, 1, 2]);
  });

  it('keeps pinned session replies visible under active filters without polluting matchedIds', () => {
    const list = [
      c(1, 0, { by: 'alice' }),
      c(2, 1, { by: 'author_op' }),
      c(3, 2, { by: 'me' }),
      c(4, 0, { by: 'bob' }),
    ];
    const res = applyThreadFilter(list, 'op', {
      op: 'author_op',
      newIds: new Set(),
      savedIds: new Set(),
      highlightedIds: new Set(),
      pinnedIds: new Set([3]),
    });
    expect(res.comments.map((x) => x.id)).toEqual([1, 2, 3]);
    expect(res.matchedIds).toEqual([2]);
  });
});
