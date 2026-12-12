import { AlertTriangle, ArrowDown, ArrowUp, CalendarDays, Loader2, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { aiErrorText, askAi, useAiAvailability } from '../../assist/engine';
import { usePlanContext } from '../../hooks/usePlan';
import { clockRange, meetings, meetingsOn } from '../../logic/calendar';
import { applyDayPlan, dayPlanRequest, defaultEntries, parseDayPlan, planDay, type PlanEntry } from '../../logic/dayplan';
import { linkText } from '../../logic/links';
import { useBoard } from '../../store/board';
import { useToasts } from '../../store/toasts';
import { Sheet } from './Sheet';
import styles from './Assist.module.css';

const range = (start: number, end: number) => clockRange(new Date(start).toISOString(), new Date(end).toISOString());

/**
 * §18.7 Plan my day: today's items laid into the free time between meetings, in an order the user can change. Applying
 * numbers them 1..n, as one undo step. The AI only refines the order and the time guesses.
 */
export function PlanDaySheet({ onClose }: { onClose: () => void }) {
  const ctx = usePlanContext();
  const availability = useAiAvailability();
  const [entries, setEntries] = useState<PlanEntry[]>(() => {
    const board = useBoard.getState().board;
    return board ? defaultEntries(board, ctx) : [];
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const board = useBoard((s) => s.board);
  const plan = useMemo(() => (board ? planDay(board, entries, ctx) : { placed: [], overflow: [] }), [board, entries, ctx]);
  const todays = useMemo(() => (board ? meetingsOn(meetings(board), ctx.today).filter((e) => new Date(e.end).getTime() > ctx.now.getTime()) : []), [board, ctx]);

  const rows = useMemo(() => {
    const out: ({ kind: 'item'; start: number; end: number; entry: PlanEntry; index: number } | { kind: 'meeting'; start: number; end: number; title: string; id: string })[] = [];
    plan.placed.forEach((p) => out.push({ kind: 'item', start: p.start, end: p.end, entry: p, index: entries.findIndex((e) => e.ref.itemId === p.ref.itemId) }));
    for (const m of todays) out.push({ kind: 'meeting', start: new Date(m.start).getTime(), end: new Date(m.end).getTime(), title: m.title || 'Busy', id: m.id });
    return out.sort((a, b) => a.start - b.start);
  }, [plan, todays, entries]);

  const move = (i: number, d: -1 | 1) =>
    setEntries((list) => {
      const j = i + d;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  const refine = async () => {
    const b = useBoard.getState().board;
    if (!b) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError(null);
    try {
      const raw = await askAi(dayPlanRequest(b, ctx), controller.signal);
      setEntries(parseDayPlan(raw, useBoard.getState().board ?? b, ctx));
    } catch (err) {
      if (!controller.signal.aborted) setError(aiErrorText(err));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const apply = () => {
    const { commit, breakGroup, revert } = useBoard.getState();
    breakGroup();
    const step = commit((b, t) => applyDayPlan(b, entries, ctx, t));
    onClose();
    if (step) useToasts.getState().show('Numbered in plan order', { label: 'Undo', run: () => revert(step) });
  };

  const footer = (
    <>
      {availability === 'ready' && entries.length > 1 && (
        <button type="button" className={styles.button} onClick={() => void refine()} disabled={busy}>
          {busy ? <Loader2 size={14} strokeWidth={2} className={styles.spin} aria-hidden="true" /> : <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />}
          {busy ? 'Thinking…' : 'Refine with AI'}
        </button>
      )}
      <span className={styles.footNote} />
      <button type="button" className={styles.cancel} onClick={onClose}>
        Cancel
      </button>
      <button type="button" className={styles.primary} onClick={apply} disabled={entries.length === 0 || busy} data-autofocus>
        Number in this order
      </button>
    </>
  );

  return (
    <Sheet id="plan-day" title="Plan my day" onClose={onClose} footer={footer}>
      {entries.length === 0 ? (
        <p className={styles.hint}>Nothing is planned for today yet. Give a few items today’s date, then come back.</p>
      ) : (
        <>
          <p className={styles.hint}>The rest of today, between meetings. Move items up or down; each takes about the time shown.</p>
          {error && (
            <p className={styles.error} role="alert">
              <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
              {error}
            </p>
          )}
          <ol className={styles.timeline} aria-label="Today’s plan">
            {rows.map((r) =>
              r.kind === 'meeting' ? (
                <li key={`m-${r.id}`} className={styles.slot} data-kind="meeting">
                  <span className={`${styles.time} tabular`}>{range(r.start, r.end)}</span>
                  <span className={styles.slotText}>
                    <CalendarDays size={13} strokeWidth={1.75} aria-hidden="true" />
                    {r.title}
                  </span>
                  <span />
                </li>
              ) : (
                <li key={r.entry.ref.itemId} className={styles.slot}>
                  <span className={`${styles.time} tabular`}>{range(r.start, r.end)}</span>
                  <span className={styles.slotText}>
                    {linkText(r.entry.text) || 'Untitled item'}
                    <span className={styles.slotProject}>
                      {r.entry.project} · {r.entry.minutes} min
                    </span>
                  </span>
                  <Moves index={r.index} count={entries.length} text={linkText(r.entry.text)} onMove={move} />
                </li>
              ),
            )}
          </ol>
          {plan.overflow.length > 0 && (
            <>
              <p className={styles.subhead}>Doesn’t fit today · {plan.overflow.length}</p>
              <ol className={styles.timeline} aria-label="Doesn’t fit today">
                {plan.overflow.map((e) => (
                  <li key={e.ref.itemId} className={styles.slot}>
                    <span className={`${styles.time} tabular`}>{e.minutes} min</span>
                    <span className={styles.slotText}>
                      {linkText(e.text) || 'Untitled item'}
                      <span className={styles.slotProject}>{e.project}</span>
                    </span>
                    <Moves index={entries.indexOf(e)} count={entries.length} text={linkText(e.text)} onMove={move} />
                  </li>
                ))}
              </ol>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

function Moves({ index, count, text, onMove }: { index: number; count: number; text: string; onMove: (i: number, d: -1 | 1) => void }) {
  const name = text || 'Untitled item';
  return (
    <span className={styles.slotMoves}>
      <button type="button" className={styles.icon} aria-label={`Move ${name} earlier`} disabled={index <= 0} onClick={() => onMove(index, -1)}>
        <ArrowUp size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <button type="button" className={styles.icon} aria-label={`Move ${name} later`} disabled={index >= count - 1} onClick={() => onMove(index, 1)}>
        <ArrowDown size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </span>
  );
}
