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

export function setLastKind(kind: ItemKind): void {
  lastKind = kind;
  if (useBoard.getState().mode !== 'local') return;
  try {
    localStorage.setItem(KEY, kind);
  } catch {
    // Private mode or a full quota: the preference just won't survive a reload.
  }
}
