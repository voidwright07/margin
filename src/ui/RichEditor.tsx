import type { RefObject } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { enhanceCodeBlocks, enhanceCommentText } from './commentText';
import { applyCodeBlock, applyItalic, applyQuote, applyTabIndent, renderHnPreview, type TextEdit } from './hnFormat';

function PreviewBox({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = renderHnPreview(text);
    enhanceCommentText(el);
    enhanceCodeBlocks(el);
  }, [text]);

  if (!text.trim()) {
    return <div class="mg-preview mg-preview-empty">Nothing to preview yet.</div>;
  }
  return <div ref={ref} class="mg-commtext mg-preview" />;
}

/**
 * Shared rich textarea with HN formatting toolbar (*italic*, 2-space code block, > quote), keyboard shortcuts,
 * and a live HN-accurate Preview tab. Used by both Composer and CommentEditor.
 */
export function RichTextField({
  textareaRef,
  value,
  placeholder,
  ariaLabel,
  disabled,
  onChange,
  onSubmit,
  onCancel,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
  onChange: (next: string) => void;
  onSubmit: (e: Event) => void;
  onCancel?: () => void;
}) {
  const [mode, setMode] = useState<'write' | 'preview'>('write');

  const applyEdit = (fn: (val: string, start: number, end: number) => TextEdit | null) => {
    const el = textareaRef.current;
    if (!el || disabled) return;
    const res = fn(el.value, el.selectionStart, el.selectionEnd);
    if (!res) return;
    onChange(res.value);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(res.start, res.end);
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      onSubmit(e);
      return;
    }
    if (e.key === 'Escape' && onCancel && !disabled) {
      e.preventDefault();
      onCancel();
      return;
    }
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      applyEdit(applyItalic);
      return;
    }
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      applyEdit(applyCodeBlock);
      return;
    }
    if (mod && e.shiftKey && (e.key === '.' || e.key === '>')) {
      e.preventDefault();
      applyEdit(applyQuote);
      return;
    }
    if (e.key === 'Tab' && !mod && !e.altKey) {
      const el = textareaRef.current;
      if (!el) return;
      const res = applyTabIndent(el.value, el.selectionStart, el.selectionEnd, e.shiftKey);
      if (res) {
        e.preventDefault();
        onChange(res.value);
        requestAnimationFrame(() => el.setSelectionRange(res.start, res.end));
      }
    }
  };

  return (
    <div class={`mg-rich${mode === 'preview' ? ' is-preview' : ''}`}>
      <div class="mg-composer-tools">
        <div class="mg-seg mg-composer-tabs" role="tablist" aria-label="Editor mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'write'}
            class={mode === 'write' ? 'is-on' : ''}
            onClick={() => {
              setMode('write');
              requestAnimationFrame(() => textareaRef.current?.focus());
            }}
          >
            Write
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'preview'}
            class={mode === 'preview' ? 'is-on' : ''}
            onClick={() => setMode('preview')}
          >
            Preview
          </button>
        </div>
        {mode === 'write' && (
          <div class="mg-fmt-acts" role="toolbar" aria-label="HN formatting">
            <button
              type="button"
              class="mg-fmt-btn"
              title="Italic (*text*) — Ctrl/⌘+I"
              aria-label="Italic"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyEdit(applyItalic)}
            >
              <em>I</em>
            </button>
            <button
              type="button"
              class="mg-fmt-btn"
              title="Code block (2-space indent) — Ctrl/⌘+E"
              aria-label="Code block"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyEdit(applyCodeBlock)}
            >
              <code>&lt;/&gt;</code>
            </button>
            <button
              type="button"
              class="mg-fmt-btn"
              title="Quote (> text) — Ctrl/⌘+Shift+."
              aria-label="Quote"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyEdit(applyQuote)}
            >
              &ldquo;
            </button>
          </div>
        )}
      </div>
      {mode === 'write' ? (
        <textarea
          ref={textareaRef}
          class="mg-input mg-textarea"
          rows={5}
          value={value}
          placeholder={placeholder}
          aria-label={ariaLabel}
          disabled={disabled}
          onInput={(e) => onChange((e.currentTarget as HTMLTextAreaElement).value)}
          onKeyDown={onKeyDown}
        />
      ) : (
        <PreviewBox text={value} />
      )}
    </div>
  );
}
