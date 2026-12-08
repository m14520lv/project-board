import { X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { dur, easeOut } from '../../styles/motion';
import styles from './Assist.module.css';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="file"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface SheetProps {
  id: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Blocks Esc and the backdrop while something is being written. */
  busy?: boolean;
}

/** A centered glass dialog (§18.5): focus starts inside, Tab stays inside, Esc closes, focus returns to the opener. */
export function Sheet({ id, title, onClose, children, footer, busy }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : null;
    const first = ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus({ preventScroll: true });
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      if (!busy) close.current();
      return;
    }
    if (e.key !== 'Tab' || !ref.current) return;
    const nodes = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (nodes.length === 0) return;
    e.preventDefault();
    const i = nodes.indexOf(document.activeElement as HTMLElement);
    nodes[i === -1 ? 0 : (i + (e.shiftKey ? -1 : 1) + nodes.length) % nodes.length]?.focus();
  };

  return (
    <>
      <motion.div
        className={styles.backdrop}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: dur.base, ease: easeOut } }}
        exit={{ opacity: 0, transition: { duration: dur.fast, ease: easeOut } }}
        onPointerDown={() => !busy && onClose()}
        aria-hidden="true"
      />
      <motion.div
        ref={ref}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        initial={{ opacity: 0, scale: 0.98, y: -6 }}
        animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: dur.popoverIn, ease: easeOut } }}
        exit={{ opacity: 0, scale: 0.98, transition: { duration: dur.fast, ease: easeOut } }}
        onKeyDown={onKeyDown}
      >
        <div className={styles.sheetHead}>
          <h2 id={`${id}-title`} className={styles.sheetTitle}>
            {title}
          </h2>
          <button type="button" className={styles.icon} aria-label="Close" onClick={onClose} disabled={busy}>
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.sheetBody}>{children}</div>
        {footer && <div className={styles.sheetFoot}>{footer}</div>}
      </motion.div>
    </>
  );
}
