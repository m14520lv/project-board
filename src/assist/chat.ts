import { create } from 'zustand';
import { CHAT_API_VERSION, chatSince, readChat, type ChatCommitment, type ChatRead } from '../logic/chat';
import { backoffMs } from '../logic/tracker';
import { useBoard } from '../store/board';
import * as bridge from '../tracker/bridge';
import { BridgeError, type Capability } from '../tracker/bridge';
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
  /** Device-local: when the last read finished, for "Synced 3m ago". */
  readAt: number | null;
  reading: boolean;
  failures: number;
}

const NONE: ChatCommitment[] = [];
const initial: ChatState = { capability: 'off', commitments: NONE, serviceName: null, connectUrl: null, readAt: null, reading: false, failures: 0 };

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

/** One read. `force` skips the backoff, for the user turning the feature on. */
export async function refreshChat(force = false): Promise<void> {
  const { board, mode } = useBoard.getState();
  const s = useChat.getState();
  if (!board || mode !== 'local' || !board.settings.chat || !bridge.getToken() || s.capability === 'off' || s.reading) return;
  if (!force && Date.now() < retryAt) return;
  set({ reading: true });
  try {
    const { commitments, serviceName } = await getChatCommitments(new Date());
    retryAt = 0;
    set({ capability: 'ready', commitments, serviceName, connectUrl: null, readAt: Date.now(), reading: false, failures: 0 });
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
    else set({ commitments: NONE, readAt: null });
  });
}

/** Called with every /health answer. */
export function onChatHealth(capability: Capability): void {
  watch();
  set({ capability });
  if (capability === 'off') set({ commitments: NONE });
  else void refreshChat();
}

export function resetChat(): void {
  retryAt = 0;
  version = CHAT_API_VERSION;
  set(initial);
}
