/**
 * Pure extraction, normalization, classification, and Markdown formatting of links mentioned in an HN thread.
 * Parses comment HTML inertly inside a <template> element so nothing executes and tests run under linkedom.
 */

import type { Comment } from '../hn/types';

export type LinkKind = 'code' | 'paper' | 'archive' | 'hn' | 'wiki' | 'video' | 'web';

export type LinkMention = {
  /** Comment id where this link appeared, or null when it came from the story's own text. */
  commentId: number | null;
  by: string;
  ageText: string;
  isOp: boolean;
  /** Surrounding sentence/paragraph with the raw URL elided, or '' when the comment was only the link. */
  snippet: string;
};

export type ThreadLink = {
  /** Normalized deduplication key. */
  key: string;
  /** Clickable URL (prefers https when seen in both schemes). */
  url: string;
  /** Hostname without a leading "www.". */
  host: string;
  /** Short, human-readable title derived purely from the URL. */
  label: string;
  kind: LinkKind;
  /** Specific badge label when known (GitHub, arXiv, PDF, Archive, Wikipedia, HN, Video, Section). */
  kindLabel: string | null;
  mentions: LinkMention[];
  hasOp: boolean;
  /** Order of first appearance in the thread. */
  firstIndex: number;
};

export type ExtractOptions = {
  op?: string | null;
  storyUrl?: string | null;
  storyId?: number;
  rootText?: string | null;
  rootAge?: string;
};

const HN_ORIGIN = 'https://news.ycombinator.com';

const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'si',
  'ref',
  'ref_src',
  'ref_url',
  's',
  't',
]);

const isTrackingParam = (name: string) => {
  const lower = name.toLowerCase();
  return lower.startsWith('utm_') || TRACKING_PARAMS.has(lower);
};

const stripWww = (host: string) => host.toLowerCase().replace(/^www\./, '');

const safeDecode = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export type NormalizedUrl = {
  /** Deduplication key (scheme-less, tracking params stripped, sorted query, optional fragment). */
  key: string;
  /** Key without hash fragment, used to detect links back to the story's own article. */
  baseKey: string;
  /** Clickable URL with tracking params removed. */
  url: string;
  host: string;
  parsed: URL;
};

/** Parse and normalize an http(s) or HN-relative URL for deduplication. Returns null for non-http links. */
export const normalizeUrl = (raw: string): NormalizedUrl | null => {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  let parsed: URL;
  try {
    parsed = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? new URL(trimmed) : new URL(trimmed, `${HN_ORIGIN}/`);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  const clean = new URL(parsed.href);
  // Use forEach rather than .keys()/.entries(): Firefox's content-script Xray wrappers expose
  // URLSearchParams iterators without a sandbox Symbol.iterator, throwing "is not iterable".
  const drop: string[] = [];
  clean.searchParams.forEach((_, k) => {
    if (isTrackingParam(k)) drop.push(k);
  });
  for (const k of drop) clean.searchParams.delete(k);

  const host = stripWww(clean.hostname);
  const port = clean.port ? `:${clean.port}` : '';
  const path = clean.pathname.replace(/\/+$/, '') || '/';
  const params: Array<[string, string]> = [];
  clean.searchParams.forEach((v, k) => {
    params.push([k, v]);
  });
  params.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  let query = '';
  if (params.length > 0) {
    const sorted = new URLSearchParams();
    for (const [k, v] of params) sorted.append(k, v);
    query = `?${sorted.toString()}`;
  }
  const hash = clean.hash && clean.hash !== '#' ? clean.hash : '';

  const baseKey = `${host}${port}${path}${query}`;
  // Preserve fragments for Wikipedia sections, GitHub line anchors, and article sections, drop bare '#'.
  const key = `${baseKey}${hash}`;
  return { key, baseKey, url: clean.href, host, parsed: clean };
};

const CODE_HOSTS: Record<string, string> = {
  'github.com': 'GitHub',
  'gist.github.com': 'GitHub Gist',
  'gitlab.com': 'GitLab',
  'codeberg.org': 'Codeberg',
  'sr.ht': 'SourceHut',
  'git.sr.ht': 'SourceHut',
  'bitbucket.org': 'Bitbucket',
};

const ARCHIVE_HOSTS = new Set([
  'archive.is',
  'archive.ph',
  'archive.today',
  'archive.md',
  'archive.vn',
  'archive.li',
  'archive.fo',
  'web.archive.org',
  'webcache.googleusercontent.com',
]);

const PAPER_HOSTS: Record<string, string> = {
  'arxiv.org': 'arXiv',
  'ar5iv.labs.arxiv.org': 'arXiv',
  'doi.org': 'Paper',
  'dl.acm.org': 'Paper',
  'ieeexplore.ieee.org': 'Paper',
  'semanticscholar.org': 'Paper',
  'openreview.net': 'Paper',
  'biorxiv.org': 'Paper',
  'medrxiv.org': 'Paper',
  'pubmed.ncbi.nlm.nih.gov': 'Paper',
  'papers.ssrn.com': 'Paper',
  'scholar.google.com': 'Paper',
};

const VIDEO_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'youtu.be', 'vimeo.com', 'twitch.tv', 'peertube.tv']);

