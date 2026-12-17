import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from 'motion/react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { masonryLayout } from '../logic/masonry';
import { liveProjects, moveProject } from '../logic/ops';
import { useBoard } from '../store/board';
import { useToasts } from '../store/toasts';
import type { Project, Settings } from '../logic/schema';
import { MOBILE_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { dur, easeOut, springLayout, springPop } from '../styles/motion';
import { Card } from './card/Card';
import { CardDragContext, type CardDrag } from './cardDrag';
import styles from './Board.module.css';

interface BoardProps {
  settings: Settings;
  now: Date;
}

interface Drag {
  id: string;
  /** Where the card would land, in board order. */
  index: number;
  pointer: boolean;
  /** The card's slot when it was picked up, plus how far the pointer has carried it. */
  ox: number;
  oy: number;
  dx: number;
  dy: number;
}

/** Pointer travel before a press on the grip becomes a drag. */
const DRAG_SLOP = 4;
/** Distance from a viewport edge where a drag scrolls the page, and the speed per frame. */
const EDGE = 48;
const EDGE_SPEED = 10;

function moved(ids: readonly string[], id: string, index: number): string[] {
  const rest = ids.filter((x) => x !== id);
  rest.splice(index, 0, id);
  return rest;
}

interface SlotProps {
  id: string;
  settings: Settings;
  now: Date;
  x: number;
  y: number;
  width: number;
  placed: boolean;
  slots: Map<string, HTMLElement>;
  observer: ResizeObserver;
  /** Picked up: raised above the others. Following the pointer: positions jump instead of springing. */
  lifted: boolean;
  follow: boolean;
}

/** One positioned card. It reads its own project from the store, so typing in a card re-renders only that card. */
const Slot = memo(function Slot({ id, settings, now, x, y, width, placed, slots, observer, lifted, follow }: SlotProps) {
  const found = useBoard((s) => s.board?.projects.find((p) => p.id === id));
  // A card removed outright keeps its last data while it plays its exit animation.
  const last = useRef<Project | undefined>(found);
  if (found) last.current = found;
  const project = last.current;
  const node = useRef<HTMLDivElement | null>(null);
  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return;
      node.current = el;
      slots.set(id, el);
      observer.observe(el);
      return () => {
        observer.unobserve(el);
        slots.delete(id);
      };
    },
    [id, slots, observer],
  );
  const reduced = useReducedMotion();
  const mx = useMotionValue(x);
  const my = useMotionValue(y);
  useLayoutEffect(() => {
    if (placed && !reduced && !follow) {
      animate(mx, x, springLayout);
      animate(my, y, springLayout);
      return;
    }
    mx.jump(x);
    my.jump(y);
    // Motion paints value changes on its next frame, after the browser has painted. Jumps are also written now,
    // so the board never shows a frame of unmeasured, stacked cards.
    if (node.current) node.current.style.transform = `translateX(${x}px) translateY(${y}px)`;
  }, [placed, reduced, follow, x, y, mx, my]);
  if (!project) return null;
  return (
    <motion.div
      ref={ref}
      className={styles.slot}
      data-project-id={id}
      data-lifted={lifted ? '' : undefined}
      style={{ width, x: mx, y: my }}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: lifted ? 1.02 : 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: dur.cardOut, ease: easeOut } }}
      transition={springPop}
    >
      <Card project={project} settings={settings} now={now} />
    </motion.div>
  );
});

