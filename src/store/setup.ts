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

let setupAfterSettings: 'setup' | 'features' | null = null;

export function showFeatures(): void {
  if (useBoard.getState().mode !== 'local') return;
  if (useUi.getState().settingsOpen) {
    setupAfterSettings = 'features';
    useUi.getState().setSettingsOpen(false);
  } else {
    useUi.setState({ setupOpen: true, featureTour: true });
  }
}

/**
 * Settings → Run setup again. The tour opens once Settings has finished closing (`settingsClosed`): mounted over the
 * fading panel, WebKit could leave the panel's exit unfinished, an invisible dialog over the board, and focus would
 * have nowhere to go back to.
 */
export function runSetupAgain(): void {
  if (useBoard.getState().mode !== 'local') return;
  setupAfterSettings = 'setup';
  useUi.getState().setSettingsOpen(false);
}

/** Settings' exit finished. */
export function settingsClosed(): void {
  if (!setupAfterSettings) return;
  const tour = setupAfterSettings;
  setupAfterSettings = null;
  if (tour === 'features') showFeatures();
  else useUi.getState().setSetupOpen(true);
}

/** Settings opened again before it finished closing: the user chose Settings, not the tour. */
export function settingsOpened(): void {
  setupAfterSettings = null;
}
