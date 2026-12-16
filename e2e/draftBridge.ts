import type { FakeBridge } from './bridge';

/**
 * The fake bridge's `POST /assist/status-draft` (D-176), hooked into FakeBridge through its extensions. It records each
 * request and answers from a queue, like the real route with a scripted model. It never posts anything anywhere.
 */

export interface DraftRequestBody {
  v: number;
  title: string;
  length: 'short' | 'normal';
  today: string;
  since: string;
  lastUpdate: string | null;
  done: { text: string; date: string | null }[];
  next: { text: string; date: string | null }[];
  chatIds: string[];
}

export interface FakeDraft {
  /** False leaves `statusDraft` out of /health and answers 404, like a bridge from before D-176. */
  supported: boolean;
  /** Answers in order: `{draft, chat}` bodies, or `{status, error}` for a failure. An empty queue answers 500. */
  readonly answers: ({ draft: string; chat?: number } | { status: number; error: string })[];
  readonly requests: DraftRequestBody[];
}

export function installDraft(bridge: FakeBridge, opts: Partial<Pick<FakeDraft, 'supported'>> = {}): FakeDraft {
  const fake: FakeDraft = { supported: opts.supported ?? true, answers: [], requests: [] };
  bridge.extensions.push({
    health: () => (fake.supported ? { statusDraft: true } : {}),
    handle: (method, url, body) => {
      if (url.pathname !== '/assist/status-draft' || method !== 'POST') return null;
      if (!fake.supported) return { status: 404, body: { error: 'not_found' } };
      fake.requests.push(JSON.parse(body ?? '{}') as DraftRequestBody);
      const next = fake.answers.shift();
      if (!next) return { status: 500, body: { error: 'error' } };
      if ('error' in next) return { status: next.status, body: { error: next.error } };
      return { status: 200, body: next };
    },
  });
  return fake;
}
