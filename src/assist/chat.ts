import { create } from 'zustand';
import { CHAT_API_VERSION, chatSince, readChat, type ChatCommitment, type ChatRead } from '../logic/chat';
import { CHAT_SYNC_MAX_ASKS, CHAT_SYNC_POLL_MS, readChatRefresh, syncResult, type ChatRefresh, type ChatSync, type ChatSyncFailure } from '../logic/chatSync';
import { backoffMs } from '../logic/tracker';
import { useBoard } from '../store/board';
import * as bridge from '../tracker/bridge';
import { BridgeError, readChatPause, type BridgeInfo, type Capability, type ChatPause } from '../tracker/bridge';
import { noteNetwork, noteReached } from './network';

/**
 * §18.9 chat to-dos. Opt-in: with `settings.chat` off, or a bridge that doesn't offer chat, no request is made. Reads
 * ride on the tracker's /health cadence (load, focus, every 10 minutes while visible), and errors back off 1, 2, 4…
 * minutes, capped at 30. Commitments stay on this device: they're never saved or synced, only the answers to them.
 */

interface ChatState {
  capability: Capability;
  commitments: ChatCommitment[];
  /** The service's name from a v2 bridge ("From Slack message"); null reads as "chat". */
  serviceName: string | null;
  /** The page that grants chat access, from the bridge's needs_connect answer. */
  connectUrl: string | null;
  /** Device-local: when the last read finished. */
  readAt: number | null;
  /** When the bridge last checked the chat service, from its answer: "Checked Slack 4m ago". */
  fetchedAt: string | null;
  reading: boolean;
  failures: number;
  /** The bridge has `POST /chat/refresh`, from its /health. */
  canSync: boolean;
  /** "Sync {service} now": what the last one did. Device-local and memory-only. */
  sync: ChatSync;
  /** The bridge has the privacy controls (D-183), from its /health. */
  canPrivacy: boolean;
  /** The bridge's pause, from /health and the privacy answers. While paused, nothing syncs. */
  pause: ChatPause | null;
}

const NONE: ChatCommitment[] = [];
const IDLE: ChatSync = { phase: 'idle' };
const initial: ChatState = { capability: 'off', commitments: NONE, serviceName: null, connectUrl: null, readAt: null, fetchedAt: null, reading: false, failures: 0, canSync: false, sync: IDLE, canPrivacy: false, pause: null };

export const useChat = create<ChatState>(() => initial);
const set = useChat.setState;

/** No reads before this time, after a failure. */
let retryAt = 0;
let unwatch: (() => void) | null = null;
/** A bridge from before v2 answers `?v=2` with bad_request; it's asked for v1 from then on, until the next reset. */
let version: number = CHAT_API_VERSION;

export async function getChatCommitments(now: Date): Promise<ChatRead> {
  const path = (v: number) => `/chat/commitments?since=${encodeURIComponent(chatSince(now))}&v=${v}`;
  let raw: unknown;
  try {
    raw = await bridge.call(path(version));
  } catch (err) {
    if (!(err instanceof BridgeError && err.kind === 'bad_request' && version > 1)) throw err;
    version = 1;
    raw = await bridge.call(path(version));
  }
  const read = readChat(raw, now);
  if (!read) throw new BridgeError('error');
  return read;
}

/** The read in flight, so a forced read after a sync waits for it instead of being skipped. */
let inflight: Promise<void> | null = null;

/** One read. `force` skips the backoff, for the user turning the feature on or syncing now. */
export async function refreshChat(force = false): Promise<void> {
  if (force && inflight) await inflight;
  const { board, mode } = useBoard.getState();
  const s = useChat.getState();
  if (!board || mode !== 'local' || !board.settings.chat || !bridge.getToken() || s.capability === 'off' || s.reading) return;
  if (!force && Date.now() < retryAt) return;
  set({ reading: true });
  const run = read();
  inflight = run;
  try {
    await run;
  } finally {
    if (inflight === run) inflight = null;
  }
}

