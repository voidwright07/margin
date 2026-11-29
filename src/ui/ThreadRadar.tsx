import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Comment } from '../hn/types';
import { useStore } from '../store/store';
import { usePanel } from './panels';
import {
  buildRadarEntries,
  defaultJumpFilter,
  matchesRadarFilter,
  nextRadarTarget,
  RADAR_JUMP_LABEL,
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

const CANVAS_W = 44;

const cssVar = (style: CSSStyleDeclaration, name: string, fallback: string) =>
  style.getPropertyValue(name).trim() || fallback;

const jumpToComment = (id: number, smooth = true) => {
  document.dispatchEvent(new CustomEvent<{ id: number; smooth: boolean } | number>(FOCUS_COMMENT_EVENT, { detail: smooth ? id : id }));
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
  const [scrubbing, setScrubbing] = useState(false);
  const [lastJumpId, setLastJumpId] = useState<number | null>(null);
  const [jumpPos, setJumpPos] = useState<{ pos: number; total: number } | null>(null);
  const [lens, setLens] = useState<[number, number]>([0, 0.22]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);
  const scrubRafRef = useRef(0);
  const pendingScrubId = useRef<number | null>(null);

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
    () => buildRadarEntries(comments, { op, newIds, savedIds, highlightedIds }, document),
    [comments, op, newIds, savedIds, highlightedIds],
  );

  const counts = useMemo(() => radarCounts(entries), [entries]);
  const canvasH = Math.min(390, Math.max(140, Math.round(entries.length * 4.8)));
  // If >60% of comments are "new" (e.g. second visit after a big burst), keep them calm unless filtered
  // so OP, Code/Links, and Saved markers stay visually crisp instead of flooding the rail.
  const quietNewInAll = entries.length > 0 && counts.new / entries.length > 0.6;

  useEffect(() => {
    if (filter !== 'all' && counts[filter] === 0) setFilter('all');
    setJumpPos(null);
  }, [filter, counts]);

  // Passive viewport lens tracker
  useEffect(() => {
    if (!enabled || entries.length < RADAR_MIN_COMMENTS) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const nodes = document.querySelectorAll<HTMLElement>('#margin-root .mg-thread .mg-comment[data-id]');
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
        setLens([p * 0.84, Math.min(1, p * 0.84 + 0.16)]);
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

  useEffect(
    () => () => {
      if (scrubRafRef.current) cancelAnimationFrame(scrubRafRef.current);
    },
    [],
  );

  // Paint Retina canvas with waveform hover magnification + glow when filtered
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

    // Viewport lens indicator
    const lensTop = Math.round(lens[0] * canvasH);
    const lensHeight = Math.max(18, Math.round((lens[1] - lens[0]) * canvasH));
    ctx.save();
    ctx.globalAlpha = 0.09;
    ctx.fillStyle = colors.lens;
    ctx.beginPath();
    ctx.roundRect(1, lensTop, CANVAS_W - 2, Math.min(canvasH - lensTop, lensHeight), 5);
    ctx.fill();
    ctx.restore();

    const step = canvasH / entries.length;
    const baseH = Math.max(1.5, Math.min(2.8, step - 1.1));
    const padX = 5;

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]!;
      const centerY = (i + 0.5) * step;
      const indent = Math.min(e.depth, 5) * 2.3;
      const avail = Math.max(8, CANVAS_W - padX * 2 - indent);

      // Waveform bulge around hovered/scrubbed tick
      const dist = hoverIdx !== null ? Math.abs(i - hoverIdx) : Infinity;
      const wave = dist <= 2.5 ? Math.exp(-(dist * dist) / 2.2) : 0;
      const w = Math.min(CANVAS_W - padX - indent - 2, Math.max(4, e.weight * avail + wave * 6.5));
      const h = baseH + wave * 1.4;
      const x = padX + indent;
      const y = centerY - h / 2;

      const match = matchesRadarFilter(e, filter);
      const isHovered = hoverIdx === i;

      let fill = colors.normal;
      let glowing = false;
      if (filter !== 'all') {
        if (match) {
          fill = colors[filter];
          glowing = true;
        }
      } else if (e.kind === 'saved' || e.kind === 'op' || e.kind === 'signal') {
        fill = colors[e.kind];
      } else if (e.kind === 'new' && !quietNewInAll) {
        fill = colors.new;
      }

      ctx.save();
      if (isHovered) {
        ctx.globalAlpha = 1;
        ctx.shadowColor = fill;
        ctx.shadowBlur = 7;
      } else if (filter !== 'all') {
        ctx.globalAlpha = match ? 1 : 0.12;
        if (glowing) {
          ctx.shadowColor = fill;
          ctx.shadowBlur = 5;
        }
      } else {
        ctx.globalAlpha = fill === colors.normal ? 0.45 : 0.92;
      }
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, h / 2);
      ctx.fill();
      ctx.restore();
    }

    // Crisp scrub pointer hairline while hovering/dragging
    if (hoverIdx !== null) {
      const lineY = Math.min(canvasH - 1, Math.max(1, hoverY));
      ctx.save();
      ctx.globalAlpha = scrubbing ? 0.8 : 0.35;
      ctx.fillStyle = colors.op;
      ctx.fillRect(2, lineY - 0.5, CANVAS_W - 4, 1);
      ctx.restore();
    }
  }, [entries, canvasH, filter, hoverIdx, hoverY, scrubbing, lens, theme, quietNewInAll]);

  if (!enabled || panel !== null || entries.length < RADAR_MIN_COMMENTS) return null;

  const idxFromEvent = (e: PointerEvent): { idx: number; y: number } => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const y = Math.min(rect.height, Math.max(0, e.clientY - rect.top));
    const idx = Math.min(entries.length - 1, Math.max(0, Math.floor((y / Math.max(1, rect.height)) * entries.length)));
    return { idx, y };
  };

  const scheduleScrubJump = (id: number) => {
    pendingScrubId.current = id;
    if (scrubRafRef.current) return;
    scrubRafRef.current = requestAnimationFrame(() => {
      scrubRafRef.current = 0;
      const targetId = pendingScrubId.current;
      if (targetId !== null) {
        setLastJumpId(targetId);
        jumpToComment(targetId, false);
      }
    });
  };

  const onPointerMove = (e: PointerEvent) => {
    const { idx, y } = idxFromEvent(e);
    setHoverIdx(idx);
    setHoverY(y);
    if (draggingRef.current) {
      const target = entries[idx];
      if (target && target.id !== pendingScrubId.current) scheduleScrubJump(target.id);
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    draggingRef.current = true;
    setScrubbing(true);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const { idx, y } = idxFromEvent(e);
    setHoverIdx(idx);
    setHoverY(y);
    const target = entries[idx];
    if (target) {
      pendingScrubId.current = target.id;
      setLastJumpId(target.id);
      jumpToComment(target.id, true);
    }
  };

  const onPointerUp = () => {
    draggingRef.current = false;
    setScrubbing(false);
  };

  const onPointerLeave = () => {
    if (!draggingRef.current) setHoverIdx(null);
  };

  const jumpFilter: Exclude<RadarFilter, 'all'> | null =
    filter !== 'all' ? filter : defaultJumpFilter(counts);

  const stepJump = (dir: 1 | -1) => {
    if (!jumpFilter) return;
    const hit = nextRadarTarget(entries, jumpFilter, lastJumpId, dir);
    if (hit) {
      setLastJumpId(hit.id);
      setJumpPos({ pos: hit.pos, total: hit.total });
      jumpToComment(hit.id, true);
    }
  };

  const toggleFilter = (f: Exclude<RadarFilter, 'all'>) =>
    setFilter((cur) => (cur === f ? 'all' : f));

  const hovered: RadarEntry | null = hoverIdx !== null ? (entries[hoverIdx] ?? null) : null;
  const hasAnySignal = counts.op + counts.new + counts.signal + counts.saved > 0;
  const jumpTag = jumpFilter ? RADAR_JUMP_LABEL[jumpFilter] : null;

  return (
    <aside class={`mg-radar${scrubbing ? ' is-scrubbing' : ''}`} data-mg-radar aria-label="Thread Radar minimap">
      {hasAnySignal && (
        <div class="mg-radar-legend" role="group" aria-label="Filter ticks by comment type">
          {counts.op > 0 && (
            <button
              type="button"
              class={`mg-radar-dot mg-radar-dot-op${filter === 'op' ? ' is-on' : ''}`}
              aria-pressed={filter === 'op'}
              title={`OP replies (${counts.op}) — click to spotlight`}
              onClick={() => toggleFilter('op')}
            />
          )}
          {counts.new > 0 && (
            <button
              type="button"
              class={`mg-radar-dot mg-radar-dot-new${filter === 'new' ? ' is-on' : ''}`}
              aria-pressed={filter === 'new'}
              title={`New since last visit (${counts.new}) — click to spotlight`}
              onClick={() => toggleFilter('new')}
            />
          )}
          {counts.signal > 0 && (
            <button
              type="button"
              class={`mg-radar-dot mg-radar-dot-signal${filter === 'signal' ? ' is-on' : ''}`}
              aria-pressed={filter === 'signal'}
              title={`Code, links & deep dives (${counts.signal}) — click to spotlight`}
              onClick={() => toggleFilter('signal')}
            />
          )}
          {counts.saved > 0 && (
            <button
              type="button"
              class={`mg-radar-dot mg-radar-dot-saved${filter === 'saved' ? ' is-on' : ''}`}
              aria-pressed={filter === 'saved'}
              title={`Bookmarked & highlighted (${counts.saved}) — click to spotlight`}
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
            style={{ top: `${Math.min(canvasH - 58, Math.max(0, hoverY - 24))}px` }}
            role="status"
          >
            <div class="mg-radar-tip-head">
              <strong>@{hovered.by}</strong>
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

      {jumpTag && (
        <div class="mg-radar-nav">
          <button
            type="button"
            class="mg-radar-step"
            title={`Previous ${jumpTag}`}
            aria-label={`Previous ${jumpTag}`}
            onClick={() => stepJump(-1)}
          >
            ↑ {jumpTag}
          </button>
          {jumpPos && <span class="mg-radar-pos">{jumpPos.pos}/{jumpPos.total}</span>}
          <button
            type="button"
            class="mg-radar-step"
            title={`Next ${jumpTag}`}
            aria-label={`Next ${jumpTag}`}
            onClick={() => stepJump(1)}
          >
            ↓ {jumpTag}
          </button>
        </div>
      )}
    </aside>
  );
}
