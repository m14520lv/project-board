import type { FakeBridge } from './bridge';

/**
 * The fake bridge's §18.9 chat endpoint, `GET /chat/commitments?since=&v=1`, hooked into FakeBridge through its
 * extensions. It answers like the contract says the real one will. Every message, link, and id is made up.
 */

export const CHAT_CONNECT_URL = 'https://chat.example.com/connect';

/** Contract v1 (SPEC §18.9). */
export interface FakeCommitment {
  id: string;
  text: string;
  permalink: string;
  sentAt: string;
  source: 'sent' | 'reacted';
  due?: string | null;
  eventId?: string | null;
  eventTitle?: string | null;
  eventStart?: string | null;
  channelName?: string | null;
  sourceSnippet?: string | null;
  confidence?: number | null;
}

export interface FakeChat {
  /** What /health says; 'absent' leaves `chat` out, like a bridge from before §18.9. */
  capability: 'absent' | 'off' | 'ready' | 'needs_connect' | 'needs_login';
  commitments: FakeCommitment[];
  /** The `since` of every read, in order. */
  readonly reads: string[];
}

export function installChat(bridge: FakeBridge, opts: Partial<Pick<FakeChat, 'capability' | 'commitments'>> = {}): FakeChat {
  const chat: FakeChat = { capability: opts.capability ?? 'ready', commitments: opts.commitments ?? [], reads: [] };
  bridge.extensions.push({
    capabilities: (): Record<string, string> => (chat.capability === 'absent' ? {} : { chat: chat.capability }),
    handle: (method, url) => {
      if (url.pathname !== '/chat/commitments' || method !== 'GET') return null;
      chat.reads.push(url.searchParams.get('since') ?? '');
      if (chat.capability === 'absent' || chat.capability === 'off') return { status: 404, body: { error: 'not_found' } };
      if (chat.capability === 'needs_connect') return { status: 409, body: { error: 'needs_connect', connectUrl: CHAT_CONNECT_URL } };
      if (chat.capability === 'needs_login') return { status: 503, body: { error: 'needs_login' } };
      return { status: 200, body: { version: 1, commitments: chat.commitments, fetchedAt: new Date().toISOString() } };
    },
  });
  return chat;
}
