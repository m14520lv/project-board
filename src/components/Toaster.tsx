import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useToasts, type Toast } from '../store/toasts';
import { dur, easeOut } from '../styles/motion';
import styles from './Toaster.module.css';

export const TOAST_MS = 5000;

/** Glass toasts, bottom center, 5 s, paused while hovered or focused (§5.4, §12). The region is a polite live region (§13). */
export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div className={styles.region} role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <ToastView key={t.id} toast={t} />
        ))}
      </AnimatePresence>
    </div>
  );
}

function ToastView({ toast }: { toast: Toast }) {
  const dismiss = useToasts((s) => s.dismiss);
  const [paused, setPaused] = useState(false);
  const remaining = useRef(toast.duration ?? TOAST_MS);
  const version = useRef(toast.version);

  useEffect(() => {
    if (version.current !== toast.version) {
      version.current = toast.version;
      remaining.current = toast.duration ?? TOAST_MS;
    }
    if (paused) return;
    const started = Date.now();
    const id = window.setTimeout(() => dismiss(toast.id), remaining.current);
    return () => {
      window.clearTimeout(id);
      remaining.current -= Date.now() - started;
    };
  }, [paused, dismiss, toast.id, toast.version, toast.duration]);

  return (
    <motion.div
      layout="position"
      className={styles.toast}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0, transition: { duration: dur.toast, ease: easeOut } }}
      exit={{ opacity: 0, y: 12, transition: { duration: dur.fast, ease: easeOut } }}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className={styles.message}>{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            toast.action?.run();
            dismiss(toast.id);
          }}
        >
          {toast.action.label}
        </button>
      )}
    </motion.div>
  );
}
