import { describe, expect, it } from 'vitest';
import type { Comment } from '../src/hn/types';
import { applyThreadFilter, stepFilterMatch, threadFilterCounts } from '../src/ui/threadFilters';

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