async function read(): Promise<void> {
  try {
    const { commitments, serviceName, fetchedAt } = await getChatCommitments(new Date());
    retryAt = 0;
    set({ capability: 'ready', commitments, serviceName, connectUrl: null, readAt: Date.now(), fetchedAt, reading: false, failures: 0 });
    noteReached();
  } catch (err) {
    noteNetwork(err);
    const kind = err instanceof BridgeError ? err.kind : 'error';
    const failures = useChat.getState().failures + 1;
    retryAt = Date.now() + backoffMs(failures);
    if (kind === 'needs_connect') set({ capability: 'needs_connect', connectUrl: (err as BridgeError).connectUrl });
    else if (kind === 'needs_login') set({ capability: 'needs_login' });
    else if (kind === 'not_found') set({ capability: 'off', commitments: NONE });
    set({ reading: false, failures });
  }
}

/** Turning the setting on reads at once; turning it off forgets what was read. Watches every way it changes. */
function watch(): void {
  unwatch ??= useBoard.subscribe((state, prev) => {
    const on = state.board?.settings.chat === true;
    if (on === (prev.board?.settings.chat === true)) return;
    if (on) void refreshChat(true);
    else set({ commitments: NONE, readAt: null, fetchedAt: null, sync: IDLE });
  });
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The bridge's errors that end a sync, in the status line's words. */
const FAILURES: Partial<Record<string, ChatSyncFailure>> = { needs_network: 'needs_network', rate_limited: 'rate_limited', offline: 'offline', timeout: 'timeout' };

/**
 * "Sync {service} now": asks the bridge to check at once, asks again while it's still running, then reads what it
 * found. A bridge without the route (404) hides the button; access problems show as they do for a read.
 */
export async function syncChatNow(): Promise<void> {
  const s = useChat.getState();
  if (s.sync.phase === 'checking' || !s.canSync || s.capability === 'off' || s.pause) return;
  set({ sync: { phase: 'checking' } });
  try {
    let answer: ChatRefresh | null = null;
    for (let ask = 0; ask < CHAT_SYNC_MAX_ASKS && (answer === null || answer.running); ask++) {
      if (ask > 0) await sleep(CHAT_SYNC_POLL_MS);
      answer = readChatRefresh(await bridge.chatRefresh());
      if (!answer) throw new BridgeError('error');
    }
    const result = syncResult(answer!, Date.now());
    if (result.phase === 'failed' && result.reason === 'needs_network') {
      // Off the network a read says nothing new; the feature's off-network line says why.
      noteNetwork(new BridgeError('needs_network'));
    } else {
      noteReached();
      await refreshChat(true);
    }
    set({ sync: result });
  } catch (err) {
    noteNetwork(err);
    const kind = err instanceof BridgeError ? err.kind : 'error';
    if (kind === 'not_found') set({ canSync: false, sync: IDLE });
    else if (kind === 'needs_connect') set({ capability: 'needs_connect', connectUrl: (err as BridgeError).connectUrl, sync: IDLE });
    else if (kind === 'needs_login') set({ capability: 'needs_login', sync: IDLE });
    else if (kind === 'paused') {
      // Paused from the Mac meanwhile: the privacy answer says until when.
      set({ sync: IDLE, pause: { until: null } });
      void bridge.call('/chat/privacy').then((r) => set({ pause: readChatPause((r as { pause?: unknown } | null)?.pause) }), () => undefined);
    } else set({ sync: { phase: 'failed', at: Date.now(), reason: FAILURES[kind] ?? 'error' } });
  }
}

/** Called with every /health answer. */
export function onChatHealth(info: Pick<BridgeInfo, 'capabilities' | 'chatRefresh' | 'chatPrivacy' | 'chatPause'>): void {
  const capability = info.capabilities.chat;
  watch();
  set({ capability, canSync: info.chatRefresh, canPrivacy: info.chatPrivacy, pause: info.chatPause });
  if (capability === 'off') set({ commitments: NONE });
  else void refreshChat();
}

export function resetChat(): void {
  retryAt = 0;
  version = CHAT_API_VERSION;
  set(initial);
}
