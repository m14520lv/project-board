import { AlertTriangle, Archive, ChevronDown, Loader2, Sparkles } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref, type RefObject } from 'react';
import { useStatusDraft } from '../../assist/useDraft';
import { sameFields } from '../../lib/memo';
import { formatShortDate } from '../../logic/format';
import { addStatus, cleanStatusText, editStatus } from '../../logic/ops';
import type { Project, Settings } from '../../logic/schema';
import { statusOverdue, type Warning } from '../../logic/stale';
import { visibleHistory } from '../../logic/status';
import { useBoard } from '../../store/board';
import { ImportedPill, SendControl } from '../tracker/StatusExtras';
import { dur, easeOut, springPop } from '../../styles/motion';
import { Popover } from '../Popover';
import { Tooltip } from '../Tooltip';
import cardStyles from './Card.module.css';
import styles from './StatusRow.module.css';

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
  /** The entry whose full text is unfolded (D-151); a new or edited entry starts folded again. */
  const [openId, setOpenId] = useState<string | null>(null);
  const expanded = mode === 'view' && current !== null && openId === current.id;
  const [measureText, truncated] = useTruncated(current?.text, expanded);
  const textId = useId();
  const geometry = useRowGeometry(chevron);
  const draft = useStatusDraft(project);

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

  const history = visibleHistory(project.status);

  return (
    <div
      ref={geometry.row}
      className={styles.row}
      data-jump="status"
      data-expanded={expanded ? '' : undefined}
      data-editing={current && mode !== 'view' ? '' : undefined}
    >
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

      <div ref={geometry.slot} className={styles.slot}>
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
                {/* An imported update belongs to the tracker: it reads here, but a quick fix would only be overwritten. */}
                <Tooltip content={!expanded && (truncated || current.source === 'tracker') ? current.text : null}>
                  <button
                    ref={text}
                    type="button"
                    id={textId}
                    className={current.source === 'tracker' ? `${styles.text} ${styles.readonly}` : styles.text}
                    data-source={current.source}
                    onClick={() => (current.source === 'tracker' ? setHistoryOpen(true) : setMode('fix'))}
                    onKeyDown={(e) => foldOnEscape(e, expanded, () => setOpenId(null))}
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
        D-151: [More/Less][send arrow or Sent] rest at the far right. Hover or keyboard focus slides them left over the
        end of the text, and the AI and archive actions fade in where they were.
      */}
      <div ref={geometry.trail} className={styles.trail} data-overlay={current ? '' : undefined}>
        {current && (
          <div className={styles.lead}>
            {(truncated || expanded) && (
              <button
                type="button"
                className={styles.more}
                aria-expanded={expanded}
                aria-controls={textId}
                onClick={() => setOpenId(expanded ? null : current.id)}
                onKeyDown={(e) => foldOnEscape(e, expanded, () => setOpenId(null))}
              >
                {expanded ? 'Less' : 'More'}
                <span className="sr-only"> of the status for {name}</span>
              </button>
            )}
            <span className={styles.marker}>{mode === 'view' && <SendControl project={project} entry={current} settings={settings} />}</span>
          </div>
        )}
        <div ref={geometry.actions} className={styles.actions}>
          {draft.ready && mode === 'view' && draft.draft === null && (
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

      <Popover anchor={chevron.current} open={historyOpen} onClose={() => setHistoryOpen(false)} label={`Status history for ${name}`} className={styles.history}>
        {history.length > 0 ? (
          <ol className={styles.entries}>
            {history.map((e) => (
              <li key={e.id} className={styles.entry}>
                <div className={styles.entryHead}>
                  <time className={`${styles.entryDate} tabular`} dateTime={e.createdAt}>
                    {formatShortDate(e.createdAt, now)}
                  </time>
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
        ) : (
          <p className={styles.empty}>No past updates yet.</p>
        )}
      </Popover>
    </div>
  );
}

/**
 * Whether a single-line element is cut off by its ellipsis; re-checked on resize and when the text changes. While the
 * text is unfolded it wraps and can't overflow, so the last folded answer holds until it folds again.
 */
function useTruncated(text: string | undefined, expanded: boolean) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [truncated, setTruncated] = useState(false);
  useLayoutEffect(() => {
    if (!el || expanded) return;
    const check = () => setTruncated(el.scrollWidth > el.clientWidth);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, text, expanded]);
  // The outgoing layer detaches after the new one attaches, so a null must not clear the new element.
  const ref = useCallback((node: HTMLElement | null) => {
    if (node) setEl(node);
  }, []);
  return [ref, truncated] as const;
}

/**
 * D-151 geometry, from layout boxes (transforms never feed back in), written straight to the style so a resize never
 * re-renders the row:
 * - `--trail-shift`: how far the marker slides left on hover, the width of the actions it uncovers.
 * - `--head-w` / `--tail-w`: what sits left and right of the status on its first line, so an unfolded status can start
 *   its first line where the folded one does and run the full width below it.
 * - `--chevron-mt` / `--trail-mt`: where the folded row centers its icon buttons, so unfolding keeps them on that line.
 */
function useRowGeometry(chevron: RefObject<HTMLButtonElement | null>) {
  const row = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const trail = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const r = row.current;
    const s = slot.current;
    const t = trail.current;
    const a = actions.current;
    if (!r || !s || !t || !a) return;
    const set = () => {
      const style = getComputedStyle(r);
      const gap = parseFloat(style.columnGap) || 0;
      const head = s.previousElementSibling as HTMLElement | null;
      t.style.setProperty('--trail-shift', `${a.offsetWidth}px`);
      r.style.setProperty('--head-w', `${head ? head.offsetLeft + head.offsetWidth + gap : 0}px`);
      r.style.setProperty('--tail-w', `${r.clientWidth - t.offsetLeft + gap}px`);
      if (r.dataset.expanded !== undefined) return;
      // Rects, not offsetTop: centering lands on half pixels, which offsetTop rounds away.
      const top = r.getBoundingClientRect().top + (parseFloat(style.paddingTop) || 0);
      const c = chevron.current;
      if (c) r.style.setProperty('--chevron-mt', `${c.getBoundingClientRect().top - top}px`);
      r.style.setProperty('--trail-mt', `${t.getBoundingClientRect().top - top}px`);
    };
    set();
    const ro = new ResizeObserver(set);
    for (const el of [r, s, t, a]) ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { row, slot, trail, actions };
}

/** Esc folds an unfolded status back to one line (D-151), and goes no further. */
function foldOnEscape(e: KeyboardEvent<HTMLElement>, expanded: boolean, fold: () => void) {
  if (e.key !== 'Escape' || !expanded) return;
  e.preventDefault();
  e.stopPropagation();
  fold();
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
