import type { AiRequest } from '../logic/ai';
import { readBuild, type BridgeBuild } from '../logic/bridgeUpdate';
import { readBridgeEvents } from '../logic/calendar';
import { readNetwork, type BridgeNetwork } from '../logic/network';
import { readSignInInfo, type GitHubSignInInfo } from '../logic/githubAuth';
import { browserEngine, httpBlocked, unreachable, type BridgeReach, type LocalNetworkPermission } from '../logic/reach';
import type { CalendarEvent } from '../logic/schema';
import type { StatusDraftRequest } from '../logic/statusDraft';
import { readBridgeItem, readBridgeUpdate, readBridgeUpdateList, type BridgeItem, type BridgeUpdate, type BridgeUpdateList } from '../logic/tracker';

/**
 * §17.5 client for the local bridge. The bridge listens on 127.0.0.1 only, on these fixed ports (D-110): http, and https
 * with a certificate made on that Mac (D-148), which is the only way Safari reaches it from an https page. Its token is
 * device-only: it lives in localStorage, is never synced, logged, or rendered, and is sent only to these origins.
 */
export const BRIDGE_PORT = 47321;
export const BRIDGE_TLS_PORT = 47322;
export const BRIDGE_HTTP_ORIGIN = `http://127.0.0.1:${BRIDGE_PORT}`;
export const BRIDGE_HTTPS_ORIGIN = `https://127.0.0.1:${BRIDGE_TLS_PORT}`;
/** Tried together, HTTPS first. Safari on an https page gets only HTTPS: it blocks the other as mixed content. */
const bridgeOrigins = (): string[] =>
  httpBlocked(window.location, browserEngine(navigator.userAgent)) ? [BRIDGE_HTTPS_ORIGIN] : [BRIDGE_HTTPS_ORIGIN, BRIDGE_HTTP_ORIGIN];
let active: string | null = null;
/** The origin the last good check reached, else http. */
export const bridgeOrigin = (): string => active ?? BRIDGE_HTTP_ORIGIN;
export const TOKEN_KEY = 'project-board:bridge-token';
const READ_TIMEOUT_MS = 15_000;
/** The update list reads every page of the item's history, one tracker call after another (D-150). */
const LIST_TIMEOUT_MS = 60_000;
const POST_TIMEOUT_MS = 30_000;
/** The bridge waits up to 60 s on the model; this leaves room for the upload. */
const AI_TIMEOUT_MS = 75_000;
/** The bridge waits up to 45 s for a chat check before it answers `running`. */
const CHAT_REFRESH_TIMEOUT_MS = 60_000;

/**
 * `needs_network`: the bridge answered, but the tracker isn't reachable from this network (say, a VPN is off).
 * `timeout`: the bridge took too long, here or on its side; it may still be working on it.
 */
export type BridgeErrorKind =
  | 'offline'
  | 'unpaired'
  | 'needs_login'
  | 'needs_connect'
  | 'needs_network'
  | 'no_access'
  | 'timeout'
  | 'not_found'
  | 'rate_limited'
  | 'bad_request'
  | 'github_setup'
  | 'signed_out'
  | 'busy'
  | 'blocked'
  | 'paused'
  | 'error';

