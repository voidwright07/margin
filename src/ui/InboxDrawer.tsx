import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fetchUserThreads } from '../app/hn-client';
import type { Href, Page } from '../hn/types';
import { markAllRepliesRead, markRepliesRead, syncInbox, unreadReplies } from '../store/ops';
import type { InboxReply } from '../store/schema';
import { getState, update, useStore } from '../store/store';
import { ago, UserLink } from './common';
import { Composer } from './Composer';
import { IconClose, IconRefresh } from './icons';
import { extractInboxReplies, INBOX_POLL_MS } from './inbox';
import { usePanel } from './panels';
import { toast } from './toast';

type Filter = 'all' | 'unread';

/** Avoid overlapping fetches across effects in the same page. */
let inFlight: Promise<string | null> | null = null;

const refreshInbox = (user: string): Promise<string | null> => {
  if (inFlight) return inFlight;
  inFlight = fetchUserThreads(user)
    .then(async (res) => {
      if (!res.ok) return res.message;
      const replies = extractInboxReplies(res.comments, user, document);
      await update((s) => syncInbox(s, user, replies, Date.now()));
      return null;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
};

function InboxCard({
  item,
  unread,
  replying,
  onToggleReply,
  onMarkRead,
  onReplied,
}: {
  item: InboxReply;
  unread: boolean;
  replying: boolean;
  onToggleReply: () => void;
  onMarkRead: () => void;
  onReplied: () => void;
}) {
  return (
    <li class={`mg-inbox-card${unread ? ' is-unread' : ''}`}>
      <div class="mg-inbox-card-head">
        {unread && <span class="mg-inbox-dot" aria-label="Unread" />}
        <UserLink name={item.by} />
        {item.ageText && <span class="mg-inbox-age" title={item.time}>{item.ageText}</span>}
        {item.storyTitle && (
          <a class="mg-inbox-story" href={item.storyId ? `item?id=${item.storyId}` : item.href} onClick={onMarkRead}>
            on {item.storyTitle}
          </a>
        )}
      </div>
      <a class="mg-inbox-excerpt" href={item.href} onClick={onMarkRead}>
        {item.excerpt || '(no text)'}
      </a>
      {item.parentExcerpt && (
        <p class="mg-inbox-parent">
          ↳ to your comment: “{item.parentExcerpt}”
        </p>
      )}
      <div class="mg-inbox-card-acts">
        <a class="mg-act" href={item.href} onClick={onMarkRead}>
          view in thread
        </a>
        {item.replyHref && (
          <button type="button" class="mg-act" onClick={onToggleReply}>
            {replying ? 'cancel' : 'reply'}
          </button>
        )}
        {unread && (
          <button type="button" class="mg-act" onClick={onMarkRead}>
            mark read
          </button>
        )}
      </div>
      {replying && item.replyHref && (
        <div class="mg-inbox-composer">
          <Composer
            source={{ replyHref: item.replyHref as Href }}
            quotesFor={() => false}
            submitLabel="Reply"
            autoFocus
            onCancel={onToggleReply}
            onPosted={() => {
              toast('Reply posted.');
              onReplied();
            }}
          />
        </div>
      )}
    </li>
  );
}

/**
 * Manages passive + polite periodic reply inbox sync for the signed-in user, and renders the Inbox slide-over
 * drawer when `panel === 'inbox'`. Does zero network work when logged out or within the 5-minute poll window.
 */
export function InboxDrawer({ page }: { page: Page }) {
  const [panel, setPanel] = usePanel();
  const inbox = useStore((s) => s.inbox);
  const viewer = page.meta.viewer && page.meta.viewer !== 'unknown' ? page.meta.viewer.name : null;
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replyId, setReplyId] = useState<number | null>(null);
  const polledRef = useRef(false);

  const runRefresh = useCallback(async (user: string, surfaceError: boolean) => {
    setLoading(true);
    setError(null);
    const err = await refreshInbox(user);
    setLoading(false);
    if (err && surfaceError) setError(err);
  }, []);

  // 1) Passive zero-network sync when viewing your own threads page, and auto-mark-read when visiting an item.
  useEffect(() => {
    if (!viewer) return;
    if (page.kind === 'comments' && page.meta.section === 'threads' && page.meta.url.searchParams.get('id') === viewer) {
      const replies = extractInboxReplies(page.comments, viewer, document);
      void update((s) => syncInbox(s, viewer, replies, Date.now()));
      return;
    }
    if (page.kind === 'item') {
      const present = new Set(page.comments.map((c) => c.id));
      present.add(page.root.id);
      const unread = unreadReplies(getState().inbox, viewer)
        .filter((r) => present.has(r.id))
        .map((r) => r.id);
      if (unread.length > 0) void update((s) => markRepliesRead(s, unread));
    }
  }, [page, viewer]);

  // 2) Polite background check at most once every 5 minutes, delayed 1.5s so initial page render is untouched.
  useEffect(() => {
    if (!viewer || polledRef.current) return;
    const cur = getState().inbox;
    const stale = cur.user !== viewer || Date.now() - cur.checkedAt >= INBOX_POLL_MS;
    if (!stale) return;
    const timer = setTimeout(() => {
      if (document.hidden) return;
      polledRef.current = true;
      void runRefresh(viewer, false);
    }, 1500);
    return () => clearTimeout(timer);
  }, [viewer, runRefresh]);

  // 3) Opening the drawer for an uninitialized account fetches immediately so the user sees replies right away.
  useEffect(() => {
    if (panel !== 'inbox' || !viewer) return;
    const cur = getState().inbox;
    if (cur.user !== viewer || !cur.seeded) void runRefresh(viewer, true);
  }, [panel, viewer, runRefresh]);

  const items = useMemo(() => (viewer && inbox.user === viewer ? inbox.items : []), [inbox, viewer]);
  const seenSet = useMemo(() => new Set(inbox.user === viewer ? inbox.seen : []), [inbox, viewer]);
  const unread = useMemo(() => unreadReplies(inbox, viewer), [inbox, viewer]);
  const shown = useMemo(() => (filter === 'unread' ? unread : items), [filter, unread, items]);

  if (panel !== 'inbox' || !viewer) return null;

  return (
    <div
      class="mg-drawer mg-inbox-drawer"
      role="dialog"
      aria-label="Reply inbox"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPanel(null);
        }
      }}
    >
      <div class="mg-drawer-head">
        <h2>
          Inbox {unread.length > 0 && <span class="mg-new">{unread.length}</span>}
        </h2>
        <div class="mg-drawer-acts">
          {unread.length > 0 && (
            <button
              type="button"
              class="mg-btn mg-btn-ghost mg-links-copy"
              onClick={() => void update(markAllRepliesRead)}
            >
              Mark all read
            </button>
          )}
          <button
            type="button"
            class={`mg-icon-btn${loading ? ' is-spinning' : ''}`}
            aria-label="Refresh inbox"
            title="Check for new replies"
            disabled={loading}
            onClick={() => void runRefresh(viewer, true)}
          >
            <IconRefresh size={15} />
          </button>
          <button type="button" class="mg-icon-btn" aria-label="Close inbox" onClick={() => setPanel(null)}>
            <IconClose size={16} />
          </button>
        </div>
      </div>

      {items.length > 0 && (
        <div class="mg-chips" role="radiogroup" aria-label="Filter replies">
          <button type="button" role="radio" aria-checked={filter === 'all'} class={filter === 'all' ? 'is-on' : ''} onClick={() => setFilter('all')}>
            All <span class="mg-chip-n">{items.length}</span>
          </button>
          <button type="button" role="radio" aria-checked={filter === 'unread'} class={filter === 'unread' ? 'is-on' : ''} onClick={() => setFilter('unread')}>
            Unread <span class="mg-chip-n">{unread.length}</span>
          </button>
        </div>
      )}

      {error && <p class="mg-error">{error}</p>}

      {loading && items.length === 0 ? (
        <div class="mg-inbox-loading">
          <div class="mg-skeleton" />
          <div class="mg-skeleton" />
          <div class="mg-skeleton" />
        </div>
      ) : shown.length === 0 ? (
        <p class="mg-lib-empty">
          {filter === 'unread'
            ? 'You are all caught up.'
            : 'Replies to your comments will appear here automatically while you browse Hacker News.'}
        </p>
      ) : (
        <ul class="mg-inbox-list">
          {shown.map((item) => (
            <InboxCard
              key={item.id}
              item={item}
              unread={!seenSet.has(item.id)}
              replying={replyId === item.id}
              onToggleReply={() => setReplyId((cur) => (cur === item.id ? null : item.id))}
              onMarkRead={() => void update((s) => markRepliesRead(s, [item.id]))}
              onReplied={() => {
                setReplyId(null);
                void update((s) => markRepliesRead(s, [item.id]));
              }}
            />
          ))}
        </ul>
      )}

      <div class="mg-inbox-foot">
        <span>{inbox.user === viewer && inbox.checkedAt > 0 ? `Checked ${ago(inbox.checkedAt)}` : 'Not checked yet'}</span>
        <a href={`threads?id=${encodeURIComponent(viewer)}`}>All threads</a>
      </div>
    </div>
  );
}
