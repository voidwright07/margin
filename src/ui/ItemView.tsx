import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Comment, Page, Story } from '../hn/types';
import { newCommentIds, recordVisit, storyBookmark } from '../store/ops';
import type { Highlight } from '../store/schema';
import { getState, update, useStore } from '../store/store';
import { BookmarkButton, MoreLink, plural, UserLink } from './common';
import { CommentEditor, DeleteCommentModal } from './CommentActions';
import { enhanceCodeBlocks, enhanceCommentText } from './commentText';
import { Composer } from './Composer';
import { applyHighlights } from './highlight';
import { IconLink, IconUp } from './icons';
import { usePanel } from './panels';
import { CommentView, Thread } from './Thread';
import { extractThreadLinks } from './threadLinks';
import { ThreadLinksDrawer } from './LinksDrawer';
import { useStoryVote } from './StoryIndex';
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

function ThreadToolbar({ count, newCount, linksCount }: { count: number; newCount: number; linksCount: number }) {
  const [all, setAll] = useState(false);
  const [panel, setPanel] = usePanel();
  const linksOpen = panel === 'links';
  const jump = () => document.dispatchEvent(new CustomEvent('margin:next-new'));
  return (
    <div class="mg-thread-bar">
      <h2>{plural(count, 'comment')}</h2>
      {newCount > 0 && (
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
    </div>
  );
}

export function ItemView({ page: initial }: { page: ItemPage }) {
  const [page, setPage] = useState(initial);
  const [editingRoot, setEditingRoot] = useState(false);
  const [deletingRoot, setDeletingRoot] = useState(false);
  const newTab = useStore((s) => s.settings.openLinksInNewTab);
  const { root, comments, form } = page;
  const newIds = useVisit(root, comments);
  const op = root.type === 'story' ? root.by : null;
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
  // HN shows reply forms to logged-out readers too, but posting needs an account; send them to log in instead.
  const canPost = form !== null && page.meta.viewer !== null && page.meta.viewer !== 'unknown';
  const allHighlights = useStore((s) => s.highlights);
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
            onPosted={setPage}
          />
        </div>
      )}
      {comments.length > 0 && <ThreadToolbar count={comments.length} newCount={newIds.size} linksCount={links.length} />}
      <Thread comments={comments} op={op} newIds={newIds} showStory={false} onPosted={canPost ? setPage : null} itemId={root.type === 'story' ? root.id : (root.story?.id ?? root.id)} />
      {links.length > 0 && (
        <ThreadLinksDrawer
          links={links}
          storyTitle={root.type === 'story' ? root.title : (root.story?.title ?? null)}
          storyId={root.type === 'story' ? root.id : (root.story?.id ?? root.id)}
          newTab={newTab}
        />
      )}
      <MoreLink href={page.more} label="More comments" />
    </div>
  );
}

