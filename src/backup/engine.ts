import { create } from 'zustand';
import {
  BACKUP_DEBOUNCE_MS,
  BACKUP_FILE_NAME,
  BACKUP_MAX_WAIT_MS,
  KEEPALIVE_MAX_BYTES,
  REMIND_AFTER_MS,
  fingerprint,
  readBackupStatus,
  readSnooze,
  type StorageState,
} from '../logic/backup';
import { saveDelay } from '../logic/save';
import { exportJSON } from '../logic/transfer';
import { hasRealContent } from '../logic/backup';
import { exportBoard } from '../store/actions';
import { useBoard } from '../store/board';
import { forgetBackupHandle, loadBackupHandle, saveBackupHandle } from '../store/persist';
import { BridgeError, call, getToken } from '../tracker/bridge';
import { useTracker } from '../tracker/engine';

/**
 * §2.5 a second copy of the board beside sync (D-167): the bridge's file on this Mac, else a file this browser keeps
 * writing (File System Access, Chromium), else a download now and then. Writes wait for a pause in edits, skip an
 * unchanged board, and never block typing. Never in the demo.
 */

export type BridgeBackup = 'off' | 'saved' | 'error' | 'no_access';
export type FileBackup = 'none' | 'saved' | 'needs_permission' | 'error';

export interface BackupState {
  storage: StorageState;
  /** This browser can keep writing a file it was given (`showSaveFilePicker`). */
  fileApi: boolean;
  bridge: BridgeBackup;
  bridgeSavedAt: string | null;
  file: FileBackup;
  fileName: string | null;
  fileSavedAt: string | null;
  snoozedUntil: number | null;
}

const SNOOZE_KEY = 'project-board:backup-notice-until';
const SENT_KEY = 'project-board:backup-sent';
const BRIDGE_TIMEOUT_MS = 30_000;

const readLocal = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeLocal = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: this page only.
  }
};

interface FilePicker {
  showSaveFilePicker?: (o: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle>;
}
type Permissioned = FileSystemFileHandle & {
  queryPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>;
};

const picker = () => (window as unknown as FilePicker).showSaveFilePicker;

export const useBackup = create<BackupState>(() => ({
  storage: 'unknown',
  fileApi: typeof window !== 'undefined' && typeof picker() === 'function',
  bridge: 'off',
  bridgeSavedAt: null,
  file: 'none',
  fileName: null,
  fileSavedAt: null,
  snoozedUntil: readSnooze(readLocal(SNOOZE_KEY)),
}));
const set = useBackup.setState;

/** The paired bridge answers and offers backups (§17.5 `capabilities.backup`). */
export function bridgeOffersBackup(t = useTracker.getState()): boolean {
  return getToken() !== null && t.connection !== 'unpaired' && t.connection !== 'offline' && t.info?.capabilities.backup === 'ready';
}

let handle: Permissioned | null = null;
/** What each target last stored, so an unchanged board isn't written again (survives a reload). */
let sent: { bridge?: string; file?: string } = (() => {
  try {
    return (JSON.parse(readLocal(SENT_KEY) ?? '{}') as typeof sent) ?? {};
  } catch {
    return {};
  }
})();
const markSent = (target: 'bridge' | 'file', fp: string | undefined) => {
  sent = { ...sent, [target]: fp };
  writeLocal(SENT_KEY, JSON.stringify(sent));
};

/** Never an empty board: a fresh browser (its data cleared) must not write over the copy that would bring it back. */
function boardText(): string | null {
  const { board, mode } = useBoard.getState();
  return mode === 'local' && board && hasRealContent(board) ? exportJSON(board) : null;
}

async function writeBridge(text: string, fp: string, keepalive = false): Promise<void> {
  if (!bridgeOffersBackup()) return;
  try {
    const body = await call('/backup', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: text, keepalive }, BRIDGE_TIMEOUT_MS);
    const status = readBackupStatus(body);
    markSent('bridge', fp);
    set({ bridge: 'saved', bridgeSavedAt: status?.savedAt ?? new Date().toISOString() });
  } catch (err) {
    if (err instanceof BridgeError && err.kind === 'not_found') set({ bridge: 'off' });
    else set({ bridge: err instanceof BridgeError && err.kind === 'no_access' ? 'no_access' : 'error' });
  }
}

async function writeFile(text: string, fp: string): Promise<void> {
  const h = handle;
  if (!h) return;
  try {
    if ((await h.queryPermission?.({ mode: 'readwrite' })) === 'prompt') {
      set({ file: 'needs_permission' });
      return;
    }
    const out = await h.createWritable();
    await out.write(text);
    await out.close();
    markSent('file', fp);
    set({ file: 'saved', fileName: h.name, fileSavedAt: new Date().toISOString() });
  } catch (err) {
    set({ file: err instanceof DOMException && err.name === 'NotAllowedError' ? 'needs_permission' : 'error' });
  }
}

let busy: Promise<void> | null = null;

/** Writes the board to every target that doesn't have it yet. One run at a time; the next waits its turn. */
function flush(opts: { keepalive?: boolean; force?: boolean } = {}): Promise<void> {
  const run = async () => {
    // With nowhere to write, a large board isn't serialized and hashed on every pause in typing.
    if (!handle && !bridgeOffersBackup()) return;
    const text = boardText();
    if (text === null) return;
    const fp = fingerprint(text);
    const jobs: Promise<void>[] = [];
    if (bridgeOffersBackup() && (opts.force || sent.bridge !== fp || useBackup.getState().bridgeSavedAt === null)) {
      jobs.push(writeBridge(text, fp, !!opts.keepalive && text.length <= KEEPALIVE_MAX_BYTES));
    }
    if (handle && useBackup.getState().file !== 'needs_permission' && (opts.force || sent.file !== fp)) jobs.push(writeFile(text, fp));
    await Promise.all(jobs);
  };
  busy = (busy ?? Promise.resolve()).then(run, run).finally(() => (busy = null));
  return busy;
}

