import { describe, expect, it } from 'vitest';
import type { StoryHit } from '../src/hn/types';
import { duplicateApiUrl, matchDuplicates, parseSubmitUrl } from '../src/search/duplicates';

const hit = (id: number, url: string, overrides: Partial<StoryHit> = {}): StoryHit => ({
  type: 'story',
  id,
  title: `Story ${id}`,
  url,
  site: 'example.com',
  author: 'alice',
  points: 5,
  comments: 1,
  created: 1_700_000_000,
  text: null,
  ...overrides,
});

describe('parseSubmitUrl and duplicateApiUrl', () => {
  it('requires a complete http(s) URL with a dotted host', () => {
    expect(parseSubmitUrl('https://ex')).toBeNull();
    expect(parseSubmitUrl('ftp://example.com/a')).toBeNull();
    expect(parseSubmitUrl('example.com/post')).toBeNull();
    const norm = parseSubmitUrl('https://www.example.com/post/?utm_source=x');
    expect(norm?.baseKey).toBe('example.com/post');
    expect(duplicateApiUrl(norm!)).toBe(
      'https://hn.algolia.com/api/v1/search_by_date?query=example.com%2Fpost&tags=story&restrictSearchableAttributes=url&hitsPerPage=20',
    );
  });
});

describe('matchDuplicates', () => {
  const now = 1_760_000_000;
  const target = parseSubmitUrl('https://example.com/blog/post')!;

  it('keeps only exact normalized URL matches and ignores sibling paths', () => {
    const res = matchDuplicates(
      [
        hit(1, 'http://www.example.com/blog/post/?utm_medium=hn', { created: now - 3600, points: 12 }),
        hit(2, 'https://example.com/blog/post/part-2', { created: now - 100 }),
        hit(3, 'https://example.com/blog/post#section', { created: now - 86400 * 500, points: 2 }),
      ],
      target,
      now,
    );
    expect(res.matches.map((m) => m.id)).toEqual([1, 3]);
    expect(res.likelyRedirect).toBe(true);
  });

  it('marks old low-activity submissions as likely safe to resubmit', () => {
    const res = matchDuplicates(
      [hit(10, 'https://example.com/blog/post', { created: now - 86400 * 600, points: 2, comments: 0 })],
      target,
      now,
    );
    expect(res.matches).toHaveLength(1);
    expect(res.likelyRedirect).toBe(false);
  });
});
