import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Comment } from '../hn/types';
import { useStore } from '../store/store';
import { IconUp, IconDown } from './icons';
import { usePanel } from './panels';
import {
  buildRadarEntries,
  matchesRadarFilter,
  nextRadarTarget,
  RADAR_MIN_COMMENTS,
  radarCounts,
  type RadarEntry,
  type RadarFilter,
} from './radar';
import { FOCUS_COMMENT_EVENT } from './Thread';

type Props = {
  comments: Comment[];
  itemId: number;
  op: string | null;
  newIds: ReadonlySet<number>;
};

const CANVAS_W = 40;

const cssVar = (style: CSSStyleDeclaration, name: string, fallback: string) =>
  style.getPropertyValue(name).trim() || fallback;

const jumpToComment = (id: number) => {
  document.dispatchEvent(new CustomEvent<number>(FOCUS_COMMENT_EVENT, { detail: id }));
};

export function ThreadRadar({ comments, itemId, op, newIds }: Props) {
  const enabled = useStore((s) => s.settings.threadRadar);
  const theme = useStore((s) => s.settings.theme);
  const bookmarks = useStore((s) => s.bookmarks);
  const highlights = useStore((s) => s.highlights);
  const [panel] = usePanel();

  const [filter, setFilter] = useState<RadarFilter>('all');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState(0);
  const [lastJumpId, setLastJumpId] = useState<number | null>(null);
  const [lens, setLens] = useState<[number, number]>([0, 0.25]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  const savedIds = useMemo(
    () => new Set(bookmarks.filter((b) => b.type === 'comment').map((b) => b.id as number)),
    [bookmarks],
  );
  const highlightedIds = useMemo(
    () =>
      new Set(
        highlights
          .filter((h) => h.itemId === itemId && h.commentId !== null)
          .map((h) => h.commentId as number),
      ),
    [highlights, itemId],
  );

  const entries = useMemo(
    () => buildRadarEntries(comments, { op, newIds, savedIds, highlightedIds }),
    [comments, op, newIds, savedIds, highlightedIds],
  );

  const counts = useMemo(() => radarCounts(entries), [entries]);
  const canvasH = Math.min(380, Math.max(130, Math.round(entries.length * 4.5)));

  // Keep filter valid if counts change
  useEffect(() => {
    if (filter !== 'all' && counts[filter] === 0) setFilter('all');
  }, [filter, counts]);

  // Track which slice of the thread is currently visible in the viewport (passive + rAF).
  useEffect(() => {
    if (!enabled || entries.length < RADAR_MIN_COMMENTS) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const nodes = document.querySelectorAll<HTMLElement>('#margin-root .mg-comment[data-comment-id]');
      if (nodes.length === 0) return;
      const vh = window.innerHeight || 800;
      let first = -1;
      let last = -1;
      for (let i = 0; i < nodes.length; i++) {
        const r = nodes[i]!.getBoundingClientRect();
        if (r.bottom >= 60 && r.top <= vh) {
          if (first === -1) first = i;
          last = i;
        }
      }
      if (first === -1) {
        const docH = Math.max(1, document.documentElement.scrollHeight - vh);
        const p = Math.min(1, Math.max(0, window.scrollY / docH));
        setLens([p * 0.85, Math.min(1, p * 0.85 + 0.15)]);
        return;
      }
      const total = Math.max(1, nodes.length);
      const start = first / total;
      const end = Math.min(1, Math.max(start + 0.06, (last + 1) / total));
      setLens([start, end]);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [enabled, entries.length]);

  // Paint Retina canvas whenever entries, filter, hover, lens, or theme change.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || entries.length < RADAR_MIN_COMMENTS) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = CANVAS_W * dpr;
    canvas.height = canvasH * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, CANVAS_W, canvasH);

    const cs = getComputedStyle(document.documentElement);
    const colors = {
      op: cssVar(cs, '--accent', '#ff6600'),
      new: cssVar(cs, '--hue-3', '#23998b'),
      signal: cssVar(cs, '--hue-2', '#c98a12'),
      saved: cssVar(cs, '--hue-6', '#7d5cc7'),
      normal: cssVar(cs, '--rule-strong', '#9a9fa8'),
      lens: cssVar(cs, '--ink', '#17191c'),
    };

    // Soft viewport lens pill behind bars
    const lensTop = Math.round(lens[0] * canvasH);
    const lensHeight = Math.max(16, Math.round((lens[1] - lens[0]) * canvasH));
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = colors.lens;
    ctx.beginPath();
    ctx.roundRect(1, lensTop, CANVAS_W - 2, Math.min(canvasH - lensTop, lensHeight), 5);
    ctx.fill();
    ctx.restore();

    const step = canvasH / entries.length;
    const barH = Math.max(1.5, Math.min(3, step - 1));
    const padX = 4;

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]!;
      const y = i * step + Math.max(0, (step - barH) / 2);
      const indent = Math.min(e.depth, 5) * 2.4;
      const avail = Math.max(8, CANVAS_W - padX * 2 - indent);
      const w = Math.max(4, e.weight * avail);
      const x = padX + indent;

      const match = matchesRadarFilter(e, filter);
      const isHovered = hoverIdx === i;

      let fill = colors.normal;
      if (filter !== 'all' && match) {
        fill = colors[filter];
      } else if (e.kind !== 'normal') {
        fill = colors[e.kind];
      }

      ctx.save();
      if (isHovered) {
        ctx.globalAlpha = 1;
      } else if (!match) {
        ctx.globalAlpha = 0.14;
      } else if (e.kind === 'normal') {
        ctx.globalAlpha = 0.55;
      } else {
        ctx.globalAlpha = 0.95;
      }
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x, y, isHovered ? Math.min(CANVAS_W - x - 2, w + 4) : w, isHovered ? Math.max(barH + 1, 3.2) : barH, 1.5);
      ctx.fill();
      ctx.restore();
    }
  }, [entries, canvasH, filter, hoverIdx, lens, theme]);

  if (!enabled || panel !== null || entries.length < RADAR_MIN_COMMENTS) return null;

  const idxFromEvent = (e: PointerEvent): { idx: number; y: number } => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const y = Math.min(rect.height, Math.max(0, e.clientY - rect.top));
    const idx = Math.min(entries.length - 1, Math.max(0, Math.floor((y / Math.max(1, rect.height)) * entries.length)));
    return { idx, y };
  };

  const onPointerMove = (e: PointerEvent) => {
    const { idx, y } = idxFromEvent(e);
    setHoverIdx(idx);
    setHoverY(y);
    if (draggingRef.current) {
      const target = entries[idx];
      if (target && target.id !== lastJumpId) {
        setLastJumpId(target.id);
        jumpToComment(target.id);
      }
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    draggingRef.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const { idx, y } = idxFromEvent(e);
    setHoverIdx(idx);
    setHoverY(y);
    const target = entries[idx];
    if (target) {
      setLastJumpId(target.id);
      jumpToComment(target.id);
    }
  };

  const onPointerUp = () => {
    draggingRef.current = false;
  };

  const onPointerLeave = () => {
    if (!draggingRef.current) setHoverIdx(null);
  };

  const stepJump = (dir: 1 | -1) => {
    const id = nextRadarTarget(entries, filter, lastJumpId, dir);
    if (id !== null) {
      setLastJumpId(id);
      jumpToComment(id);
    }
  };

  const toggleFilter = (f: Exclude<RadarFilter, 'all'>) => setFilter((cur) => (cur === f ? 'all' : f));

  const hovered: RadarEntry | null = hoverIdx !== null ? (entries[hoverIdx] ?? null) : null;
  const hasAnySignal = counts.op + counts.new + counts.signal + counts.saved > 0;
  const jumpLabel =
    filter === 'op'
      ? 'OP reply'
      : filter === 'new'
        ? 'new comment'
        : filter === 'saved'
          ? 'saved comment'
          : filter === 'signal'
            ? 'code/link comment'
            : 'highlighted comment';

  return (
    <aside class="mg-radar" data-mg-radar aria-label="Thread Radar minimap">
      {hasAnySignal && (
        <div class="mg-radar-legend" role="group" aria-label="Highlight comment types">
          {counts.op > 0 && (
            <button
              type="button"
              class={`mg-radar-dot mg-radar-dot-op${filter === 'op' ? ' is-on' : ''}`}
              aria-pressed={filter === 'op'}
              title={`Filter OP replies (${counts.op})`}
              onClick={() => toggleFilter('op')}
            />
          )}
          {counts.new > 0 && (
            <button
              type="button"
              class={`mg-radar-dot mg-radar-dot-new${filter === 'new' ? ' is-on' : ''}`}
              aria-pressed={filter === 'new'}
              title={`Filter new comments (${counts.new})`}
              onClick={() => toggleFilter('new')}
            />
          )}
          {counts.signal > 0 && (
            <button
              type="button"
              class={`mg-radar-dot mg-radar-dot-signal${filter === 'signal' ? ' is-on' : ''}`}
              aria-pressed={filter === 'signal'}
              title={`Filter code, links & deep dives (${counts.signal})`}
              onClick={() => toggleFilter('signal')}
            />
          )}
          {counts.saved > 0 && (
            <button
              type="button"
              class={`mg-radar-dot mg-radar-dot-saved${filter === 'saved' ? ' is-on' : ''}`}
              aria-pressed={filter === 'saved'}
              title={`Filter bookmarked & highlighted (${counts.saved})`}
              onClick={() => toggleFilter('saved')}
            />
          )}
        </div>
      )}

      <div class="mg-radar-stage">
        <canvas
          ref={canvasRef}
          class="mg-radar-canvas"
          style={{ width: `${CANVAS_W}px`, height: `${canvasH}px` }}
          onPointerMove={onPointerMove}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={onPointerLeave}
        />

        {hovered && (
          <div
            class="mg-radar-tip"
            style={{ top: `${Math.min(canvasH - 64, Math.max(0, hoverY - 22))}px` }}
            role="status"
          >
            <div class="mg-radar-tip-head">
              <strong>{hovered.by}</strong>
              {hovered.isOp && <span class="mg-op">OP</span>}
              {hovered.isNew && <span class="mg-radar-tag mg-radar-tag-new">new</span>}
              {hovered.isSaved && <span class="mg-radar-tag mg-radar-tag-saved">saved</span>}
              {hovered.hasCode && <span class="mg-radar-tag mg-radar-tag-sig">code</span>}
              {!hovered.hasCode && hovered.hasLink && <span class="mg-radar-tag mg-radar-tag-sig">link</span>}
              <span class="mg-radar-tip-age">{hovered.ageText}</span>
            </div>
            <p class="mg-radar-tip-body">{hovered.excerpt}</p>
          </div>
        )}
      </div>

      {hasAnySignal && (
        <div class="mg-radar-nav">
          <button type="button" class="mg-radar-step" title={`Previous ${jumpLabel}`} aria-label={`Previous ${jumpLabel}`} onClick={() => stepJump(-1)}>
            <IconUp size={11} />
          </button>
          <button type="button" class="mg-radar-step" title={`Next ${jumpLabel}`} aria-label={`Next ${jumpLabel}`} onClick={() => stepJump(1)}>
            <IconDown size={11} />
          </button>
        </div>
      )}
    </aside>
  );
}
