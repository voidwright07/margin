import { hrefOf, intIn, text } from './dom';
import { SECTIONS, type HeadingPart, type Href, type PageMeta, type Section, type Viewer } from './types';

const parseViewer = (doc: Document): Viewer => {
  const me = doc.querySelector('#me');
  const logout = hrefOf(doc.querySelector('#logout'));
  if (!me || !logout) return null;
  return { name: text(me), karma: intIn(text(doc.querySelector('#karma'))) ?? 0, logout };
};

const isSection = (s: string): s is Section => (SECTIONS as readonly string[]).includes(s);

/** HN names every page in <html op="…">; that names the section, so the URL path is never consulted. */
const parseSection = (doc: Document): Section | null => {
  const op = doc.documentElement.getAttribute('op') ?? '';
  return isSection(op) ? op : null;
};

/** Pages outside the #hnmain frame (login errors, "Unknown." replies) put their message as leading body text. */
const parseNotice = (doc: Document): string | null => {
  if (doc.querySelector('#hnmain')) return null;
  const first = doc.body?.firstChild;
  const t = first && first.nodeType === 3 ? (first.textContent ?? '').trim() : '';
  return t || null;
};

export const parseMeta = (doc: Document, url: URL): PageMeta => ({
  viewer: doc.querySelector('#hnmain') ? parseViewer(doc) : 'unknown',
  url,
  section: parseSection(doc),
  notice: parseNotice(doc),
});

export const moreOf = (root: ParentNode): Href | null => hrefOf(root.querySelector('a.morelink'));

const BLOCK_TAGS = new Set(['DIV', 'P', 'TABLE', 'UL', 'OL']);

const collectInline = (parent: Element, parts: HeadingPart[]) => {
  for (const node of Array.from(parent.childNodes)) {
    if (node.nodeType === 3) {
      const value = node.textContent ?? '';
      if (value) parts.push({ text: value });
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    // Stop before nested block containers (e.g. front?day= puts its day/month/year nav in a child <div>).
    if (BLOCK_TAGS.has(tag)) break;
    if (tag === 'A') {
      const label = (el.textContent ?? '').trim();
      const href = hrefOf(el);
      if (label) parts.push(href ? { text: label, href } : { text: label });
      continue;
    }
    collectInline(el, parts);
  }
};

/**
 * Inline heading/blurb HN places above a list (`#bigbox > td > div`), such as the hours hint on
 * best/bestcomments, guidelines on show/jobs, or the date line on front?day=.
 */
export const parseHeading = (doc: Document): HeadingPart[] | null => {
  const div = doc.querySelector('#bigbox > td > div');
  // Favorites puts its `submissions | comments` links in this slot with no leading text; ignore link-only bars.
  const first = div?.firstChild;
  if (!div || !first || first.nodeType !== 3 || !(first.textContent ?? '').trim()) return null;

  const parts: HeadingPart[] = [];
  collectInline(div, parts);

  while (parts.length > 0 && !parts[0]!.href && !parts[0]!.text.trim()) parts.shift();
  while (parts.length > 0 && !parts[parts.length - 1]!.href && !parts[parts.length - 1]!.text.trim()) parts.pop();
  if (parts.length === 0) return null;
  if (!parts[0]!.href) parts[0] = { text: parts[0]!.text.trimStart() };
  const last = parts.length - 1;
  if (!parts[last]!.href) parts[last] = { text: parts[last]!.text.trimEnd() };
  return parts;
};

export const headingText = (parts: readonly HeadingPart[] | null): string | null =>
  parts ? parts.map((p) => p.text).join('') : null;
