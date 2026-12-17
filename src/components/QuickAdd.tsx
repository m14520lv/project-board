import { Inbox, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { PlanCtx } from '../hooks/usePlan';
import { tomorrowName } from '../logic/plan';
import { captureTargets, findInbox, INBOX_ID, quickAdd, type QuickAddResult, type QuickWhen } from '../logic/quickAdd';
import { useBoard } from '../store/board';
import { getQuickTarget, setQuickTarget } from '../store/prefs';
import { useToasts } from '../store/toasts';
import { useUi } from '../store/ui';
import { dur, easeOut } from '../styles/motion';
import styles from './QuickAdd.module.css';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled])';

/**
 * §10.1 quick add: one field at the top of the screen (above the iPhone keyboard, never under it), a card or the Inbox,
 * and Today or Tomorrow. It stays mounted while closed, so a tap on + opens it inside the tap and iOS shows the keyboard.
 */
export function QuickAdd() {
  const open = useUi((s) => s.quickAddOpen);
  const opened = useRef({ count: 0, was: false });
  if (open && !opened.current.was) opened.current.count += 1;
  opened.current.was = open;
  return createPortal(<AnimatePresence>{open && <QuickAddSheet key={opened.current.count} />}</AnimatePresence>, document.body);
}

function QuickAddSheet() {
  const ctx = useContext(PlanCtx);
  const board = useBoard((s) => s.board);
  const reduced = useReducedMotion();
  const fade = reduced ? dur.fast : dur.base;
  const ref = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const inbox = board ? findInbox(board) : undefined;
  const targets = useMemo(() => (board ? captureTargets(board) : []), [board]);
  const [text, setText] = useState('');
  const [when, setWhen] = useState<QuickWhen>(null);
  const [target, setTarget] = useState(() => {
    const last = getQuickTarget();
    return last && targets.some((p) => p.id === last) ? last : INBOX_ID;
  });
  const chosen = targets.find((p) => p.id === target);

  useLayoutEffect(() => {
    const active = document.activeElement;
    opener.current =
      active instanceof HTMLElement && active !== document.body ? active : document.querySelector<HTMLElement>('[data-quick-add-trigger]');
    input.current?.focus({ preventScroll: true });
    return () => {
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, []);

  const close = () => useUi.getState().setQuickAddOpen(false);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const { commit, revert } = useBoard.getState();
    const ids = { item: crypto.randomUUID(), project: crypto.randomUUID() };
    let added: QuickAddResult | null = null;
    const step = commit((b, now) => {
      added = quickAdd(b, { text, target, when }, ctx, now, ids);
      return added?.board ?? b;
    });
    const done = added as QuickAddResult | null;
    if (!step || !done) {
      input.current?.focus();
      return;
    }
    setQuickTarget(target === INBOX_ID ? INBOX_ID : done.projectId);
    close();
    useToasts.getState().show(`Added to ${done.where}`, { label: 'Undo', run: () => revert(step) });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== 'Tab' || !ref.current) return;
    const nodes = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    e.preventDefault();
    const i = nodes.indexOf(document.activeElement as HTMLElement);
    nodes[i === -1 ? 0 : (i + (e.shiftKey ? -1 : 1) + nodes.length) % nodes.length]?.focus();
  };

  const choices: { value: QuickWhen; label: string }[] = [
    { value: null, label: 'No date' },
    { value: 'today', label: 'Today' },
    { value: 'tomorrow', label: tomorrowName(ctx) },
  ];

  return (
    <>
      <motion.div
        className={styles.backdrop}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: fade, ease: easeOut } }}
        exit={{ opacity: 0, transition: { duration: dur.fast, ease: easeOut } }}
        onPointerDown={close}
        aria-hidden="true"
      />
      <motion.form
        ref={ref}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-add-title"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0, transition: { duration: dur.popoverIn, ease: easeOut } }}
        exit={{ opacity: 0, y: -4, transition: { duration: dur.fast, ease: easeOut } }}
        onKeyDown={onKeyDown}
        onSubmit={save}
        data-quick-add=""
      >
        <div className={styles.head}>
          <h2 id="quick-add-title" className={styles.title}>
            New item
          </h2>
          <button type="button" className={styles.close} aria-label="Close" onClick={close}>
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <label className={styles.field}>
          <span className="sr-only">What needs doing?</span>
          <input
            ref={input}
            className={styles.input}
            data-voice-field="quickadd"
            type="text"
            value={text}
            placeholder="What needs doing?"
            autoComplete="off"
            enterKeyHint="done"
            maxLength={2000}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <div className={styles.row}>
          <label className={styles.where}>
            <span className="sr-only">Card</span>
            {chosen ? (
              <span
                className={styles.whereDot}
                data-color={chosen.color ?? undefined}
                style={chosen.color ? ({ '--dot': `var(--pastel-${chosen.color})` } as CSSProperties) : undefined}
                aria-hidden="true"
              />
            ) : (
              <Inbox size={14} strokeWidth={1.75} aria-hidden="true" className={styles.whereIcon} />
            )}
            <select className={styles.select} value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value={INBOX_ID}>{inbox ? inbox.title.trim() : 'Inbox'}</option>
              {targets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title.trim() || 'Untitled'}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.segmented} role="group" aria-label="When">
            {choices.map((c) => (
              <button key={c.label} type="button" className={styles.segment} aria-pressed={when === c.value} onClick={() => setWhen(c.value)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.foot}>
          <button type="submit" className={styles.add} disabled={!text.trim()}>
            Add
          </button>
        </div>
      </motion.form>
    </>
  );
}
