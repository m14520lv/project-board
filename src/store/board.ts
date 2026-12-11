import { create } from 'zustand';
import { isDemoSearch } from '../logic/demo';
import { applyChanges, diffBoards, mergeSteps, type Change } from '../logic/history';
import { saveDelay } from '../logic/save';
import { emptyBoard, type BoardData } from '../logic/schema';
import { warmEditorPath } from '../logic/warmup';
import { loadLocal, saveLocal } from './persist';
import { useToasts } from './toasts';

export const UNDO_LIMIT = 50;
/** Typing in one row merges into one undo step while keystrokes come less than this far apart (D-68). */
export const TYPING_GROUP_MS = 1000;
/** Saves to IndexedDB wait for a pause in edits, but never longer than the max wait (D-69). */
export const SAVE_DEBOUNCE_MS = 400;
export const SAVE_MAX_WAIT_MS = 2000;

export type BoardMode = 'loading' | 'local' | 'demo';

/** A caret position in an item row, so undo and redo can put the caret back where the change happened. */
export interface Caret {
  projectId: string;
  itemId: string;
  offset: number;
}

export interface CommitOptions {
  /** Consecutive commits with the same group key, close together, merge into one undo step. */
  group?: string;
  caretBefore?: Caret;
  caretAfter?: Caret;
}

interface StepMeta {
  group: string | undefined;
  at: number;
  caretBefore: Caret | undefined;
  caretAfter: Caret | undefined;
}

/** Caret info lives beside the steps, keyed by the step array, so toasts can keep reverting a step by identity (D-57). */
const stepMeta = new WeakMap<Change[], StepMeta>();

interface BoardState {
  mode: BoardMode;
  board: BoardData | null;
  past: Change[][];
  future: Change[][];
  /** A project created this session whose title is still being typed; Esc on an empty title removes it (§9). */
  draftProjectId: string | null;
  /** Set by undo and redo when the step knows where its caret was; the editor focuses it, keyed by `seq`. */
  caretRestore: { caret: Caret; seq: number } | null;
  /** Applies an edit and returns its undo step, or null when nothing changed (no step is recorded). */
  commit: (fn: (board: BoardData, now: string) => BoardData, opts?: CommitOptions) => Change[] | null;
  /** Ends the current typing group, so the next keystroke starts a new undo step. */
  breakGroup: () => void;
  undo: () => boolean;
  redo: () => boolean;
  /** Undoes one specific step (toast "Undo"), even if other edits happened after it. */
  revert: (step: Change[]) => void;
  /** Drops the top undo step if it is `step`, e.g. an empty row that was created and left untouched. */
  forgetStep: (step: Change[]) => boolean;
  setDraftProject: (id: string | null) => void;
  /** Removes the draft project and its creation step, as if it never existed. */
  discardDraftProject: (id: string) => void;
  /**
   * Applies a change that didn't come from the user (a tracker refresh, D-109): saved and synced like any edit, but
   * never an undo step. Returns whether anything changed.
   */
  applyBackground: (fn: (board: BoardData, now: string) => BoardData) => boolean;
}

const nowISO = () => new Date().toISOString();
let restoreSeq = 0;

