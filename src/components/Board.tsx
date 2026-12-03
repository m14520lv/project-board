import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { masonryLayout } from '../logic/masonry';
import type { Project, Settings } from '../logic/schema';
import { MOBILE_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { dur, easeOut, springLayout, springPop } from '../styles/motion';
import { Card } from './card/Card';
import styles from './Board.module.css';

interface BoardProps {
  projects: Project[];
  settings: Settings;
  now: Date;
}

const px = (name: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
const INSTANT = { duration: 0 };

/**
 * JS shortest-column masonry (D-33). DOM and tab order follow data order; only x/y are computed.
 * Heights are measured before paint, and a card's first placement is instant so nothing slides in on load.
 */
export function Board({ projects, settings, now }: BoardProps) {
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
    const h = projects.map((p) => heights[p.id] ?? 0);
    const fresh = masonryLayout(h, width, opts);
    const measured = projects.every((p) => heights[p.id] !== undefined);
    const key = `${fresh.columns}|${measured}|${projects.map((p) => p.id).join()}`;
    const next = pin.current?.key === key ? masonryLayout(h, width, opts, pin.current.columnOf) : fresh;
    pin.current = { key, columnOf: next.columnOf };
    return next;
  }, [projects, heights, width, isMobile]);

  const known = projects.filter((p) => heights[p.id] !== undefined).map((p) => p.id);
  useLayoutEffect(() => {
    for (const id of known) placed.current.add(id);
  });

  return (
    <div ref={container} className={styles.masonry} style={{ height: layout.height }}>
      {width > 0 && (
        <AnimatePresence initial={false}>
          {projects.map((p, i) => {
            const pos = layout.positions[i] ?? { x: 0, y: 0 };
            const move = placed.current.has(p.id) ? springLayout : INSTANT;
            return (
              <motion.div
                key={p.id}
                ref={(el: HTMLDivElement | null) => {
                  if (!el) return;
                  slots.current.set(p.id, el);
                  observer.observe(el);
                  return () => {
                    observer.unobserve(el);
                    slots.current.delete(p.id);
                  };
                }}
                className={styles.slot}
                data-project-id={p.id}
                style={{ width: layout.columnWidth }}
                initial={{ opacity: 0, scale: 0.96, x: pos.x, y: pos.y }}
                animate={{ opacity: 1, scale: 1, x: pos.x, y: pos.y }}
                exit={{ opacity: 0, scale: 0.96, transition: { duration: dur.cardOut, ease: easeOut } }}
                transition={{ x: move, y: move, default: springPop }}
              >
                <Card project={p} settings={settings} now={now} />
              </motion.div>
            );
          })}
        </AnimatePresence>
      )}
    </div>
  );
}
