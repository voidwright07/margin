import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fetchItemMore } from '../app/hn-client';
import type { Comment, Page, Story } from '../hn/types';
import { newCommentIds, recordVisit, storyBookmark } from '../store/ops';
import type { Highlight } from '../store/schema';
import { getState, update, useStore } from '../store/store';
import { BookmarkButton, MoreLink, plural, UserLink } from './common';
import { CommentEditor, DeleteCommentModal } from './CommentActions';
import { enhanceCodeBlocks, enhanceCommentText } from './commentText';
import { Composer } from './Composer';
import { applyHighlights } from './highlight';
import { detectHiringThread, type HiringKind } from './hiring';
import { HiringBoard } from './HiringBoard';
import { IconBriefcase, IconLink, IconUp } from './icons';
import { focusComment } from './keyboard';
import { usePanel } from './panels';
import { CommentView, FOCUS_COMMENT_EVENT, Thread } from './Thread';
import {
  applyThreadFilter,
  stepFilterMatch,
  surfaceOwnComments,
  threadFilterCounts,
  type ThreadFilter,
  type ThreadFilterCounts,
} from './threadFilters';
import { extractThreadLinks } from './threadLinks';
import { ThreadLinksDrawer } from './LinksDrawer';
import { useStoryVote } from './StoryIndex';
import { toast } from './toast';
import { useHnToggle } from './useToggle';

type ItemPage = Extract<Page, { kind: 'item' }>;

function StoryText({ story, highlights, canQuote }: { story: Story; highlights: Highlight[]; canQuote: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.innerHTML = story.text ?? '';
    enhanceCommentText(el);
    applyHighlights(el, highlights);
    enhanceCodeBlocks(el);
  }, [story.text, highlights]);
  return <div ref={ref} class="mg-toptext mg-commtext" data-mg-text data-comment-id="" data-item-id={story.id} data-can-quote={String(canQuote)} />;
}

function StoryHeader({ story, newTab, canQuote }: { story: Story; newTab: boolean; canQuote: boolean }) {
  const { vote, score } = useStoryVote(story);
  const fave = useHnToggle('fave', story.actions.unfave, story.actions.fave);
  const flag = useHnToggle('flag', story.actions.unflag, story.actions.flag);
  const hide = useHnToggle('hide', story.actions.unhide, story.actions.hide);
  const highlights = useStore((s) => s.highlights);
  const own = useMemo(() => highlights.filter((h) => h.itemId === story.id && h.commentId === null), [highlights, story.id]);
  const external = /^https?:/.test(story.url);
  return (
    <header class="mg-item-head">
      <div class="mg-item-titlerow">
        {vote.available && (
          <button type="button" class={`mg-vote mg-vote-lg${vote.active ? ' is-on' : ''}`} data-mg-vote aria-pressed={vote.active} title={vote.active ? 'Remove your vote (u)' : 'Upvote (u)'} onClick={vote.toggle}>
            <IconUp size={16} />
          </button>
        )}
        <div>
          <h1 class="mg-item-title">
            <a href={story.url} target={external && newTab ? '_blank' : undefined} rel={external ? 'noopener' : undefined} data-mg-open>
              {story.title}
            </a>
          </h1>
          {story.site && (
            <a class="mg-site" href={`from?site=${story.site}`}>
              {story.site}
            </a>
          )}
        </div>
      </div>
      <div class="mg-meta mg-item-meta">
        {score !== null && <span>{plural(score, 'point')}</span>}
        {story.by && (
          <span>
            by <UserLink name={story.by} />
          </span>
        )}
        <span title={story.time}>{story.ageText}</span>
        {story.comments !== null && <span>{plural(story.comments, 'comment')}</span>}
        <span class="mg-meta-acts">
          {fave.available && (
            <button type="button" class={`mg-act${fave.active ? ' is-on' : ''}`} onClick={fave.toggle}>
              {fave.active ? 'unfavorite' : 'favorite'}
            </button>
          )}
          {hide.available && (
            <button type="button" class="mg-act" onClick={hide.toggle}>
              {hide.active ? 'unhide' : 'hide'}
            </button>
          )}
          {flag.available && (
            <button type="button" class="mg-act" onClick={flag.toggle}>
              {flag.active ? 'unflag' : 'flag'}
            </button>
          )}
          {story.actions.past && (
            <a class="mg-act" href={story.actions.past}>
              past
            </a>
          )}
          {story.actions.edit && <a class="mg-act" href={story.actions.edit}>edit</a>}
          {story.actions.delete && <a class="mg-act" href={story.actions.delete}>delete</a>}
          <BookmarkButton label="story" make={() => storyBookmark(story, Date.now())} />
        </span>
      </div>
      {story.text && <StoryText story={story} highlights={own} canQuote={canQuote} />}
    </header>
  );
}