export class BridgeError extends Error {
  constructor(
    readonly kind: BridgeErrorKind,
    /** For needs_connect: the https page that grants calendar (or chat) access. */
    readonly connectUrl: string | null = null,
    /** For blocked: why the bridge can't update itself (D-177). */
    readonly reason: string | null = null,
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
  /** What to do when the tracker can't be reached from this network. Empty from older bridges. */
  networkHint: string;
  /** Which features need the company network, and whether the bridge last reached it (D-163). */
  network: BridgeNetwork;
  state: 'ready' | 'needs_login';
  paired: boolean;
  capabilities: { ai: Capability; calendar: Capability; chat: Capability; backup: Capability };
  /** `POST /assist/status-draft` exists (D-176); it works whenever AI does. Older bridges leave it out. */
  statusDraft: boolean;
  /** Sign in with GitHub for sync (D-168): offered once the bridge's owner has set up its GitHub App. */
  github: GitHubSignInInfo;
  /** Which code runs, its contract, and whether a newer bridge is ready (D-177). */
  build: BridgeBuild;
  /** `POST /chat/refresh` exists ("Sync {service} now"). Older bridges don't say so, and the button stays hidden. */
  chatRefresh: boolean;
  /** The chat privacy routes exist (D-183); older bridges don't say so, and the controls stay hidden. */
  chatPrivacy: boolean;
  /** Chat to-dos are paused: until when, or `until: null` until resumed. Told to a paired app only. */
  chatPause: ChatPause | null;
}

export interface ChatPause {
  until: string | null;
}

/** The bridge's pause, from /health or a privacy answer. An `until` it can't read means until resumed. */
export const readChatPause = (v: unknown): ChatPause | null =>
  v && typeof v === 'object' ? { until: typeof (v as ChatPause).until === 'string' && Date.parse((v as ChatPause).until!) ? (v as ChatPause).until : null } : null;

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
  const networkHint = text(r.networkHint, 120, '');
  return {
    name: text(r.name, 40, 'Tracker'),
    label: text(r.label, 8, 'Tracker'),
    loginCommand: text(r.loginCommand, 80, ''),
    loginHint: text(r.loginHint, 80, 'Sign in'),
    networkHint,
    network: readNetwork(r.network, networkHint),
    state: r.state === 'needs_login' ? 'needs_login' : 'ready',
    paired: r.paired === true,
    capabilities: {
      ai: capability((r.capabilities as Record<string, unknown> | undefined)?.ai),
      calendar: capability((r.capabilities as Record<string, unknown> | undefined)?.calendar),
      chat: capability((r.capabilities as Record<string, unknown> | undefined)?.chat),
      backup: capability((r.capabilities as Record<string, unknown> | undefined)?.backup),
    },
    statusDraft: r.statusDraft === true,
    github: readSignInInfo((r.capabilities as Record<string, unknown> | undefined)?.github, r.github),
    build: readBuild(r),
    chatRefresh: r.chatRefresh === true,
    chatPrivacy: r.chatPrivacy === true,
    chatPause: readChatPause(r.chatPause),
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
  needs_network: 'needs_network',
  no_access: 'no_access',
  timeout: 'timeout',
  not_found: 'not_found',
  rate_limited: 'rate_limited',
  bad_request: 'bad_request',
  too_large: 'bad_request',
  github_setup: 'github_setup',
  signed_out: 'signed_out',
  busy: 'busy',
  blocked: 'blocked',
  paused: 'paused',
};

export async function call(path: string, init: RequestInit = {}, timeoutMs = READ_TIMEOUT_MS, signal?: AbortSignal): Promise<unknown> {
  if (active === null) await health().catch(() => undefined);
  return request(bridgeOrigin(), path, init, timeoutMs, signal);
}

async function request(origin: string, path: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('authorization', `Bearer ${token}`);
  const timeout = AbortSignal.timeout(timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${origin}${path}`, {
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
    // A bridge that took the connection but not its time is busy, not missing; /health keeps calling that offline.
    throw new BridgeError(timeout.aborted && path !== '/health' ? 'timeout' : 'offline');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Non-JSON error page: fall through to the status.
  }
  if (res.ok) return body;
  const err = body && typeof body === 'object' ? (body as { error?: unknown; connectUrl?: unknown; reason?: unknown }) : {};
  const kind = (typeof err.error === 'string' && KINDS[err.error]) || (res.status === 401 ? 'unpaired' : 'error');
  throw new BridgeError(kind, kind === 'needs_connect' ? httpsUrl(err.connectUrl) : null, typeof err.reason === 'string' ? err.reason.slice(0, 40) : null);
}

/**
 * Asks both origins at once and uses HTTPS if it answers, else http; that origin serves every other call. If neither
 * answers, an error from a bridge that did answer (say, rate_limited) beats offline.
 */
export async function health(): Promise<BridgeInfo> {
  const tries = bridgeOrigins().map((origin) => request(origin, '/health', {}, 4000).then((body) => ({ origin, body })));
  for (const t of tries) t.catch(() => undefined);
  let reached: { origin: string; body: unknown } | null = null;
  const errors: unknown[] = [];
  for (const t of tries) {
    try {
      reached = await t;
      break;
    } catch (err) {
      errors.push(err);
    }
  }
  if (!reached) {
    active = null;
    throw errors.find((e) => e instanceof BridgeError && e.kind !== 'offline') ?? new BridgeError('offline');
  }
  active = reached.origin;
  const info = readInfo(reached.body);
  if (!info) throw new BridgeError('error');
  return info;
}

const PERMISSION_NAMES = ['loopback-network', 'local-network-access'] as const;

/** Chromium's "Local network access" permission for loopback (its name changed across versions), if it has one. */
async function localNetworkStatus(): Promise<PermissionStatus | null> {
  for (const name of PERMISSION_NAMES) {
    try {
      return await navigator.permissions.query({ name } as unknown as PermissionDescriptor);
    } catch {
      // Not a permission this browser knows.
    }
  }
  return null;
}

/** Why the last check reached nothing, in this browser on this page. */
export async function diagnose(): Promise<Exclude<BridgeReach, 'found'>> {
  const engine = browserEngine(navigator.userAgent);
  const status = engine === 'blink' ? await localNetworkStatus() : null;
  return unreachable(window.location, engine, (status?.state as LocalNetworkPermission | undefined) ?? 'unknown');
}

/** Calls `onChange` when the user answers the browser's Local network access prompt or changes it in site settings. */
export async function watchLocalNetwork(onChange: () => void): Promise<void> {
  if (browserEngine(navigator.userAgent) !== 'blink') return;
  const status = await localNetworkStatus();
  if (status) status.onchange = onChange;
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

export async function getUpdates(id: number): Promise<BridgeUpdateList> {
  return readBridgeUpdateList(await call(`/items/${id}/tldrs`, {}, LIST_TIMEOUT_MS));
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

/** §18.6 a linked card's update draft (D-176). Only this card's words go, for this request only; the answer is untrusted. */
export async function postStatusDraft(req: StatusDraftRequest, signal?: AbortSignal): Promise<unknown> {
  return call(
    '/assist/status-draft',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) },
    AI_TIMEOUT_MS,
    signal,
  );
}

/*
 * Sign in with GitHub (D-168). GitHub's OAuth endpoints send no CORS headers, so the bridge runs the device flow and
 * refreshes tokens. The GitHub tokens in these answers go straight to the sync engine's storage; never logged or shown.
 */
const postJson = (path: string, body: unknown, timeoutMs = READ_TIMEOUT_MS) =>
  call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, timeoutMs);

/** §18.9 "Sync {service} now": one chat check at once, or the one already running. The answer is untrusted. */
export const chatRefresh = (): Promise<unknown> => postJson('/chat/refresh', {}, CHAT_REFRESH_TIMEOUT_MS);

export const githubDeviceStart = (): Promise<unknown> => postJson('/github/device', {});
export const githubDevicePoll = (flow: string): Promise<unknown> => postJson('/github/device/poll', { flow });
export const githubDeviceCancel = (flow: string): Promise<unknown> => postJson('/github/device/cancel', { flow }, 4000);
export const githubRefresh = (refreshToken: string): Promise<unknown> => postJson('/github/refresh', { refreshToken });

/** D-177: the bridge updates itself in the background, then restarts; `/health` reports the progress. */
export async function startUpdate(): Promise<void> {
  await postJson('/update', {}, 10_000);
}

export async function revoke(): Promise<void> {
  await call('/pair', { method: 'DELETE' }, 4000);
}

export interface PairResult {
  token: string;
  info: Pick<BridgeInfo, 'name' | 'label' | 'loginCommand' | 'loginHint'>;
}

export type PairOutcome = PairResult | 'cancelled' | 'expired';

/** The bridge keeps an Allow page claimable for 5 minutes. */
export const PAIR_TTL_MS = 5 * 60_000;
const PAIR_POLL_MS = 1500;

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** What `POST /pair/claim` answers. Anything unreadable counts as still waiting. */
export function readClaim(raw: unknown): PairOutcome | 'waiting' {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  if (r.status === 'cancelled' || r.status === 'expired') return r.status;
  if (r.status !== 'paired' || typeof r.token !== 'string' || !r.token) return 'waiting';
  const info = readInfo({ ok: true, ...(r.bridge && typeof r.bridge === 'object' ? r.bridge : {}) });
  return info ? { token: r.token, info } : 'waiting';
}

export interface PairSession {
  /** The Allow page, for when the browser didn't show it. */
  url: string;
  /** The browser blocked the Allow window: the page has to come from the in-app link. */
  blocked: boolean;
  done: Promise<PairOutcome>;
  /** Stops waiting, as if cancelled. */
  stop(): void;
}

/** A one-time verifier and its SHA-256. The verifier never leaves this page. */
export interface PairTicket {
  verifier: string;
  challenge: string;
}

let ticket: PairTicket | null = null;
let preparing: Promise<PairTicket> | null = null;

/**
 * Makes the next pairing's ticket ahead of the click. Safari allows a window only while the click is still being
 * handled, and hashing is async, so Connect must not hash first (D-149).
 */
export function preparePairing(): Promise<PairTicket> {
  if (ticket) return Promise.resolve(ticket);
  preparing ??= (async () => {
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    ticket = { verifier, challenge };
    return ticket;
  })().finally(() => (preparing = null));
  return preparing;
}

/** Hands out the prepared ticket once. */
export async function takeTicket(): Promise<PairTicket> {
  const t = ticket ?? (await preparePairing());
  if (ticket === t) ticket = null;
  return t;
}

/** The Allow page for this app. `return` is where the page sends the user back; the bridge accepts it only on this origin. */
export const pairUrl = (from: string, challenge: string): string =>
  `${from}/pair?origin=${encodeURIComponent(window.location.origin)}&challenge=${challenge}&return=${encodeURIComponent(window.location.origin + window.location.pathname)}`;

const WINDOW_NAME = 'project-board-bridge';

/** Running as an installed app (Safari's Add to Dock, or Chrome's Install), not in a browser tab. */
export function isStandaloneWindow(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * Opens the Allow window right now, from inside the click. With a ticket and a bridge origin already known it opens the
 * Allow page itself (and returns its challenge); otherwise a blank window that `startPairing` points at the page. Null
 * when the browser blocked it.
 */
export function openAllowWindow(): { popup: Window | null; challenge: string | null } {
  const challenge = ticket && active ? ticket.challenge : null;
  // An installed web app (Safari's Dock app) hands other sites to the default browser, where a blank window could never
  // be pointed at the Allow page later: open it only once its address is known, else the in-app link does it (D-169).
  if (!challenge && isStandaloneWindow()) return { popup: null, challenge: null };
  const url = challenge && active ? pairUrl(active, challenge) : 'about:blank';
  return { popup: window.open(url, WINDOW_NAME, 'popup,width=460,height=600'), challenge };
}

/**
 * §17.5 pairing, with the window the click opened (or null if it was blocked). The Allow page carries the SHA-256 of
 * the ticket's verifier; once the user allows, the app claims the token from the bridge with the verifier. That needs
 * no `window.opener`, which some browsers drop (they open the page as a plain tab, or reopen a blocked popup without
 * one). The claim repeats every 1.5 s, at once on focus or when the tab shows again, and when the page nudges us. The
 * bridge learns the challenge only when the page loads, so "expired" counts only once a claim has answered "waiting";
 * until then the user may still be opening a blocked page. Only the bridge origin's messages count; an older bridge
 * still posts the token itself, which is accepted only from the window we opened.
 */
export function startPairing(t: PairTicket, popup: Window | null, openedOnPage: boolean): PairSession {
  const { verifier } = t;
  const from = bridgeOrigin();
  const url = pairUrl(from, t.challenge);
  // A window opened on the Allow page still reads as about:blank until that page commits, so pointing it again would
  // load the page twice.
  if (popup && !popup.closed && !openedOnPage) {
    try {
      // Same-origin only while it's still the blank window; once on the bridge's page, reading it throws.
      if (popup.location.href === 'about:blank') popup.location.replace(url);
    } catch {
      // Already showing the Allow page.
    }
  }

  let finish: (value: PairOutcome) => void = () => undefined;
  const done = new Promise<PairOutcome>((resolve) => (finish = resolve));
  let over = false;
  let claiming = false;
  let claims = true;
  let seen = false;
  let deadline = Date.now() + PAIR_TTL_MS;

  const end = (value: PairOutcome) => {
    if (over) return;
    over = true;
    window.clearInterval(poll);
    window.removeEventListener('message', onMessage);
    window.removeEventListener('focus', check);
    document.removeEventListener('visibilitychange', onVisible);
    finish(value);
  };

  async function check() {
    if (over || claiming || !claims) return;
    if (Date.now() > deadline) return end('expired');
    claiming = true;
    try {
      const answer = readClaim(
        await call('/pair/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ verifier }) }, 4000),
      );
      if (answer === 'waiting' && !seen) {
        seen = true;
        deadline = Math.max(deadline, Date.now() + PAIR_TTL_MS);
      }
      if (answer === 'expired' && !seen) return;
      if (answer !== 'waiting') end(answer);
    } catch (err) {
      // A bridge from before claims: its page posts the token to us instead.
      if (err instanceof BridgeError && err.kind === 'not_found') claims = false;
    } finally {
      claiming = false;
    }
  }

  const onVisible = () => {
    if (document.visibilityState === 'visible') void check();
  };
  const onMessage = (e: MessageEvent) => {
    if (e.origin !== from) return;
    const data = e.data as { type?: unknown; token?: unknown; bridge?: unknown } | null;
    if (data?.type === 'project-board-bridge:cancel' && !claims && e.source === popup) return end('cancelled');
    if (data?.type === 'project-board-bridge:approved' || data?.type === 'project-board-bridge:cancel') return void check();
    if (data?.type !== 'project-board-bridge:paired' || !popup || e.source !== popup) return;
    const answer = readClaim({ ...data, status: 'paired' });
    if (answer !== 'waiting') end(answer);
  };

  window.addEventListener('message', onMessage);
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', onVisible);
  const poll = window.setInterval(() => {
    if (!claims && Date.now() > deadline) end('expired');
    void check();
  }, PAIR_POLL_MS);
  return { url, blocked: popup === null, done, stop: () => end('cancelled') };
}
