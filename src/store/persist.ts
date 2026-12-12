import { createStore, del, get, set, type UseStore } from 'idb-keyval';
import { emptyBoard, parseBoard, type BoardData } from '../logic/schema';

const BOARD_KEY = 'board';

/** Opened on first use: createStore opens the database immediately, and demo mode must never touch it (D-42). */
let store: UseStore | undefined;
const db = () => (store ??= createStore('project-board', 'kv'));

export type LoadResult = { board: BoardData; recovered: boolean };

/** Loads the board from IndexedDB. Unreadable data is kept under a backup key and the board starts fresh (D-55). */
export async function loadLocal(now: string): Promise<LoadResult> {
  const raw: unknown = await get(BOARD_KEY, db());
  const parsed = parseBoard(raw);
  if (parsed.kind === 'ok') return { board: parsed.data, recovered: false };
  if (parsed.kind === 'error') {
    await set(`${BOARD_KEY}-backup-${now}`, raw, db());
    return { board: emptyBoard(now), recovered: true };
  }
  return { board: emptyBoard(now), recovered: false };
}

export function saveLocal(board: BoardData): Promise<void> {
  return set(BOARD_KEY, board, db());
}

const SYNC_KEY = 'sync';

/**
 * Sync bookkeeping that must survive a reload, so offline edits still push later (§2.2 offline queue). The board in
 * IndexedDB is the queue itself; this records what GitHub last had and which entities changed since. Never the token.
 */
export interface SyncMeta {
  /** `owner/repo` this meta belongs to. Pointing sync at another repo starts over. */
  repo: string;
  sha: string | null;
  /** The first sync for this repo has run (or the user made the connect choice). */
  linked: boolean;
  lastSyncedAt: string | null;
  /** Entities changed since the last successful push, e.g. "item:abc" (D-43). */
  pending: string[];
}

export async function loadSyncMeta(): Promise<SyncMeta | undefined> {
  return get<SyncMeta>(SYNC_KEY, db());
}

export function saveSyncMeta(meta: SyncMeta): Promise<void> {
  return set(SYNC_KEY, meta, db());
}

const BACKUP_FILE_KEY = 'backup-file';

/** The file "Keep a backup file…" writes to (§2.5). A handle, not the file: the browser asks again before writing after a reload. */
export const loadBackupHandle = (): Promise<FileSystemFileHandle | undefined> => get<FileSystemFileHandle>(BACKUP_FILE_KEY, db());
export const saveBackupHandle = (h: FileSystemFileHandle): Promise<void> => set(BACKUP_FILE_KEY, h, db());
export const forgetBackupHandle = (): Promise<void> => del(BACKUP_FILE_KEY, db());
