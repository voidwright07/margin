/**
 * Pure Hacker News formatting helpers:
 * - Accurate HN-dialect preview renderer (blank-line paragraphs, 2-space code blocks, *italics*, auto-links)
 * - Selection transforms for Italic, Code block, Quote, and Tab indentation
 */

export type TextEdit = { value: string; start: number; end: number };

const escapeHtml = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');

const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/g;
const TRAILING_PUNCT = /[.,;:!?)]+$/;

/** Trim trailing sentence punctuation from a bare URL, preserving balanced parentheses (e.g. Wikipedia links). */
const splitTrailingPunct = (raw: string): [string, string] => {
  let url = raw;
  let trail = '';
  while (TRAILING_PUNCT.test(url)) {
    const last = url[url.length - 1]!;
    if (last === ')' && (url.match(/\(/g)?.length ?? 0) >= (url.match(/\)/g)?.length ?? 0)) break;
    url = url.slice(0, -1);
    trail = last + trail;
  }
  return [url, trail];
};

const formatInlineSegment = (escaped: string): string =>
  // HN italics: *word* or *multiple words*, not preceded/followed by word characters or empty.
  escaped.replace(/(^|[\s([{"'—–-])\*([^*\s](?:[^*]*?[^*\s])?)\*(?=$|[\s.,;:!?)\]}"'—–-])/g, '$1<i>$2</i>');

/** Format a non-code paragraph line: auto-link http(s) URLs and apply HN *italics* outside URLs. */
const formatInline = (text: string): string => {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index!;
    if (start > last) out += formatInlineSegment(escapeHtml(text.slice(last, start)));
    const [url, trail] = splitTrailingPunct(m[0]);
    const escUrl = escapeHtml(url);
    out += `<a href="${escUrl}" target="_blank" rel="noopener">${escUrl}</a>`;
    if (trail) out += formatInlineSegment(escapeHtml(trail));
    last = start + m[0].length;
  }
  if (last < text.length) out += formatInlineSegment(escapeHtml(text.slice(last)));
  return out;
};

/**
 * Render raw text using Hacker News's comment formatting rules:
 * - Blank lines separate paragraphs
 * - Lines starting with two or more spaces form `<pre><code>` blocks (kept verbatim)
 * - `*text*` renders as `<i>text</i>`
 * - `http(s)://...` URLs become clickable links
 * All input is HTML-escaped before any tags are inserted.
 */
export const renderHnPreview = (raw: string): string => {
  const normalized = raw.replace(/\r\n?/g, '\n');
  if (!normalized.trim()) return '';
  const lines = normalized.split('\n');
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    if (lines[i]!.trim() === '') {
      i++;
      continue;
    }
    if (lines[i]!.startsWith('  ')) {
      const codeLines: string[] = [];
      while (i < lines.length && (lines[i]!.startsWith('  ') || lines[i]!.trim() === '')) {
        codeLines.push(lines[i]!);
        i++;
      }
      while (codeLines.length > 0 && codeLines[codeLines.length - 1]!.trim() === '') codeLines.pop();
      blocks.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }
    const paraLines: string[] = [];
    while (i < lines.length && lines[i]!.trim() !== '' && !lines[i]!.startsWith('  ')) {
      paraLines.push(lines[i]!);
      i++;
    }
    blocks.push(`<p>${formatInline(paraLines.join(' '))}</p>`);
  }

  return blocks.join('');
};

/** Toggle `*italics*` around the selection, or insert `**` with the cursor inside when nothing is selected. */
export const applyItalic = (value: string, start: number, end: number): TextEdit => {
  if (start === end) {
    const next = `${value.slice(0, start)}**${value.slice(end)}`;
    return { value: next, start: start + 1, end: start + 1 };
  }
  const sel = value.slice(start, end);
  if (sel.startsWith('*') && sel.endsWith('*') && sel.length >= 2) {
    const inner = sel.slice(1, -1);
    return { value: `${value.slice(0, start)}${inner}${value.slice(end)}`, start, end: start + inner.length };
  }
  if (start > 0 && value[start - 1] === '*' && value[end] === '*') {
    return { value: `${value.slice(0, start - 1)}${sel}${value.slice(end + 1)}`, start: start - 1, end: end - 1 };
  }
  return { value: `${value.slice(0, start)}*${sel}*${value.slice(end)}`, start: start + 1, end: end + 1 };
};

const lineBounds = (value: string, start: number, end: number): [number, number] => {
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const lineEndIdx = value.indexOf('\n', end);
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
  return [lineStart, lineEnd];
};

/** Toggle HN's 2-space code block indentation on the selected line(s). */
export const applyCodeBlock = (value: string, start: number, end: number): TextEdit => {
  const [ls, le] = lineBounds(value, start, end);
  const block = value.slice(ls, le);
  const lines = block.split('\n');
  const nonEmpty = lines.filter((l) => l.trim() !== '');
  const alreadyIndented = nonEmpty.length > 0 && nonEmpty.every((l) => l.startsWith('  '));
  const updated = lines
    .map((l) => (alreadyIndented ? l.replace(/^  /, '') : `  ${l}`))
    .join('\n');
  const next = `${value.slice(0, ls)}${updated}${value.slice(le)}`;
  return { value: next, start: ls, end: ls + updated.length };
};

/** Toggle `> ` quote prefix on the selected line(s). */
export const applyQuote = (value: string, start: number, end: number): TextEdit => {
  const [ls, le] = lineBounds(value, start, end);
  const block = value.slice(ls, le);
  const lines = block.split('\n');
  const nonEmpty = lines.filter((l) => l.trim() !== '');
  const alreadyQuoted = nonEmpty.length > 0 && nonEmpty.every((l) => l.startsWith('> '));
  const updated = lines
    .map((l) => (alreadyQuoted ? l.replace(/^> /, '') : l.trim() === '' && lines.length > 1 ? l : `> ${l}`))
    .join('\n');
  const next = `${value.slice(0, ls)}${updated}${value.slice(le)}`;
  if (start === end && !alreadyQuoted) {
    return { value: next, start: start + 2, end: start + 2 };
  }
  return { value: next, start: ls, end: ls + updated.length };
};

/**
 * Handle Tab / Shift+Tab inside a textarea. Returns null when focus should move normally (single cursor on an
 * unindented line without Shift), and a TextEdit when indenting/outdenting a selection or a code-indented line.
 */
export const applyTabIndent = (value: string, start: number, end: number, shift: boolean): TextEdit | null => {
  const [ls, le] = lineBounds(value, start, end);
  const currentLine = value.slice(ls, le);
  const inCodeLine = currentLine.startsWith('  ');
  if (start === end && !inCodeLine) return null;

  if (start === end) {
    if (shift) {
      const removed = currentLine.startsWith('  ') ? 2 : currentLine.startsWith(' ') ? 1 : 0;
      if (!removed) return null;
      const next = `${value.slice(0, ls)}${currentLine.slice(removed)}${value.slice(le)}`;
      const pos = Math.max(ls, start - removed);
      return { value: next, start: pos, end: pos };
    }
    const next = `${value.slice(0, start)}  ${value.slice(end)}`;
    return { value: next, start: start + 2, end: start + 2 };
  }

  const lines = currentLine.split('\n');
  const updated = lines
    .map((l) => (shift ? l.replace(/^ {1,2}/, '') : `  ${l}`))
    .join('\n');
  return { value: `${value.slice(0, ls)}${updated}${value.slice(le)}`, start: ls, end: ls + updated.length };
};
