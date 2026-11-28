/**
 * Transforms on HN's already-rendered comment HTML. HN writes the first paragraph as bare inline nodes and
 * each later one as a <p>, and renders `> quote` as an ordinary paragraph that starts with "&gt;".
 */

const BLOCKS = new Set(['P', 'PRE', 'DIV', 'UL', 'OL', 'BLOCKQUOTE', 'TABLE']);

const isBlock = (n: Node): n is Element => n.nodeType === 1 && BLOCKS.has(n.nodeName);

const startsWithQuote = (nodes: Node[]): boolean => nodes.map((n) => n.textContent ?? '').join('').trimStart().startsWith('>');

/** Wrap the leading run of `>` and whitespace in a span, so the bar can replace it while the text stays intact. */
const wrapMarker = (p: Element) => {
  const doc = p.ownerDocument;
  const walker = doc.createTreeWalker(p, 4 /* NodeFilter.SHOW_TEXT */);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  for (const t of texts) {
    const len = /^[\s>]*/.exec(t.data)![0].length;
    if (len === 0) return;
    const mark = doc.createElement('span');
    mark.className = 'mg-quote-mark';
    mark.textContent = t.data.slice(0, len);
    t.parentNode!.insertBefore(mark, t);
    if (len === t.data.length) {
      t.parentNode!.removeChild(t);
    } else {
      t.data = t.data.slice(len);
      return;
    }
  }
};

const markQuote = (p: Element) => {
  p.classList.add('mg-quote');
  wrapMarker(p);
};

/**
 * Turn paragraphs whose text starts with ">" into quote blocks. Only top-level paragraphs are considered,
 * so <pre> blocks and their contents are never touched.
 */
export const markQuotes = (root: Element): void => {
  const doc = root.ownerDocument;
  let run: Node[] = [];
  const flush = () => {
    if (run.length > 0 && startsWithQuote(run)) {
      const p = doc.createElement('p');
      root.insertBefore(p, run[0]!);
      for (const n of run) p.appendChild(n);
      markQuote(p);
    }
    run = [];
  };
  for (const node of Array.from(root.childNodes)) {
    if (!isBlock(node)) {
      run.push(node);
      continue;
    }
    flush();
    if (node.nodeName === 'P' && !node.querySelector('pre') && startsWithQuote([node])) markQuote(node);
  }
  flush();
};

const hasAncestor = (node: Node, selector: string): boolean => {
  let cur: Node | null = node.parentNode;
  while (cur && cur.nodeType === 1) {
    if ((cur as Element).matches(selector)) return true;
    cur = cur.parentNode;
  }
  return false;
};

const INLINE_CODE_RE = /`([^`\n]{1,120})`/g;

/**
 * Style single-backtick `inline code` spans outside <pre>, <code>, and <a>. Keeps the literal backticks in
 * hidden `.mg-icode-tick` spans so `root.textContent` stays identical for highlights and copy.
 */
export const markInlineCode = (root: Element): void => {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (!t.data.includes('`')) continue;
    if (hasAncestor(t, 'pre, code, a, .mg-quote-mark')) continue;
    texts.push(t);
  }

  for (const t of texts) {
    const raw = t.data;
    const frag = doc.createDocumentFragment();
    let last = 0;
    let changed = false;

    for (const m of raw.matchAll(INLINE_CODE_RE)) {
      const inner = m[1]!;
      if (!/\S/.test(inner)) continue;
      const start = m.index!;
      if (start > last) frag.appendChild(doc.createTextNode(raw.slice(last, start)));

      const open = doc.createElement('span');
      open.className = 'mg-icode-tick';
      open.textContent = '`';
      const code = doc.createElement('code');
      code.className = 'mg-icode';
      code.textContent = inner;
      const close = doc.createElement('span');
      close.className = 'mg-icode-tick';
      close.textContent = '`';

      frag.appendChild(open);
      frag.appendChild(code);
      frag.appendChild(close);
      last = start + m[0].length;
      changed = true;
    }

    if (!changed) continue;
    if (last < raw.length) frag.appendChild(doc.createTextNode(raw.slice(last)));
    t.parentNode!.replaceChild(frag, t);
  }
};

const FN_DEF_RE = /^\s*\[(\d{1,2})\](?:\s*[:–—-]\s*|\s+)(.+)/;
const FN_REF_RE = /\[(\d{1,2})\]/g;

/**
 * Turn inline `[1]` references into clickable links when the same comment defines `[1] ...` in a later
 * paragraph. If the definition contains a URL, clicking opens that URL; otherwise it jumps to the footnote.
 */
