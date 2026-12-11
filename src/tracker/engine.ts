import { create } from 'zustand';
import type { BoardData, TrackerSettings } from '../logic/schema';
import { reachReason, type BridgeReach } from '../logic/reach';
import { flattenStatus } from '../logic/status';
import {
  applyRefresh,
  backoffMs,
  canSend,
  linkProject,
  linkedProjects,
  markSent,
  postKey,
  trackerRef,
  unlinkProject,
  type BridgeItem,
} from '../logic/tracker';
import { onDisconnect, onHealth } from '../assist/engine';
import { useBoard } from '../store/board';
import { useToasts } from '../store/toasts';
import * as bridge from './bridge';
import { BridgeError, type BridgeInfo } from './bridge';

/**
 * §17.5 the tracker engine. With no bridge token on this device it makes no requests at all, and every linked card
 * shows its cached data. Refreshes run on load, on focus, and every 10 minutes while the tab is visible, with backoff.
 */
export const REFRESH_MS = 10 * 60_000;
const FOCUS_THROTTLE_MS = 30_000;
const PARALLEL = 3;

export type Connection = 'unpaired' | 'checking' | 'connected' | 'offline' | 'needs_login' | 'error';
export type SendState = 'sending' | 'sent' | 'error';

export interface TrackerState {
  connection: Connection;
  info: BridgeInfo | null;
  /** Device-local: the last refresh that finished, for "Synced 3m ago". Never synced. */
  lastSyncAt: number | null;
  syncing: boolean;
  failures: number;
  sends: Record<string, SendState>;
  /** While waiting for Allow: the bridge's Allow page, never a secret. */
  pairingUrl: string | null;
  /** What the last bridge check found (D-148): null until one ran. */
  reach: BridgeReach | null;
  probing: boolean;
}

export const useTracker = create<TrackerState>(() => ({
  connection: bridge.getToken() ? 'checking' : 'unpaired',
  pairingUrl: null,
  reach: null,
  probing: false,
  info: null,
  lastSyncAt: null,
  syncing: false,
  failures: 0,
  sends: {},
}));

const set = useTracker.setState;
let started = false;
let timer: number | undefined;
let lastRun = 0;

const settingsOf = (): TrackerSettings | null => useBoard.getState().board?.settings.tracker ?? null;
const label = () => settingsOf()?.label ?? 'Tracker';

function onError(err: unknown): void {
  const kind = err instanceof BridgeError ? err.kind : 'error';
  if (kind === 'unpaired') {
    bridge.setToken(null);
    set({ connection: 'unpaired', syncing: false });
    return;
  }
  const failures = useTracker.getState().failures + 1;
  set({ connection: kind === 'offline' ? 'offline' : kind === 'needs_login' ? 'needs_login' : 'error', failures, syncing: false });
  if (kind === 'offline') void unreached();
  schedule(backoffMs(failures));
}

let watching = false;

/** Nothing answered: work out whether the browser blocked it, and check again once the user allows it. */
async function unreached(): Promise<void> {
  set({ reach: await bridge.diagnose() });
  if (watching) return;
  watching = true;
  await bridge.watchLocalNetwork(() => {
    void probeBridge().then(() => {
      if (bridge.getToken()) void syncTracker();
    });
  });
}

/** The bridge names itself; keep the synced labels in step without an undo step. */
function adoptInfo(info: Pick<BridgeInfo, 'name' | 'label'>): void {
  useBoard.getState().applyBackground((b, now) => {
    const t = b.settings.tracker;
    if (t.name === info.name && t.label === info.label) return b;
    return { ...b, settings: { ...b.settings, tracker: { ...t, name: info.name, label: info.label }, updatedAt: now } };
  });
}

async function pool<T>(list: readonly T[], run: (t: T) => Promise<void>): Promise<void> {
  const queue = [...list];
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) await run(next);
    }),
  );
}

