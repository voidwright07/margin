import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { parsePage } from '../src/hn/registry';
import type { Comment } from '../src/hn/types';
import { ancestorIds } from '../src/ui/Thread';
import { classifyUrl, extractThreadLinks, formatLinksMarkdown, normalizeUrl, sortThreadLinks } from '../src/ui/threadLinks';

const blankDoc = () => parseHTML('<html><body></body></html>').document as unknown as Document;

const makeComment = (id: number, html: string, overrides: Partial<Comment> = {}): Comment => ({
  type: 'comment',
  id,
  by: 'alice',
  time: '2026-11-10T10:00:00',
  ageText: '2 hours ago',
  html,
  depth: 0,
  dead: false,
  deleted: false,
  story: null,
  parentId: null,
  actions: {},
  ...overrides,
});

describe('normalizeUrl', () => {
  it('strips tracking params, www, trailing slash, and scheme differences for deduplication', () => {
    const a = normalizeUrl('http://www.example.com/post/?utm_source=hn&b=2&a=1&fbclid=xyz');
    const b = normalizeUrl('https://example.com/post?a=1&b=2');
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(a!.key).toBe(b!.key);
    expect(a!.url).toBe('http://www.example.com/post/?b=2&a=1');
  });

  it('rejects non-http protocols and bare fragments', () => {
    expect(normalizeUrl('mailto:test@example.com')).toBeNull();
    expect(normalizeUrl('javascript:void(0)')).toBeNull();
    expect(normalizeUrl('#section')).toBeNull();
  });

  it('resolves HN-relative item links against news.ycombinator.com', () => {
    const n = normalizeUrl('item?id=12345');
    expect(n?.host).toBe('news.ycombinator.com');
    expect(n?.url).toBe('https://news.ycombinator.com/item?id=12345');
  });

  it('does not rely on URLSearchParams iterators (Firefox content-script Xray safety)', () => {
    const proto = URLSearchParams.prototype;
    const origKeys = proto.keys;
    const origEntries = proto.entries;
    const origValues = proto.values;
    const origIter = proto[Symbol.iterator];
    const notIterable = () => ({}) as ReturnType<typeof origKeys>;
    proto.keys = notIterable;
    proto.entries = notIterable as unknown as typeof origEntries;
    proto.values = notIterable as unknown as typeof origValues;
    proto[Symbol.iterator] = notIterable as unknown as typeof origIter;
    try {
      const n = normalizeUrl('https://www.example.com/path/?utm_source=hn&z=2&a=1&fbclid=x#top');
      expect(n?.key).toBe('example.com/path?a=1&z=2#top');
      expect(n?.baseKey).toBe('example.com/path?a=1&z=2');
      expect(n?.url).toBe('https://www.example.com/path/?z=2&a=1#top');
    } finally {
      proto.keys = origKeys;
      proto.entries = origEntries;
      proto.values = origValues;
      proto[Symbol.iterator] = origIter;
    }
  });
});

describe('classifyUrl', () => {
  it('produces readable labels for GitHub, Wikipedia, arXiv, PDF, Archive, and HN threads', () => {
    expect(classifyUrl(normalizeUrl('https://github.com/sqlite/sqlite/issues/42')!, null)).toEqual({
      kind: 'code',
      kindLabel: 'GitHub',
      label: 'sqlite/sqlite #42',
    });
    expect(classifyUrl(normalizeUrl('https://en.wikipedia.org/wiki/Dining_philosophers_problem#Resource_hierarchy')!, null)).toEqual({
      kind: 'wiki',
      kindLabel: 'Wikipedia',
      label: 'Dining philosophers problem — Resource hierarchy',
    });
    expect(classifyUrl(normalizeUrl('https://arxiv.org/abs/2401.12345')!, null)).toEqual({
      kind: 'paper',
      kindLabel: 'arXiv',
      label: 'arXiv:2401.12345',
    });
    expect(classifyUrl(normalizeUrl('https://example.org/papers/raft.pdf')!, null)).toEqual({
      kind: 'paper',
      kindLabel: 'PDF',
      label: 'example.org · raft.pdf',
    });
    expect(classifyUrl(normalizeUrl('https://web.archive.org/web/20260101000000/https://example.com/article')!, null)).toEqual({
      kind: 'archive',
      kindLabel: 'Archive',
      label: 'example.com/article',
    });
    expect(classifyUrl(normalizeUrl('https://news.ycombinator.com/item?id=99999')!, null)).toEqual({
      kind: 'hn',
      kindLabel: 'HN',
      label: 'HN discussion #99999',
    });
  });

  it('labels fragments into the story article as Section', () => {
    const storyBase = normalizeUrl('https://example.com/blog/post')!.baseKey;
    expect(classifyUrl(normalizeUrl('https://example.com/blog/post#benchmarks')!, storyBase)).toEqual({
      kind: 'web',
      kindLabel: 'Section',
      label: '#benchmarks',
    });
  });
});

