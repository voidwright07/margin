import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { enhanceCodeBlocks, enhanceCommentText, markFootnotes, markInlineCode } from '../src/ui/commentText';
import { applyHighlights } from '../src/ui/highlight';
import { applyCodeBlock, applyItalic, applyQuote, applyTabIndent, renderHnPreview } from '../src/ui/hnFormat';

const blankDoc = () => parseHTML('<html><body></body></html>').document as unknown as Document;

describe('HN preview renderer', () => {
  it('renders paragraphs, *italics*, 2-space code blocks, and auto-linked URLs while escaping HTML', () => {
    const raw = [
      'Try *this approach* at https://example.com/a_(b).',
      '',
      '  const x = 1 < 2 && <b>not html</b>;',
      '  return x;',
      '',
      'See <script>alert(1)</script> too.',
    ].join('\n');

    const html = renderHnPreview(raw);
    expect(html).toContain('<p>Try <i>this approach</i> at <a href="https://example.com/a_(b)" target="_blank" rel="noopener">https://example.com/a_(b)</a>.</p>');
    expect(html).toContain('<pre><code>  const x = 1 &lt; 2 &amp;&amp; &lt;b&gt;not html&lt;/b&gt;;\n  return x;</code></pre>');
    expect(html).toContain('<p>See &lt;script&gt;alert(1)&lt;/script&gt; too.</p>');
    expect(html).not.toContain('<script>');
  });

  it('does not italicize asterisks inside URLs', () => {
    const html = renderHnPreview('Check https://example.com/a*b*c now');
    expect(html).toContain('href="https://example.com/a*b*c"');
    expect(html).not.toContain('<i>');
  });
});

describe('editor formatting transforms', () => {
  it('toggles italics, code blocks, quotes, and tab indentation', () => {
    expect(applyItalic('hello world', 6, 11)).toEqual({ value: 'hello *world*', start: 7, end: 12 });
    expect(applyItalic('hello *world*', 7, 12)).toEqual({ value: 'hello world', start: 6, end: 11 });
    expect(applyItalic('hi ', 3, 3)).toEqual({ value: 'hi **', start: 4, end: 4 });

    expect(applyCodeBlock('line1\nline2', 0, 11)).toEqual({ value: '  line1\n  line2', start: 0, end: 15 });
    expect(applyCodeBlock('  line1\n  line2', 0, 15)).toEqual({ value: 'line1\nline2', start: 0, end: 11 });

    expect(applyQuote('quoted text', 0, 11)).toEqual({ value: '> quoted text', start: 0, end: 13 });
    expect(applyQuote('> quoted text', 0, 13)).toEqual({ value: 'quoted text', start: 0, end: 11 });

    // Tab leaves normal unindented cursor alone, indents code lines and selections.
    expect(applyTabIndent('plain line', 5, 5, false)).toBeNull();
    expect(applyTabIndent('  code', 6, 6, false)).toEqual({ value: '  code  ', start: 8, end: 8 });
    expect(applyTabIndent('  code', 6, 6, true)).toEqual({ value: 'code', start: 4, end: 4 });
  });
});

describe('rich comment DOM enhancements', () => {
  it('styles inline `code` while preserving exact textContent so highlights still match', () => {
    const el = blankDoc().createElement('div');
    el.innerHTML = 'Run `pnpm test` before <pre><code>`not inline`</code></pre>';
    const beforeText = el.textContent;
    markInlineCode(el);
    expect(el.textContent).toBe(beforeText);
    const codes = Array.from(el.querySelectorAll('code.mg-icode'));
    expect(codes.map((c) => c.textContent)).toEqual(['pnpm test']);

    applyHighlights(el as unknown as HTMLElement, [{ id: 'h1', text: 'Run `pnpm test`' }]);
    expect(el.querySelectorAll('mark.mg-hl').length).toBeGreaterThan(0);
    expect(el.textContent).toBe(beforeText);
  });

  it('upgrades [1] references only when defined in the comment and attaches Copy buttons to <pre>', () => {
    const el = blankDoc().createElement('div');
    el.innerHTML = 'Benchmarks [1] and notes [2] and plain [9].<p>[1]: <a href="https://example.com/bench">https://example.com/bench</a></p><p>[2] See appendix.</p><pre><code>echo hi</code></pre>';
    const beforeText = el.textContent;
    enhanceCommentText(el);
    expect(el.textContent).toBe(beforeText);

    const ref1 = el.querySelector('a.mg-fn-ref[data-mg-fn-ref="1"]');
    const ref2 = el.querySelector('a.mg-fn-ref[data-mg-fn-ref="2"]');
    expect(ref1?.getAttribute('href')).toBe('https://example.com/bench');
    expect(ref2?.getAttribute('href')).toBe('#');
    expect(el.querySelector('[data-mg-fn-ref="9"]')).toBeNull();

    enhanceCodeBlocks(el);
    expect(el.querySelector('.mg-pre-wrap .mg-pre-copy')?.textContent).toBe('Copy');
  });

  it('does not upgrade bare [1] when no definition exists', () => {
    const el = blankDoc().createElement('div');
    el.innerHTML = 'Array index arr[1] stays plain text.';
    markFootnotes(el);
    expect(el.querySelector('.mg-fn-ref')).toBeNull();
  });
});
