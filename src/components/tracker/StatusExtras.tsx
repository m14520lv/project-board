import { AlertTriangle, Check, CircleSlash2, Loader2, Send } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formatTimestamp } from '../../logic/format';
import type { Project, Settings, StatusEntry } from '../../logic/schema';
import { alreadyPosted, canSend, lastPostedAt, trackerRef } from '../../logic/tracker';
import { sendEntry, useTracker, type Connection } from '../../tracker/engine';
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

/**
 * §17.3 an imported or sent update that its item no longer has (D-150). It takes the place of the arrow or the Sent
 * check and always shows: an icon and "Deleted in {name}" in the history, the icon alone on the card row, where the
 * word stays in its accessible name and tooltip.
 */
function DeletedMark({ entry, settings, inline }: { entry: StatusEntry; settings: Settings; inline: boolean }) {
  const name = settings.tracker.name;
  const where = entry.externalItemId === undefined ? name : trackerRef(name, entry.externalItemId);
  return (
    <Tooltip content={`Deleted in ${where} · noticed ${formatTimestamp(entry.externalDeletedAt!)}`}>
      <span className={styles.gone} tabIndex={0}>
        <CircleSlash2 size={12} strokeWidth={1.75} aria-hidden="true" />
        <span className={inline ? styles.goneWord : 'sr-only'}>Deleted in {name}</span>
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
  /** Hover-reveal for the history list and the quiet check; the card row's arrow always shows. */
  className?: string | undefined;
}

/** Why the arrow can't post right now, or null when it can. */
function blocked(connection: Connection): string | null {
  if (connection === 'connected') return null;
  if (connection === 'checking') return 'Checking the bridge…';
  if (connection === 'needs_login') return 'Sign-in needed first (see the banner)';
  if (connection === 'needs_network') return 'Tracker not reachable from this network (see Settings)';
  if (connection === 'slow' || connection === 'error') return 'Last sync failed (see Settings)';
  return 'Bridge not reachable';
}

/**
 * §17.4 the send arrow on my own entries of a linked card. It never posts on its own: a click opens a confirm with the
 * item and the exact text, Cancel focused, and only "Post update" posts. Then a spinner, a toast, and a quiet "Sent"
 * check whose tooltip says when. A failed post shows "Not sent" with a warning icon; trying again confirms again.
 */
export function SendControl({ project, entry, settings, inline = false, className }: SendProps) {
  const state = useTracker((s) => s.sends[entry.id]);
  const connection = useTracker((s) => s.connection);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [confirming, setConfirming] = useState(false);
  const link = project.tracker;
  if (entry.externalDeletedAt) return <DeletedMark entry={entry} settings={settings} inline={inline} />;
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
  if (connection === 'unpaired' || !canSend(project, entry) || !entry.text.trim()) return null;

  const why = blocked(connection);
  const failed = state === 'error';
  const close = () => setConfirming(false);
  const post = () => {
    close();
    void sendEntry(project.id, entry.id);
  };
  const tip = why ?? (failed ? `Not posted to ${ref}. Review and try again` : `Post this status to ${ref}…`);
  const reveal = inline && !failed && !confirming ? (className ?? '') : '';

  const confirm = (
    <SendConfirm
      project={project}
      entry={entry}
      refLabel={ref}
      inline={inline}
      onCancel={() => {
        close();
        anchor?.focus();
      }}
      onPost={post}
    />
  );

  return (
    <>
      <Tooltip content={tip}>
        <button
          ref={setAnchor}
          type="button"
          className={`${styles.send} ${reveal}`}
          data-open={confirming ? '' : undefined}
          data-failed={failed ? '' : undefined}
          aria-label={failed ? `Not sent to ${ref}. Review and post this status again` : `Post this status to ${ref}`}
          aria-haspopup="dialog"
          aria-expanded={confirming}
          aria-disabled={why ? true : undefined}
          onClick={() => {
            if (!why) setConfirming((c) => !c);
          }}
        >
          {failed ? (
            <>
              <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
              <span className={styles.failedWord}>Not sent</span>
            </>
          ) : (
            <Send size={14} strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>
      </Tooltip>
      {inline ? (
        confirming && !why && confirm
      ) : (
        <Popover anchor={anchor} open={confirming && !why} onClose={close} label={`Post update to ${ref}?`} align="end" className={styles.confirm}>
          {confirm}
        </Popover>
      )}
    </>
  );
}

interface ConfirmProps {
  project: Project;
  entry: StatusEntry;
  refLabel: string;
  inline: boolean;
  onCancel: () => void;
  onPost: () => void;
}

/** The second look before posting: where it goes, exactly what it says, and whether that text already went there. */
function SendConfirm({ project, entry, refLabel, inline, onCancel, onPost }: ConfirmProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const repeat = alreadyPosted(project, entry);
  const last = lastPostedAt(project);
  const title = project.tracker?.cached.name;

  // The popover focuses [data-autofocus] itself; in the history list the confirm opens in place, so focus it here.
  useEffect(() => {
    if (inline) cancel.current?.focus({ preventScroll: true });
  }, [inline]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (inline && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };

  return (
    <div className={inline ? styles.confirmInline : undefined} role={inline ? 'group' : undefined} aria-label={inline ? `Post update to ${refLabel}?` : undefined} onKeyDown={onKeyDown}>
      <p className={styles.confirmTitle}>Post update to {refLabel}?</p>
      {title && (
        <p className={styles.confirmItem}>
          <span className={styles.confirmItemLabel}>To</span> {title}
        </p>
      )}
      <p className={styles.confirmText}>{entry.text}</p>
      {repeat && (
        <p className={styles.confirmWarn}>
          <AlertTriangle size={12} strokeWidth={2} aria-hidden="true" />
          <span>Already posted: this exact text went to {refLabel} on {formatTimestamp(repeat)}.</span>
        </p>
      )}
      {last && !repeat && <p className={styles.confirmMeta}>Last posted from this card {formatTimestamp(last)}</p>}
      <div className={styles.confirmActions}>
        <button ref={cancel} type="button" className={styles.action} data-autofocus onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={styles.primary} onClick={onPost}>
          Post update
        </button>
      </div>
    </div>
  );
}
