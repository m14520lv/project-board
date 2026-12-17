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
  vague?: boolean;
}

const V2_FIELDS = ['status', 'resolvedPermalink', 'resolvedAt', 'context', 'topics', 'inThread', 'vague'] as const;

/** One answer of `POST /chat/refresh`: a finished check (adding these to-dos), one still running, or an error. */
export type FakeRefresh =
  | { kind: 'done'; add?: FakeCommitment[]; outcome?: string }
  | { kind: 'running' }
  | { kind: 'error'; status: number; error: string };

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
  /** Whether it has `POST /chat/refresh`; without it, /health says nothing and the route is a 404, like an older bridge. */
  refresh: boolean;
  /** What each refresh answers, in order; the last one repeats. */
  refreshAnswers: FakeRefresh[];
  /** While set, each refresh waits for it before answering. */
  hold: Promise<void> | null;
  /** How many refreshes were asked. */
  refreshes: number;
}

type Options = Partial<Pick<FakeChat, 'capability' | 'commitments' | 'versions' | 'serviceName' | 'refresh' | 'refreshAnswers'>>;

export function installChat(bridge: FakeBridge, opts: Options = {}): FakeChat {
  const chat: FakeChat = {
    capability: opts.capability ?? 'ready',
    commitments: opts.commitments ?? [],
    versions: opts.versions ?? [1, 2],
    serviceName: opts.serviceName === undefined ? 'Slack' : opts.serviceName,
    reads: [],
    versionsAsked: [],
    refresh: opts.refresh ?? true,
    refreshAnswers: opts.refreshAnswers ?? [{ kind: 'done' }],
    hold: null,
    refreshes: 0,
  };
  let lastRun: string | null = null;
  const refresh = async () => {
    const answer = chat.refreshAnswers[Math.min(chat.refreshes, chat.refreshAnswers.length - 1)]!;
    chat.refreshes++;
    if (chat.hold) await chat.hold;
    if (answer.kind === 'error') return { status: answer.status, body: { error: answer.error } };
    const startedAt = new Date().toISOString();
    if (answer.kind === 'running') return { status: 200, body: { accepted: true, running: true, startedAt, finishedAt: null, outcome: null, added: null, fetchedAt: lastRun } };
    chat.commitments = [...(answer.add ?? []), ...chat.commitments];
    const outcome = answer.outcome ?? 'ok';
    if (outcome === 'ok') lastRun = new Date().toISOString();
    return { status: 200, body: { accepted: true, running: false, startedAt, finishedAt: new Date().toISOString(), outcome, added: outcome === 'ok' ? (answer.add?.length ?? 0) : 0, fetchedAt: lastRun } };
  };
  bridge.extensions.push({
    capabilities: (): Record<string, string> => (chat.capability === 'absent' ? {} : { chat: chat.capability }),
    health: (): Record<string, unknown> => (chat.refresh && chat.capability !== 'absent' && chat.capability !== 'off' ? { chatRefresh: true } : {}),
    handle: (method, url) => {
      if (url.pathname === '/chat/refresh' && method === 'POST') {
        if (!chat.refresh || chat.capability === 'absent' || chat.capability === 'off') return { status: 404, body: { error: 'not_found' } };
        if (chat.capability === 'needs_connect') return { status: 409, body: { error: 'needs_connect', connectUrl: CHAT_CONNECT_URL } };
        return refresh();
      }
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

/** A channel the fake bridge has seen my messages in. Made up. */
export interface FakeChannel {
  id: string;
  name: string;
  private: boolean | null;
}

/** The fake bridge's chat privacy (D-183): what's left out, the pause, the channel list, and the last run. */
export interface FakeChatPrivacy {
  excludeDms: boolean;
  excludeGroupDms: boolean;
  excludePrivate: boolean;
  channels: string[];
  pause: { until: string | null } | null;
  known: FakeChannel[];
  audit: Record<string, unknown> | null;
  /** Every `PUT /chat/privacy` body, parsed, in order. */
  readonly puts: unknown[];
  /** Every `POST /chat/pause` body's `for`, in order. */
  readonly pauses: string[];
}

type PrivacyOptions = Partial<Pick<FakeChatPrivacy, 'excludeDms' | 'excludeGroupDms' | 'excludePrivate' | 'channels' | 'pause' | 'known' | 'audit'>>;

const channelOf = (link: string) => /\/archives\/([A-Z0-9]+)\//.exec(link)?.[1] ?? '';

/**
 * Adds the privacy routes to a fake chat bridge, like a bridge with D-183. Saving drops the to-dos from what's now left
 * out, and while paused `POST /chat/refresh` is a 409, as the real one does.
 */
/** `now` is the page's clock (the tests install one), so a timed pause reads like it would on the day. */
export function installChatPrivacy(bridge: FakeBridge, chat: FakeChat, opts: PrivacyOptions = {}, now: () => number = Date.now): FakeChatPrivacy {
  const p: FakeChatPrivacy = {
    excludeDms: opts.excludeDms ?? false,
    excludeGroupDms: opts.excludeGroupDms ?? false,
    excludePrivate: opts.excludePrivate ?? false,
    channels: opts.channels ?? [],
    pause: opts.pause ?? null,
    known: opts.known ?? [],
    audit: opts.audit ?? null,
    puts: [],
    pauses: [],
  };
  const view = () => ({
    readable: true,
    excludeDms: p.excludeDms,
    excludeGroupDms: p.excludeGroupDms,
    excludePrivate: p.excludePrivate,
    channels: p.channels.map((id) => ({ id, name: p.known.find((c) => c.id === id)?.name ?? null })),
    pause: p.pause,
  });
  const leftOut = (c: FakeCommitment) => {
    const id = channelOf(c.permalink);
    if (p.channels.includes(id)) return true;
    if (id.startsWith('D')) return p.excludeDms;
    if (!c.channelName) return p.excludeGroupDms;
    return p.excludePrivate && p.known.find((k) => k.id === id)?.private !== false;
  };
  // Ahead of the chat extension, so a paused refresh is answered here.
  bridge.extensions.unshift({
    health: (): Record<string, unknown> => (chat.capability === 'absent' || chat.capability === 'off' ? {} : { chatPrivacy: true, chatPause: p.pause }),
    handle: (method, url, body) => {
      if (url.pathname === '/chat/refresh' && method === 'POST' && p.pause) return { status: 409, body: { error: 'paused', pause: p.pause } };
      if (!['/chat/privacy', '/chat/channels', '/chat/pause', '/chat/audit'].includes(url.pathname)) return null;
      if (url.pathname === '/chat/privacy' && method === 'GET') return { status: 200, body: view() };
      if (url.pathname === '/chat/privacy' && method === 'PUT') {
        const next = JSON.parse(body ?? '{}') as Pick<FakeChatPrivacy, 'excludeDms' | 'excludeGroupDms' | 'excludePrivate' | 'channels'>;
        p.puts.push(next);
        Object.assign(p, { excludeDms: next.excludeDms, excludeGroupDms: next.excludeGroupDms, excludePrivate: next.excludePrivate, channels: next.channels });
        const before = chat.commitments.length;
        chat.commitments = chat.commitments.filter((c) => !leftOut(c));
        return { status: 200, body: { ...view(), dropped: before - chat.commitments.length } };
      }
      if (url.pathname === '/chat/pause' && method === 'POST') {
        const choice = (JSON.parse(body ?? '{}') as { for?: string }).for ?? '';
        p.pauses.push(choice);
        if (choice === 'resume') p.pause = null;
        else if (choice === '1h') p.pause = { until: new Date(now() + 3_600_000).toISOString() };
        else if (choice === 'tomorrow') {
          const d = new Date(now());
          p.pause = { until: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 8).toISOString() };
        } else if (choice === 'indefinite') p.pause = { until: null };
        else return { status: 400, body: { error: 'bad_request' } };
        return { status: 200, body: { pause: p.pause } };
      }
      if (url.pathname === '/chat/channels' && method === 'GET') {
        return { status: 200, body: { channels: p.known.map((c) => ({ ...c, excluded: p.channels.includes(c.id) })), paused: p.pause !== null } };
      }
      if (url.pathname === '/chat/audit' && method === 'GET') return { status: 200, body: { run: p.audit, paused: p.pause !== null } };
      return { status: 404, body: { error: 'not_found' } };
    },
  });
  return p;
}
