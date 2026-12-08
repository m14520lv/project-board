import { AlertTriangle, CalendarDays, Check, CircleCheck, Flag, Loader2, Plus, Sun } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { aiErrorText, askAi } from '../../assist/engine';
import { usePlanContext } from '../../hooks/usePlan';
import { applyOps, commandRequest, describeOp, parseCommand, type CommandOp } from '../../logic/commands';
import { useBoard } from '../../store/board';
import { useToasts } from '../../store/toasts';
import styles from './Assist.module.css';

export type AskState =
  | { phase: 'idle' }
  | { phase: 'asking'; command: string }
  | { phase: 'preview'; command: string; ops: CommandOp[]; lines: string[] }
  | { phase: 'error'; command: string; message: string };

const ICON: Record<CommandOp['op'], LucideIcon> = { plan: Sun, due: CalendarDays, done: CircleCheck, priority: Flag, add: Plus };

/** §18.6 plain-language commands in ⌘K: ask, preview every change, then apply them as one undo step. */
export function useAskAi(onApplied: () => void) {
  const ctx = usePlanContext();
  const [state, setState] = useState<AskState>({ phase: 'idle' });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const start = useCallback(
    async (command: string) => {
      const board = useBoard.getState().board;
      if (!board) return;
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setState({ phase: 'asking', command });
      try {
        const raw = await askAi(commandRequest(board, ctx, command), controller.signal);
        if (controller.signal.aborted) return;
        const live = useBoard.getState().board ?? board;
        const ops = parseCommand(raw, live);
        setState(
          ops.length > 0
            ? { phase: 'preview', command, ops, lines: ops.map((op) => describeOp(live, op, ctx)) }
            : { phase: 'error', command, message: 'The AI didn’t find anything on the board to change. Try naming the items or project.' },
        );
      } catch (err) {
        if (!controller.signal.aborted) setState({ phase: 'error', command, message: aiErrorText(err) });
      }
    },
    [ctx],
  );

  const reset = useCallback(() => {
    abort.current?.abort();
    setState({ phase: 'idle' });
  }, []);

  const apply = useCallback(() => {
    if (state.phase !== 'preview') return;
    const { commit, breakGroup, revert } = useBoard.getState();
    breakGroup();
    const step = commit((b, t) => applyOps(b, state.ops, ctx, t, () => crypto.randomUUID()));
    breakGroup();
    onApplied();
    const n = state.ops.length;
    if (step) useToasts.getState().show(n === 1 ? 'Made 1 change' : `Made ${n} changes`, { label: 'Undo', run: () => revert(step) });
    else useToasts.getState().show('Nothing needed to change');
  }, [state, ctx, onApplied]);

  return { state, start, reset, apply };
}

export function AskPreview({ state, onApply, onBack }: { state: AskState; onApply: () => void; onBack: () => void }) {
  if (state.phase === 'idle') return null;
  return (
    <div className={styles.ask} aria-live="polite" data-ask={state.phase}>
      {state.phase === 'asking' && (
        <p className={styles.askStatus}>
          <Loader2 size={14} strokeWidth={2} className={styles.spin} aria-hidden="true" />
          Reading the board…
        </p>
      )}
      {state.phase === 'error' && (
        <p className={`${styles.error} ${styles.askStatus}`} role="alert">
          <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
          {state.message}
        </p>
      )}
      {state.phase === 'preview' && (
        <>
          <p className={styles.askStatus}>{state.lines.length === 1 ? 'This will make 1 change:' : `This will make ${state.lines.length} changes:`}</p>
          <ul className={styles.ops} aria-label="Changes">
            {state.ops.map((op, i) => {
              const Icon = ICON[op.op];
              return (
                <li key={i} className={styles.op}>
                  <Icon size={13} strokeWidth={1.75} aria-hidden="true" />
                  {state.lines[i]}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className={styles.opsFoot}>
        <button type="button" className={styles.cancel} onClick={onBack}>
          {state.phase === 'preview' ? 'Cancel' : 'Back'}
        </button>
        {state.phase === 'preview' && (
          <button type="button" className={styles.primary} onClick={onApply}>
            <Check size={14} strokeWidth={2} aria-hidden="true" />
            Apply
            <kbd className={styles.kbdInline} aria-hidden="true">
              ↩
            </kbd>
          </button>
        )}
      </div>
    </div>
  );
}