const truncate = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

const compactPathLabel = (host: string, u: URL): string => {
  const path = safeDecode(u.pathname).replace(/\/+$/, '');
  const hash = u.hash && u.hash !== '#' ? safeDecode(u.hash) : '';
  const tail = `${path}${hash}`;
  if (!tail || tail === '/') return host;
  return truncate(`${host}${tail}`, 72);
};

export const classifyUrl = (
  n: NormalizedUrl,
  storyBaseKey: string | null,
): { kind: LinkKind; kindLabel: string | null; label: string } => {
  const { host, parsed: u } = n;
  const segments = u.pathname.split('/').filter(Boolean);

  // Deep link into a specific section of the story's own article.
  if (storyBaseKey && n.baseKey === storyBaseKey && u.hash && u.hash !== '#') {
    const section = safeDecode(u.hash.slice(1)).replace(/[-_]+/g, ' ').trim();
    return { kind: 'web', kindLabel: 'Section', label: section ? `#${truncate(section, 60)}` : compactPathLabel(host, u) };
  }

  // Archive / paywall mirrors.
  if (ARCHIVE_HOSTS.has(host)) {
    if (host === 'web.archive.org') {
      const m = /^\/web\/[^/]+\/(https?:\/\/.+)$/.exec(u.pathname + u.search);
      if (m) {
        const inner = normalizeUrl(m[1]!);
        if (inner) return { kind: 'archive', kindLabel: 'Archive', label: compactPathLabel(inner.host, inner.parsed) };
      }
    }
    return { kind: 'archive', kindLabel: 'Archive', label: compactPathLabel(host, u) };
  }

  // Hacker News threads / items.
  if (host === 'news.ycombinator.com') {
    const id = u.searchParams.get('id');
    if (u.pathname === '/item' && id) return { kind: 'hn', kindLabel: 'HN', label: `HN discussion #${id}` };
    if (u.pathname === '/user' && id) return { kind: 'hn', kindLabel: 'HN', label: `HN user ${id}` };
    return { kind: 'hn', kindLabel: 'HN', label: compactPathLabel(host, u) };
  }

  // Wikipedia articles: decode the slug into a readable title.
  if (host.endsWith('.wikipedia.org') && segments[0] === 'wiki' && segments[1]) {
    const title = safeDecode(segments.slice(1).join('/')).replace(/_/g, ' ');
    const hash = u.hash && u.hash !== '#' ? ` — ${safeDecode(u.hash.slice(1)).replace(/_/g, ' ')}` : '';
    return { kind: 'wiki', kindLabel: 'Wikipedia', label: truncate(`${title}${hash}`, 72) };
  }

  // Code repositories.
  const codeLabel = CODE_HOSTS[host];
  if (codeLabel) {
    if (segments.length >= 2 && host !== 'gist.github.com') {
      const repo = `${segments[0]}/${segments[1]}`;
      if ((segments[2] === 'issues' || segments[2] === 'pull' || segments[2] === 'discussions') && segments[3]) {
        return { kind: 'code', kindLabel: codeLabel, label: `${repo} #${segments[3]}` };
      }
      if (segments[2] === 'releases' && segments[3] === 'tag' && segments[4]) {
        return { kind: 'code', kindLabel: codeLabel, label: `${repo} ${safeDecode(segments[4])}` };
      }
      return { kind: 'code', kindLabel: codeLabel, label: truncate(segments.length > 2 ? `${repo}/${safeDecode(segments.slice(2).join('/'))}` : repo, 72) };
    }
    return { kind: 'code', kindLabel: codeLabel, label: compactPathLabel(host, u) };
  }

  // Papers & PDFs.
  const paperLabel = PAPER_HOSTS[host];
  if (paperLabel) {
    if (host === 'arxiv.org' && segments.length >= 2) {
      return { kind: 'paper', kindLabel: 'arXiv', label: `arXiv:${segments.slice(1).join('/').replace(/\.pdf$/i, '')}` };
    }
    return { kind: 'paper', kindLabel: paperLabel, label: compactPathLabel(host, u) };
  }
  if (/\.pdf$/i.test(u.pathname)) {
    const file = safeDecode(segments.at(-1) ?? '');
    return { kind: 'paper', kindLabel: 'PDF', label: file ? truncate(`${host} · ${file}`, 72) : compactPathLabel(host, u) };
  }

  // Video.
  if (VIDEO_HOSTS.has(host)) {
    return { kind: 'video', kindLabel: 'Video', label: compactPathLabel(host, u) };
  }

  return { kind: 'web', kindLabel: null, label: compactPathLabel(host, u) };
};