async function refreshOne(projectId: string, itemId: number): Promise<void> {
  const askedAt = new Date().toISOString();
  const [item, updates] = await Promise.all([bridge.getItem(itemId), bridge.getUpdates(itemId)]);
  useBoard.getState().applyBackground((b, now) => applyRefresh(b, projectId, item, updates, now, askedAt));
}

/** Checks the bridge, then refreshes every linked card. Errors per card don't stop the others. */
export async function syncTracker(): Promise<void> {
  if (!bridge.getToken() || useTracker.getState().syncing) return;
  const board = useBoard.getState().board;
  if (!board || useBoard.getState().mode !== 'local') return;
  lastRun = Date.now();
  set({ syncing: true });
  try {
    const info = await bridge.health();
    if (!info.paired) throw new BridgeError('unpaired');
    set({ info, reach: 'found' });
    adoptInfo(info);
    onHealth(info);
    if (info.state === 'needs_login') throw new BridgeError('needs_login');
    let firstError: unknown = null;
    await pool(linkedProjects(board), async (p) => {
      try {
        await refreshOne(p.id, p.tracker!.id);
      } catch (err) {
        if (err instanceof BridgeError && err.kind === 'not_found') return;
        firstError ??= err;
      }
    });
    if (firstError) throw firstError;
    set({ connection: 'connected', lastSyncAt: Date.now(), failures: 0, syncing: false });
    schedule(REFRESH_MS);
  } catch (err) {
    onError(err);
  }
}

function schedule(ms: number): void {
  window.clearTimeout(timer);
  if (!bridge.getToken()) return;
  timer = window.setTimeout(() => {
    if (document.visibilityState === 'visible') void syncTracker();
    else schedule(REFRESH_MS);
  }, ms);
}

export function startTracker(): void {
  if (started) return;
  started = true;
  window.addEventListener('focus', () => {
    if (Date.now() - lastRun > FOCUS_THROTTLE_MS) void syncTracker();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastRun > REFRESH_MS) void syncTracker();
  });
  if (bridge.getToken()) void syncTracker();
}

/**
 * Setup and Settings: asks the bridge for its name as soon as it answers, before any pairing, and keeps it in the board's
 * settings, so every label uses it from then on. If nothing answers, says why (D-148). Resolves whether it answered.
 */
export async function probeBridge(): Promise<boolean> {
  if (useBoard.getState().mode !== 'local') return false;
  set({ probing: true });
  try {
    const info = await bridge.health();
    set({ reach: 'found', probing: false, ...(bridge.getToken() ? {} : { info }) });
    adoptInfo(info);
    return true;
  } catch (err) {
    if (err instanceof BridgeError && err.kind !== 'offline') {
      set({ reach: 'found', probing: false });
      return true;
    }
    await unreached();
    set({ probing: false });
    return false;
  }
}

let pairing: bridge.PairSession | null = null;

/** Settings → Connect: after Allow on the bridge's page, the app claims a per-browser token from the bridge. */
export async function connectBridge(): Promise<'paired' | 'cancelled' | 'expired' | 'not_running'> {
  if (!(await probeBridge())) {
    set({ connection: bridge.getToken() ? 'offline' : 'unpaired' });
    return 'not_running';
  }
  pairing?.stop();
  const session = await bridge.startPairing().catch(() => null);
  if (!session) return 'cancelled';
  pairing = session;
  set({ pairingUrl: session.url });
  const result = await session.done;
  if (pairing === session) {
    pairing = null;
    set({ pairingUrl: null });
  }
  if (result === 'cancelled' || result === 'expired') return result;
  bridge.setToken(result.token);
  adoptInfo(result.info);
  set({ connection: 'checking', failures: 0 });
  void syncTracker();
  return 'paired';
}

/** Settings → Cancel while waiting for Allow. The bridge forgets the request on its own. */
export function cancelPairing(): void {
  pairing?.stop();
}

