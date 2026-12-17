import { AlertTriangle, Archive, ChevronDown, Loader2, Sparkles } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { useStatusDraft, useUpdateDraft } from '../../assist/useDraft';
import { sameFields } from '../../lib/memo';
import { formatShortDate } from '../../logic/format';
import { addStatus, cleanStatusText, editStatus } from '../../logic/ops';
import type { Project, Settings } from '../../logic/schema';
import { statusOverdue, type Warning } from '../../logic/stale';
import { historyRows } from '../../logic/status';
import { useBoard } from '../../store/board';
import { ImportedPill, SendControl } from '../tracker/StatusExtras';
import { dur, easeOut, springPop } from '../../styles/motion';
import { Popover } from '../Popover';
import { Tooltip } from '../Tooltip';
import cardStyles from './Card.module.css';
import styles from './StatusRow.module.css';
import { UpdateDraftPanel } from './UpdateDraft';

interface StatusRowProps {
  project: Project;
  settings: Settings;
  now: Date;
}

/** 'compose' writes a new status (the archive flow); 'fix' edits the current one in place (D-17). */
type Mode = 'view' | 'compose' | 'fix';

/** §5.3 status row: history chevron, date, Overdue icon, the status itself, and the archive-and-write-new flow. */
export const StatusRow = memo(
  StatusRowView,
  (a, b) => a.settings === b.settings && a.now === b.now && sameFields(a.project, b.project, ['id', 'title', 'status', 'tracker']),
);