describe('extractThreadLinks', () => {
  const doc = blankDoc();

  it('deduplicates across comments, prefers https, reads full href, and captures surrounding context', () => {
    const comments = [
      makeComment(1, 'We switched to this last year: <a href="http://www.github.com/oven-sh/bun/?utm_source=hn">http://www.github.com/oven-sh/...</a> and cut build times.', { by: 'alice' }),
      makeComment(2, '<p>Intro paragraph.</p><p>Second vote for <a href="https://github.com/oven-sh/bun">https://github.com/oven-sh/bun</a> here!</p>', { by: 'bob' }),
      makeComment(3, 'Dead comment <a href="https://dead.example.com">link</a>', { dead: true }),
      makeComment(4, 'Deleted comment <a href="https://deleted.example.com">link</a>', { deleted: true }),
      makeComment(5, 'Bare link: <a href="https://archive.ph/abc12">https://archive.ph/abc12</a>', { by: 'opuser' }),
    ];

    const links = extractThreadLinks(comments, doc, { op: 'opuser', storyUrl: 'https://story.example.com/post', storyId: 100 });
    expect(links).toHaveLength(2);

    const bun = links[0]!;
    expect(bun.url).toBe('https://github.com/oven-sh/bun');
    expect(bun.label).toBe('oven-sh/bun');
    expect(bun.kind).toBe('code');
    expect(bun.mentions).toHaveLength(2);
    expect(bun.mentions[0]!.snippet).toBe('We switched to this last year — and cut build times.');
    expect(bun.mentions[1]!.snippet).toBe('Second vote for — here!');

    const arch = links[1]!;
    expect(arch.kind).toBe('archive');
    expect(arch.hasOp).toBe(true);
    expect(arch.mentions[0]!.snippet).toBe('Bare link');
  });

  it('skips exact re-links to the story URL and self-links to the current HN item, but keeps article sections', () => {
    const comments = [
      makeComment(1, 'Re-link <a href="https://story.example.com/post?utm_medium=x">story</a> and <a href="https://news.ycombinator.com/item?id=100">self</a>'),
      makeComment(2, 'Look at <a href="https://story.example.com/post#results">results</a>'),
    ];
    const links = extractThreadLinks(comments, doc, { storyUrl: 'https://story.example.com/post', storyId: 100 });
    expect(links).toHaveLength(1);
    expect(links[0]!.kindLabel).toBe('Section');
    expect(links[0]!.label).toBe('#results');
  });

  it('extracts links from real captured HN item fixture', () => {
    const html = readFileSync(join(import.meta.dirname, '..', 'fixtures', 'item.html'), 'utf8');
    const page = parsePage(parseHTML(html).document as unknown as Document, new URL('https://news.ycombinator.com/item?id=50442736'));
    if (page.kind !== 'item' || page.root.type !== 'story') throw new Error('expected story item');
    const links = extractThreadLinks(page.comments, doc, {
      op: page.root.by,
      storyUrl: page.root.url,
      storyId: page.root.id,
      rootText: page.root.text,
    });
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) {
      expect(l.url).toMatch(/^https?:\/\//);
      expect(l.mentions.length).toBeGreaterThan(0);
    }
  });

  it('sorts by citation count or thread order and formats Markdown cleanly', () => {
    const comments = [
      makeComment(10, 'First link <a href="https://first.example.com">x</a>'),
      makeComment(11, 'Popular <a href="https://pop.example.com">x</a>', { by: 'bob' }),
      makeComment(12, 'Popular again <a href="https://pop.example.com/">x</a>', { by: 'carol' }),
    ];
    const links = extractThreadLinks(comments, doc);
    expect(sortThreadLinks(links, 'cited').map((l) => l.host)).toEqual(['pop.example.com', 'first.example.com']);
    expect(sortThreadLinks(links, 'order').map((l) => l.host)).toEqual(['first.example.com', 'pop.example.com']);

    const md = formatLinksMarkdown(sortThreadLinks(links, 'cited'), 'Test Story', 42);
    expect(md).toContain('# Links from [Test Story](https://news.ycombinator.com/item?id=42)');
    expect(md).toContain('_(cited 2×)_');
    expect(md).toContain('(via [bob](https://news.ycombinator.com/item?id=11))');
  });
});

describe('ancestorIds', () => {
  it('returns the ancestor chain for a nested comment so jumping can uncollapse it', () => {
    const comments = [
      makeComment(1, '', { depth: 0 }),
      makeComment(2, '', { depth: 1 }),
      makeComment(3, '', { depth: 2 }),
      makeComment(4, '', { depth: 1 }),
      makeComment(5, '', { depth: 2 }),
    ];
    expect(ancestorIds(comments, 1)).toEqual([]);
    expect(ancestorIds(comments, 3)).toEqual([1, 2]);
    expect(ancestorIds(comments, 5)).toEqual([1, 4]);
    expect(ancestorIds(comments, 999)).toEqual([]);
  });
});