export const markFootnotes = (root: Element): void => {
  const doc = root.ownerDocument;
  const defs = new Map<string, { el: Element; href: string | null; preview: string }>();

  for (const p of Array.from(root.querySelectorAll('p'))) {
    if (p.querySelector('pre')) continue;
    const m = FN_DEF_RE.exec(p.textContent ?? '');
    if (!m) continue;
    const num = m[1]!;
    if (defs.has(num)) continue;
    const a = p.querySelector('a[href]');
    const href = a?.getAttribute('href') ?? null;
    const safeHref = href && /^https?:\/\//i.test(href) ? href : null;
    const preview = m[2]!.replace(/\s+/g, ' ').trim().slice(0, 140);
    p.setAttribute('data-mg-fn-def', num);
    defs.set(num, { el: p, href: safeHref, preview });
  }

  if (defs.size === 0) return;

  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (!t.data.includes('[')) continue;
    if (hasAncestor(t, 'pre, code, a, [data-mg-fn-def]')) continue;
    texts.push(t);
  }

  for (const t of texts) {
    const raw = t.data;
    const frag = doc.createDocumentFragment();
    let last = 0;
    let changed = false;

    for (const m of raw.matchAll(FN_REF_RE)) {
      const num = m[1]!;
      const def = defs.get(num);
      if (!def) continue;
      const start = m.index!;
      if (start > last) frag.appendChild(doc.createTextNode(raw.slice(last, start)));

      const link = doc.createElement('a');
      link.className = 'mg-fn-ref';
      link.setAttribute('data-mg-fn-ref', num);
      link.textContent = `[${num}]`;
      link.setAttribute('title', def.preview);
      if (def.href) {
        link.setAttribute('href', def.href);
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener');
      } else {
        link.setAttribute('href', '#');
        link.addEventListener('click', (e) => {
          e.preventDefault();
          def.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          def.el.classList.remove('is-fn-flash');
          // Force reflow so repeat clicks re-trigger the flash.
          void (def.el as HTMLElement).offsetWidth;
          def.el.classList.add('is-fn-flash');
        });
      }
      frag.appendChild(link);
      last = start + m[0].length;
      changed = true;
    }

    if (!changed) continue;
    if (last < raw.length) frag.appendChild(doc.createTextNode(raw.slice(last)));
    t.parentNode!.replaceChild(frag, t);
  }
};

/** Run every text-preserving comment enhancement before highlights are applied. */
export const enhanceCommentText = (root: Element): void => {
  markQuotes(root);
  markInlineCode(root);
  markFootnotes(root);
};

/**
 * Wrap each `<pre>` block with a subtle top-right Copy button. Runs *after* `applyHighlights` so the button's
 * label never shifts highlight offsets.
 */
export const enhanceCodeBlocks = (root: Element): void => {
  const doc = root.ownerDocument;
  for (const pre of Array.from(root.querySelectorAll('pre'))) {
    if (pre.parentElement?.classList.contains('mg-pre-wrap')) continue;
    const wrap = doc.createElement('div');
    wrap.className = 'mg-pre-wrap';
    pre.parentNode!.insertBefore(wrap, pre);
    wrap.appendChild(pre);

    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'mg-pre-copy';
    btn.textContent = 'Copy';
    btn.setAttribute('aria-label', 'Copy code block');
    let timer: ReturnType<typeof setTimeout> | undefined;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = pre.textContent ?? '';
      void navigator.clipboard.writeText(text).then(
        () => {
          btn.textContent = 'Copied';
          btn.classList.add('is-copied');
          clearTimeout(timer);
          timer = setTimeout(() => {
            btn.textContent = 'Copy';
            btn.classList.remove('is-copied');
          }, 1500);
        },
        () => {
          btn.textContent = 'Failed';
          clearTimeout(timer);
          timer = setTimeout(() => {
            btn.textContent = 'Copy';
          }, 1500);
        },
      );
    });
    wrap.appendChild(btn);
  }
};

const textOf = (n: Node): string =>
  n.nodeType === 3 ? (n as Text).data : `${isBlock(n) ? ' ' : ''}${Array.from(n.childNodes, textOf).join('')}`;

/** Plain text of comment HTML, paragraphs joined by spaces, whitespace collapsed. Parsed inert, in a template. */
export const plainText = (html: string, doc: Document): string => {
  const t = doc.createElement('template');
  t.innerHTML = html;
  return Array.from(t.content.childNodes, textOf).join('').replace(/\s+/g, ' ').trim();
};

/** The excerpt a collapsed comment shows: about `max` characters, cut at a word, with an ellipsis when cut. */
export const collapsedPreview = (html: string, doc: Document, max = 80): string => {
  const text = plainText(html, doc);
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, '')}…`;
};