function StatusRowView({ project, settings, now }: StatusRowProps) {
  const name = project.title || 'Untitled';
  const current = project.status.current;
  const overdue = statusOverdue(project, now, settings);
  const reduced = useReducedMotion();
  const [mode, setMode] = useState<Mode>('view');
  const [historyOpen, setHistoryOpen] = useState(false);
  /** The entry just written here, whose date flashes once (§5.3). */
  const [flashId, setFlashId] = useState<string | null>(null);
  const chevron = useRef<HTMLButtonElement>(null);
  const archive = useRef<HTMLButtonElement>(null);
  const text = useRef<HTMLButtonElement>(null);
  const refocus = useRef<'text' | 'archive' | null>(null);
  const [measureText, truncated] = useTruncated(current?.text);
  const geometry = useRowGeometry();
  const update = useUpdateDraft(project);
  const draft = useStatusDraft(project, update.available ? update.start : null);

  // A finished draft opens the new-status field with it filled in; Enter saves it like typed text.
  useEffect(() => {
    if (draft.draft !== null && current) setMode('compose');
  }, [draft.draft, current]);

  useEffect(() => {
    if (mode !== 'view' || !refocus.current) return;
    (refocus.current === 'archive' ? archive : text).current?.focus();
    refocus.current = null;
  }, [mode, current?.id]);

  const fade = (s: number) => (reduced ? Math.min(s, dur.fast) : s);

  const close = (focus: 'text' | 'archive' | null) => {
    refocus.current = focus;
    draft.clear();
    setMode('view');
  };

  const write = (value: string, viaKey: boolean) => {
    const entryId = crypto.randomUUID();
    const step = useBoard.getState().commit((b, t) => addStatus(b, project.id, entryId, value, t));
    if (step) setFlashId(entryId);
    close(viaKey ? 'text' : null);
  };

  const fix = (value: string, viaKey: boolean) => {
    useBoard.getState().commit((b, t) => editStatus(b, project.id, value, t));
    close(viaKey ? 'text' : null);
  };

  const acceptUpdate = (value: string) => {
    update.discard();
    write(value, true);
  };

  const rows = historyRows(project.status);

  const row = (
    <div className={styles.row} data-jump="status" data-editing={current && mode !== 'view' ? '' : undefined}>
      <Tooltip content="Status history">
        <button
          ref={chevron}
          type="button"
          className={styles.chevron}
          aria-label={`Status history for ${name}`}
          aria-haspopup="dialog"
          aria-expanded={historyOpen}
          data-open={historyOpen ? '' : undefined}
          onClick={() => setHistoryOpen((o) => !o)}
        >
          <ChevronDown size={12} strokeWidth={2} aria-hidden="true" />
        </button>
      </Tooltip>
      <span className={styles.label}>Status</span>
      {current && (
        <time key={current.id} className={`${styles.date} tabular`} dateTime={current.createdAt} data-flash={flashId === current.id ? '' : undefined}>
          {formatShortDate(current.createdAt, now)}
        </time>
      )}
      {current?.source === 'tracker' && <ImportedPill project={project} settings={settings} />}
      {/* popLayout: a leaving icon stops taking space at once, so the new status lands in its final place. */}
      <AnimatePresence initial={false} mode="popLayout">
        {overdue && <OverdueIcon key="overdue" warning={overdue} exitDuration={fade(dur.pillOut)} />}
      </AnimatePresence>

      <div className={styles.slot}>
        {current ? (
          <AnimatePresence initial={false} custom={mode}>
            {mode === 'view' ? (
              <motion.div
                key={`text-${current.id}`}
                className={styles.layer}
                custom={mode}
                variants={{
                  hidden: { opacity: 0 },
                  shown: { opacity: 1, x: 0, y: 0, transition: { duration: fade(dur.fast), ease: easeOut } },
                  // Archiving slides the text up toward the chevron, hinting that it went into history (§5.3).
                  out: (m: Mode) =>
                    m === 'compose'
                      ? { opacity: 0, x: -4, y: -6, transition: { duration: fade(dur.base), ease: easeOut } }
                      : { opacity: 0, transition: { duration: 0 } },
                }}
                initial="hidden"
                animate="shown"
                exit="out"
              >
                {/*
                  One line at rest; the full text is in this tooltip, the button's name, and the history popover's
                  current entry (D-159). An imported update belongs to the tracker: a quick fix would be overwritten.
                */}
                <Tooltip content={truncated || current.source === 'tracker' ? current.text : null}>
                  <button
                    ref={text}
                    type="button"
                    className={current.source === 'tracker' ? `${styles.text} ${styles.readonly}` : styles.text}
                    data-source={current.source}
                    onClick={() => (current.source === 'tracker' ? setHistoryOpen(true) : setMode('fix'))}
                  >
                    <span ref={measureText} className={styles.textInner}>
                      {current.text}
                    </span>
                  </button>
                </Tooltip>
              </motion.div>
            ) : (
              <motion.div
                key={mode}
                className={styles.layer}
                initial={{ opacity: mode === 'compose' ? 0 : 1 }}
                animate={{ opacity: 1, transition: { duration: fade(dur.fast), delay: mode === 'compose' ? fade(dur.fast) : 0, ease: easeOut } }}
                exit={{ opacity: 0, transition: { duration: 0 } }}
              >
                {mode === 'compose' ? (
                  <StatusInput
                    initial={draft.draft ?? ''}
                    placeholder="What’s the latest?"
                    label={`New status for ${name}`}
                    onCommit={(value, viaKey) => (value ? write(value, viaKey) : close(viaKey ? 'archive' : null))}
                    onCancel={() => close('archive')}
                  />
                ) : (
                  <StatusInput
                    initial={current.text}
                    label={`Status for ${name}`}
                    onCommit={(value, viaKey) => (value ? fix(value, viaKey) : close(viaKey ? 'text' : null))}
                    onCancel={() => close('text')}
                  />
                )}
              </motion.div>
            )}
          </AnimatePresence>
        ) : (
          <StatusInput
            key={draft.draft === null ? 'add' : 'draft'}
            initial={draft.draft ?? ''}
            placeholder="Add a status…"
            label={`Add a status for ${name}`}
            persistent={draft.draft === null}
            onCommit={(value, viaKey) => (value ? write(value, viaKey) : draft.clear())}
            onCancel={draft.clear}
          />
        )}
      </div>

      {/*
        D-151: the send arrow or Sent rests at the far right. Hover or keyboard focus slides it left over the end of the
        text, and the AI and archive actions fade in where it was.
      */}
      <div ref={geometry.trail} className={styles.trail} data-overlay={current ? '' : undefined}>
        {current && (
          <div className={styles.lead}>
            <span className={styles.marker}>{mode === 'view' && <SendControl project={project} entry={current} settings={settings} />}</span>
          </div>
        )}
        <div ref={geometry.actions} className={styles.actions}>
          {update.available && mode === 'view' && !update.open && (
            <Tooltip content="Draft my update with AI">
              <button type="button" className={styles.archive} aria-label={`Draft my update for ${name}`} onClick={update.start}>
                <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </Tooltip>
          )}
          {!update.available && draft.ready && mode === 'view' && draft.draft === null && (
            <Tooltip content="Draft a status with AI">
              <button
                type="button"
                className={styles.archive}
                aria-label={draft.drafting ? `Drafting a status for ${name}` : `Draft a status for ${name}`}
                data-busy={draft.drafting ? '' : undefined}
                disabled={draft.drafting}
                onClick={() => void draft.start()}
              >
                {draft.drafting ? (
                  <Loader2 size={14} strokeWidth={2} className={styles.spin} aria-hidden="true" />
                ) : (
                  <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
            </Tooltip>
          )}

          {current && (
            <Tooltip content="Archive and write a new status">
              <button
                ref={archive}
                type="button"
                className={styles.archive}
                aria-label={`Archive status for ${name}`}
                data-hidden={mode !== 'view' ? '' : undefined}
                tabIndex={mode === 'view' ? undefined : -1}
                onClick={() => setMode('compose')}
              >
                <Archive size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      <Popover anchor={chevron.current} open={historyOpen} onClose={() => setHistoryOpen(false)} label={`Status history for ${name}`} className={styles.history} reading>
        {rows.length > 0 && (
          <ol className={styles.entries}>
            {rows.map(({ entry: e, current: isCurrent }) => (
              <li key={e.id} className={styles.entry} aria-current={isCurrent ? 'true' : undefined}>
                <div className={styles.entryHead}>
                  <time className={`${styles.entryDate} tabular`} dateTime={e.createdAt}>
                    {formatShortDate(e.createdAt, now)}
                  </time>
                  {isCurrent && <span className={styles.currentPill}>Current</span>}
                  {e.source === 'tracker' && <ImportedPill project={project} settings={settings} />}
                  <span className={styles.spacer} />
                  <SendControl project={project} entry={e} settings={settings} inline className={styles.sendReveal} />
                </div>
                <p className={styles.entryText} data-source={e.source} data-gone={e.externalDeletedAt ? '' : undefined}>
                  {e.text}
                </p>
              </li>
            ))}
          </ol>
        )}
        {!rows.some((r) => !r.current) && <p className={styles.empty}>No past updates yet.</p>}
      </Popover>
    </div>
  );

  return (
    <>
      {row}
      <AnimatePresence initial={false}>
        {update.open && <UpdateDraftPanel key="update-draft" name={name} draft={update} onAccept={acceptUpdate} />}
      </AnimatePresence>
    </>
  );
}

/** Whether a single-line element is cut off by its ellipsis; re-checked on resize and when the text changes. */
function useTruncated(text: string | undefined) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [truncated, setTruncated] = useState(false);
  useLayoutEffect(() => {
    if (!el) return;
    const check = () => setTruncated(el.scrollWidth > el.clientWidth);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, text]);
  // The outgoing layer detaches after the new one attaches, so a null must not clear the new element.
  const ref = useCallback((node: HTMLElement | null) => {
    if (node) setEl(node);
  }, []);
  return [ref, truncated] as const;
}

/**
 * D-151: how far the marker slides left on hover, the width of the actions it uncovers. Written straight to the style
 * from layout boxes (transforms never feed back in), so a resize never re-renders the row.
 */
function useRowGeometry() {
  const trail = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const t = trail.current;
    const a = actions.current;
    if (!t || !a) return;
    const set = () => t.style.setProperty('--trail-shift', `${a.offsetWidth}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(a);
    return () => ro.disconnect();
  }, []);
  return { trail, actions };
}

/** Icon only (D-130): the triangle pairs with the word "Overdue" in its accessible name and its tooltip. */
function OverdueIcon({ warning, exitDuration, ref }: { warning: Warning; exitDuration: number; ref?: Ref<HTMLSpanElement> }) {
  return (
    <Tooltip content={`${warning.label}. ${warning.tooltip}`}>
      <motion.span
        ref={ref}
        role="img"
        aria-label={warning.label}
        className={cardStyles.overdue}
        data-level={warning.level}
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1, transition: springPop }}
        exit={{ opacity: 0, scale: 0.9, transition: { duration: exitDuration, ease: easeOut } }}
      >
        <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
        {'\u200b'}
      </motion.span>
    </Tooltip>
  );
}

interface StatusInputProps {
  initial: string;
  placeholder?: string;
  label: string;
  /** Stays mounted after a commit (the "Add a status…" field), so it clears instead of closing. */
  persistent?: boolean;
  onCommit: (value: string, viaKey: boolean) => void;
  onCancel: () => void;
}

/** Enter saves, Esc cancels, blur saves what was typed (D-64). */
function StatusInput({ initial, placeholder, label, persistent, onCommit, onCancel }: StatusInputProps) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  /** Set once an edit ends, so the blur fired as the field unmounts can't commit a second time. */
  const closed = useRef(false);

  useEffect(() => {
    if (persistent) return;
    const el = ref.current;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [persistent]);

  const end = (fn: () => void) => {
    if (closed.current) return;
    closed.current = true;
    fn();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const v = cleanStatusText(value);
      if (persistent && !v) return;
      end(() => onCommit(v, true));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      end(() => {
        if (persistent) setValue('');
        onCancel();
      });
      if (persistent) ref.current?.blur();
    }
  };

  return (
    <input
      ref={ref}
      type="text"
      className={styles.input}
      data-voice-field="status"
      value={value}
      placeholder={placeholder}
      aria-label={label}
      data-hint={persistent ? '' : undefined}
      enterKeyHint="done"
      spellCheck
      onChange={(e) => setValue(e.target.value)}
      onFocus={() => {
        if (persistent) closed.current = false;
      }}
      onKeyDown={onKeyDown}
      onBlur={() => end(() => onCommit(cleanStatusText(value), false))}
    />
  );
}
