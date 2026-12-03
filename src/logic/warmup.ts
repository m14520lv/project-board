import { editText, markdownKind, pastedLines } from './editor';
import { applyChanges, diffBoards, mergeSteps } from './history';
import { liveProjects } from './ops';
import { saveDelay } from './save';
import type { BoardData } from './schema';

/**
 * Runs one typing edit through the editor's update path on a throwaway copy, so the browser has compiled that code
 * before the user's first real keystroke (D-74). Pure: the board passed in is never changed, and nothing is returned
 * that could be committed, so the warm-up can't create an undo step, mark data unsaved, or trigger a save.
 * Returns how many changes the simulated keystroke produced (for tests).
 */
export function warmEditorPath(board: BoardData, now: string): number {
  const target = liveProjects(board)
    .flatMap((p) => p.items.filter((i) => !i.deletedAt).map((item) => ({ project: p, item })))
    .at(0);
  if (!target) return 0;
  const { project, item } = target;

  const typed = editText(board, project.id, item.id, `${item.text}a`, now);
  const again = editText(typed, project.id, item.id, `${item.text}ab`, now);
  const step = mergeSteps(diffBoards(board, typed), diffBoards(typed, again));
  applyChanges(applyChanges(again, step, 'undo', now), step, 'redo', now);

  markdownKind(`- ${item.text}`);
  pastedLines(`${item.text}\n${item.text}`);
  saveDelay(0, 1, 400, 2000);
  return step.length;
}
