/**
 * Pure URL normalization, Algolia query builder, and exact duplicate matcher for the `/submit` pre-check.
 */

import type { CommentHit, StoryHit } from '../hn/types';
import { normalizeUrl, type NormalizedUrl } from '../ui/threadLinks';
import { ALGOLIA_API } from './query';

const YEAR_SECONDS = 365 * 24 * 60 * 60;

/** Accept only complete http(s) URLs with a real dotted host (avoids firing while typing "https://ex"). */
export const parseSubmitUrl = (raw: string): NormalizedUrl | null => {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  const norm = normalizeUrl(trimmed);
  if (!norm || !norm.host.includes('.') || norm.host.endsWith('.')) return null;
  return norm;
};

/** Algolia search_by_date request restricted to story URLs for a normalized URL. */
export const duplicateApiUrl = (norm: NormalizedUrl): string => {
  const url = new URL('search_by_date', ALGOLIA_API);
  url.searchParams.set('query', norm.baseKey);
  url.searchParams.set('tags', 'story');
  url.searchParams.set('restrictSearchableAttributes', 'url');
  url.searchParams.set('hitsPerPage', '20');
  return url.href;
};

export type DuplicateCheckResult = {
  matches: StoryHit[];
  /** True when an existing thread is recent (<1 yr) or had notable engagement, so HN will likely redirect. */
  likelyRedirect: boolean;
};

/** Filter Algolia hits strictly to stories whose normalized URL matches `target.baseKey`. */
export const matchDuplicates = (
  hits: ReadonlyArray<StoryHit | CommentHit>,
  target: NormalizedUrl,
  nowSeconds = Math.floor(Date.now() / 1000),
): DuplicateCheckResult => {
  const seen = new Set<number>();
  const matches: StoryHit[] = [];

  for (const hit of hits) {
    if (hit.type !== 'story' || !hit.url || seen.has(hit.id)) continue;
    const norm = normalizeUrl(hit.url);
    if (!norm || norm.baseKey !== target.baseKey) continue;
    seen.add(hit.id);
    matches.push(hit);
  }

  matches.sort((a, b) => b.created - a.created);

  const likelyRedirect = matches.some(
    (m) => nowSeconds - m.created < YEAR_SECONDS || (m.points ?? 0) >= 30 || (m.comments ?? 0) >= 10,
  );

  return { matches, likelyRedirect };
};
