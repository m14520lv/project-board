import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from 'motion/react';
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { masonryLayout } from '../logic/masonry';
import { liveProjects } from '../logic/ops';
import { useBoard } from '../store/board';
import type { Project, Settings } from '../logic/schema';
import { MOBILE_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { dur, easeOut, springLayout, springPop } from '../styles/motion';
import { Card } from './card/Card';
import styles from './Board.module.css';

interface BoardProps {
  settings: Settings;
  now: Date;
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
}

/** One positioned card. It reads its own project from the store, so typing in a card re-renders only that card. */
const Slot = memo(function Slot({ id, settings, now, x, y, width, placed, slots, observer }: SlotProps) {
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
    if (placed && !reduced) {
      animate(mx, x, springLayout);
      animate(my, y, springLayout);
      return;
    }
    mx.jump(x);
    my.jump(y);
    // Motion paints value changes on its next frame, after the browser has painted. Jumps are also written now,
    // so the board never shows a frame of unmeasured, stacked cards.
    if (node.current) node.current.style.transform = `translateX(${x}px) translateY(${y}px)`;
  }, [placed, reduced, x, y, mx, my]);
  if (!project) return null;
  return (
    <motion.div
      ref={ref}
      className={styles.slot}
      data-project-id={id}
      style={{ width, x: mx, y: my }}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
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
export function Board({ settings, now }: BoardProps) {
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
  const layout = useMemo(() => {
    const opts = {
      minWidth: px('--card-min'),
      maxWidth: px('--card-max'),
      gap: px('--board-gap'),
      single: isMobile ? px('--card-single-max') : undefined,
    };
    const h = ids.map((id) => heights[id] ?? 0);
    const fresh = masonryLayout(h, width, opts);
    const measured = ids.every((id) => heights[id] !== undefined);
    const key = `${fresh.columns}|${measured}|${ids.join()}`;
    const next = pin.current?.key === key ? masonryLayout(h, width, opts, pin.current.columnOf) : fresh;
    pin.current = { key, columnOf: next.columnOf };
    return next;
  }, [ids, heights, width, isMobile]);

  const known = ids.filter((id) => heights[id] !== undefined);
  useLayoutEffect(() => {
    for (const id of known) placed.current.add(id);
  });

  return (
    <div ref={container} className={styles.masonry} style={{ height: layout.height }}>
      {width > 0 && (
        <AnimatePresence initial={false}>
          {ids.map((id, i) => {
            const pos = layout.positions[i] ?? { x: 0, y: 0 };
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
              />
            );
          })}
        </AnimatePresence>
      )}
    </div>
  );
}
