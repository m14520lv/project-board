import { formatLastEdited, formatShortDate } from './format';
import type { BoardData } from './schema';

/**
 * §2.5 keeping the board safe: the "not backed up" notice, the browser's storage promise, and a backup file beside
 * sync (D-167). Pure; the engine in `src/backup/engine.ts` does the writing.
 */

/** A backup waits for a pause in edits, but never longer than the max wait since the first unsaved change. */
export const BACKUP_DEBOUNCE_MS = 15_000;
export const BACKUP_MAX_WAIT_MS = 60_000;
/** "Remind me later" and a downloaded backup each hide the header notice this long. */
export const REMIND_AFTER_MS = 7 * 24 * 60 * 60_000;
export const BACKUP_FILE_NAME = 'board-backup.json';
/** Bodies a page-hide request can carry (`fetch` keepalive is capped at 64 KB). */
export const KEEPALIVE_MAX_BYTES = 60 * 1024;

export const SYNC_WHY = 'Without it, your board lives only in this browser and can be lost if browser data is cleared.';

/** FNV-1a (32 bit) of the backup text, so an unchanged board is never written twice. Not a security check. */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Something worth losing: a live project with a title, or any live item or status with text. */
export function hasRealContent(board: BoardData): boolean {
  return board.projects.some(
    (p) =>
      !p.deletedAt &&
      (p.title.trim() !== '' || p.items.some((i) => !i.deletedAt && i.text.trim() !== '') || (p.status.current !== null && p.status.current.text.trim() !== '')),
  );
}

/** Where the backup file goes: the bridge's folder on this Mac, a file this browser can write to, or a download. */
export type BackupMethod = 'bridge' | 'file' | 'download';

export function backupMethod(o: { bridge: boolean; fileApi: boolean }): BackupMethod {
  if (o.bridge) return 'bridge';
  return o.fileApi ? 'file' : 'download';
}

/** `navigator.storage.persisted()`: kept, may be cleared, or a browser that doesn't say. */
export type StorageState = 'kept' | 'may-clear' | 'unknown';

/**
 * Facts, not a warning (§9.1): the data-safety warning is Sync's own sentence just above it in Settings, and with sync
 * on GitHub has the board anyway. Only "Kept" takes a color, the green that says nothing needs doing.
 */
export function storageLine(state: StorageState, syncOn = false): { tone: 'ok' | 'quiet'; word: string; detail: string } {
  if (state === 'kept') return { tone: 'ok', word: 'Kept', detail: 'This browser won’t clear the board to free up space.' };
  if (state === 'may-clear')
    return {
      tone: 'quiet',
      word: 'May be cleared by the browser',
      detail: syncOn ? 'Sync keeps the board on GitHub, so nothing is lost if it is.' : 'When space runs low, or after weeks without a visit in Safari.',
    };
  return { tone: 'quiet', word: 'Not reported', detail: 'This browser doesn’t say whether it keeps the board.' };
}

export interface NoticeInput {
  demo: boolean;
  syncOn: boolean;
  content: boolean;
  /** Epoch ms the notice is hidden until ("Remind me later", or a download), else null. */
  snoozedUntil: number | null;
  nowMs: number;
  /** A backup file is being kept and its last write worked. */
  fileKept: boolean;
}

/** The header notice while sync is off on a real board, or null. A working backup file softens its words, not the advice. */
export function backupNotice(i: NoticeInput): { label: string; tooltip: string } | null {
  if (i.demo || i.syncOn || !i.content) return null;
  if (i.snoozedUntil !== null && i.nowMs < i.snoozedUntil) return null;
  if (i.fileKept) return { label: 'Not synced', tooltip: 'A backup file is kept on this computer, but sync is off. Set up sync to keep the board safe.' };
  return { label: 'Not backed up', tooltip: 'Your board lives only in this browser. Set up sync to keep it safe.' };
}

/** Reads a stored epoch-ms snooze; anything else is no snooze. */
export function readSnooze(raw: string | null): number | null {
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The bridge's `GET /backup/status` and `PUT /backup` answers: `{savedAt}`. Null when it isn't one. */
export function readBackupStatus(raw: unknown): { savedAt: string | null } | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = (raw as { savedAt?: unknown }).savedAt;
  if (v === null) return { savedAt: null };
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) return null;
  return { savedAt: new Date(v).toISOString() };
}

/** "saved just now", "saved 2m ago", "saved yesterday", "saved Mon", "saved Nov 28". */
export function savedAgo(savedAt: string, now: Date): string {
  const ago = formatLastEdited(savedAt, now);
  if (ago === 'Edited just now') return 'saved just now';
  if (ago.endsWith(' ago')) return `saved ${ago}`;
  if (ago === 'Yesterday') return 'saved yesterday';
  return /^[A-Z][a-z]{2}$/.test(ago) ? `saved ${ago}` : `saved ${formatShortDate(savedAt, now)}`;
}
