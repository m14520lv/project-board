import { create } from 'zustand';
import { demoBoard } from '../demo/seed';
import { applyChanges, diffBoards, type Change } from '../logic/history';
import { emptyBoard, type BoardData } from '../logic/schema';
import { loadLocal, saveLocal } from './persist';
import { useToasts } from './toasts';

export const UNDO_LIMIT = 50;

export type BoardMode = 'loading' | 'local' | 'demo';

interface BoardState {
  mode: BoardMode;
  board: BoardData | null;
  past: Change[][];
  future: Change[][];
  /** A project created this session whose title is still being typed; Esc on an empty title removes it (§9). */
  draftProjectId: string | null;
  /** Applies an edit and returns its undo step, or null when nothing changed (no step is recorded). */
  commit: (fn: (board: BoardData, now: string) => BoardData) => Change[] | null;
  undo: () => boolean;
  redo: () => boolean;
  /** Undoes one specific step (toast "Undo"), even if other edits happened after it. */
  revert: (step: Change[]) => void;
  setDraftProject: (id: string | null) => void;
  /** Removes the draft project and its creation step, as if it never existed. */
  discardDraftProject: (id: string) => void;
}

const nowISO = () => new Date().toISOString();

export const useBoard = create<BoardState>((set, get) => ({
  mode: 'loading',
  board: null,
  past: [],
  future: [],
  draftProjectId: null,

  commit: (fn) => {
    const { board, past } = get();
    if (!board) return null;
    const next = fn(board, nowISO());
    const changes = diffBoards(board, next);
    if (changes.length === 0) return null;
    set({ board: next, past: [...past, changes].slice(-UNDO_LIMIT), future: [] });
    return changes;
  },

  revert: (step) => {
    if (get().past.at(-1) === step) get().undo();
    else get().commit((b, now) => applyChanges(b, step, 'undo', now));
  },

  undo: () => {
    const { board, past, future } = get();
    const changes = past.at(-1);
    if (!board || !changes) return false;
    set({ board: applyChanges(board, changes, 'undo', nowISO()), past: past.slice(0, -1), future: [...future, changes] });
    return true;
  },

  redo: () => {
    const { board, past, future } = get();
    const changes = future.at(-1);
    if (!board || !changes) return false;
    set({ board: applyChanges(board, changes, 'redo', nowISO()), past: [...past, changes], future: future.slice(0, -1) });
    return true;
  },

  setDraftProject: (id) => set({ draftProjectId: id }),

  discardDraftProject: (id) => {
    const { board, past } = get();
    if (!board) return;
    const last = past.at(-1);
    const isCreation = last?.length === 1 && last[0]?.type === 'project' && last[0].id === id && last[0].before === null;
    set({
      board: { ...board, projects: board.projects.filter((p) => p.id !== id) },
      past: isCreation ? past.slice(0, -1) : past,
      draftProjectId: null,
    });
  },
}));

let started = false;

/** Loads the board once. Demo mode (`?demo=1`) is in memory only and never reads or writes IndexedDB (D-42). */
export async function startBoard(search: string): Promise<void> {
  if (started) return;
  started = true;

  if (new URLSearchParams(search).get('demo') === '1') {
    useBoard.setState({ mode: 'demo', board: demoBoard(new Date()) });
    return;
  }

  try {
    const { board, recovered } = await loadLocal(nowISO());
    useBoard.setState({ mode: 'local', board });
    if (recovered) useToasts.getState().show('Saved data couldn’t be read, so the board started fresh. A backup was kept.');
  } catch {
    useBoard.setState({ mode: 'local', board: emptyBoard(nowISO()) });
    useToasts.getState().show('This browser can’t save the board. Changes will be lost on reload.');
    return;
  }

  let failed = false;
  useBoard.subscribe((s, prev) => {
    if (s.mode !== 'local' || !s.board || s.board === prev.board) return;
    saveLocal(s.board).then(
      () => {
        failed = false;
      },
      () => {
        if (failed) return;
        failed = true;
        useToasts.getState().show('Couldn’t save on this device. Keep this tab open and try again.');
      },
    );
  });
}
