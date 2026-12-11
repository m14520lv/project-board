import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cssMs } from '../lib/tokens';
import styles from './Tooltip.module.css';

const EDGE_PX = 8;
const OFFSET_PX = 6;

/**
 * Where the mouse last moved to. Boundary events fire before the pointermove that caused them, so an enter at exactly
 * this spot means the trigger slid or appeared under a resting pointer, not that the pointer moved onto it (D-153).
 */
let lastPointer: { x: number; y: number } | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'mouse') lastPointer = { x: e.clientX, y: e.clientY };
    },
    { capture: true, passive: true },
  );
}
const pointerAt = (e: PointerEvent<HTMLElement>) => lastPointer !== null && lastPointer.x === e.clientX && lastPointer.y === e.clientY;

interface TriggerProps {
  'aria-describedby'?: string;
  onPointerEnter?: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove?: (e: PointerEvent<HTMLElement>) => void;
  onPointerLeave?: (e: PointerEvent<HTMLElement>) => void;
  onPointerDown?: (e: PointerEvent<HTMLElement>) => void;
  onFocus?: (e: FocusEvent<HTMLElement>) => void;
  onBlur?: (e: FocusEvent<HTMLElement>) => void;
}

interface TooltipProps {
  /** `null` renders the trigger as-is, with no tooltip or description. */
  content: ReactNode;
  children: ReactElement<TriggerProps>;
}

/** Glass tooltip shown on hover or keyboard focus, linked with aria-describedby (§13, D-38). */
export function Tooltip({ content, children }: TooltipProps) {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  /** After a press, stay hidden until the pointer leaves, so a tooltip never covers the menu its trigger opened. */
  const pressed = useRef(false);
  /** Set when the trigger arrived under a still pointer: the first real move onto it counts as the hover. */
  const resting = useRef<{ x: number; y: number } | null>(null);

  const show = useCallback((el: HTMLElement, delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAnchor(el), delay);
  }, []);
  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setAnchor(null);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    if (!anchor) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hide, true);
    };
  }, [anchor, hide]);

  useEffect(() => {
    if (content === null) hide();
  }, [content, hide]);

  const p = children.props;
  const trigger = cloneElement(children, {
    'aria-describedby': [p['aria-describedby'], id].filter(Boolean).join(' '),
    onPointerEnter: (e) => {
      p.onPointerEnter?.(e);
      if (e.pointerType !== 'mouse' || pressed.current) return;
      if (pointerAt(e)) resting.current = { x: e.clientX, y: e.clientY };
      else show(e.currentTarget, cssMs('--dur-tooltip-delay', 400));
    },
    onPointerMove: (e) => {
      p.onPointerMove?.(e);
      const r = resting.current;
      if (!r || pressed.current || (r.x === e.clientX && r.y === e.clientY)) return;
      resting.current = null;
      show(e.currentTarget, cssMs('--dur-tooltip-delay', 400));
    },
    onPointerLeave: (e) => {
      p.onPointerLeave?.(e);
      pressed.current = false;
      resting.current = null;
      hide();
    },
    onPointerDown: (e) => {
      p.onPointerDown?.(e);
      pressed.current = true;
      hide();
    },
    onFocus: (e) => {
      p.onFocus?.(e);
      if (e.currentTarget.matches(':focus-visible')) show(e.currentTarget, 0);
    },
    onBlur: (e) => {
      p.onBlur?.(e);
      hide();
    },
  });

  // Same tree shape either way, so toggling `content` never remounts (or unfocuses) the trigger.
  return (
    <>
      {content === null ? children : trigger}
      {content !== null && (
        <span id={id} hidden>
          {content}
        </span>
      )}
      {anchor && content !== null && createPortal(<Bubble anchor={anchor}>{content}</Bubble>, document.body)}
    </>
  );
}

function Bubble({ anchor, children }: { anchor: HTMLElement; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const a = anchor.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    let top = a.bottom + OFFSET_PX;
    if (top + b.height > vh - EDGE_PX) top = a.top - OFFSET_PX - b.height;
    const left = Math.min(Math.max(a.left + a.width / 2 - b.width / 2, EDGE_PX), vw - EDGE_PX - b.width);
    setPos({ left, top });
  }, [anchor]);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={styles.bubble}
      data-ready={pos ? '' : undefined}
      style={pos ? { left: pos.left, top: pos.top } : undefined}
    >
      {children}
    </div>
  );
}
