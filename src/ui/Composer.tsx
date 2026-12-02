import { useEffect, useRef, useState } from 'preact/hooks';
import { fetchReplyForm, HnError, postReply } from '../app/hn-client';
import type { Href, Page, ReplyForm } from '../hn/types';
import { clearDraft, loadDraft, saveDraft } from './drafts';
import { RichTextField } from './RichEditor';
import { toast } from './toast';

type Source = { form: ReplyForm } | { replyHref: Href };

const draftKeyFor = (source: Source): string =>
  'form' in source ? `reply:${source.form.fields.parent ?? 'root'}` : `reply:${source.replyHref}`;

/** A selection popup asks for a quote by dispatching this event on document. */
export type QuoteDetail = { commentId: number | null; text: string };
export const QUOTE_EVENT = 'margin:quote';

export const quoteText = (text: string) =>
  `${text
    .trim()
    .split(/\n+/)
    .map((l) => `> ${l}`)
    .join('\n\n')}\n\n`;

/**
 * Inline reply box. Root replies use the page's form; comment replies fetch reply?id= for its hmac first.
 * The box owns its text, so a keystroke re-renders only the box, never the thread around it.
 */
export function Composer({ source, seed = '', quotesFor, onPosted, onCancel, submitLabel = 'Reply', autoFocus }: {
  source: Source;
  seed?: string;
  /** Whether a quote from this comment (null: the story) belongs in this box. */
  quotesFor: (commentId: number | null) => boolean;
  onPosted: (page: Extract<Page, { kind: 'item' }>) => void;
  onCancel?: () => void;
  submitLabel?: string;
  autoFocus?: boolean;
}) {
  const draftKey = draftKeyFor(source);
  const [draft, setDraft] = useState(() => seed || loadDraft(draftKey));
  const [draftSaved, setDraftSaved] = useState(() => !seed && Boolean(loadDraft(draftKey)));
  const [status, setStatus] = useState<{ phase: 'idle' } | { phase: 'posting' } | { phase: 'error'; message: string }>({ phase: 'idle' });
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      saveDraft(draftKey, draft);
      setDraftSaved(Boolean(draft.trim()));
    }, 300);
    return () => clearTimeout(t);
  }, [draftKey, draft]);

  useEffect(() => {
    if (!autoFocus || !ref.current) return;
    const el = ref.current;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus]);

  useEffect(() => {
    const onQuote = (e: Event) => {
      const { commentId, text } = (e as CustomEvent<QuoteDetail>).detail;
      if (!quotesFor(commentId)) return;
      setDraft((d) => d + quoteText(text));
      ref.current?.focus();
    };
    document.addEventListener(QUOTE_EVENT, onQuote);
    return () => document.removeEventListener(QUOTE_EVENT, onQuote);
  }, [quotesFor]);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!draft.trim() || status.phase === 'posting') return;
    setStatus({ phase: 'posting' });
    try {
      const form = 'form' in source ? source.form : await fetchReplyForm(source.replyHref);
      const page = await postReply(form, draft);
      clearDraft(draftKey);
      setDraftSaved(false);
      setStatus({ phase: 'idle' });
      setDraft('');
      toast(submitLabel === 'Add comment' ? 'Comment posted.' : 'Reply posted.');
      onPosted(page);
    } catch (err) {
      setStatus({ phase: 'error', message: err instanceof HnError ? err.message : 'Could not reach Hacker News. Your text is still here; try again.' });
    }
  };

  const handleCancel = onCancel
    ? () => {
        clearDraft(draftKey);
        onCancel();
      }
    : undefined;

  return (
    <form class="mg-composer" onSubmit={submit}>
      <RichTextField
        textareaRef={ref}
        value={draft}
        placeholder="Write a reply"
        ariaLabel="Reply text"
        disabled={status.phase === 'posting'}
        onChange={setDraft}
        onSubmit={submit}
        onCancel={handleCancel}
      />
      {status.phase === 'error' && <p class="mg-error">{status.message}</p>}
      <div class="mg-composer-bar">
        <a class="mg-composer-help" href="formatdoc" target="_blank" rel="noopener">
          Formatting help
        </a>
        {draftSaved && <span class="mg-draft-note">Draft saved</span>}
        <span class="mg-spacer" />
        {handleCancel && (
          <button type="button" class="mg-btn mg-btn-ghost" onClick={handleCancel}>
            Cancel
          </button>
        )}
        <button type="submit" class="mg-btn mg-btn-primary" disabled={!draft.trim() || status.phase === 'posting'}>
          {status.phase === 'posting' ? 'Posting…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