const BLOCKS = new Set(['P', 'PRE', 'DIV', 'UL', 'OL', 'BLOCKQUOTE', 'TABLE']);
const isBlock = (n: Node): boolean => n.nodeType === 1 && BLOCKS.has(n.nodeName);

/** Collect the nodes belonging to the paragraph containing `anchor` (handles HN's bare first paragraph too). */
const paragraphNodes = (root: DocumentFragment, anchor: Element): Node[] => {
  let block: Element | null = anchor.parentElement;
  while (block && !isBlock(block)) block = block.parentElement;
  if (block) return [block];
  // Bare leading inline nodes before the first block element.
  const nodes: Node[] = [];
  for (const child of Array.from(root.childNodes)) {
    if (isBlock(child)) break;
    nodes.push(child);
  }
  return nodes;
};

/**
 * Render the paragraph around `anchor` to plain text, replacing the anchor itself with a sentinel so we can
 * crop cleanly around where the link appeared without repeating the raw URL in the snippet.
 */
const SENTINEL = '\uE000';

const textWithSentinel = (node: Node, target: Element): string => {
  if (node === target) return SENTINEL;
  if (node.nodeType === 3) return (node as Text).data;
  if (node.nodeType === 1) {
    const el = node as Element;
    // Strip other raw URL links only if they look like bare URLs; keep ordinary text.
    return Array.from(el.childNodes, (c) => textWithSentinel(c, target)).join('');
  }
  return '';
};

