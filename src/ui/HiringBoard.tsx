import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Comment, Href } from '../hn/types';
import { commentBookmark, toggleBookmark, toggleJobApplied, toggleJobHidden, unhideJobs } from '../store/ops';
import { update, useStore } from '../store/store';
import { plural, UserLink } from './common';
import { enhanceCodeBlocks, enhanceCommentText } from './commentText';
import {
  DEFAULT_JOB_FILTER,
  extractJobListings,
  filterAndSortJobs,
  jobsToMarkdown,
  topStacks,
  type HiringKind,
  type JobFilter,
  type JobListing,
  type JobSort,
  type WorkMode,
} from './hiring';
import { IconBookmark, IconCheck, IconClose, IconComment, IconCopy, IconExternal, IconSearch } from './icons';
import { toast } from './toast';

type Props = {
  kind: HiringKind;
  storyId: number;
  storyTitle: string;
  comments: Comment[];
  more: Href | null;
  loadingMore: boolean;
  newTab: boolean;
  onLoadMore: () => void;
  onJumpToThread: (commentId: number) => void;
};

const WORK_LABEL: Record<WorkMode, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'Onsite',
};

function FormattedHtml({ html, className }: { html: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = html;
    enhanceCommentText(el);
    enhanceCodeBlocks(el);
  }, [html]);
  return <div ref={ref} class={className ?? 'mg-commtext mg-jb-full'} />;
}

