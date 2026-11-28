import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Page } from '../hn/types';
import { updateSettings, useStore } from '../store/store';
import { IconSearch } from './icons';
import { buildPaletteResults, type PaletteGroup, type PaletteItem } from './palette';
import { usePanel } from './panels';
import { toast } from './toast';

const runAction = (item: PaletteItem, close: () => void) => {
  const { action } = item;
  close();
  switch (action.kind) {
    case 'nav':
      if (action.newTab) window.open(action.href, '_blank', 'noopener');
      else location.assign(action.href);
      return;
    case 'panel':
      // Open the target panel right after closing palette (handled via caller when needed).
      return;
    case 'setting':
      void updateSettings(action.patch);
      if (action.feedback) toast(action.feedback);
      return;
    case 'event':
      document.dispatchEvent(new CustomEvent(action.name, { detail: action.detail }));
      return;
    case 'click':
      document.querySelector<HTMLElement>(`#margin-root ${action.selector}`)?.click();
      return;
  }
};

function PaletteDialog({ page, onClose, onPanel }: { page: Page; onClose: () => void; onPanel: (p: Exclude<ReturnType<typeof usePanel>[0], null | 'palette'>) => void }) {
  const state = useStore((s) => s);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const hasLinks = useMemo(() => page.kind === 'item' && document.querySelector('#margin-root [data-mg-links]') !== null, [page.kind]);
  const items = useMemo(() => buildPaletteResults(page, state, query, hasLinks), [page, state, query, hasLinks]);
  const clamped = items.length === 0 ? -1 : Math.min(active, items.length - 1);

  useLayoutEffect(() => {
    inputRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (clamped < 0) return;
    listRef.current?.querySelector<HTMLElement>(`[data-pal-i="${clamped}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [clamped]);

  const execute = (item: PaletteItem) => {
    if (item.action.kind === 'panel') {
      onPanel(item.action.panel);
      return;
    }
    runAction(item, onClose);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey)) {
      e.preventDefault();
      if (items.length > 0) setActive((i) => (i + 1) % items.length);
      return;
    }
    if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey)) {
      e.preventDefault();
      if (items.length > 0) setActive((i) => (i - 1 + items.length) % items.length);
      return;
    }
    if (e.key === 'Enter' && clamped >= 0) {
      e.preventDefault();
      execute(items[clamped]!);
    }
  };

  // Preserve item order while inserting group headings whenever the group changes.
  const sections: Array<{ group: PaletteGroup; entries: Array<{ item: PaletteItem; index: number }> }> = [];
  items.forEach((item, index) => {
    const last = sections.at(-1);
    if (last && last.group === item.group) last.entries.push({ item, index });
    else sections.push({ group: item.group, entries: [{ item, index }] });
  });

  return (
    <div class="mg-modal-wrap mg-palette-wrap" onClick={onClose}>
      <div class="mg-modal mg-palette" role="dialog" aria-modal="true" aria-label="Command palette" onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <div class="mg-palette-head">
          <IconSearch size={16} />
          <input
            ref={inputRef}
            type="text"
            class="mg-palette-input"
            placeholder="Jump to section, setting, history, @user, site:, or YYYY-MM-DD…"
            aria-label="Command palette search"
            value={query}
            onInput={(e) => {
              setQuery((e.currentTarget as HTMLInputElement).value);
              setActive(0);
            }}
          />
          <kbd class="mg-palette-esc">Esc</kbd>
        </div>
        <div ref={listRef} class="mg-palette-list" role="listbox" aria-label="Commands">
          {sections.map((sec) => (
            <div key={sec.group} class="mg-palette-group">
              <div class="mg-palette-group-title">{sec.group}</div>
              {sec.entries.map(({ item, index }) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={index === clamped}
                  data-pal-i={index}
                  class={`mg-palette-item${index === clamped ? ' is-active' : ''}`}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => execute(item)}
                >
                  <span class="mg-palette-item-main">
                    <span class="mg-palette-item-label">{item.label}</span>
                    {item.detail && <span class="mg-palette-item-detail">{item.detail}</span>}
                  </span>
                  {item.badge && <span class="mg-palette-badge">{item.badge}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div class="mg-palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>↵</kbd> run</span>
          <span class="mg-palette-tips">Try <code>yesterday</code>, <code>@dang</code>, <code>site:github.com</code></span>
        </div>
      </div>
    </div>
  );
}

/** Mounted in App; renders nothing and does zero work until Cmd/Ctrl+K opens it. */
export function CommandPalette({ page }: { page: Page }) {
  const [panel, setPanel] = usePanel();
  if (panel !== 'palette') return null;
  return <PaletteDialog page={page} onClose={() => setPanel(null)} onPanel={(p) => setPanel(p)} />;
}
