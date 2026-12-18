import type { FakeBridge } from './bridge';

/**
 * The fake bridge's voice routes (§20) and its Slack sender, hooked into FakeBridge through its extensions. The
 * labels are made-up provider names, as a real bridge would supply. No key is ever in an answer: only `connected`
 * and the last 4 characters. Every request is logged, so a test can show the page never called `/slack/send`.
 */

export type AccurateState = 'not_installed' | 'downloading' | 'paused' | 'ready' | 'error' | 'unsupported';

export interface FakeVoice {
  /** False answers 404 on every voice route, like a bridge from before voice. */
  supported: boolean;
  canSend: boolean;
  accurate: { state: AccurateState; phase?: 'runtime' | 'model' | 'verify'; source?: 'own' | 'shared'; progress?: { bytes: number; total: number }; loaded: boolean; error?: string };
  /** Bytes each status read adds while downloading. */
  step: number;
  cloud: { connected: boolean; pending?: boolean; last4?: string; wordsUsed: number; wordLimit: number; resetsAt: string | null; usage?: { sttSeconds: number; costUsd: number; asOf: string }; error?: string };
  labels: { speechify: string; accurate: string; sharedSource?: string; signupUrl?: string };
  readonly requests: { method: string; path: string; body: unknown }[];
}

export const MODEL_BYTES = 3_000_000_000;

export function installVoice(bridge: FakeBridge, over: Partial<Omit<FakeVoice, 'requests'>> = {}): FakeVoice {
  const fake: FakeVoice = {
    supported: true,
    canSend: true,
    accurate: { state: 'not_installed', loaded: false },
    step: 600_000_000,
    cloud: { connected: false, wordsUsed: 0, wordLimit: 500_000, resetsAt: null },
    labels: { speechify: 'Parrot', accurate: 'Scribe', signupUrl: 'https://parrot.example/signup' },
    ...over,
    requests: [],
  };
  const status = () => ({
    slack: { canSend: fake.canSend },
    live: { apple: true, speechify: fake.cloud },
    accurate: fake.accurate,
    labels: fake.labels,
  });
  bridge.extensions.push({
    health: () => ({ contract: fake.supported ? 4 : 2, voice: fake.supported }),
    handle: (method, url, body) => {
      const path = url.pathname;
      if (!path.startsWith('/voice/') && !path.startsWith('/slack/')) return null;
      fake.requests.push({ method, path, body: body ? (JSON.parse(body) as unknown) : null });
      if (!fake.supported) return { status: 404, body: { error: 'not_found' } };

      if (method === 'GET' && path === '/voice/status') {
        const a = fake.accurate;
        if (a.state === 'downloading' && a.progress) {
          a.progress = { ...a.progress, bytes: Math.min(a.progress.total, a.progress.bytes + fake.step) };
          if (a.progress.bytes >= a.progress.total) fake.accurate = { state: 'ready', source: 'own', loaded: false };
        }
        return { status: 200, body: status() };
      }
      if (method === 'POST' && path === '/voice/model/download') {
        const bytes = fake.accurate.progress?.bytes ?? 0;
        fake.accurate = { state: 'downloading', progress: { bytes, total: MODEL_BYTES }, loaded: false };
        return { status: 200, body: fake.accurate };
      }
      if (method === 'POST' && path === '/voice/model/pause') {
        fake.accurate = { ...fake.accurate, state: 'paused' };
        return { status: 200, body: fake.accurate };
      }
      if (method === 'DELETE' && path === '/voice/model') {
        fake.accurate = { state: 'not_installed', loaded: false };
        return { status: 200, body: fake.accurate };
      }
      if (method === 'PUT' && path === '/voice/speechify/limit') {
        const words = (JSON.parse(body ?? '{}') as { words?: unknown }).words;
        if (typeof words !== 'number') return { status: 400, body: { error: 'bad_request' } };
        fake.cloud = { ...fake.cloud, wordLimit: words };
        return { status: 200, body: { ok: true } };
      }
      if (method === 'DELETE' && path === '/voice/speechify/key') {
        fake.cloud = { connected: false, wordsUsed: 0, wordLimit: fake.cloud.wordLimit, resetsAt: null };
        return { status: 200, body: { ok: true } };
      }
      if (method === 'POST' && path === '/slack/send') return { status: 200, body: { ok: true } };
      return { status: 404, body: { error: 'not_found' } };
    },
  });
  return fake;
}

/** What the page told the Mac app, from the stub `window.webkit.messageHandlers.pbVoice` that `stubMacApp` installs. */
export type MacMessage = { type: string; [key: string]: unknown };