/** Settings → Disconnect: revokes this browser's token on the bridge too, when it's reachable. */
export async function disconnectBridge(): Promise<void> {
  await bridge.revoke().catch(() => undefined);
  bridge.setToken(null);
  window.clearTimeout(timer);
  onDisconnect();
  set({ connection: 'unpaired', info: null, lastSyncAt: null, failures: 0 });
}

export const searchItems = (q: string, signal?: AbortSignal) => bridge.searchItems(q, signal);

/** Linking is a user command (undoable); the first refresh right after is background. */
export async function linkItem(projectId: string, item: BridgeItem): Promise<void> {
  useBoard.getState().commit((b, now) => linkProject(b, projectId, item, null, now));
  try {
    await refreshOne(projectId, item.id);
    set({ lastSyncAt: Date.now() });
  } catch (err) {
    onError(err);
  }
}

export function unlinkItem(projectId: string): void {
  const board = useBoard.getState().board;
  const id = board?.projects.find((p) => p.id === projectId)?.tracker?.id;
  const step = useBoard.getState().commit((b, now) => unlinkProject(b, projectId, now));
  if (!step || id === undefined) return;
  useToasts.getState().show(`Unlinked ${trackerRef(label(), id)}`, { label: 'Undo', run: () => useBoard.getState().revert(step) });
}

export async function refreshItem(projectId: string): Promise<void> {
  const id = useBoard.getState().board?.projects.find((p) => p.id === projectId)?.tracker?.id;
  if (id === undefined || !bridge.getToken()) return;
  try {
    await refreshOne(projectId, id);
    set({ lastSyncAt: Date.now(), connection: 'connected', failures: 0 });
  } catch (err) {
    onError(err);
  }
}

function findEntry(board: BoardData, projectId: string, entryId: string) {
  const project = board.projects.find((p) => p.id === projectId && !p.deletedAt);
  const entry = project && flattenStatus(project.status).find((e) => e.id === entryId);
  return project && entry ? { project, entry } : null;
}

const setSend = (entryId: string, state: SendState | null) =>
  set((s) => {
    const sends = { ...s.sends };
    if (state) sends[entryId] = state;
    else delete sends[entryId];
    return { sends };
  });

/**
 * Posts one entry, only ever from the send confirm (§17.4). Idempotent: a sent entry never posts again, and the key
 * makes a retried request replay the first post on the tracker side. A failure leaves the arrow in its "Not sent"
 * state, and trying again goes through the confirm again, so nothing posts without a second look.
 */
export async function sendEntry(projectId: string, entryId: string): Promise<boolean> {
  const board = useBoard.getState().board;
  const found = board && findEntry(board, projectId, entryId);
  if (!found || !canSend(found.project, found.entry) || useTracker.getState().sends[entryId] === 'sending') return false;
  const { project, entry } = found;
  setSend(entryId, 'sending');
  try {
    const update = await bridge.postUpdate(project.tracker!.id, entry.text, postKey(entry));
    useBoard.getState().applyBackground((b, now) => markSent(b, projectId, entryId, update, now));
    setSend(entryId, 'sent');
    useToasts.getState().show(`Posted to ${trackerRef(label(), project.tracker!.id)}`);
    return true;
  } catch (err) {
    setSend(entryId, 'error');
    const kind = err instanceof BridgeError ? err.kind : 'error';
    const ref = trackerRef(label(), project.tracker!.id);
    const why =
      kind === 'offline'
        ? reachReason(useTracker.getState().reach) === 'bridge not running'
          ? 'The bridge isn’t running on this Mac.'
          : 'This browser can’t reach the bridge. See Settings.'
        : kind === 'needs_login'
          ? 'Sign in is needed (see the banner).'
          : kind === 'unpaired'
            ? 'This browser isn’t connected. Connect it in Settings.'
            : 'Try again in a moment.';
    useToasts.getState().show(`Not posted to ${ref}. ${why}`);
    if (kind === 'unpaired' || kind === 'needs_login' || kind === 'offline') onError(err);
    return false;
  }
}

export const isPaired = () => bridge.getToken() !== null;
