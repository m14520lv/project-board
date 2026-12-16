import { leaveDemoHref } from '../logic/demo';
import { toISODate } from '../logic/format';
import { createProject, setTheme } from '../logic/ops';
import { exportJSON } from '../logic/transfer';
import { useBoard } from './board';
import { isSyncEnabled, syncNow as runSync } from '../sync/engine';
import { useUi, type SettingsSection } from './ui';

/** App-level commands shared by the header, global shortcuts, and the ⌘K palette (§9). */

export function newProject(): void {
  const { commit, setDraftProject } = useBoard.getState();
  const id = crypto.randomUUID();
  if (!commit((b, t) => createProject(b, id, t))) return;
  setDraftProject(id);
  useUi.getState().setView('board');
  window.scrollTo({ top: 0 });
}

/**
 * §19.1 the empty board's first-project field: the card arrives titled, with the caret already in its first item, so a
 * new person goes from a name to a to-do without a click.
 */
export function startProject(title: string): void {
  const name = title.trim().replace(/\s+/g, ' ');
  if (!name) return;
  const id = crypto.randomUUID();
  if (!useBoard.getState().commit((b, t) => createProject(b, id, t, name))) return;
  const ui = useUi.getState();
  ui.setView('board');
  ui.requestAddItem(id);
}

export function exportBoard(): void {
  const board = useBoard.getState().board;
  if (!board) return;
  const url = URL.createObjectURL(new Blob([exportJSON(board)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `project-board-${toISODate(new Date())}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Back to this browser's own board: the same page without `?demo=1`. A reload, because the board loads once per page
 * (D-42); `replace` keeps Back from returning to the demo. A first-time visitor lands on the setup tour (§19.1).
 */
export function leaveDemo(): void {
  window.location.replace(leaveDemoHref(window.location.href));
}

/** Flips what you see now: an "auto" theme becomes the opposite of the system's current one. */
export function toggleTheme(): void {
  const { board, commit } = useBoard.getState();
  if (!board) return;
  const dark = board.settings.theme === 'auto' ? window.matchMedia('(prefers-color-scheme: dark)').matches : board.settings.theme === 'dark';
  commit((b, t) => setTheme(b, dark ? 'light' : 'dark', t));
}

/** §18.5 the capture sheet: items from a prompt, a pasted list, or a photo. */
export function openCapture(): void {
  const ui = useUi.getState();
  ui.setPaletteOpen(false);
  ui.openSheet({ kind: 'capture', mode: 'items' });
}

export function openSettings(section: SettingsSection = null): void {
  useUi.getState().setSettingsOpen(true, section);
}

/** Opens the archived-projects drawer at the end of the board and brings it into view (§9). */
export function showArchived(): void {
  const ui = useUi.getState();
  ui.setView('board');
  ui.setArchivedOpen(true);
  requestAnimationFrame(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('archived-projects')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  });
}

/** §2.2 "Sync now"; until a token is saved there is nothing to sync with, so it opens the Sync settings instead. */
export function syncNow(): void {
  if (isSyncEnabled()) runSync();
  else openSettings('sync');
}
