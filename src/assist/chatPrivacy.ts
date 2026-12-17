import { create } from 'zustand';
import {
  privacyChange,
  readAudit,
  readChannels,
  readPause,
  readPrivacy,
  type ChatAudit,
  type ChatChannel,
  type ChatPrivacy,
  type PauseChoice,
} from '../logic/chatPrivacy';
import * as bridge from '../tracker/bridge';
import { BridgeError } from '../tracker/bridge';
import { refreshChat, useChat } from './chat';
import { noteNetwork, noteReached } from './network';

/**
 * §18.9 chat privacy (D-183), Settings only. The bridge's config is the source of truth: this is a memory-only mirror of
 * its answers, never saved, synced, or logged, so channel names never leave this page.
 */

interface ChatPrivacyState {
  privacy: ChatPrivacy | null;
  channels: ChatChannel[] | null;
  /** The last run's counts; null when there's none yet, undefined until asked. */
  audit: ChatAudit | null | undefined;
  loading: 'privacy' | 'channels' | 'audit' | null;
  saving: boolean;
  /** What the last change did, or why it failed. */
  note: { text: string; failed: boolean } | null;
}

const initial: ChatPrivacyState = { privacy: null, channels: null, audit: undefined, loading: null, saving: false, note: null };
export const useChatPrivacy = create<ChatPrivacyState>(() => initial);
const set = useChatPrivacy.setState;

export function failureText(err: unknown): string {
  const kind = err instanceof BridgeError ? err.kind : 'error';
  if (kind === 'offline' || kind === 'timeout') return 'Couldn’t reach the bridge on your Mac. Try again.';
  if (kind === 'rate_limited') return 'That’s a lot of requests. Try again in a minute.';
  if (kind === 'needs_connect') return 'Connect chat first.';
  if (kind === 'needs_login') return 'The bridge needs you to sign in again.';
  if (kind === 'needs_network') return 'The bridge can’t reach chat from this network.';
  return 'The bridge didn’t take that. Try again.';
}

function fail(err: unknown): void {
  noteNetwork(err);
  if (err instanceof BridgeError && err.kind === 'not_found') useChat.setState({ canPrivacy: false });
  set({ loading: null, saving: false, note: { text: failureText(err), failed: true } });
}

function apply(p: ChatPrivacy): void {
  set({ privacy: p });
  useChat.setState({ pause: p.pause });
}

export async function loadPrivacy(): Promise<void> {
  set({ loading: 'privacy', note: null });
  try {
    const p = readPrivacy(await bridge.call('/chat/privacy'));
    if (!p) throw new BridgeError('error');
    apply(p);
    set({ loading: null });
    noteReached();
  } catch (err) {
    fail(err);
  }
}

/** Saves at once; to-dos from what's now left out are gone from the bridge before it answers, so the list reads again. */
export async function savePrivacy(next: ChatPrivacy): Promise<void> {
  const before = useChatPrivacy.getState().privacy;
  set({ privacy: next, saving: true, note: null });
  try {
    const raw = await bridge.call('/chat/privacy', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(privacyChange(next)) });
    const p = readPrivacy(raw);
    if (!p) throw new BridgeError('error');
    // Names the bridge hasn't seen stay as the picker showed them.
    const names = new Map(next.channels.map((c) => [c.id, c.name]));
    apply({ ...p, channels: p.channels.map((c) => ({ ...c, name: c.name ?? names.get(c.id) ?? null })) });
    const channels = useChatPrivacy.getState().channels?.map((c) => ({ ...c, excluded: p.channels.some((x) => x.id === c.id) })) ?? null;
    const dropped = p.dropped ?? 0;
    set({ channels, saving: false, note: { text: dropped > 0 ? `Saved. ${dropped} to-do${dropped === 1 ? '' : 's'} from there removed.` : 'Saved.', failed: false } });
    noteReached();
    await refreshChat(true);
  } catch (err) {
    set({ privacy: before });
    fail(err);
  }
}

export async function loadChannels(): Promise<void> {
  set({ loading: 'channels' });
  try {
    const r = readChannels(await bridge.call('/chat/channels'));
    if (!r) throw new BridgeError('error');
    set({ channels: r.channels, loading: null });
    noteReached();
  } catch (err) {
    fail(err);
  }
}

export async function loadAudit(): Promise<void> {
  set({ loading: 'audit' });
  try {
    const run = readAudit(await bridge.call('/chat/audit'));
    if (run === undefined) throw new BridgeError('error');
    set({ audit: run, loading: null });
    noteReached();
  } catch (err) {
    fail(err);
  }
}

/** Pause or resume. Pausing stops the bridge's polling at once; resuming reads again. */
export async function pauseChat(choice: PauseChoice | 'resume'): Promise<void> {
  set({ saving: true, note: null });
  try {
    const raw = (await bridge.call('/chat/pause', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ for: choice }) })) as { pause?: unknown } | null;
    const pause = readPause(raw?.pause);
    useChat.setState({ pause });
    const p = useChatPrivacy.getState().privacy;
    set({ saving: false, ...(p ? { privacy: { ...p, pause } } : {}) });
    noteReached();
    if (!pause) await refreshChat(true);
  } catch (err) {
    fail(err);
  }
}

export function resetChatPrivacy(): void {
  set(initial);
}
