import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { dur, easeOut } from '../styles/motion';
import styles from './Popover.module.css';

const EDGE_PX = 8;
const OFFSET_PX = 6;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const MENU_ITEMS = '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]';

interface PopoverProps {
  anchor: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  label: string;
  role?: 'menu' | 'dialog';
  align?: 'start' | 'end';
  /** Opens at a pointer position (context menus) instead of under the anchor. The anchor still gets focus back. */
  point?: { x: number; y: number } | null;
  className?: string;
  /** Long text to read (status history): denser glass, so colored pills behind it don't tint the words. */
  reading?: boolean;
  children: ReactNode;
}

/** Floating glass layer (§11.5): anchored, flips near edges, traps focus, closes on Esc or an outside click (§5.3, §12). */
export function Popover(props: PopoverProps) {
  return createPortal(<AnimatePresence>{props.open && props.anchor && <Panel {...props} anchor={props.anchor} />}</AnimatePresence>, document.body);
}

type Placement = { left: number; top: number; origin: string };

function Panel({ anchor, onClose, label, role = 'dialog', align = 'start', point, className, reading, children }: PopoverProps & { anchor: HTMLElement }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Placement | null>(null);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const a = point ? new DOMRect(point.x, point.y, 0, 0) : anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const below = a.bottom + OFFSET_PX;
    const roomBelow = vh - EDGE_PX - below;
    const roomAbove = a.top - OFFSET_PX - EDGE_PX;
    const flip = h > roomBelow && (h <= roomAbove || roomAbove > roomBelow);
    const top = flip ? a.top - OFFSET_PX - h : below;
    const wanted = align === 'end' ? a.right - w : a.left;
    const left = Math.min(Math.max(wanted, EDGE_PX), vw - EDGE_PX - w);
    setPlace({ left, top, origin: `${align === 'end' ? 'right' : 'left'} ${flip ? 'bottom' : 'top'}` });
  }, [anchor, align, point]);

  useLayoutEffect(measure, [measure]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const first = el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>(role === 'menu' ? MENU_ITEMS : FOCUSABLE);
    (first ?? el).focus({ preventScroll: true });

    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!el.contains(t) && !anchor.contains(t)) onClose();
    };
    // The anchor can open mid-transform (press scale, card hover lift); settle on its resting box.
    const onTransitionEnd = (e: TransitionEvent) => {
      if (e.propertyName === 'transform' && (e.target as Node).contains(anchor)) measure();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('transitionend', onTransitionEnd);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('transitionend', onTransitionEnd);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [anchor, measure, onClose, role]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      anchor.focus();
      return;
    }
    if (e.key === 'Tab') {
      const nodes = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = nodes[0];
      const last = nodes.at(-1);
      if (!first || !last) return e.preventDefault();
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (role !== 'menu') return;
    const items = [...el.querySelectorAll<HTMLElement>(MENU_ITEMS)];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => {
      e.preventDefault();
      items[(n + items.length) % items.length]?.focus();
    };
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') go(i + 1);
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
  };

  return (
    <motion.div
      ref={ref}
      role={role}
      aria-label={label}
      tabIndex={-1}
      className={[styles.popover, className].filter(Boolean).join(' ')}
      data-reading={reading ? '' : undefined}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, transformOrigin: place?.origin }}
      initial={{ opacity: 0, scale: 0.96, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: dur.popoverIn, ease: easeOut } }}
      exit={{ opacity: 0, scale: 0.96, y: 4, transition: { duration: dur.fast, ease: easeOut } }}
      onKeyDown={onKeyDown}
    >
      {children}
    </motion.div>
  );
}