let timer: number | undefined;
let firstPending = 0;

function schedule(delay?: number) {
  const at = Date.now();
  if (timer === undefined) firstPending = at;
  window.clearTimeout(timer);
  timer = window.setTimeout(
    () => {
      timer = undefined;
      void flush();
    },
    delay ?? saveDelay(firstPending, at, BACKUP_DEBOUNCE_MS, BACKUP_MAX_WAIT_MS),
  );
}

/** `navigator.storage.persisted()`, read again after asking. */
async function readStorage(): Promise<void> {
  try {
    const persisted = navigator.storage?.persisted;
    if (typeof persisted !== 'function') return set({ storage: 'unknown' });
    set({ storage: (await navigator.storage.persisted()) ? 'kept' : 'may-clear' });
  } catch {
    set({ storage: 'unknown' });
  }
}

let asked = false;

/**
 * Asks the browser to keep this site's data (`navigator.storage.persist()`), once a page: after the first real edit
 * and when the tour ends. Chromium and Safari decide quietly; Firefox may ask the user.
 */
export async function requestPersistence(): Promise<void> {
  if (asked || useBoard.getState().mode !== 'local') return;
  asked = true;
  try {
    if (typeof navigator.storage?.persist !== 'function' || (await navigator.storage.persisted())) return void (await readStorage());
    await navigator.storage.persist();
  } catch {
    // Unsupported, or the browser said no: the status line says so.
  }
  await readStorage();
}

async function readBridgeStatus(): Promise<void> {
  if (!bridgeOffersBackup()) return;
  try {
    const status = readBackupStatus(await call('/backup/status'));
    set({ bridge: status?.savedAt ? 'saved' : useBackup.getState().bridge, bridgeSavedAt: status?.savedAt ?? null });
    if (!status?.savedAt) markSent('bridge', undefined);
    schedule(1000);
  } catch (err) {
    if (err instanceof BridgeError && err.kind === 'not_found') set({ bridge: 'off' });
  }
}

async function restoreFileHandle(): Promise<void> {
  try {
    const saved = (await loadBackupHandle()) as Permissioned | undefined;
    if (!saved) return;
    handle = saved;
    const permission = await saved.queryPermission?.({ mode: 'readwrite' });
    if (permission !== 'granted') return set({ file: 'needs_permission', fileName: saved.name });
    const file = await saved.getFile();
    set({ file: 'saved', fileName: saved.name, fileSavedAt: new Date(file.lastModified).toISOString() });
    schedule(1000);
  } catch {
    set({ file: 'error' });
  }
}

let started = false;

export function startBackup(): void {
  if (started || useBoard.getState().mode !== 'local') return;
  started = true;
  void readStorage();
  void restoreFileHandle();

  useBoard.subscribe((s, prev) => {
    if (s.mode !== 'local' || !s.board || s.board === prev.board) return;
    schedule();
    if (s.past.length > prev.past.length) void requestPersistence();
  });

  let offered = bridgeOffersBackup();
  if (offered) void readBridgeStatus();
  useTracker.subscribe((t) => {
    const now = bridgeOffersBackup(t);
    if (now === offered) return;
    offered = now;
    if (now) void readBridgeStatus();
    else set({ bridge: 'off' });
  });

  const onHide = () => {
    if (timer === undefined) return;
    window.clearTimeout(timer);
    timer = undefined;
    void flush({ keepalive: true });
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') onHide();
  });
  window.addEventListener('pagehide', onHide);
}

/** "Keep a backup file…": the browser's save dialog, then a write right away. Chromium only. */
export async function chooseBackupFile(): Promise<void> {
  const show = picker();
  if (!show) return;
  let chosen: Permissioned;
  try {
    chosen = (await show({ suggestedName: BACKUP_FILE_NAME, types: [{ description: 'Project Board backup', accept: { 'application/json': ['.json'] } }] })) as Permissioned;
  } catch {
    return; // Cancelled.
  }
  handle = chosen;
  markSent('file', undefined);
  set({ file: 'saved', fileName: chosen.name, fileSavedAt: null });
  try {
    await saveBackupHandle(chosen);
  } catch {
    // Kept for this page; it's asked for again after a reload.
  }
  await flush({ force: true });
}

/** The browser forgets a file's write permission between visits; this asks again, from a click. */
export async function allowBackupFile(): Promise<void> {
  const h = handle;
  if (!h) return;
  try {
    if ((await h.requestPermission?.({ mode: 'readwrite' })) !== 'granted') return;
  } catch {
    return;
  }
  set({ file: 'saved' });
  await flush({ force: true });
}

export async function stopBackupFile(): Promise<void> {
  handle = null;
  markSent('file', undefined);
  set({ file: 'none', fileName: null, fileSavedAt: null });
  try {
    await forgetBackupHandle();
  } catch {
    // Nothing saved to forget.
  }
}

/** Show in Finder, through the bridge (`open -R`). */
export async function revealBackup(): Promise<boolean> {
  try {
    await call('/backup/reveal', { method: 'POST' });
    return true;
  } catch {
    return false;
  }
}

/** Hides the header notice for a week; it comes back after that (§2.5). */
export function snoozeNotice(nowMs = Date.now()): void {
  const until = nowMs + REMIND_AFTER_MS;
  writeLocal(SNOOZE_KEY, String(until));
  set({ snoozedUntil: until });
}

/** "Download a backup": the same file as Export JSON. Counts as a reminder answered, so the notice rests a week. */
export function downloadBackup(): void {
  exportBoard();
  snoozeNotice();
}
