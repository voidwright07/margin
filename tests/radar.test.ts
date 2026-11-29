import { describe, expect, it } from 'vitest';
import type { Comment } from '../src/hn/types';
import { defaultState, parseSettings } from '../src/store/schema';
import {
  buildRadarEntries,
  defaultJumpFilter,
  matchesRadarFilter,
  nextRadarTarget,
  radarCounts,
} from '../src/ui/radar';

const c = (id: number, overrides: Partial<Comment> = {}): Comment => ({
  type: 'comment',
  id,
  by: `user${id}`,
  time: '2026-11-10T18:00:00Z',
  ageText: '1 hour ago',
  html: 'A short comment.',
  depth: 0,
  dead: false,
  deleted: false,
  story: { id: 1, title: 'Thread' },
  parentId: null,
  actions: {},
  ...overrides,
});

describe('Thread Radar', () => {
  const comments: Comment[] = [
    c(1, { by: 'alice', html: 'Short root reply.' }),
    c(2, { by: 'author_op', depth: 1, html: 'OP answering a technical question.' }),
    c(3, { by: 'bob', depth: 2, html: 'Check <a href="https://example.org/paper.pdf">this paper</a>.' }),
    c(4, { by: 'carol', depth: 1, html: '<pre><code>const x = 1;</code></pre>' }),
    c(5, { by: 'dave', depth: 0, html: 'A'.repeat(600) }),
    c(6, { by: 'eve', depth: 1, html: 'New comment since last visit.' }),
    c(7, { by: 'frank', depth: 2, html: 'Bookmarked insight.' }),
    c(8, { by: '', deleted: true, html: '' }),
  ];

  const entries = buildRadarEntries(comments, {
    op: 'author_op',
    newIds: new Set([6]),
    savedIds: new Set([7]),
    highlightedIds: new Set(),
  });

  it('classifies OP, new, saved, signal (code/link/long), and skips deleted comments', () => {
    expect(entries.map((e) => e.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(entries.map((e) => e.kind)).toEqual(['normal', 'op', 'signal', 'signal', 'signal', 'new', 'saved']);
    expect(entries[4]!.weight).toBeGreaterThan(entries[0]!.weight);
    const counts = radarCounts(entries);
    expect(counts).toEqual({ op: 1, new: 1, signal: 3, saved: 1 });
    expect(defaultJumpFilter(counts)).toBe('op');
  });

  it('filters and cycles next/previous targets with 1-based position and wraparound', () => {
    expect(entries.filter((e) => matchesRadarFilter(e, 'signal')).map((e) => e.id)).toEqual([3, 4, 5]);
    expect(nextRadarTarget(entries, 'signal', null, 1)).toEqual({ id: 3, pos: 1, total: 3 });
    expect(nextRadarTarget(entries, 'signal', 3, 1)).toEqual({ id: 4, pos: 2, total: 3 });
    expect(nextRadarTarget(entries, 'signal', 5, 1)).toEqual({ id: 3, pos: 1, total: 3 });
    expect(nextRadarTarget(entries, 'signal', 3, -1)).toEqual({ id: 5, pos: 3, total: 3 });
    expect(nextRadarTarget(entries, 'op', null, 1)).toEqual({ id: 2, pos: 1, total: 1 });
  });

  it('defaults threadRadar setting to true and preserves explicit false', () => {
    expect(defaultState().settings.threadRadar).toBe(true);
    expect(parseSettings({}).threadRadar).toBe(true);
    expect(parseSettings({ threadRadar: false }).threadRadar).toBe(false);
  });
});
