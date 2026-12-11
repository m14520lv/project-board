import { completeSetup } from '../logic/setup';
import { useBoard } from './board';
import { useUi } from './ui';

const KEY = 'project-board:setup-done';

/** Per device (D-131): this browser finished or skipped setup. Survives an undo that restores the synced flag. */
export function setupDoneOnDevice(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Finish or Skip: a preference, not an edit, so it takes no undo step. The demo never shows setup.
 * Saved before the tour's exit fade, so a reload mid-fade doesn't bring it back.
 */
export function markSetupDone(): void {
  if (useBoard.getState().mode !== 'local') return;
  useBoard.getState().applyBackground(completeSetup);
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // Private mode: the synced flag still keeps setup away once the board is saved.
  }
}

/** Settings → Run setup again. */
export function runSetupAgain(): void {
  if (useBoard.getState().mode !== 'local') return;
  useUi.getState().setSettingsOpen(false);
  useUi.getState().setSetupOpen(true);
}
