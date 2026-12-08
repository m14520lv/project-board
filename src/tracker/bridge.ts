import type { AiRequest } from '../logic/ai';
import { readBridgeEvents } from '../logic/calendar';
import type { CalendarEvent } from '../logic/schema';
import { readBridgeItem, readBridgeUpdate, readBridgeUpdates, type BridgeItem, type BridgeUpdate } from '../logic/tracker';

/**
 * §17.5 client for the local bridge. The bridge listens on 127.0.0.1 only, on this fixed port (D-110). Its token is
 * device-only: it lives in localStorage, is never synced, logged, or rendered, and is sent only to this origin.
 */
export const BRIDGE_PORT = 47321;
export const BRIDGE_ORIGIN = `http://127.0.0.1:${BRIDGE_PORT}`;
const TOKEN_KEY = 'project-board:bridge-token';
const READ_TIMEOUT_MS = 15_000;
const POST_TIMEOUT_MS = 30_000;
/** The bridge waits up to 60 s on the model; this leaves room for the upload. */
const AI_TIMEOUT_MS = 75_000;

export type BridgeErrorKind = 'offline' | 'unpaired' | 'needs_login' | 'needs_connect' | 'not_found' | 'rate_limited' | 'bad_request' | 'error';

export class BridgeError extends Error {
  constructor(
    readonly kind: BridgeErrorKind,
    /** For needs_connect: the https page that grants calendar access. */
    readonly connectUrl: string | null = null,
  ) {
    super(kind);
  }
}

/** What a bridge service can do right now (§18.1). Older bridges have neither, which reads as 'off'. */
export type Capability = 'off' | 'unknown' | 'ready' | 'needs_login' | 'needs_connect' | 'no_signin';
const CAPABILITIES: readonly Capability[] = ['off', 'unknown', 'ready', 'needs_login', 'needs_connect', 'no_signin'];
const capability = (v: unknown): Capability => (CAPABILITIES.includes(v as Capability) ? (v as Capability) : 'off');

/** What the bridge says about itself. The app shows these words; it knows nothing tracker-specific (D-108). */
export interface BridgeInfo {
  name: string;
  label: string;
  loginCommand: string;
  loginHint: string;
  state: 'ready' | 'needs_login';
  paired: boolean;
  capabilities: { ai: Capability; calendar: Capability };
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Private mode: pairing lasts for this page only.
  }
}

const text = (v: unknown, max: number, fallback: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback);

export function readInfo(raw: unknown): BridgeInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.ok !== true && !('label' in r)) return null;
  return {
    name: text(r.name, 40, 'Tracker'),
    label: text(r.label, 8, 'Tracker'),
    loginCommand: text(r.loginCommand, 80, ''),
    loginHint: text(r.loginHint, 80, 'Sign in'),
    state: r.state === 'needs_login' ? 'needs_login' : 'ready',
    paired: r.paired === true,
    capabilities: {
      ai: capability((r.capabilities as Record<string, unknown> | undefined)?.ai),
      calendar: capability((r.capabilities as Record<string, unknown> | undefined)?.calendar),
    },
  };
}

const httpsUrl = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  try {
    return new URL(v).protocol === 'https:' ? v : null;
  } catch {
    return null;
  }
};

const KINDS: Record<string, BridgeErrorKind> = {
  unpaired: 'unpaired',
  needs_login: 'needs_login',
  no_cli: 'needs_login',
  no_signin: 'needs_login',
  needs_connect: 'needs_connect',
  not_found: 'not_found',
  rate_limited: 'rate_limited',
  bad_request: 'bad_request',
  too_large: 'bad_request',
};