const cleanSnippetEdges = (s: string): string =>
  s
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/^[\s:–—-]+/, '')
    .replace(/[\s:–—-]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Extract a concise context snippet from the paragraph surrounding `anchor`. */
export const extractSnippet = (root: DocumentFragment, anchor: Element, max = 140): string => {
  const nodes = paragraphNodes(root, anchor);
  const raw = nodes.map((n) => textWithSentinel(n, anchor)).join(' ');
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  const idx = collapsed.indexOf(SENTINEL);
  if (idx === -1) return '';

  const before = cleanSnippetEdges(collapsed.slice(0, idx));
  const after = cleanSnippetEdges(collapsed.slice(idx + 1));
  const joined = before && after ? `${before} — ${after}` : before || after;
  if (!joined) return '';
  if (joined.length <= max) return joined;

  // Prefer keeping text adjacent to where the link appeared.
  if (before.length >= max * 0.65) {
    const start = Math.max(0, before.length - max);
    const slice = before.slice(start);
    const wordStart = start > 0 ? slice.indexOf(' ') : -1;
    const trimmed = wordStart > 0 && wordStart < 24 ? slice.slice(wordStart + 1) : slice;
    return `${start > 0 ? '…' : ''}${trimmed.trim()}`;
  }
  const cut = joined.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, '')}…`;
};

const extractFromHtml = (
  html: string,
  doc: Document,
  source: { commentId: number | null; by: string; ageText: string; isOp: boolean },
  storyBaseKey: string | null,
  storyId: number | undefined,
  byKey: Map<string, ThreadLink>,
  order: { next: number },
) => {
  const tpl = doc.createElement('template');
  tpl.innerHTML = html;
  const frag = tpl.content;
  const seenInComment = new Set<string>();

  for (const a of Array.from(frag.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href');
    if (!href) continue;
    const norm = normalizeUrl(href);
    if (!norm) continue;

    // Skip exact re-links to the story's own URL (keep #section deep links) and self-links to the current HN item.
    if (storyBaseKey && norm.baseKey === storyBaseKey && !norm.parsed.hash) continue;
    if (
      storyId !== undefined &&
      norm.host === 'news.ycombinator.com' &&
      norm.parsed.pathname === '/item' &&
      Number(norm.parsed.searchParams.get('id')) === storyId
    ) {
      continue;
    }

    if (seenInComment.has(norm.key)) continue;
    seenInComment.add(norm.key);

    const snippet = extractSnippet(frag, a);
    const mention: LinkMention = {
      commentId: source.commentId,
      by: source.by,
      ageText: source.ageText,
      isOp: source.isOp,
      snippet,
    };

    const existing = byKey.get(norm.key);
    if (existing) {
      // Upgrade http -> https if a later mention uses https.
      if (existing.url.startsWith('http://') && norm.url.startsWith('https://')) existing.url = norm.url;
      existing.mentions.push(mention);
      if (source.isOp) existing.hasOp = true;
    } else {
      const { kind, kindLabel, label } = classifyUrl(norm, storyBaseKey);
      byKey.set(norm.key, {
        key: norm.key,
        url: norm.url,
        host: norm.host,
        label,
        kind,
        kindLabel,
        mentions: [mention],
        hasOp: source.isOp,
        firstIndex: order.next++,
      });
    }
  }
};

/** Extract, deduplicate, and classify all outbound links from a thread's comments (and optional Ask/Show story text). */
export const extractThreadLinks = (comments: readonly Comment[], doc: Document, options: ExtractOptions = {}): ThreadLink[] => {
  const op = options.op ?? null;
  const storyNorm = options.storyUrl ? normalizeUrl(options.storyUrl) : null;
  const storyBaseKey = storyNorm?.baseKey ?? null;
  const byKey = new Map<string, ThreadLink>();
  const order = { next: 0 };

  if (options.rootText && op) {
    extractFromHtml(
      options.rootText,
      doc,
      { commentId: null, by: op, ageText: options.rootAge ?? '', isOp: true },
      storyBaseKey,
      options.storyId,
      byKey,
      order,
    );
  }

  for (const c of comments) {
    if (c.dead || c.deleted || !c.html || !c.html.includes('<a')) continue;
    extractFromHtml(
      c.html,
      doc,
      { commentId: c.id, by: c.by, ageText: c.ageText, isOp: op !== null && c.by === op },
      storyBaseKey,
      options.storyId,
      byKey,
      order,
    );
  }

  return [...byKey.values()];
};

export type LinkSort = 'cited' | 'order';

/** Sort extracted links by citation count (ties broken by OP, then thread order) or strictly by thread order. */
export const sortThreadLinks = (links: readonly ThreadLink[], sort: LinkSort): ThreadLink[] => {
  const out = [...links];
  if (sort === 'order') return out.sort((a, b) => a.firstIndex - b.firstIndex);
  return out.sort(
    (a, b) =>
      b.mentions.length - a.mentions.length ||
      Number(b.hasOp) - Number(a.hasOp) ||
      a.firstIndex - b.firstIndex,
  );
};

/** Format links as a clean Markdown reading list suitable for Obsidian, Notion, or plain notes. */
export const formatLinksMarkdown = (links: readonly ThreadLink[], storyTitle?: string, storyId?: number): string => {
  const lines: string[] = [];
  if (storyTitle) {
    const header = storyId ? `[${storyTitle}](${HN_ORIGIN}/item?id=${storyId})` : storyTitle;
    lines.push(`# Links from ${header}`, '');
  }
  for (const link of links) {
    const count = link.mentions.length > 1 ? ` _(cited ${link.mentions.length}×)_` : '';
    const first = link.mentions.find((m) => m.snippet) ?? link.mentions[0]!;
    const via = first.commentId
      ? `[${first.by}](${HN_ORIGIN}/item?id=${first.commentId})`
      : first.by;
    const context = first.snippet ? ` — ${first.snippet}` : '';
    lines.push(`- [${link.label}](${link.url})${count}${context} (via ${via})`);
  }
  return lines.join('\n');
};