export const useBoard = create<BoardState>((set, get) => ({
  mode: 'loading',
  board: null,
  past: [],
  future: [],
  draftProjectId: null,
  caretRestore: null,

  commit: (fn, opts = {}) => {
    const { board, past } = get();
    if (!board) return null;
    const next = fn(board, nowISO());
    const changes = diffBoards(board, next);
    if (changes.length === 0) return null;
    const at = Date.now();
    const top = past.at(-1);
    const topMeta = top && stepMeta.get(top);
    if (top && topMeta && opts.group !== undefined && topMeta.group === opts.group && at - topMeta.at < TYPING_GROUP_MS) {
      const merged = mergeSteps(top, changes);
      stepMeta.set(merged, { ...topMeta, at, caretAfter: opts.caretAfter ?? topMeta.caretAfter });
      set({ board: next, past: [...past.slice(0, -1), merged], future: [] });
      return merged;
    }
    stepMeta.set(changes, { group: opts.group, at, caretBefore: opts.caretBefore, caretAfter: opts.caretAfter });
    set({ board: next, past: [...past, changes].slice(-UNDO_LIMIT), future: [] });
    return changes;
  },

  breakGroup: () => {
    const top = get().past.at(-1);
    const meta = top && stepMeta.get(top);
    if (meta) meta.group = undefined;
  },

  revert: (step) => {
    if (get().past.at(-1) === step) get().undo();
    else get().commit((b, now) => applyChanges(b, step, 'undo', now));
  },

  forgetStep: (step) => {
    const { past } = get();
    if (past.at(-1) !== step) return false;
    set({ past: past.slice(0, -1) });
    return true;
  },

  undo: () => {
    const { board, past, future } = get();
    const changes = past.at(-1);
    if (!board || !changes) return false;
    const caret = stepMeta.get(changes)?.caretBefore;
    set({
      board: applyChanges(board, changes, 'undo', nowISO()),
      past: past.slice(0, -1),
      future: [...future, changes],
      caretRestore: caret ? { caret, seq: ++restoreSeq } : null,
    });
    return true;
  },

  redo: () => {
    const { board, past, future } = get();
    const changes = future.at(-1);
    if (!board || !changes) return false;
    const caret = stepMeta.get(changes)?.caretAfter;
    set({
      board: applyChanges(board, changes, 'redo', nowISO()),
      past: [...past, changes],
      future: future.slice(0, -1),
      caretRestore: caret ? { caret, seq: ++restoreSeq } : null,
    });
    return true;
  },

  setDraftProject: (id) => set({ draftProjectId: id }),

  applyBackground: (fn) => {
    const { board } = get();
    if (!board) return false;
    const next = fn(board, nowISO());
    if (next === board) return false;
    set({ board: next });
    return true;
  },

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

/** Reads the board and never sets state, so it can't add an undo step, mark data unsaved, or schedule a save (D-74). */
export function warmUp(): void {
  const { board } = useBoard.getState();
  if (board) warmEditorPath(board, nowISO());
}

/** Safari has no requestIdleCallback; a short timeout after load is close enough there. */
function whenIdle(fn: () => void): void {
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => fn(), { timeout: 2000 });
  else window.setTimeout(fn, 200);
}

let started = false;

/** Loads the board once. Demo mode (`?demo=1`) is in memory only and never reads or writes IndexedDB (D-42). */
export async function startBoard(search: string): Promise<void> {
  if (started) return;
  started = true;

  if (isDemoSearch(search)) {
    const { demoBoard } = await import('../demo/seed');
    useBoard.setState({ mode: 'demo', board: demoBoard(new Date()) });
    whenIdle(warmUp);
    return;
  }

  try {
    const { board, recovered } = await loadLocal(nowISO());
    useBoard.setState({ mode: 'local', board });
    whenIdle(warmUp);
    if (recovered) useToasts.getState().show('Saved data couldn’t be read, so the board started fresh. A backup was kept.');
  } catch {
    useBoard.setState({ mode: 'local', board: emptyBoard(nowISO()) });
    useToasts.getState().show('This browser can’t save the board. Changes will be lost on reload.');
    return;
  }

  let failed = false;
  let timer: number | undefined;
  let firstPending = 0;
  let pending: BoardData | null = null;

  const flush = () => {
    window.clearTimeout(timer);
    timer = undefined;
    const board = pending;
    pending = null;
    if (!board) return;
    saveLocal(board).then(
      () => {
        failed = false;
      },
      () => {
        if (failed) return;
        failed = true;
        useToasts.getState().show('Couldn’t save on this device. Keep this tab open and try again.');
      },
    );
  };

  // Typing never waits on IndexedDB: saves run after a short pause, at most every SAVE_MAX_WAIT_MS, and when the tab hides.
  useBoard.subscribe((s, prev) => {
    if (s.mode !== 'local' || !s.board || s.board === prev.board) return;
    const at = Date.now();
    if (!pending) firstPending = at;
    pending = s.board;
    window.clearTimeout(timer);
    timer = window.setTimeout(flush, saveDelay(firstPending, at, SAVE_DEBOUNCE_MS, SAVE_MAX_WAIT_MS));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  window.addEventListener('pagehide', flush);
}