function JobCard({
  job,
  kind,
  storyId,
  storyTitle,
  saved,
  applied,
  hidden,
  activeStack,
  newTab,
  onSelectStack,
  onJumpToThread,
}: {
  job: JobListing;
  kind: HiringKind;
  storyId: number;
  storyTitle: string;
  saved: boolean;
  applied: boolean;
  hidden: boolean;
  activeStack: string | null;
  newTab: boolean;
  onSelectStack: (stack: string) => void;
  onJumpToThread: (commentId: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showReplies, setShowReplies] = useState(false);

  const onSave = () => {
    void update((s) => toggleBookmark(s, commentBookmark(job.comment, { id: storyId, title: storyTitle }, Date.now())));
    toast(saved ? 'Removed from Library.' : 'Saved to Library.');
  };

  const onApplied = () => {
    void update((s) => toggleJobApplied(s, job.id));
    toast(applied ? 'Cleared Applied mark.' : `Marked ${job.company} as Applied.`);
  };

  const onHide = () => {
    void update((s) => toggleJobHidden(s, job.id));
    toast(hidden ? `Restored ${job.company}.` : `Hidden ${job.company}.`);
  };

  const onCopyEmail = () => {
    if (!job.email) return;
    navigator.clipboard?.writeText(job.email).then(
      () => toast(`Copied ${job.email}`),
      () => toast('Could not copy email.'),
    );
  };

  return (
    <article class={`mg-jb-card${applied ? ' is-applied' : ''}${expanded ? ' is-open' : ''}`} data-mg-job={job.id}>
      <header class="mg-jb-card-head">
        <div class="mg-jb-card-title">
          <h3 class="mg-jb-company">{job.company}</h3>
          {job.headline && <p class="mg-jb-headline">{job.headline}</p>}
        </div>
        <div class="mg-jb-card-meta">
          <UserLink name={job.comment.by} />
          <span title={job.comment.time}>{job.comment.ageText}</span>
        </div>
      </header>

      {(job.workModes.length > 0 || job.salary || job.location || job.visa || applied) && (
        <div class="mg-jb-badges">
          {applied && (
            <span class="mg-jb-pill mg-jb-pill-applied">
              <IconCheck size={12} />
              Applied
            </span>
          )}
          {job.workModes.map((m) => (
            <span key={m} class={`mg-jb-pill mg-jb-pill-${m}`}>
              {WORK_LABEL[m]}
            </span>
          ))}
          {job.salary && <span class="mg-jb-pill mg-jb-pill-salary">{job.salary}</span>}
          {job.location && <span class="mg-jb-pill mg-jb-pill-loc">{job.location}</span>}
          {job.visa && <span class="mg-jb-pill mg-jb-pill-visa">{kind === 'seeking' ? 'Relocate / Visa' : 'Visa'}</span>}
        </div>
      )}

      {job.stacks.length > 0 && (
        <div class="mg-jb-stacks" aria-label="Detected stack">
          {job.stacks.slice(0, 8).map((stack) => (
            <button
              key={stack}
              type="button"
              class={`mg-jb-stack${activeStack === stack ? ' is-on' : ''}`}
              onClick={() => onSelectStack(stack)}
              title={`Filter by ${stack}`}
            >
              {stack}
            </button>
          ))}
        </div>
      )}

      {expanded ? (
        <FormattedHtml html={job.comment.html} />
      ) : (
        <p class="mg-jb-excerpt" onClick={() => setExpanded(true)}>
          {job.excerpt}
        </p>
      )}

      <footer class="mg-jb-card-foot">
        <button type="button" class="mg-jb-act" aria-expanded={expanded} onClick={() => setExpanded((e) => !e)}>
          {expanded ? 'Collapse' : 'Expand post'}
        </button>

        {job.replies.length > 0 && (
          <button
            type="button"
            class={`mg-jb-act${showReplies ? ' is-on' : ''}`}
            aria-expanded={showReplies}
            onClick={() => setShowReplies((r) => !r)}
          >
            <IconComment size={13} />
            <span>{plural(job.replies.length, 'reply', 'replies')}</span>
          </button>
        )}

        <span class="mg-spacer" />

        {job.email && (
          <button type="button" class="mg-jb-act" onClick={onCopyEmail} title={`Copy ${job.email}`}>
            <IconCopy size={13} />
            <span>Email</span>
          </button>
        )}

        {job.applyUrl && (
          <a
            class="mg-jb-act mg-jb-act-link"
            href={job.applyUrl}
            target={newTab ? '_blank' : '_blank'}
            rel="noopener noreferrer"
          >
            <span>{kind === 'seeking' ? 'Portfolio' : 'Apply'}</span>
            <IconExternal size={13} />
          </a>
        )}

        <button type="button" class={`mg-jb-act${saved ? ' is-on' : ''}`} aria-pressed={saved} onClick={onSave}>
          <IconBookmark size={13} filled={saved} />
          <span>{saved ? 'Saved' : 'Save'}</span>
        </button>

        {kind !== 'seeking' && (
          <button type="button" class={`mg-jb-act${applied ? ' is-on' : ''}`} aria-pressed={applied} onClick={onApplied}>
            <IconCheck size={13} />
            <span>{applied ? 'Applied' : 'Mark applied'}</span>
          </button>
        )}

        <button type="button" class="mg-jb-act" onClick={onHide} title={hidden ? 'Restore listing' : 'Hide listing'}>
          {hidden ? 'Restore' : 'Hide'}
        </button>

        <button type="button" class="mg-jb-act" onClick={() => onJumpToThread(job.id)} title="Open in Classic Thread to reply">
          Thread
        </button>
      </footer>

      {showReplies && job.replies.length > 0 && (
        <div class="mg-jb-replies">
          {job.replies.map((r) => (
            <div key={r.id} class="mg-jb-reply" style={{ '--jb-depth': Math.min(r.depth - 1, 4) }}>
              <div class="mg-jb-reply-meta">
                <UserLink name={r.by || '[deleted]'} />
                <span>{r.ageText}</span>
              </div>
              {r.deleted ? <p class="mg-deleted">[deleted]</p> : <FormattedHtml html={r.html} className="mg-commtext mg-jb-reply-body" />}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

export function HiringBoard({
  kind,
  storyId,
  storyTitle,
  comments,
  more,
  loadingMore,
  newTab,
  onLoadMore,
  onJumpToThread,
}: Props) {
  const [filter, setFilter] = useState<JobFilter>(DEFAULT_JOB_FILTER);
  const bookmarks = useStore((s) => s.bookmarks);
  const jobsState = useStore((s) => s.jobs);

  const listings = useMemo(() => extractJobListings(comments, kind), [comments, kind]);

  const savedIds = useMemo(
    () => new Set(bookmarks.filter((b) => b.type === 'comment').map((b) => b.id as number)),
    [bookmarks],
  );
  const appliedIds = useMemo(() => new Set(jobsState.applied), [jobsState.applied]);
  const hiddenIds = useMemo(() => new Set(jobsState.hidden), [jobsState.hidden]);

  const stats = useMemo(() => {
    let remote = 0;
    let hybrid = 0;
    let onsite = 0;
    let salary = 0;
    let visa = 0;
    let saved = 0;
    let applied = 0;
    let hidden = 0;
    for (const j of listings) {
      if (hiddenIds.has(j.id)) {
        hidden += 1;
        continue;
      }
      if (j.workModes.includes('remote')) remote += 1;
      if (j.workModes.includes('hybrid')) hybrid += 1;
      if (j.workModes.includes('onsite')) onsite += 1;
      if (j.salary) salary += 1;
      if (j.visa) visa += 1;
      if (savedIds.has(j.id)) saved += 1;
      if (appliedIds.has(j.id)) applied += 1;
    }
    return { remote, hybrid, onsite, salary, visa, saved, applied, hidden };
  }, [listings, savedIds, appliedIds, hiddenIds]);

  const stacks = useMemo(
    () => topStacks(listings.filter((j) => !hiddenIds.has(j.id)), 8),
    [listings, hiddenIds],
  );

  const visible = useMemo(
    () => filterAndSortJobs(listings, filter, savedIds, appliedIds, hiddenIds),
    [listings, filter, savedIds, appliedIds, hiddenIds],
  );

  const hasFilters =
    filter.query.trim() !== '' ||
    filter.workMode !== 'all' ||
    filter.hasSalary ||
    filter.visa ||
    filter.stack !== null ||
    filter.triage !== 'active';

  const unit = kind === 'seeking' ? 'candidate' : 'job';
  const unitPlural = kind === 'seeking' ? 'candidates' : 'jobs';

  const copyMarkdown = () => {
    const md = jobsToMarkdown(visible, storyTitle, storyId);
    navigator.clipboard?.writeText(md).then(
      () => toast(`Copied ${plural(visible.length, unit, unitPlural)} as Markdown.`),
      () => toast('Could not copy Markdown.'),
    );
  };

  const toggleWorkMode = (m: WorkMode) =>
    setFilter((f) => ({ ...f, workMode: f.workMode === m ? 'all' : m }));

  const toggleStack = (name: string) =>
    setFilter((f) => ({ ...f, stack: f.stack === name ? null : name }));

  const toggleTriage = (view: JobFilter['triage']) =>
    setFilter((f) => ({ ...f, triage: f.triage === view ? 'active' : view }));

  return (
    <section class="mg-jb" data-mg-job-board aria-label="Smart Job Board">
      <div class="mg-jb-bar">
        <div class="mg-jb-search-row">
          <label class="mg-jb-search">
            <IconSearch size={14} />
            <input
              type="search"
              value={filter.query}
              placeholder={
                kind === 'seeking'
                  ? 'Filter candidates by stack, location, or keyword…'
                  : 'Filter by company, role, location, or stack (e.g. rust remote)…'
              }
              aria-label="Filter listings"
              onInput={(e) => setFilter((f) => ({ ...f, query: e.currentTarget.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (filter.query) {
                    e.stopPropagation();
                    setFilter((f) => ({ ...f, query: '' }));
                  } else {
                    e.currentTarget.blur();
                  }
                }
              }}
            />
            {filter.query && (
              <button
                type="button"
                class="mg-jb-clear-q"
                aria-label="Clear search"
                onClick={() => setFilter((f) => ({ ...f, query: '' }))}
              >
                <IconClose size={13} />
              </button>
            )}
          </label>

          <select
            class="mg-jb-sort"
            aria-label="Sort listings"
            value={filter.sort}
            onChange={(e) => setFilter((f) => ({ ...f, sort: e.currentTarget.value as JobSort }))}
          >
            <option value="hn">HN order</option>
            <option value="newest">Newest first</option>
            <option value="salary">Salary listed</option>
            <option value="replies">Most replies</option>
          </select>

          <button
            type="button"
            class="mg-btn mg-btn-ghost mg-jb-md-btn"
            disabled={visible.length === 0}
            onClick={copyMarkdown}
            title="Copy currently visible listings as Markdown"
          >
            <IconCopy size={13} />
            <span>Copy MD</span>
          </button>
        </div>

        <div class="mg-jb-chips" role="group" aria-label="Quick filters">
          {stats.remote > 0 && (
            <button
              type="button"
              class={`mg-jb-chip${filter.workMode === 'remote' ? ' is-on' : ''}`}
              aria-pressed={filter.workMode === 'remote'}
              onClick={() => toggleWorkMode('remote')}
            >
              Remote <span>{stats.remote}</span>
            </button>
          )}
          {stats.hybrid > 0 && (
            <button
              type="button"
              class={`mg-jb-chip${filter.workMode === 'hybrid' ? ' is-on' : ''}`}
              aria-pressed={filter.workMode === 'hybrid'}
              onClick={() => toggleWorkMode('hybrid')}
            >
              Hybrid <span>{stats.hybrid}</span>
            </button>
          )}
          {stats.onsite > 0 && (
            <button
              type="button"
              class={`mg-jb-chip${filter.workMode === 'onsite' ? ' is-on' : ''}`}
              aria-pressed={filter.workMode === 'onsite'}
              onClick={() => toggleWorkMode('onsite')}
            >
              Onsite <span>{stats.onsite}</span>
            </button>
          )}
          {stats.salary > 0 && (
            <button
              type="button"
              class={`mg-jb-chip${filter.hasSalary ? ' is-on' : ''}`}
              aria-pressed={filter.hasSalary}
              onClick={() => setFilter((f) => ({ ...f, hasSalary: !f.hasSalary }))}
            >
              Lists salary <span>{stats.salary}</span>
            </button>
          )}
          {stats.visa > 0 && (
            <button
              type="button"
              class={`mg-jb-chip${filter.visa ? ' is-on' : ''}`}
              aria-pressed={filter.visa}
              onClick={() => setFilter((f) => ({ ...f, visa: !f.visa }))}
            >
              {kind === 'seeking' ? 'Relocate / Visa' : 'Visa'} <span>{stats.visa}</span>
            </button>
          )}

          <span class="mg-jb-chip-sep" aria-hidden="true" />

          <button
            type="button"
            class={`mg-jb-chip${filter.triage === 'saved' ? ' is-on' : ''}`}
            aria-pressed={filter.triage === 'saved'}
            onClick={() => toggleTriage('saved')}
          >
            Saved <span>{stats.saved}</span>
          </button>
          {kind !== 'seeking' && (
            <button
              type="button"
              class={`mg-jb-chip${filter.triage === 'applied' ? ' is-on' : ''}`}
              aria-pressed={filter.triage === 'applied'}
              onClick={() => toggleTriage('applied')}
            >
              Applied <span>{stats.applied}</span>
            </button>
          )}
          {stats.hidden > 0 && (
            <button
              type="button"
              class={`mg-jb-chip${filter.triage === 'hidden' ? ' is-on' : ''}`}
              aria-pressed={filter.triage === 'hidden'}
              onClick={() => toggleTriage('hidden')}
            >
              Hidden <span>{stats.hidden}</span>
            </button>
          )}
        </div>

        {stacks.length > 0 && (
          <div class="mg-jb-stack-row" role="group" aria-label="Popular stacks in this thread">
            <span class="mg-jb-stack-label">Stacks</span>
            {stacks.map((s) => (
              <button
                key={s.name}
                type="button"
                class={`mg-jb-stack-chip${filter.stack === s.name ? ' is-on' : ''}`}
                aria-pressed={filter.stack === s.name}
                onClick={() => toggleStack(s.name)}
              >
                {s.name} <span>{s.count}</span>
              </button>
            ))}
          </div>
        )}

        <div class="mg-jb-status">
          <span>
            Showing <strong>{visible.length}</strong> of {plural(listings.length - (filter.triage === 'hidden' ? 0 : stats.hidden), unit, unitPlural)}
            {filter.stack ? ` · ${filter.stack}` : ''}
          </span>
          <span class="mg-spacer" />
          {filter.triage === 'hidden' && stats.hidden > 0 && (
            <button
              type="button"
              class="mg-jb-reset"
              onClick={() => {
                void update((s) => unhideJobs(s, listings.map((j) => j.id)));
                setFilter((f) => ({ ...f, triage: 'active' }));
                toast('Restored hidden listings.');
              }}
            >
              Restore all hidden
            </button>
          )}
          {hasFilters && (
            <button type="button" class="mg-jb-reset" onClick={() => setFilter(DEFAULT_JOB_FILTER)}>
              Clear filters
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <div class="mg-jb-empty">
          <p>No {unitPlural} match the current filters.</p>
          {hasFilters && (
            <button type="button" class="mg-btn" onClick={() => setFilter(DEFAULT_JOB_FILTER)}>
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <div class="mg-jb-list">
          {visible.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              kind={kind}
              storyId={storyId}
              storyTitle={storyTitle}
              saved={savedIds.has(job.id)}
              applied={appliedIds.has(job.id)}
              hidden={hiddenIds.has(job.id)}
              activeStack={filter.stack}
              newTab={newTab}
              onSelectStack={toggleStack}
              onJumpToThread={onJumpToThread}
            />
          ))}
        </div>
      )}

      {more && (
        <div class="mg-jb-more">
          <button type="button" class="mg-btn" disabled={loadingMore} onClick={onLoadMore}>
            {loadingMore ? `Loading more ${unitPlural}…` : `Load more ${unitPlural}`}
          </button>
        </div>
      )}
    </section>
  );
}
