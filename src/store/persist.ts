import { createStore, get, set, type UseStore } from 'idb-keyval';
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
