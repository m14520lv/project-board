import { setDone } from '../logic/editor';
import type { Change } from '../logic/history';
import { useBoard } from './board';
import { useToasts } from './toasts';

/** One "Completed · Undo" toast collects quick checks across the board and the rail (§5.4, §8). */
let completed: { toastId: number; steps: Change[][] } | null = null;

/** Checks or unchecks rows as one undo step. Checking shows (or extends) the undo toast. */
export function completeItems(projectId: string, ids: string[], done: boolean): Change[] | null {
  const { commit, breakGroup } = useBoard.getState();
  breakGroup();
  const step = commit((b, t) => setDone(b, projectId, ids, done, t));
  breakGroup();
  if (!step || !done) return step;
  const toasts = useToasts.getState();
  const steps = completed && toasts.toasts.some((t) => t.id === completed?.toastId) ? [...completed.steps, step] : [step];
  const undo = {
    label: 'Undo',
    run: () => {
      const { revert } = useBoard.getState();
      for (const s of [...steps].reverse()) revert(s);
      completed = null;
    },
  };
  const message = steps.length === 1 ? 'Completed' : `${steps.length} completed`;
  if (completed && steps.length > 1 && toasts.update(completed.toastId, message, undo)) completed.steps = steps;
  else completed = { toastId: toasts.show(message, undo), steps };
  return step;
}
