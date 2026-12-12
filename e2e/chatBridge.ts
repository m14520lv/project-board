import type { FakeBridge } from './bridge';

/**
 * The fake bridge's §18.9 chat endpoint, `GET /chat/commitments?since=&v=`, hooked into FakeBridge through its
 * extensions. It answers like the contract says the real one will. Every message, link, and id is made up.
 */

export const CHAT_CONNECT_URL = 'https://chat.example.com/connect';

/** Contract v2 (SPEC §18.9); a v1 answer leaves out the v2 fields and the resolved ones. */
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
  status?: 'open' | 'resolved';
  resolvedPermalink?: string | null;
  resolvedAt?: string | null;
  context?: string | null;
  topics?: string[];
  inThread?: boolean;
}

const V2_FIELDS = ['status', 'resolvedPermalink', 'resolvedAt', 'context', 'topics', 'inThread'] as const;

export interface FakeChat {
  /** What /health says; 'absent' leaves `chat` out, like a bridge from before §18.9. */
  capability: 'absent' | 'off' | 'ready' | 'needs_connect' | 'needs_login';
  commitments: FakeCommitment[];
  /** The versions it answers; any other `v` is a 400, like a bridge from before v2. */
  versions: number[];
  /** v2's service name. */
  serviceName: string | null;
  /** The `since` of every read, in order. */
  readonly reads: string[];
  /** The `v` of every read, in order. */
  readonly versionsAsked: string[];
}

type Options = Partial<Pick<FakeChat, 'capability' | 'commitments' | 'versions' | 'serviceName'>>;

export function installChat(bridge: FakeBridge, opts: Options = {}): FakeChat {
  const chat: FakeChat = {
    capability: opts.capability ?? 'ready',
    commitments: opts.commitments ?? [],
    versions: opts.versions ?? [1, 2],
    serviceName: opts.serviceName === undefined ? 'Slack' : opts.serviceName,
    reads: [],
    versionsAsked: [],
  };
  bridge.extensions.push({
    capabilities: (): Record<string, string> => (chat.capability === 'absent' ? {} : { chat: chat.capability }),
    handle: (method, url) => {
      if (url.pathname !== '/chat/commitments' || method !== 'GET') return null;
      chat.reads.push(url.searchParams.get('since') ?? '');
      const v = url.searchParams.get('v') ?? '1';
      chat.versionsAsked.push(v);
      if (chat.capability === 'absent' || chat.capability === 'off') return { status: 404, body: { error: 'not_found' } };
      if (chat.capability === 'needs_connect') return { status: 409, body: { error: 'needs_connect', connectUrl: CHAT_CONNECT_URL } };
      if (chat.capability === 'needs_login') return { status: 503, body: { error: 'needs_login' } };
      if (!chat.versions.includes(Number(v))) return { status: 400, body: { error: 'bad_request' } };
      const fetchedAt = new Date().toISOString();
      if (v === '2') return { status: 200, body: { version: 2, fetchedAt, serviceName: chat.serviceName, commitments: chat.commitments } };
      const open = chat.commitments.filter((c) => (c.status ?? 'open') === 'open');
      const v1 = open.map((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !(V2_FIELDS as readonly string[]).includes(k))));
      return { status: 200, body: { version: 1, fetchedAt, commitments: v1 } };
    },
  });
  return chat;
}