const px = (name: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
/**
 * JS shortest-column masonry (D-33). DOM and tab order follow data order; only x/y are computed.
 * Heights are measured before paint, and a card's first placement is instant so nothing slides in on load.
 */

let hintToast = 0;

/** A click on the grip without a drag says how to move the card, so the handle never looks dead. */
function gripHint(title: string) {
  const message = `Drag to move “${title}”, or focus the handle and press Space, then the arrow keys.`;
  const toasts = useToasts.getState();
  if (!toasts.update(hintToast, message)) hintToast = toasts.show(message);
}

/** Memoized: App re-renders on every overlay, and a Board render re-renders each card's AnimatePresence below it. */
export const Board = memo(BoardView);

function BoardView({ settings, now }: BoardProps) {
  const ids = useBoard(useShallow((s) => (s.board ? liveProjects(s.board).map((p) => p.id) : [])));
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const container = useRef<HTMLDivElement>(null);
  const slots = useRef(new Map<string, HTMLElement>());
  const placed = useRef(new Set<string>());
  const [width, setWidth] = useState(0);
  const [heights, setHeights] = useState<Record<string, number>>({});

  const measure = useCallback(() => {
    if (!container.current?.offsetWidth) return;
    setHeights((prev) => {
      const next: Record<string, number> = {};
      let changed = false;
      for (const [id, el] of slots.current) {
        next[id] = el.offsetHeight;
        if (prev[id] !== next[id]) changed = true;
      }
      return changed || Object.keys(prev).length !== slots.current.size ? next : prev;
    });
  }, []);

  const observer = useMemo(() => new ResizeObserver(measure), [measure]);

  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([entry]) => {
      const w = entry?.contentRect.width ?? 0;
      if (w > 0) setWidth(w);
      measure();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      observer.disconnect();
    };
  }, [measure, observer]);

  useLayoutEffect(measure);

  // Columns re-pack only when the arrangement changes (cards added, removed, or reordered; a new column count;
  // the first full measurement). A card growing while you edit it keeps everyone in their column (D-67).
  const pin = useRef<{ key: string; columnOf: number[] } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const order = useMemo(() => (drag ? moved(ids, drag.id, drag.index) : ids), [ids, drag]);

  const layout = useMemo(() => {
    const opts = {
      minWidth: px('--card-min'),
      maxWidth: px('--card-max'),
      gap: px('--board-gap'),
      single: isMobile ? px('--card-single-max') : undefined,
    };
    const h = order.map((id) => heights[id] ?? 0);
    const fresh = masonryLayout(h, width, opts);
    const measured = order.every((id) => heights[id] !== undefined);
    const key = `${fresh.columns}|${measured}|${order.join()}`;
    const next = pin.current?.key === key ? masonryLayout(h, width, opts, pin.current.columnOf) : fresh;
    pin.current = { key, columnOf: next.columnOf };
    return next;
  }, [order, heights, width, isMobile]);

  const live = useRef({ drag, order, layout, heights, ids });
  live.current = { drag, order, layout, heights, ids };
  const [announcement, setAnnouncement] = useState('');
  const titleOf = (id: string) => useBoard.getState().board?.projects.find((p) => p.id === id)?.title || 'Untitled';

  /** A release can arrive before React re-renders, so the drop must see the latest target at once, not next render. */
  const carry = useCallback((next: Drag) => {
    live.current.drag = next;
    setDrag(next);
  }, []);

  const drop = useCallback((commit: boolean) => {
    const d = live.current.drag;
    if (!d) return;
    setDrag(null);
    delete document.documentElement.dataset.cardDrag;
    if (!commit) {
      setAnnouncement(`Reorder canceled. ${titleOf(d.id)} is back in place.`);
      return;
    }
    useBoard.getState().commit((b, t) => moveProject(b, d.id, d.index, t));
    setAnnouncement(`Dropped ${titleOf(d.id)} at position ${d.index + 1} of ${live.current.ids.length}.`);
    if (!d.pointer) {
      // Reordering moves DOM nodes, which drops focus; give it back to the same grip.
      requestAnimationFrame(() =>
        container.current?.querySelector<HTMLElement>(`[data-project-id="${CSS.escape(d.id)}"] [data-grip]`)?.focus({ preventScroll: true }),
      );
    }
  }, []);

  const drags = useMemo<CardDrag>(() => {
    /** The card under a board-space point, ignoring the one being carried. */
    const hovered = (px: number, py: number): number | null => {
      const { drag: d, order: ord, layout: l, heights: hs } = live.current;
      for (let i = 0; i < ord.length; i++) {
        const id = ord[i] as string;
        const p = l.positions[i];
        if (id === d?.id || !p) continue;
        if (px >= p.x && px <= p.x + l.columnWidth && py >= p.y && py <= p.y + (hs[id] ?? 0)) return i;
      }
      return null;
    };

    return {
      pointerDown(id, e) {
        if (e.button !== 0 || live.current.drag) return;
        e.preventDefault();
        const grip = e.currentTarget;
        grip.setPointerCapture(e.pointerId);
        const start = { x: e.clientX, y: e.clientY, scroll: window.scrollY };
        let last = { x: e.clientX, y: e.clientY };
        let started = false;
        let lastOver: string | null = null;
        let frame = 0;

        const update = () => {
          const d = live.current.drag;
          const box = container.current?.getBoundingClientRect();
          if (!d || !box) return;
          const dx = last.x - start.x;
          const dy = last.y - start.y + (window.scrollY - start.scroll);
          const over = hovered(last.x - box.left, last.y - box.top);
          const overId = over === null ? null : (live.current.order[over] ?? null);
          let index = d.index;
          if (over !== null && overId !== lastOver) index = over;
          lastOver = overId;
          carry({ ...d, dx, dy, index });
        };

        const edgeScroll = () => {
          const v = last.y < EDGE ? -EDGE_SPEED : last.y > window.innerHeight - EDGE ? EDGE_SPEED : 0;
          if (v !== 0) {
            window.scrollBy(0, v);
            update();
          }
          frame = requestAnimationFrame(edgeScroll);
        };

        const move = (ev: PointerEvent) => {
          last = { x: ev.clientX, y: ev.clientY };
          if (!started) {
            if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_SLOP) return;
            const { ids: all, order: ord, layout: l } = live.current;
            const index = all.indexOf(id);
            const pos = l.positions[ord.indexOf(id)];
            if (index === -1 || !pos) return;
            started = true;
            document.documentElement.dataset.cardDrag = '';
            carry({ id, index, pointer: true, ox: pos.x, oy: pos.y, dx: 0, dy: 0 });
            frame = requestAnimationFrame(edgeScroll);
          }
          update();
        };

        const end = (ev: PointerEvent) => {
          grip.removeEventListener('pointermove', move);
          grip.removeEventListener('pointerup', end);
          grip.removeEventListener('pointercancel', end);
          grip.removeEventListener('lostpointercapture', end);
          cancelAnimationFrame(frame);
          if (started) drop(ev.type === 'pointerup');
          else if (ev.type === 'pointerup') gripHint(titleOf(id));
        };

        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', end);
        grip.addEventListener('pointercancel', end);
        grip.addEventListener('lostpointercapture', end);
      },

      keyDown(id, e) {
        const d = live.current.drag;
        const { ids: all, order: ord, layout: l } = live.current;
        if (!d) {
          if (e.key !== ' ' && e.key !== 'Enter') return;
          e.preventDefault();
          const index = all.indexOf(id);
          const pos = l.positions[ord.indexOf(id)];
          if (index === -1 || !pos) return;
          carry({ id, index, pointer: false, ox: pos.x, oy: pos.y, dx: 0, dy: 0 });
          setAnnouncement(
            `Picked up ${titleOf(id)}, position ${index + 1} of ${all.length}. Use the arrow keys to move it, Space to drop, Escape to cancel.`,
          );
          return;
        }
        if (d.id !== id || d.pointer) return;
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          drop(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          drop(false);
        } else if (['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(e.key)) {
          e.preventDefault();
          const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
          const index = Math.max(0, Math.min(all.length - 1, d.index + step));
          if (index === d.index) return;
          carry({ ...d, index });
          setAnnouncement(`Moved to position ${index + 1} of ${all.length}.`);
        }
      },

      cancel() {
        if (live.current.drag && !live.current.drag.pointer) drop(false);
      },
    };
  }, [carry, drop]);

  // A card that disappears mid-drag (deleted on another device) ends the drag.
  useEffect(() => {
    if (drag && !ids.includes(drag.id)) {
      setDrag(null);
      delete document.documentElement.dataset.cardDrag;
    }
  }, [drag, ids]);

  const known = ids.filter((id) => heights[id] !== undefined);
  useLayoutEffect(() => {
    for (const id of known) placed.current.add(id);
  });

  return (
    <CardDragContext.Provider value={drags}>
      <div ref={container} className={styles.masonry} style={{ height: layout.height }}>
        {width > 0 && (
          <AnimatePresence initial={false}>
            {ids.map((id) => {
              const carried = drag?.id === id && drag.pointer;
              const pos = carried
                ? { x: drag.ox + drag.dx, y: drag.oy + drag.dy }
                : (layout.positions[order.indexOf(id)] ?? { x: 0, y: 0 });
              return (
                <Slot
                  key={id}
                  id={id}
                  settings={settings}
                  now={now}
                  x={pos.x}
                  y={pos.y}
                  width={layout.columnWidth}
                  placed={placed.current.has(id)}
                  slots={slots.current}
                  observer={observer}
                  lifted={drag?.id === id}
                  follow={carried}
                />
              );
            })}
          </AnimatePresence>
        )}
        <div className="sr-only" aria-live="assertive" aria-atomic="true">
          {announcement}
        </div>
        <p id="card-grip-help" hidden>
          Press Space to pick up the card, the arrow keys to move it, Space to drop, or Escape to cancel.
        </p>
      </div>
    </CardDragContext.Provider>
  );
}
