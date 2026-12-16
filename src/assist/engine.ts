import { create } from 'zustand';
import type { AiRequest } from '../logic/ai';
import type { StatusDraftRequest } from '../logic/statusDraft';
import { applyEvents } from '../logic/calendar';
import { bridgeRequirementText, deviceBridgeSupport } from '../lib/platform';
import { useBoard } from '../store/board';
import * as bridge from '../tracker/bridge';
import { BridgeError, type BridgeInfo, type Capability } from '../tracker/bridge';
import { networkHint, useTracker } from '../tracker/engine';
import { onChatHealth, resetChat } from './chat';
import { noteHealth, noteNetwork, noteReached, useNetwork } from './network';

/**
 * §18.1 the assist engine: what the paired bridge can do (AI, calendar), the calendar refresh, and AI calls. With no
 * bridge on this device it makes no requests; meetings shown are the last synced snapshot.
 */

interface AssistState {
  ai: Capability;
  calendar: Capability;
  /** The bridge offers linked cards' update drafts (D-176). */
  statusDraft: boolean;
  /** The page that grants calendar access, from the bridge's needs_connect answer. */
  connectUrl: string | null;
  reading: boolean;
}

export const useAssist = create<AssistState>(() => ({ ai: 'off', calendar: 'off', statusDraft: false, connectUrl: null, reading: false }));
const set = useAssist.setState;

/** Called with every /health answer. */
export function onHealth(info: BridgeInfo): void {
  set({ ai: info.capabilities.ai, calendar: info.capabilities.calendar, statusDraft: info.statusDraft });
  noteHealth(info.network.reachable);
  if (info.capabilities.calendar !== 'off') void refreshCalendar();
  onChatHealth(info.capabilities.chat, info.chatRefresh);
}

export function onDisconnect(): void {
  set({ ai: 'off', calendar: 'off', statusDraft: false, connectUrl: null, reading: false });
  useNetwork.setState({ off: false });
  resetChat();
}

export async function refreshCalendar(): Promise<void> {
  const { board, mode } = useBoard.getState();
  if (!board || mode !== 'local' || !board.settings.calendar || !bridge.getToken() || useAssist.getState().reading) return;
  set({ reading: true });
  try {
    const { events, fetchedAt } = await bridge.getCalendar(7);
    useBoard.getState().applyBackground((b) => applyEvents(b, events, fetchedAt));
    set({ calendar: 'ready', connectUrl: null, reading: false });
    noteReached();
  } catch (err) {
    noteNetwork(err);
    const kind = err instanceof BridgeError ? err.kind : 'error';
    if (kind === 'needs_connect') set({ calendar: 'needs_connect', connectUrl: (err as BridgeError).connectUrl, reading: false });
    else if (kind === 'needs_login') set({ calendar: 'needs_login', reading: false });
    else set({ reading: false });
  }
}

/** Why AI actions can't run here, or 'ready'. */
export type AiAvailability = 'ready' | 'demo' | 'off' | 'unavailable' | 'unpaired' | 'needs_login' | 'unsupported';

export function aiAvailability(): AiAvailability {
  const { board, mode } = useBoard.getState();
  if (mode === 'demo') return 'demo';
  if (!board?.settings.ai) return 'off';
  const { connection } = useTracker.getState();
  if (connection === 'unpaired') return deviceBridgeSupport() === 'mac' ? 'unpaired' : 'unavailable';
  const ai = useAssist.getState().ai;
  if (ai === 'needs_login' || ai === 'no_signin') return 'needs_login';
  // Until the first /health answers, assume a paired bridge can; the call itself reports otherwise.
  if (ai === 'off' && connection !== 'checking') return 'unsupported';
  return 'ready';
}

export function useAiAvailability(): AiAvailability {
  useBoard((s) => s.mode);
  useBoard((s) => s.board?.settings.ai);
  useTracker((s) => s.connection);
  useAssist((s) => s.ai);
  return aiAvailability();
}

export const AVAILABILITY_TEXT: Record<Exclude<AiAvailability, 'ready'>, string> = {
  demo: 'AI runs through the bridge on your Mac, so it’s off on the demo board.',
  off: 'AI is turned off in Settings.',
  // A getter: the words depend on the device (an iPhone says its own), read when shown.
  get unavailable() {
    return bridgeRequirementText();
  },
  unpaired: 'AI runs through the bridge on your Mac. Connect it in Settings first.',
  needs_login: 'The bridge needs you to sign in again before it can reach the AI. See Settings.',
  unsupported: 'This bridge doesn’t offer AI yet. Update it, then reconnect.',
};

export function aiErrorText(err: unknown): string {
  const kind = err instanceof BridgeError ? err.kind : 'error';
  switch (kind) {
    case 'offline':
      return 'The bridge isn’t running on this Mac.';
    case 'needs_login':
      return 'The bridge needs you to sign in again. See Settings.';
    case 'needs_network':
      return `Can’t reach the AI from this network. ${networkHint()}, then try again.`;
    case 'rate_limited':
      return 'That’s a lot of requests. Try again in a minute.';
    case 'bad_request':
      return 'That’s too much to send at once. Try a shorter text or a smaller image.';
    case 'unpaired':
      return 'This browser isn’t connected to the bridge. Connect it in Settings.';
    default:
      return 'The AI didn’t answer. Try again in a moment.';
  }
}

/** One AI call through `send`. Marks the capability when the bridge says sign-in is needed. */
async function viaAi<T>(send: () => Promise<T>): Promise<T> {
  try {
    const answer = await send();
    set({ ai: 'ready' });
    noteReached();
    return answer;
  } catch (err) {
    noteNetwork(err);
    if (err instanceof BridgeError && err.kind === 'needs_login') set({ ai: 'needs_login' });
    throw err;
  }
}

export const askAi = (req: AiRequest, signal?: AbortSignal): Promise<unknown> => viaAi(() => bridge.askAi(req, signal));

/** A linked card's update draft (D-176). A 404 means the bridge lost the route: the card falls back to §18.6's draft. */
export async function askStatusDraft(req: StatusDraftRequest, signal?: AbortSignal): Promise<unknown> {
  try {
    return await viaAi(() => bridge.postStatusDraft(req, signal));
  } catch (err) {
    if (err instanceof BridgeError && err.kind === 'not_found') set({ statusDraft: false });
    throw err;
  }
}