/** Ids new since the previous visit; computed once per page load, before this visit is recorded. */
function useVisit(root: Story | Comment, comments: Comment[]): ReadonlySet<number> {
  const [newIds] = useState(() =>
    root.type === 'story' ? newCommentIds(getState().history[String(root.id)], comments.map((c) => c.id)) : new Set<number>(),
  );
  useEffect(() => {
    if (root.type !== 'story') return;
    void update((s) => recordVisit(s, root, comments.map((c) => c.id), Date.now()));
  }, [root, comments]);
  return newIds;
}

function ThreadToolbar({
  count,
  newCount,
  linksCount,
  hiringKind,
  jobCount,
  jobMode,
  onJobMode,
}: {
  count: number;
  newCount: number;
  linksCount: number;
  hiringKind: HiringKind | null;
  jobCount: number;
  jobMode: boolean;
  onJobMode: (on: boolean) => void;
}) {
  const [all, setAll] = useState(false);
  const [panel, setPanel] = usePanel();
  const linksOpen = panel === 'links';
  const jump = () => document.dispatchEvent(new CustomEvent('margin:next-new'));
  const boardLabel = hiringKind === 'seeking' ? 'Candidate Board' : 'Job Board';
  return (
    <div class="mg-thread-bar">
      {hiringKind ? (
        <div class="mg-jb-mode" role="tablist" aria-label="View mode">
          <button type="button" role="tab" aria-selected={jobMode} class={jobMode ? 'is-on' : undefined} onClick={() => onJobMode(true)}>
            <IconBriefcase size={13} />
            <span>{boardLabel}</span>
            <span class="mg-jb-mode-n">{jobCount}</span>
          </button>
          <button type="button" role="tab" aria-selected={!jobMode} class={!jobMode ? 'is-on' : undefined} onClick={() => onJobMode(false)}>
            <span>Classic Thread</span>
            <span class="mg-count">{count}</span>
          </button>
        </div>
      ) : (
        <h2>{plural(count, 'comment')}</h2>
      )}
      {!jobMode && newCount > 0 && (
        <button type="button" class="mg-btn mg-btn-accent" onClick={jump} title="Jump to the next new comment (n)">
          {plural(newCount, 'new comment')}
        </button>
      )}
      <span class="mg-spacer" />
      {linksCount > 0 && (
        <button
          type="button"
          class={`mg-btn mg-btn-ghost mg-links-btn${linksOpen ? ' is-on' : ''}`}
          data-mg-links
          aria-expanded={linksOpen}
          title="Links mentioned in this thread (Shift+L)"
          onClick={() => setPanel(linksOpen ? null : 'links')}
        >
          <IconLink size={14} />
          <span>Links</span>
          <span class="mg-links-btn-n">{linksCount}</span>
        </button>
      )}
      {!jobMode && (
        <button
          type="button"
          class="mg-btn mg-btn-ghost"
          onClick={() => {
            document.dispatchEvent(new CustomEvent('margin:collapse-all', { detail: !all }));
            setAll(!all);
          }}
        >
          {all ? 'Expand all' : 'Collapse all'}
        </button>
      )}
    </div>
  );
}

