import { useEffect, useMemo, useState } from 'preact/hooks';
import { plural } from './common';
import { IconChevronDown, IconClose, IconCopy } from './icons';
import { getPanel, usePanel } from './panels';
import { FOCUS_COMMENT_EVENT } from './Thread';
import { formatLinksMarkdown, sortThreadLinks, type LinkKind, type LinkMention, type LinkSort, type ThreadLink } from './threadLinks';
import { toast } from './toast';

type Filter = 'all' | 'op' | LinkKind;

const FILTER_ORDER: Filter[] = ['all', 'code', 'paper', 'archive', 'wiki', 'hn', 'video', 'web', 'op'];

const FILTER_LABELS: Record<Filter, string> = {
  all: 'All',
  code: 'Code',
  paper: 'Papers',
  archive: 'Archive',
  wiki: 'Wiki',
  hn: 'HN',
  video: 'Video',
  web: 'Web',
  op: 'OP',
};

const jumpToMention = (mention: LinkMention, close: () => void) => {
  close();
  if (mention.commentId === null) {
    document.querySelector<HTMLElement>('#margin-root .mg-toptext, #margin-root .mg-item-head')?.scrollIntoView({
      block: 'start',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    return;
  }
  document.dispatchEvent(new CustomEvent<number>(FOCUS_COMMENT_EVENT, { detail: mention.commentId }));
};

function LinkCard({ link, newTab, onJump }: { link: ThreadLink; newTab: boolean; onJump: (m: LinkMention) => void }) {
  const [expanded, setExpanded] = useState(false);
  const primary = link.mentions.find((m) => m.isOp && m.snippet) ?? link.mentions.find((m) => m.snippet) ?? link.mentions[0]!;
  const showHost = !link.label.toLowerCase().startsWith(link.host);
  const multiple = link.mentions.length > 1;

  return (
    <li class="mg-link-card">
      <div class="mg-link-head">
        {link.kindLabel && <span class={`mg-link-badge is-${link.kind}`}>{link.kindLabel}</span>}
        <a
          class="mg-link-title"
          href={link.url}
          target={newTab ? '_blank' : undefined}
          rel="noopener"
          title={link.url}
        >
          {link.label}
        </a>
        {multiple && <span class="mg-link-cited" title={`Mentioned in ${plural(link.mentions.length, 'comment')}`}>{link.mentions.length}×</span>}
        {link.hasOp && <span class="mg-op mg-link-op">OP</span>}
      </div>
      {showHost && <div class="mg-link-host">{link.host}</div>}
      {primary.snippet && <p class="mg-link-snippet">“{primary.snippet}”</p>}
      <div class="mg-link-foot">
        <button type="button" class="mg-link-jump" onClick={() => onJump(primary)} title="Jump to this comment in the thread">
          {primary.commentId === null ? (
            <>Story text · {primary.by}</>
          ) : (
            <>
              <span class="mg-link-by">{primary.by}</span>
              {primary.ageText && <span class="mg-link-age">{primary.ageText}</span>}
            </>
          )}
        </button>
        {multiple && (
          <button
            type="button"
            class={`mg-link-more${expanded ? ' is-open' : ''}`}
            aria-expanded={expanded}
            onClick={() => setExpanded((e) => !e)}
          >
            <span>{plural(link.mentions.length, 'mention')}</span>
            <IconChevronDown size={13} />
          </button>
        )}
      </div>
      {expanded && multiple && (
        <ul class="mg-link-mentions">
          {link.mentions.map((m, i) => (
            <li key={`${m.commentId ?? 'root'}-${i}`}>
              <button type="button" class="mg-link-mention-btn" onClick={() => onJump(m)}>
                <span class="mg-link-mention-meta">
                  <span class="mg-link-by">{m.by}</span>
                  {m.isOp && <span class="mg-op mg-link-op">OP</span>}
                  {m.ageText && <span class="mg-link-age">{m.ageText}</span>}
                </span>
                {m.snippet && <span class="mg-link-mention-text">“{m.snippet}”</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Slide-over digest of every outbound link mentioned in the current thread. */
export function ThreadLinksDrawer({
  links,
  storyTitle,
  storyId,
  newTab,
}: {
  links: ThreadLink[];
  storyTitle: string | null;
  storyId: number;
  newTab: boolean;
}) {
  const [panel, setPanel] = usePanel();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<LinkSort>('cited');

  useEffect(
    () => () => {
      if (getPanel() === 'links') setPanel(null);
    },
    [setPanel],
  );

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: links.length, code: 0, paper: 0, archive: 0, wiki: 0, hn: 0, video: 0, web: 0, op: 0 };
    for (const l of links) {
      c[l.kind] += 1;
      if (l.hasOp) c.op += 1;
    }
    return c;
  }, [links]);

  // Only display filter chips that actually exist in this thread (plus All).
  const activeChips = useMemo(
    () => FILTER_ORDER.filter((f) => f === 'all' || counts[f] > 0),
    [counts],
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = links.filter((l) => {
      if (filter === 'op' && !l.hasOp) return false;
      if (filter !== 'all' && filter !== 'op' && l.kind !== filter) return false;
      if (!q) return true;
      return (
        l.label.toLowerCase().includes(q) ||
        l.url.toLowerCase().includes(q) ||
        l.host.toLowerCase().includes(q) ||
        (l.kindLabel?.toLowerCase().includes(q) ?? false) ||
        l.mentions.some((m) => m.by.toLowerCase().includes(q) || m.snippet.toLowerCase().includes(q))
      );
    });
    return sortThreadLinks(filtered, sort);
  }, [links, filter, query, sort]);

  if (panel !== 'links') return null;

  const copyMarkdown = () => {
    const md = formatLinksMarkdown(shown, storyTitle ?? undefined, storyId);
    void navigator.clipboard.writeText(md).then(
      () => toast(`Copied ${plural(shown.length, 'link')} as Markdown.`),
      () => toast('Copy was blocked by the browser.'),
    );
  };

  return (
    <div
      class="mg-drawer mg-links-drawer"
      role="dialog"
      aria-label="Links in this thread"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPanel(null);
        }
      }}
    >
      <div class="mg-drawer-head">
        <h2>
          Links <span class="mg-count">{links.length}</span>
        </h2>
        <div class="mg-drawer-acts">
          {shown.length > 0 && (
            <button type="button" class="mg-btn mg-btn-ghost mg-links-copy" onClick={copyMarkdown} title="Copy filtered links as Markdown">
              <IconCopy size={14} />
              <span>Copy MD</span>
            </button>
          )}
          <button type="button" class="mg-icon-btn" aria-label="Close links" onClick={() => setPanel(null)}>
            <IconClose size={16} />
          </button>
        </div>
      </div>

      <input
        class="mg-input mg-lib-search"
        type="search"
        placeholder="Filter URLs, domains, authors or context"
        value={query}
        onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
      />

      {activeChips.length > 2 && (
        <div class="mg-chips" role="radiogroup" aria-label="Link type">
          {activeChips.map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={filter === f}
              class={filter === f ? 'is-on' : ''}
              onClick={() => setFilter(f)}
            >
              {FILTER_LABELS[f]}
              {f !== 'all' && <span class="mg-chip-n">{counts[f]}</span>}
            </button>
          ))}
        </div>
      )}

      <div class="mg-links-bar">
        <span class="mg-links-shown">
          {shown.length === links.length ? plural(links.length, 'unique link') : `${shown.length} of ${links.length}`}
        </span>
        <div class="mg-seg mg-links-sort" role="radiogroup" aria-label="Sort links">
          <button type="button" role="radio" aria-checked={sort === 'cited'} class={sort === 'cited' ? 'is-on' : ''} onClick={() => setSort('cited')}>
            Most cited
          </button>
          <button type="button" role="radio" aria-checked={sort === 'order'} class={sort === 'order' ? 'is-on' : ''} onClick={() => setSort('order')}>
            Thread order
          </button>
        </div>
      </div>

      {shown.length === 0 ? (
        <p class="mg-lib-empty">No links match your filter.</p>
      ) : (
        <ul class="mg-links-list">
          {shown.map((link) => (
            <LinkCard key={link.key} link={link} newTab={newTab} onJump={(m) => jumpToMention(m, () => setPanel(null))} />
          ))}
        </ul>
      )}
    </div>
  );
}
