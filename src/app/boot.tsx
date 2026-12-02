import { render } from 'preact';
import { parsePage } from '../hn/registry';
import type { Page } from '../hn/types';
import { parseQuery, toAlgoliaWeb } from '../search/query';
import type { Settings } from '../store/schema';
import { loadState, readBootHint, subscribe, updateSettings } from '../store/store';
import { App } from '../ui/App';
import { applySettings } from '../ui/apply';
import { Logo } from '../ui/icons';

/**
 * Content-script lifecycle. Three display modes, decided from settings and the parse result:
 *  - 'margin': the new design is mounted and the original page is hidden but kept intact;
 *  - 'original': the user switched back; only a small pill to return is shown;
 *  - 'raw': parsing or rendering failed; the original page shows with theme colours only.
 */
type Mode = 'margin' | 'original' | 'raw';

const html = document.documentElement;
const ROOT_ID = 'margin-root';

const domReady = () =>
  new Promise<void>((resolve) => {
    if (document.readyState !== 'loading') resolve();
    else document.addEventListener('DOMContentLoaded', () => resolve(), { once: true });
  });

const hnStylesheets = () => Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href*="news.css"]'));

let mode: Mode | null = null;
let page: Page | null = null;
let root: HTMLElement | null = null;
let rendering = false;

const ensureRoot = () => {
  if (!root) {
    root = document.createElement('div');
    root.id = ROOT_ID;
    document.body.prepend(root);
  }
  return root;
};

/** HN links comments as item?id=…#<comment id>; the browser scrolled before the new layout existed. */
const scrollToHash = () => {
  const id = decodeURIComponent(location.hash.slice(1));
  if (!id) return;
  requestAnimationFrame(() => document.querySelector(`#${ROOT_ID} [id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'start' }));
};

/** HN's framed pages declare a mobile viewport; its bare "Unknown." page (Margin's search page) does not. */
const ensureViewport = () => {
  if (document.querySelector('meta[name="viewport"]')) return;
  const meta = document.createElement('meta');
  meta.name = 'viewport';
  meta.content = 'width=device-width, initial-scale=1';
  document.head.append(meta);
};

const fail = (error: unknown) => {
  console.warn('[Margin] could not redesign this page; showing the original.', error);
  page = null;
  // Guard.componentDidCatch runs mid-diff, before Preact finishes committing #margin-root; deferring lets
  // Preact unwind so render(null, el) actually unmounts the shell instead of leaving header/footer behind.
  if (rendering) queueMicrotask(() => setMode('raw'));
  else setMode('raw');
};

function ReturnPill() {
  return (
    <button type="button" class="mg-return" title="Use the Margin design again" onClick={() => void updateSettings({ enabled: true })}>
      <Logo size={18} />
      <span>Margin</span>
    </button>
  );
}

const setMode = (next: Mode) => {
  if (next === mode) return;
  // HN has no search page; the original design would strand the reader on "Unknown.", so search on Algolia instead.
  if (next === 'original' && page?.kind === 'search') {
    location.replace(toAlgoliaWeb(parseQuery(new URLSearchParams(location.search))));
    return;
  }
  mode = next;
  const el = ensureRoot();
  render(null, el);
  if (next === 'raw') el.replaceChildren();
  html.classList.toggle('mg-on', next === 'margin');
  html.classList.toggle('mg-raw', next === 'raw');
  for (const link of hnStylesheets()) link.disabled = next === 'margin';
  switch (next) {
    case 'margin':
      ensureViewport();
      rendering = true;
      try {
        render(<App page={page!} onError={fail} />, el);
        if (page !== null) scrollToHash();
      } catch (e) {
        rendering = false;
        fail(e);
      } finally {
        rendering = false;
      }
      break;
    case 'original':
      render(<ReturnPill />, el);
      break;
    case 'raw':
      break;
  }
  if (next !== 'margin' || page !== null) html.classList.remove('mg-loading');
};

const modeFor = (s: Settings): Mode => (!s.enabled ? 'original' : page ? 'margin' : 'raw');

export const boot = async () => {
  const hint = readBootHint();
  html.dataset.mgTheme = hint?.theme ?? 'system';
  if (hint?.enabled ?? true) html.classList.add('mg-loading');
  // Never leave the page hidden, whatever goes wrong below. The clock starts once the HTML has arrived: a big
  // thread can take longer than this to download, and revealing it early flashes the original page.
  let failsafe: ReturnType<typeof setTimeout> | undefined;
  const ready = domReady().then(() => {
    failsafe = setTimeout(() => html.classList.remove('mg-loading'), 3000);
  });

  const [state] = await Promise.all([loadState(), ready]);
  try {
    page = parsePage(document, new URL(location.href));
  } catch (e) {
    console.warn('[Margin] could not parse this page; showing the original.', e);
    page = null;
  }
  applySettings(html, state.settings);
  setMode(modeFor(state.settings));
  clearTimeout(failsafe);

  subscribe((s) => {
    applySettings(html, s.settings);
    setMode(modeFor(s.settings));
  });
};
