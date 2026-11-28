import { useEffect, useRef, useState } from 'preact/hooks';
import { fetchSearch, SearchError } from '../app/search-client';
import { duplicateApiUrl, matchDuplicates, parseSubmitUrl, type DuplicateCheckResult } from '../search/duplicates';
import { ago, plural } from './common';

type Status =
  | { phase: 'idle' }
  | { phase: 'loading'; key: string }
  | { phase: 'done'; key: string; result: DuplicateCheckResult }
  | { phase: 'error'; key: string; message: string };

const formatDate = (unixSeconds: number) => new Date(unixSeconds * 1000).toISOString().slice(0, 10);

/**
 * Watches HN's `/submit` URL input (after Adopt moves it into `.mg-adopted`) and checks Algolia for existing
 * submissions of the same normalized URL before the user finishes filling out the form.
 */
export function SubmitDuplicateCheck() {
  const [status, setStatus] = useState<Status>({ phase: 'idle' });
  const cacheRef = useRef(new Map<string, DuplicateCheckResult>());

  useEffect(() => {
    const input = document.querySelector<HTMLInputElement>(
      '.mg-adopted form[action="/r"] input[name="url"], .mg-adopted form[action="r"] input[name="url"], .mg-adopted form input[name="url"]',
    );
    if (!input) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let ac: AbortController | null = null;

    const check = (raw: string, immediate: boolean) => {
      clearTimeout(timer);
      ac?.abort();
      const norm = parseSubmitUrl(raw);
      if (!norm) {
        setStatus({ phase: 'idle' });
        return;
      }
      const cached = cacheRef.current.get(norm.baseKey);
      if (cached) {
        setStatus({ phase: 'done', key: norm.baseKey, result: cached });
        return;
      }
      const run = () => {
        const controller = new AbortController();
        ac = controller;
        setStatus({ phase: 'loading', key: norm.baseKey });
        fetchSearch(duplicateApiUrl(norm), controller.signal).then(
          (res) => {
            if (controller.signal.aborted) return;
            const result = matchDuplicates(res.hits, norm);
            cacheRef.current.set(norm.baseKey, result);
            setStatus({ phase: 'done', key: norm.baseKey, result });
          },
          (err) => {
            if (controller.signal.aborted) return;
            const message = err instanceof SearchError ? err.message : 'Could not check hn.algolia.com.';
            setStatus({ phase: 'error', key: norm.baseKey, message });
          },
        );
      };
      if (immediate) run();
      else timer = setTimeout(run, 350);
    };

    const onInput = () => check(input.value, false);
    input.addEventListener('input', onInput);
    if (input.value.trim()) check(input.value, true);

    return () => {
      clearTimeout(timer);
      ac?.abort();
      input.removeEventListener('input', onInput);
    };
  }, []);

  if (status.phase === 'idle') return null;

  if (status.phase === 'loading') {
    return (
      <div class="mg-dup-check is-loading" role="status" aria-live="polite">
        Checking if this URL has already been submitted on Hacker News…
      </div>
    );
  }

  if (status.phase === 'error') {
    return (
      <div class="mg-dup-check is-muted" role="status">
        Duplicate check unavailable: {status.message}
      </div>
    );
  }

  const { matches, likelyRedirect } = status.result;
  if (matches.length === 0) {
    return (
      <div class="mg-dup-check is-clear" role="status" aria-live="polite">
        Not found on Hacker News yet — looks clear to submit.
      </div>
    );
  }

  return (
    <section class={`mg-dup-check ${likelyRedirect ? 'is-warn' : 'is-info'}`} role="status" aria-live="polite" aria-label="Previous Hacker News submissions">
      <div class="mg-dup-head">
        <strong>
          {likelyRedirect
            ? 'Already on Hacker News'
            : `Previously submitted (${plural(matches.length, 'time')})`}
        </strong>
        <span>
          {likelyRedirect
            ? 'Submitting this URL will likely redirect you to the existing thread instead of creating a new post.'
            : 'Older low-activity submissions can usually be resubmitted.'}
        </span>
      </div>
      <ul class="mg-dup-list">
        {matches.slice(0, 5).map((m) => (
          <li key={m.id}>
            <a class="mg-dup-title" href={`item?id=${m.id}`} target="_blank" rel="noopener">
              {m.title}
            </a>
            <span class="mg-dup-meta">
              {m.points !== null && <span>{plural(m.points, 'point')}</span>}
              {m.comments !== null && <span>{plural(m.comments, 'comment')}</span>}
              <span>by {m.author}</span>
              <span title={formatDate(m.created)}>{ago(m.created * 1000)} ({formatDate(m.created)})</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
