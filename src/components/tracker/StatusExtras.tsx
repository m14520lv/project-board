import { Check, Loader2, Send } from 'lucide-react';
import { useState } from 'react';
import { formatTimestamp } from '../../logic/format';
import type { Project, Settings, StatusEntry } from '../../logic/schema';
import { canSend, trackerRef } from '../../logic/tracker';
import { sendEntry, useTracker } from '../../tracker/engine';
import { Popover } from '../Popover';
import { Tooltip } from '../Tooltip';
import styles from './Tracker.module.css';

/** §17.3 the "Imported" pill beside an imported entry's date. */
export function ImportedPill({ project, settings }: { project: Project; settings: Settings }) {
  const id = project.tracker?.id;
  const from = id === undefined ? `Imported from ${settings.tracker.name}` : `Imported from ${trackerRef(settings.tracker.name, id)}`;
  return (
    <Tooltip content={from}>
      <span className={styles.imported} tabIndex={0}>
        Imported
      </span>
    </Tooltip>
  );
}

interface SendProps {
  project: Project;
  entry: StatusEntry;
  settings: Settings;
  /** Inside the history popover the confirm shows in place, since a second popover would close the first. */
  inline?: boolean;
  className?: string | undefined;
}

/**
 * §17.3 the send arrow on my own entries of a linked card: click → "Post to WT #2062?" → spinner → a quiet "Sent".
 * A sent entry never offers to post again.
 */
export function SendControl({ project, entry, settings, inline = false, className }: SendProps) {
  const state = useTracker((s) => s.sends[entry.id]);
  const paired = useTracker((s) => s.connection !== 'unpaired');
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [confirming, setConfirming] = useState(false);
  const link = project.tracker;
  if (!link) return null;
  const ref = trackerRef(settings.tracker.label, link.id);

  if (entry.sentAt) {
    const tip = `Posted to ${ref} · ${formatTimestamp(entry.sentAt)}`;
    return (
      <Tooltip content={tip}>
        <span className={`${styles.sent} ${state === 'sent' ? '' : (className ?? '')}`} tabIndex={0}>
          <Check size={12} strokeWidth={2} aria-hidden="true" />
          <span className={inline || state === 'sent' ? undefined : 'sr-only'}>Sent</span>
        </span>
      </Tooltip>
    );
  }
  if (state === 'sending') {
    return (
      <span className={styles.send} role="status" aria-label={`Posting to ${ref}`}>
        <Loader2 size={14} strokeWidth={1.75} className={styles.spin} aria-hidden="true" />
      </span>
    );
  }
  if (!paired || !canSend(project, entry)) return null;

  const post = () => {
    setConfirming(false);
    void sendEntry(project.id, entry.id);
  };

  const confirm = (
    <div className={inline ? styles.confirmInline : undefined}>
      <p className={styles.confirmTitle}>Post to {ref}?</p>
      <p className={styles.confirmText}>{entry.text}</p>
      <div className={styles.confirmActions}>
        <button type="button" className={styles.action} onClick={() => setConfirming(false)}>
          Cancel
        </button>
        <button type="button" className={styles.primary} data-autofocus onClick={post}>
          Post
        </button>
      </div>
    </div>
  );

  return (
    <>
      <Tooltip content={`Post to ${ref}`}>
        <button
          ref={setAnchor}
          type="button"
          className={`${styles.send} ${confirming ? '' : (className ?? '')}`}
          data-open={confirming ? '' : undefined}
          aria-label={`Post this status to ${ref}`}
          aria-haspopup="dialog"
          aria-expanded={confirming}
          onClick={() => setConfirming((c) => !c)}
        >
          <Send size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </Tooltip>
      {inline ? (
        confirming && confirm
      ) : (
        <Popover anchor={anchor} open={confirming} onClose={() => setConfirming(false)} label={`Post to ${ref}?`} align="end" className={styles.confirm}>
          {confirm}
        </Popover>
      )}
    </>
  );
}