const FILTER_META: ReadonlyArray<{ id: Exclude<ThreadFilter, 'all'>; label: string; dot: string }> = [
  { id: 'op', label: 'OP', dot: 'op' },
  { id: 'new', label: 'New', dot: 'new' },
  { id: 'code', label: 'Code & links', dot: 'code' },
  { id: 'saved', label: 'Saved', dot: 'saved' },
];

function ThreadFilterBar({
  filter,
  counts,
  jumpPos,
  onFilter,
  onStep,
}: {
  filter: ThreadFilter;
  counts: ThreadFilterCounts;
  jumpPos: { pos: number; total: number } | null;
  onFilter: (f: ThreadFilter) => void;
  onStep: (dir: 1 | -1) => void;
}) {
  const available = FILTER_META.filter((m) => counts[m.id] > 0);
  if (available.length === 0) return null;
  const activeMeta = FILTER_META.find((m) => m.id === filter);

  return (
    <div class="mg-tfilter" data-mg-thread-filters role="region" aria-label="Filter thread comments">
      <div class="mg-tfilter-pills" role="group" aria-label="Comment filters">
        <button
          type="button"
          class={`mg-tfilter-pill${filter === 'all' ? ' is-on' : ''}`}
          aria-pressed={filter === 'all'}
          onClick={() => onFilter('all')}
        >
          All
        </button>
        {available.map((m) => {
          const on = filter === m.id;
          return (
            <button
              key={m.id}
              type="button"
              class={`mg-tfilter-pill${on ? ' is-on' : ''}`}
              aria-pressed={on}
              data-mg-filter={m.id}
              onClick={() => onFilter(on ? 'all' : m.id)}
            >
              <i class={`mg-tfilter-dot mg-tfilter-dot-${m.dot}`} aria-hidden="true" />
              <span>{m.label}</span>
              <span class="mg-tfilter-n">{counts[m.id]}</span>
            </button>
          );
        })}
      </div>

      {activeMeta && (
        <div class="mg-tfilter-jump">
          <button
            type="button"
            class="mg-tfilter-step"
            title={`Previous ${activeMeta.label} comment`}
            aria-label={`Previous ${activeMeta.label} comment`}
            onClick={() => onStep(-1)}
          >
            ↑ {activeMeta.label}
          </button>
          {jumpPos && <span class="mg-tfilter-pos">{jumpPos.pos}/{jumpPos.total}</span>}
          <button
            type="button"
            class="mg-tfilter-step"
            title={`Next ${activeMeta.label} comment`}
            aria-label={`Next ${activeMeta.label} comment`}
            onClick={() => onStep(1)}
          >
            ↓ {activeMeta.label}
          </button>
        </div>
      )}
    </div>
  );
}

