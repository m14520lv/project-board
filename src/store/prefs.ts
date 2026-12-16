import type { ItemKind } from '../logic/schema';
import { useBoard } from './board';

const KEY = 'project-board:last-kind';
const KINDS: readonly ItemKind[] = ['check', 'bullet', 'text'];

/** "Last used kind" (D-28): per device, defaults to check. Demo mode keeps it in memory only (D-42). */
let lastKind: ItemKind = (() => {
  try {
    const v = localStorage.getItem(KEY);
    return KINDS.includes(v as ItemKind) ? (v as ItemKind) : 'check';
  } catch {
    return 'check';
  }
})();

export const getLastKind = (): ItemKind => lastKind;

/** Per-device choices that never sync. Demo mode keeps them in memory only (D-42). */
function remember(key: string, value: string): void {
  if (useBoard.getState().mode !== 'local') return;
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or a full quota: the preference just won't survive a reload.
  }
}

function recall(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

const COPY_DONE_KEY = 'project-board:copy-done';
let copyDone = recall(COPY_DONE_KEY) === '1';

/** "Include done items" for Copy as Markdown / text (D-180). Off by default. */
export const getCopyDone = (): boolean => copyDone;

export function setCopyDone(on: boolean): void {
  copyDone = on;
  remember(COPY_DONE_KEY, on ? '1' : '0');
}

const QUICK_TARGET_KEY = 'project-board:quick-add-target';
let quickTarget = recall(QUICK_TARGET_KEY);

/** Quick add opens on the card it last saved into (D-181). */
export const getQuickTarget = (): string | null => quickTarget;

export function setQuickTarget(id: string): void {
  quickTarget = id;
  remember(QUICK_TARGET_KEY, id);
}

export function setLastKind(kind: ItemKind): void {
  lastKind = kind;
  if (useBoard.getState().mode !== 'local') return;
  try {
    localStorage.setItem(KEY, kind);
  } catch {
    // Private mode or a full quota: the preference just won't survive a reload.
  }
}