async function call(path: string, init: RequestInit = {}, timeoutMs = READ_TIMEOUT_MS, signal?: AbortSignal): Promise<unknown> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('authorization', `Bearer ${token}`);
  const timeout = AbortSignal.timeout(timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${BRIDGE_ORIGIN}${path}`, {
      ...init,
      headers,
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new BridgeError('offline');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Non-JSON error page: fall through to the status.
  }
  if (res.ok) return body;
  const err = body && typeof body === 'object' ? (body as { error?: unknown; connectUrl?: unknown }) : {};
  const kind = (typeof err.error === 'string' && KINDS[err.error]) || (res.status === 401 ? 'unpaired' : 'error');
  throw new BridgeError(kind, kind === 'needs_connect' ? httpsUrl(err.connectUrl) : null);
}

export async function health(): Promise<BridgeInfo> {
  const info = readInfo(await call('/health', {}, 4000));
  if (!info) throw new BridgeError('error');
  return info;
}

export async function searchItems(q: string, signal?: AbortSignal): Promise<BridgeItem[]> {
  const body = (await call(`/items/search?q=${encodeURIComponent(q)}`, {}, READ_TIMEOUT_MS, signal)) as { items?: unknown };
  return Array.isArray(body?.items) ? body.items.map(readBridgeItem).filter((i): i is BridgeItem => i !== null) : [];
}

export async function getItem(id: number): Promise<BridgeItem> {
  const body = (await call(`/items/${id}`)) as { item?: unknown };
  const item = readBridgeItem(body?.item);
  if (!item) throw new BridgeError('error');
  return item;
}

export async function getUpdates(id: number): Promise<BridgeUpdate[]> {
  const body = (await call(`/items/${id}/tldrs`)) as { tldrs?: unknown };
  return readBridgeUpdates(body?.tldrs);
}

export async function postUpdate(id: number, textValue: string, key: string): Promise<BridgeUpdate> {
  const body = (await call(
    `/items/${id}/tldrs`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: textValue, key }) },
    POST_TIMEOUT_MS,
  )) as { tldr?: unknown };
  const update = readBridgeUpdate(body?.tldr);
  if (!update) throw new BridgeError('error');
  return update;
}

/** §18.2 meetings for the next days (and the past week, for the wrap-up). Read-only. */
export async function getCalendar(days = 7): Promise<{ events: CalendarEvent[]; fetchedAt: string }> {
  const body = (await call(`/calendar/events?days=${days}`)) as { events?: unknown; fetchedAt?: unknown } | null;
  const fetchedAt = typeof body?.fetchedAt === 'string' && !Number.isNaN(Date.parse(body.fetchedAt)) ? new Date(body.fetchedAt).toISOString() : new Date().toISOString();
  return { events: readBridgeEvents(body?.events), fetchedAt };
}

/** §18.5 one prompt through the bridge. The answer is untrusted; callers parse it with a schema. */
export async function askAi(req: AiRequest, signal?: AbortSignal): Promise<unknown> {
  const body = (await call(
    '/ai/json',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) },
    AI_TIMEOUT_MS,
    signal,
  )) as { json?: unknown } | null;
  return body?.json ?? null;
}

export async function revoke(): Promise<void> {
  await call('/pair', { method: 'DELETE' }, 4000);
}

export interface PairResult {
  token: string;
  info: Pick<BridgeInfo, 'name' | 'label' | 'loginCommand' | 'loginHint'>;
}

/**
 * Opens the bridge's Allow page and waits for its answer. Only a message from the bridge origin, from the window we
 * opened, is accepted; the page itself posts only to our exact origin.
 */
export function pair(): Promise<PairResult | null> {
  const url = `${BRIDGE_ORIGIN}/pair?origin=${encodeURIComponent(window.location.origin)}`;
  const popup = window.open(url, 'project-board-bridge', 'popup,width=460,height=600');
  if (!popup) return Promise.reject(new BridgeError('error'));
  return new Promise((resolve) => {
    const done = (value: PairResult | null) => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(closed);
      resolve(value);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== BRIDGE_ORIGIN || e.source !== popup) return;
      const data = e.data as { type?: unknown; token?: unknown; bridge?: unknown } | null;
      if (data?.type === 'project-board-bridge:cancel') return done(null);
      if (data?.type !== 'project-board-bridge:paired' || typeof data.token !== 'string' || !data.token) return;
      const info = readInfo({ ok: true, ...(data.bridge as object) });
      if (!info) return;
      done({ token: data.token, info });
    };
    window.addEventListener('message', onMessage);
    const closed = window.setInterval(() => {
      if (popup.closed) done(null);
    }, 500);
  });
}