export function ItemView({ page: initial }: { page: ItemPage }) {
  const [page, setPage] = useState(initial);
  const [editingRoot, setEditingRoot] = useState(false);
  const [deletingRoot, setDeletingRoot] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [threadFilter, setThreadFilter] = useState<ThreadFilter>('all');
  const [jumpId, setJumpId] = useState<number | null>(null);
  const [jumpPos, setJumpPos] = useState<{ pos: number; total: number } | null>(null);
  // Inline replies posted in this session stay directly beneath their parent instead of hoisting the whole thread.
  const [inPlaceReplyIds, setInPlaceReplyIds] = useState<ReadonlySet<number>>(() => new Set());
  // Comments posted in this session always remain visible even when a thread filter is active.
  const [postedIds, setPostedIds] = useState<ReadonlySet<number>>(() => new Set());
  const pendingPost = useRef<{ createdId: number | null; parentId: number | null; parentTop: number | null } | null>(null);
  const newTab = useStore((s) => s.settings.openLinksInNewTab);
  const bookmarks = useStore((s) => s.bookmarks);
  const { root, comments, form } = page;
  const hiringKind = useMemo(() => (root.type === 'story' ? detectHiringThread(root) : null), [root]);
  const [jobMode, setJobMode] = useState(
    () => hiringKind !== null && !/^#\d+$/.test(globalThis.location?.hash ?? ''),
  );
  const pendingJump = useRef<number | null>(null);
  const jobCount = useMemo(
    () => (hiringKind ? comments.filter((c) => c.depth === 0 && !c.deleted && !c.dead).length : 0),
    [hiringKind, comments],
  );
  const newIds = useVisit(root, comments);
  const op = root.type === 'story' ? root.by : null;
  // HN shows reply forms to logged-out readers too, but posting needs an account; send them to log in instead.
  const viewer = page.meta.viewer && page.meta.viewer !== 'unknown' ? page.meta.viewer.name : null;
  const canPost = form !== null && viewer !== null;
  const orderedComments = useMemo(() => surfaceOwnComments(comments, viewer, inPlaceReplyIds), [comments, viewer, inPlaceReplyIds]);
  const allHighlights = useStore((s) => s.highlights);
  const storyItemId = root.type === 'story' ? root.id : (root.story?.id ?? root.id);

  const filterCtx = useMemo(() => {
    const savedIds = new Set(bookmarks.filter((b) => b.type === 'comment').map((b) => b.id as number));
    const highlightedIds = new Set(
      allHighlights
        .filter((h) => h.itemId === storyItemId && h.commentId !== null)
        .map((h) => h.commentId as number),
    );
    return { op, newIds, savedIds, highlightedIds, pinnedIds: postedIds };
  }, [bookmarks, allHighlights, storyItemId, op, newIds, postedIds]);

  const filterCounts = useMemo(() => threadFilterCounts(orderedComments, filterCtx), [orderedComments, filterCtx]);
  const filteredThread = useMemo(
    () => applyThreadFilter(orderedComments, threadFilter, filterCtx),
    [orderedComments, threadFilter, filterCtx],
  );
  const matchedSet = useMemo(() => {
    if (threadFilter === 'all') return null;
    const set = new Set(filteredThread.matchedIds);
    for (const id of postedIds) set.add(id);
    return set;
  }, [threadFilter, filteredThread.matchedIds, postedIds]);

  useEffect(() => {
    if (threadFilter !== 'all' && filterCounts[threadFilter] === 0) setThreadFilter('all');
    setJumpId(null);
    setJumpPos(null);
  }, [threadFilter, filterCounts]);

  const stepFilter = (dir: 1 | -1) => {
    const hit = stepFilterMatch(filteredThread.matchedIds, jumpId, dir);
    if (!hit) return;
    setJumpId(hit.id);
    setJumpPos({ pos: hit.pos, total: hit.total });
    document.dispatchEvent(new CustomEvent<number>(FOCUS_COMMENT_EVENT, { detail: hit.id }));
  };

  useEffect(() => {
    const onFocusComment = (e: Event) => {
      const id = (e as CustomEvent<number>).detail;
      if (typeof id !== 'number') return;
      if (jobMode) {
        pendingJump.current = id;
        setJobMode(false);
        return;
      }
      if (threadFilter !== 'all' && !filteredThread.comments.some((c) => c.id === id)) {
        pendingJump.current = id;
        setThreadFilter('all');
      }
    };
    document.addEventListener(FOCUS_COMMENT_EVENT, onFocusComment);
    if (!hiringKind) return () => document.removeEventListener(FOCUS_COMMENT_EVENT, onFocusComment);
    const onToggle = () => setJobMode((m) => !m);
    document.addEventListener('margin:toggle-job-board', onToggle);
    return () => {
      document.removeEventListener('margin:toggle-job-board', onToggle);
      document.removeEventListener(FOCUS_COMMENT_EVENT, onFocusComment);
    };
  }, [hiringKind, jobMode, threadFilter, filteredThread.comments]);

  useEffect(() => {
    if (jobMode || pendingJump.current === null) return;
    const id = pendingJump.current;
    pendingJump.current = null;
    requestAnimationFrame(() => {
      document.dispatchEvent(new CustomEvent<number>(FOCUS_COMMENT_EVENT, { detail: id }));
    });
  }, [jobMode, threadFilter]);

  const jumpToThread = (commentId: number) => {
    pendingJump.current = commentId;
    setJobMode(false);
  };

  const loadMoreComments = async () => {
    if (!page.more || loadingMore) return;
    setLoadingMore(true);
    const res = await fetchItemMore(page.more);
    setLoadingMore(false);
    if (!res.ok) {
      toast(res.message);
      return;
    }
    setPage((p) => {
      const seen = new Set(p.comments.map((c) => c.id));
      const added = res.comments.filter((c) => !seen.has(c.id));
      return { ...p, comments: [...p.comments, ...added], more: res.more };
    });
  };
  const links = useMemo(
    () =>
      extractThreadLinks(comments, document, {
        op,
        storyUrl: root.type === 'story' ? root.url : null,
        storyId: root.type === 'story' ? root.id : root.story?.id,
        rootText: root.type === 'story' ? root.text : root.html,
        rootAge: root.ageText,
      }),
    [comments, root, op],
  );
  const handlePosted = (next: ItemPage, parentId: number | null = null) => {
    const sameRoot = next.root.id === page.root.id;
    const nextViewer = next.meta.viewer && next.meta.viewer !== 'unknown' ? next.meta.viewer.name : viewer;
    const prevIds = new Set(page.comments.map((c) => c.id));
    const created =
      sameRoot && nextViewer
        ? ((parentId !== null
            ? next.comments.find((c) => !prevIds.has(c.id) && !c.deleted && c.by === nextViewer && c.parentId === parentId)
            : next.comments.find((c) => !prevIds.has(c.id) && !c.deleted && c.by === nextViewer && c.depth === 0)) ??
          next.comments.find((c) => !prevIds.has(c.id) && !c.deleted && c.by === nextViewer))
        : undefined;

    const parentEl = sameRoot && parentId !== null ? document.getElementById(String(parentId)) : null;
    const parentTop = parentEl ? parentEl.getBoundingClientRect().top : null;

    if (created) {
      setPostedIds((prev) => new Set([...prev, created.id]));
      if (parentId !== null) {
        setInPlaceReplyIds((prev) => new Set([...prev, created.id]));
      }
    }

    if (sameRoot && (created || parentId !== null)) {
      pendingPost.current = { createdId: created?.id ?? null, parentId, parentTop };
    }

    setPage(next);
  };

  useLayoutEffect(() => {
    const pending = pendingPost.current;
    if (!pending) return;
    pendingPost.current = null;

    // Keep the parent comment anchored at its exact viewport offset before paint so layout changes
    // earlier in HN's freshly fetched HTML never shift the reader's position.
    if (pending.parentId !== null && pending.parentTop !== null) {
      const parentEl = document.getElementById(String(pending.parentId));
      if (parentEl) {
        const delta = parentEl.getBoundingClientRect().top - pending.parentTop;
        if (Math.abs(delta) > 0.5) window.scrollBy(0, delta);
      }
    }

    if (pending.createdId !== null) {
      focusComment(pending.createdId);
    }
  }, [page]);

  const rootHighlights = useMemo(() => allHighlights.filter((h) => h.commentId === root.id), [allHighlights, root.id]);
  // Quotes from the story text (no comment id) or from the root comment go in the top box.
  const quotesForRoot = useMemo(() => (id: number | null) => id === null || id === root.id, [root.id]);

  const rootComment =
    root.type === 'comment' ? (
      <div class="mg-root-comment">
        <CommentView
          row={{ comment: root, index: 0, ancestors: [], lines: [], size: 1, collapsed: false, repliesShown: false }}
          itemId={root.story?.id ?? root.id}
          canQuote={canPost}
          op={null}
          me={viewer}
          isNew={false}
          showStory
          onToggle={() => {}}
          onCollapseAncestor={() => {}}
          onReply={null}
          onEdit={root.actions.edit ? () => setEditingRoot((e) => !e) : null}
          onDelete={root.actions.delete ? () => setDeletingRoot(true) : null}
          parent={null}
          root={null}
          highlights={rootHighlights}
          editor={
            editingRoot && root.actions.edit ? (
              <CommentEditor
                commentId={root.id}
                editHref={root.actions.edit}
                onSaved={(html) => {
                  setPage((p) => (p.root.type === 'comment' ? { ...p, root: { ...p.root, html } } : p));
                  setEditingRoot(false);
                }}
                onCancel={() => setEditingRoot(false)}
              />
            ) : null
          }
          reply={null}
        />
        {deletingRoot && root.actions.delete && (
          <DeleteCommentModal
            comment={root}
            deleteHref={root.actions.delete}
            onDeleted={() => {
              setPage((p) => (p.root.type === 'comment' ? { ...p, root: { ...p.root, deleted: true, by: '', html: '', actions: {} } } : p));
              setEditingRoot(false);
              setDeletingRoot(false);
            }}
            onClose={() => setDeletingRoot(false)}
          />
        )}
      </div>
    ) : null;

  return (
    <div class="mg-item">
      {root.type === 'story' ? <StoryHeader story={root} newTab={newTab} canQuote={canPost} /> : rootComment}
      {form && !canPost && (
        <p class="mg-login-prompt">
          <a class="mg-btn" href={`login?goto=${encodeURIComponent(`item?id=${root.id}`)}`}>Log in to comment</a>
        </p>
      )}
      {form && canPost && (
        <div class="mg-root-composer">
          <Composer
            source={{ form }}
            quotesFor={quotesForRoot}
            submitLabel={root.type === 'story' ? 'Add comment' : 'Reply'}
            onPosted={handlePosted}
          />
        </div>
      )}
      {comments.length > 0 && (
        <ThreadToolbar
          count={comments.length}
          newCount={newIds.size}
          linksCount={links.length}
          hiringKind={hiringKind}
          jobCount={jobCount}
          jobMode={jobMode}
          onJobMode={setJobMode}
        />
      )}
      {hiringKind && jobMode && root.type === 'story' ? (
        <HiringBoard
          kind={hiringKind}
          storyId={root.id}
          storyTitle={root.title}
          comments={comments}
          more={page.more}
          loadingMore={loadingMore}
          newTab={newTab}
          onLoadMore={loadMoreComments}
          onJumpToThread={jumpToThread}
        />
      ) : (
        <>
          {comments.length > 0 && (
            <ThreadFilterBar
              filter={threadFilter}
              counts={filterCounts}
              jumpPos={jumpPos}
              onFilter={setThreadFilter}
              onStep={stepFilter}
            />
          )}
          <Thread
            comments={filteredThread.comments}
            op={op}
            me={viewer}
            newIds={newIds}
            showStory={false}
            onPosted={canPost ? handlePosted : null}
            itemId={storyItemId}
            matchedIds={matchedSet}
          />
          <MoreLink href={page.more} label="More comments" />
        </>
      )}
      {links.length > 0 && (
        <ThreadLinksDrawer
          links={links}
          storyTitle={root.type === 'story' ? root.title : (root.story?.title ?? null)}
          storyId={root.type === 'story' ? root.id : (root.story?.id ?? root.id)}
          newTab={newTab}
        />
      )}
    </div>
  );
}

