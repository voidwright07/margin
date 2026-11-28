import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { fetchDeleteForm, fetchEditForm, HnError, postDelete, postEdit } from '../app/hn-client';
import type { Comment, EditForm, Href } from '../hn/types';
import { collapsedPreview } from './commentText';
import { IconClose } from './icons';
import { RichTextField } from './RichEditor';
import { toast } from './toast';

type LoadState =
  | { phase: 'loading' }
  | { phase: 'ready'; form: EditForm }
  | { phase: 'saving'; form: EditForm }
  | { phase: 'error'; form: EditForm | null; message: string };

/** Inline comment editor: fetches HN's edit form for raw text + hmac, posts to /xedit, and updates in place. */
export function CommentEditor({
  commentId,
  editHref,
  onSaved,
  onCancel,
}: {
  commentId: number;
  editHref: Href;
  onSaved: (html: string) => void;
  onCancel: () => void;
}) {
  const [state, setState] = useState<LoadState>({ phase: 'loading' });
  const [draft, setDraft] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let alive = true;
    fetchEditForm(editHref).then(
      (form) => {
        if (!alive) return;
        setDraft(form.text);
        setState({ phase: 'ready', form });
      },
      (err) => {
        if (!alive) return;
        setState({
          phase: 'error',
          form: null,
          message: err instanceof HnError ? err.message : 'Could not load the edit form from Hacker News.',
        });
      },
    );
    return () => {
      alive = false;
    };
  }, [editHref]);

  useEffect(() => {
    if (state.phase !== 'ready' || !ref.current) return;
    const el = ref.current;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [state.phase === 'ready']);

  const form = state.phase === 'loading' ? null : state.form;
  const saving = state.phase === 'saving';

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!form || !draft.trim() || saving) return;
    setState({ phase: 'saving', form });
    try {
      const html = await postEdit(form, draft, commentId);
      toast('Comment updated.');
      onSaved(html);
    } catch (err) {
      setState({
        phase: 'error',
        form,
        message: err instanceof HnError ? err.message : 'Could not reach Hacker News. Your edit is still here; try again.',
      });
    }
  };

  if (state.phase === 'loading') {
    return (
      <div class="mg-composer mg-editor-loading">
        <div class="mg-skeleton" />
        <div class="mg-composer-bar">
          <span class="mg-composer-help">Loading edit form…</span>
          <span class="mg-spacer" />
          <button type="button" class="mg-btn mg-btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (state.phase === 'error' && !state.form) {
    return (
      <div class="mg-composer">
        <p class="mg-error">{state.message}</p>
        <div class="mg-composer-bar">
          <a class="mg-composer-help" href={editHref}>
            Open edit page on HN
          </a>
          <span class="mg-spacer" />
          <button type="button" class="mg-btn mg-btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <form class="mg-composer mg-editor" onSubmit={submit}>
      <RichTextField
        textareaRef={ref}
        value={draft}
        ariaLabel="Edit comment"
        disabled={saving}
        onChange={setDraft}
        onSubmit={submit}
        onCancel={onCancel}
      />
      {state.phase === 'error' && <p class="mg-error">{state.message}</p>}
      <div class="mg-composer-bar">
        <a class="mg-composer-help" href="formatdoc" target="_blank" rel="noopener">
          Formatting help
        </a>
        <span class="mg-spacer" />
        <button type="button" class="mg-btn mg-btn-ghost" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" class="mg-btn mg-btn-primary" disabled={!draft.trim() || saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}

/** Confirmation modal for deleting a comment in place via HN's /delete-confirm + /xdelete flow. */
export function DeleteCommentModal({
  comment,
  deleteHref,
  onDeleted,
  onClose,
}: {
  comment: Comment;
  deleteHref: Href;
  onDeleted: () => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const preview = collapsedPreview(comment.html, document, 180);

  useLayoutEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [busy, onClose]);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const form = await fetchDeleteForm(deleteHref);
      await postDelete(form);
      toast('Comment deleted.');
      onDeleted();
    } catch (err) {
      setBusy(false);
      setError(err instanceof HnError ? err.message : 'Could not reach Hacker News. Try again.');
    }
  };

  return (
    <div class="mg-modal-wrap" onClick={() => !busy && onClose()}>
      <div class="mg-modal mg-confirm-modal" role="dialog" aria-modal="true" aria-label="Delete comment" onClick={(e) => e.stopPropagation()}>
        <div class="mg-drawer-head">
          <h2>Delete comment?</h2>
          <button type="button" class="mg-icon-btn" aria-label="Close" disabled={busy} onClick={onClose}>
            <IconClose size={16} />
          </button>
        </div>
        {preview && <blockquote class="mg-confirm-preview">“{preview}”</blockquote>}
        <p class="mg-confirm-note">This will permanently remove your comment on Hacker News and cannot be undone.</p>
        {error && <p class="mg-error">{error}</p>}
        <div class="mg-confirm-acts">
          <button ref={cancelRef} type="button" class="mg-btn mg-btn-ghost" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" class="mg-btn mg-btn-danger" data-mg-confirm-delete disabled={busy} onClick={() => void confirm()}>
            {busy ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}
