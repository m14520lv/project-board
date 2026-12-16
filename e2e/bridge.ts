import type { BrowserContext, Page, Route } from '@playwright/test';

/**
 * A fake local tracker bridge for E2E (§17.6), served through Playwright routes on the real bridge URL. All data is
 * made up. It mirrors the real bridge's contract: exact-Origin CORS with the Private Network Access header, bearer
 * tokens, needs_login, idempotent posts, and pairing: the Allow page records consent for the app's challenge, and the
 * app claims its token once with the verifier (`POST /pair/claim`), with or without an opener.
 */

export interface ExtensionAnswer {
  status: number;
  body: unknown;
}
export const BRIDGE = 'http://127.0.0.1:47321';
/** The bridge's HTTPS port (D-148). Off unless `secure`, like a bridge with no certificate (or an untrusted one). */
export const SECURE_BRIDGE = 'https://127.0.0.1:47322';
export const BRIDGE_TOKEN = 'fake-bridge-token-e2e';
export const TOKEN_KEY = 'project-board:bridge-token';

export interface FakeItem {
  id: number;
  orgId: number;
  url: string;
  name: string;
  status: 'on_track' | 'at_risk' | 'off_track' | 'unknown';
  statusLabel: string;
  dri: string | null;
  shipDate: string | null;
  latestUpdateId: string | null;
}

export interface FakeUpdate {
  id: string;
  text: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export const ITEMS: FakeItem[] = [
  {
    id: 2062,
    orgId: 7,
    url: 'https://tracker.example.com/items/2062',
    name: 'Checkout redesign',
    status: 'on_track',
    statusLabel: 'On Track',
    dri: 'Jordan Example',
    shipDate: '2026-12-07',
    latestUpdateId: 'u-3',
  },
  {
    id: 2063,
    orgId: 7,
    url: 'https://tracker.example.com/items/2063',
    name: 'Checkout latency',
    status: 'at_risk',
    statusLabel: 'At Risk',
    dri: 'Sam Sample',
    shipDate: '2026-11-30',
    latestUpdateId: null,
  },
];

const LONG = 'This week:\n- Finished the payment form\n- Fixed two layout bugs\n\nNext week:\n- Accessibility pass\n- Ship to 10%';

export const UPDATES: Record<number, FakeUpdate[]> = {
  2062: [
    { id: 'u-3', text: LONG, createdAt: '2026-12-01T18:00:00.000Z', updatedAt: '2026-12-01T18:00:00.000Z', version: 1 },
    { id: 'u-2', text: 'Design review done', createdAt: '2026-11-24T18:00:00.000Z', updatedAt: '2026-11-24T18:00:00.000Z', version: 1 },
    { id: 'u-1', text: 'Kickoff', createdAt: '2026-11-17T18:00:00.000Z', updatedAt: '2026-11-17T18:00:00.000Z', version: 1 },
  ],
  2063: [],
};

export interface Logged {
  method: string;
  path: string;
  origin: string | undefined;
  authorized: boolean;
}

export interface FakeBridgeOptions {
  /** The one Origin this bridge accepts. Defaults to the app's own origin. */
  allowedOrigin?: string;
  state?: 'ready' | 'needs_login';
  offline?: boolean;
  /** Start with this browser already paired. */
  paired?: boolean;
  /** §18 what /health says the bridge can do. Both default to 'off', like a bridge from before §18. */
  ai?: 'off' | 'ready' | 'needs_login';
  calendar?: 'off' | 'ready' | 'needs_connect';
  events?: FakeEvent[];
  /** Answer like a bridge from before claims: 404 on /pair/claim, and the page posts the token to its opener. */
  legacyPairing?: boolean;
  /** Also answer on the HTTPS port, like a bridge whose certificate this Mac trusts. */
  secure?: boolean;
}

interface FakePairing {
  origin: string;
  state: 'waiting' | 'approved' | 'cancelled';
}

/** The bridge's calendar event shape (D-119): titles and times only. */
export interface FakeEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  attendees: number;
  response: 'accepted' | 'tentative' | 'declined' | 'needsAction' | null;
  recurring: boolean;
}

export const CONNECT_URL = 'https://accounts.example.com/connect/calendar';

export interface AiCall {
  system: string;
  user: string;
  image?: { type: string; data: string };
}

/** The app's origin under test (playwright.config's port). */
export const APP_ORIGIN = `http://localhost:${process.env.PW_PORT ?? 4173}`;

export class FakeBridge {
  readonly log: (Logged & { secure: boolean })[] = [];
  readonly posts: { id: number; text: string; key: string }[] = [];
  /** Every search query, in order. */
  readonly searches: string[] = [];
  /** How long a search takes to answer, in ms. */
  searchDelayMs = 0;
  /** How long the Allow page takes to answer, in ms, like a slow first HTTPS connection. */
  pairPageDelayMs = 0;
  /** False answers like a list that stopped at its page cap, which must never mark anything deleted. */
  listComplete = true;
  /** When set, posting an update answers with this error (nothing is posted). */
  postError: { status: number; error: string } | null = null;
  /** When set, every item read answers with this error, like a tracker off its network (503 needs_network) or slow (504 timeout). */
  itemError: { status: number; error: string } | null = null;
  /** D-163 `/health`'s `network`: which features need the company network, and whether it was reached. Null leaves it out, like an older bridge. */
  network: { needs: string[]; reachable: boolean | null } | null = null;
  readonly tokens = new Set<string>();
  readonly items = structuredClone(ITEMS);
  readonly updates = structuredClone(UPDATES);
  private byKey = new Map<string, FakeUpdate>();
  allowedOrigin: string;
  state: 'ready' | 'needs_login';
  offline: boolean;
  ai: 'off' | 'ready' | 'needs_login';
  calendar: 'off' | 'ready' | 'needs_connect';
  events: FakeEvent[];
  /** What /ai/json answers, in order. A function sees the request. An empty queue answers 500. */
  readonly aiAnswers: (unknown | ((req: AiCall) => unknown))[] = [];
  readonly aiCalls: AiCall[] = [];
  /** Open Allow pages by challenge, like the real bridge's. `expirePairings()` forgets them all. */
  readonly pairings = new Map<string, FakePairing>();
  /** Every verifier the app has claimed with, in order. */
  readonly claims: string[] = [];
  /** What each claim answered, in order. */
  readonly claimAnswers: string[] = [];
  legacyPairing: boolean;
  readonly secure: boolean;
  /** More capabilities and authorized endpoints, from helpers like `e2e/chatBridge.ts`. The first answer wins. */
  readonly extensions: {
    capabilities?: () => Record<string, string>;
    /** More top-level `/health` fields, like the GitHub App's public Client ID (D-168). */
    health?: () => Record<string, unknown>;
    /** May answer later, to hold a request open while a test looks at the page. */
    handle?: (method: string, url: URL, body: string | null) => ExtensionAnswer | null | Promise<ExtensionAnswer | null>;
  }[] = [];

  private constructor(appOrigin: string, opts: FakeBridgeOptions) {
    this.allowedOrigin = opts.allowedOrigin ?? appOrigin;
    this.state = opts.state ?? 'ready';
    this.offline = opts.offline ?? false;
    this.ai = opts.ai ?? 'off';
    this.calendar = opts.calendar ?? 'off';
    this.events = opts.events ?? [];
    this.legacyPairing = opts.legacyPairing ?? false;
    this.secure = opts.secure ?? false;
    if (opts.paired) this.tokens.add(BRIDGE_TOKEN);
  }

  /** Install before the page loads. With `paired`, the token is also put in the app's storage. */
  static async install(page: Page, opts: FakeBridgeOptions = {}, appOrigin = APP_ORIGIN): Promise<FakeBridge> {
    const bridge = new FakeBridge(appOrigin, opts);
    await bridge.attach(page.context());
    if (opts.paired) {
      await page.addInitScript(([key, token]) => {
        if (!sessionStorage.getItem('fake-bridge-unpaired')) localStorage.setItem(key, token);
      }, [TOKEN_KEY, BRIDGE_TOKEN] as const);
    }
    return bridge;
  }

  /** Someone deleted an update in the tracker itself. */
  deleteUpdate(itemId: number, updateId: string): void {
    const list = (this.updates[itemId] ?? []).filter((u) => u.id !== updateId);
    this.updates[itemId] = list;
    const item = this.items.find((i) => i.id === itemId);
    if (item) item.latestUpdateId = list[0]?.id ?? null;
  }

  /** Someone posted in the tracker itself. */
  addUpdate(itemId: number, update: FakeUpdate): void {
    (this.updates[itemId] ??= []).unshift(update);
    const item = this.items.find((i) => i.id === itemId);
    if (item) item.latestUpdateId = update.id;
  }

  expirePairings(): void {
    this.pairings.clear();
  }

  itemRequests(): Logged[] {
    return this.log.filter((l) => l.path.startsWith('/items'));
  }

  private async attach(context: BrowserContext) {
    // Connect closes the Allow window it opened when the bridge turns out not to answer; that window's request can
    // still be in here when it goes.
    const handle = (route: Route) =>
      this.handle(route).catch((err: unknown) => {
        if (!(err instanceof Error && /has been closed/.test(err.message))) throw err;
      });
    await context.route(`${BRIDGE}/**`, handle);
    if (this.secure) await context.route(`${SECURE_BRIDGE}/**`, handle);
  }

  private cors(origin: string | undefined): Record<string, string> {
    return origin === this.allowedOrigin ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {};
  }

  private json(route: Route, status: number, body: unknown, origin: string | undefined) {
    return route.fulfill({ status, contentType: 'application/json', headers: this.cors(origin), body: JSON.stringify(body) });
  }

  private async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const headers = await req.allHeaders();
    const origin = headers.origin;
    const token = /^Bearer (.+)$/.exec(headers.authorization ?? '')?.[1];
    const authorized = token !== undefined && this.tokens.has(token);
    this.log.push({ method: req.method(), path: url.pathname, origin, authorized, secure: url.protocol === 'https:' });
    if (this.offline) return route.abort('connectionrefused');

    if (url.pathname === '/pair' && req.method() === 'GET') {
      if (this.pairPageDelayMs) await new Promise((r) => setTimeout(r, this.pairPageDelayMs));
      return this.pairPage(route, url);
    }
    if ((url.pathname === '/pair/approve' || url.pathname === '/pair/cancel') && req.method() === 'POST') {
      const { challenge } = JSON.parse(req.postData() ?? '{}') as { challenge?: string };
      const approve = url.pathname === '/pair/approve';
      if (this.legacyPairing || !challenge) {
        if (approve) this.tokens.add(BRIDGE_TOKEN);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(approve ? { token: BRIDGE_TOKEN } : { ok: true }) });
      }
      const pairing = this.pairings.get(challenge);
      if (!pairing) return route.fulfill({ status: 410, contentType: 'application/json', body: '{"error":"expired"}' });
      pairing.state = approve ? 'approved' : 'cancelled';
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"claim":true}' });
    }

    if (req.method() === 'OPTIONS') {
      if (origin !== this.allowedOrigin) return route.fulfill({ status: 403 });
      return route.fulfill({
        status: 204,
        headers: {
          ...this.cors(origin),
          'access-control-allow-methods': 'GET, POST, PUT, DELETE',
          'access-control-allow-headers': 'authorization, content-type',
          'access-control-allow-private-network': 'true',
        },
      });
    }
    if (origin !== this.allowedOrigin) return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"forbidden_origin"}' });

    const info = { name: 'Work tracker', label: 'WT', loginCommand: 'tracker login', loginHint: 'Sign in to the tracker', networkHint: 'Connect to the office VPN' };
    const capabilities = Object.assign({ ai: this.ai, calendar: this.calendar }, ...this.extensions.map((e) => e.capabilities?.() ?? {}));
    const extra = Object.assign({}, ...this.extensions.map((e) => e.health?.() ?? {})) as Record<string, unknown>;
    if (url.pathname === '/health') {
      const network = this.network ? { network: this.network } : {};
      return this.json(route, 200, { ok: true, version: '1.1.0', ...info, ...extra, state: this.state, paired: authorized, capabilities, ...network }, origin);
    }
    if (url.pathname === '/pair/claim' && req.method() === 'POST') {
      if (this.legacyPairing) return this.json(route, 404, { error: 'not_found' }, origin);
      const { verifier } = JSON.parse(req.postData() ?? '{}') as { verifier: string };
      this.claims.push(verifier);
      const challenge = await sha256(verifier);
      const pairing = this.pairings.get(challenge);
      if (pairing && pairing.origin !== origin) return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"forbidden_origin"}' });
      const status = !pairing ? 'expired' : pairing.state === 'approved' ? 'paired' : pairing.state;
      this.claimAnswers.push(status);
      if (status !== 'paired') {
        if (status === 'cancelled') this.pairings.delete(challenge);
        return this.json(route, 200, { status }, origin);
      }
      this.pairings.delete(challenge);
      this.tokens.add(BRIDGE_TOKEN);
      return this.json(route, 200, { status: 'paired', token: BRIDGE_TOKEN, bridge: info }, origin);
    }
    if (!authorized) return this.json(route, 401, { error: 'unpaired' }, origin);
    for (const ext of this.extensions) {
      const answer = await ext.handle?.(req.method(), url, req.postData());
      if (answer) return this.json(route, answer.status, answer.body, origin);
    }
    if (url.pathname === '/pair' && req.method() === 'DELETE') {
      this.tokens.delete(token!);
      return this.json(route, 200, { ok: true }, origin);
    }
    if (url.pathname === '/calendar/events' && req.method() === 'GET') {
      if (this.calendar === 'off') return this.json(route, 404, { error: 'not_found' }, origin);
      if (this.calendar === 'needs_connect') return this.json(route, 409, { error: 'needs_connect', connectUrl: CONNECT_URL }, origin);
      return this.json(route, 200, { events: this.events, fetchedAt: new Date().toISOString() }, origin);
    }
    if (url.pathname === '/ai/json' && req.method() === 'POST') {
      if (this.ai === 'off') return this.json(route, 404, { error: 'not_found' }, origin);
      if (this.ai === 'needs_login') return this.json(route, 503, { error: 'needs_login' }, origin);
      const call = JSON.parse(req.postData() ?? '{}') as AiCall;
      this.aiCalls.push(call);
      const next = this.aiAnswers.shift();
      if (next === undefined) return this.json(route, 500, { error: 'error' }, origin);
      return this.json(route, 200, { json: typeof next === 'function' ? (next as (r: AiCall) => unknown)(call) : next }, origin);
    }
    if (this.state === 'needs_login') return this.json(route, 503, { error: 'needs_login' }, origin);

    if (url.pathname === '/items/search') {
      const q = (url.searchParams.get('q') ?? '').trim();
      const id = /^#?(\d+)$/.exec(q)?.[1] ?? /highlight=(\d+)/.exec(q)?.[1];
      // Word by word, like the real bridge: every word somewhere in the name, in any order.
      const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      const items = id ? this.items.filter((i) => i.id === Number(id)) : this.items.filter((i) => words.every((w) => i.name.toLowerCase().includes(w)));
      this.searches.push(q);
      if (this.searchDelayMs) await new Promise((r) => setTimeout(r, this.searchDelayMs));
      return this.json(route, 200, { items }, origin);
    }
    const m = /^\/items\/(\d+)(\/tldrs)?$/.exec(url.pathname);
    const item = m && this.items.find((i) => i.id === Number(m[1]));
    if (!m || !item) return this.json(route, 404, { error: 'not_found' }, origin);
    if (this.itemError && req.method() === 'GET') return this.json(route, this.itemError.status, { error: this.itemError.error }, origin);
    if (!m[2]) return this.json(route, 200, { item }, origin);
    if (req.method() === 'GET') {
      const tldrs = this.updates[item.id] ?? [];
      // Like the real bridge: every id the item has, and whether the list read every page (D-150).
      return this.json(route, 200, { tldrs, ids: tldrs.map((u) => u.id), complete: this.listComplete }, origin);
    }

    if (this.postError) return this.json(route, this.postError.status, { error: this.postError.error }, origin);
    const body = JSON.parse(req.postData() ?? '{}') as { text: string; key: string };
    const replay = this.byKey.get(body.key);
    if (replay) return this.json(route, 200, { tldr: replay }, origin);
    this.posts.push({ id: item.id, text: body.text, key: body.key });
    const at = new Date().toISOString();
    const update: FakeUpdate = { id: `posted-${this.posts.length}`, text: body.text, createdAt: at, updatedAt: at, version: 1 };
    this.byKey.set(body.key, update);
    (this.updates[item.id] ??= []).unshift(update);
    item.latestUpdateId = update.id;
    return this.json(route, 200, { tldr: update }, origin);
  }

  /**
   * The Allow page. Like the real one, it registers the app's challenge for that exact origin and only records consent;
   * the app claims the token itself. A legacy bridge's page posts the token to the opener instead. After Allow it tries
   * to close itself and shows "Return to Project Board", linking only to the allowed origin (`return`'s path on it).
   */
  private pairPage(route: Route, url: URL) {
    const origin = url.searchParams.get('origin') ?? '';
    const ok = origin === this.allowedOrigin;
    const raw = url.searchParams.get('challenge');
    const challenge = ok && !this.legacyPairing && raw && /^[A-Za-z0-9_-]{43}$/.test(raw) ? raw : null;
    if (challenge && !this.pairings.has(challenge)) this.pairings.set(challenge, { origin, state: 'waiting' });
    const back = returnUrl(url.searchParams.get('return') ?? '', origin);
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Allow</title></head><body>
<main><h1>Allow Project Board to use Work tracker?</h1>
${ok ? '<button id="allow" type="button">Allow</button><button id="cancel" type="button">Cancel</button>' : '<p>Not allowed.</p>'}
<p id="status" role="status"></p>
${ok ? `<p id="back" hidden><a href="${back.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">Return to Project Board</a></p>` : ''}</main>
<script>
const origin = ${JSON.stringify(origin)};
const challenge = ${JSON.stringify(challenge)};
const status = document.getElementById('status');
const tell = (m) => { if (window.opener) window.opener.postMessage(m, origin); };
const post = (path) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ challenge }) });
document.getElementById('allow')?.addEventListener('click', async () => {
  const r = await post('/pair/approve');
  if (r.status === 410) { status.textContent = 'This request expired.'; return; }
  const answer = await r.json();
  if (challenge) tell({ type: 'project-board-bridge:approved' });
  else tell({ type: 'project-board-bridge:paired', token: answer.token,
    bridge: { name: 'Work tracker', label: 'WT', loginCommand: 'tracker login', loginHint: 'Sign in to the tracker' } });
  status.textContent = 'Connected.';
  document.getElementById('back').hidden = false;
  setTimeout(() => window.close(), 50);
});
document.getElementById('cancel')?.addEventListener('click', async () => {
  if (challenge) await post('/pair/cancel');
  tell({ type: 'project-board-bridge:cancel' });
  window.close();
});
</script></body></html>`;
    return route.fulfill({ status: 200, contentType: 'text/html', body: html });
  }
}

/** The real bridge's rule for the Allow page's way back: `return`'s origin + path, only on the allowed origin. */
function returnUrl(raw: string, origin: string): string {
  try {
    const u = new URL(raw);
    if (u.origin === origin && !u.username && !u.password) return `${u.origin}${u.pathname}`;
  } catch {
    // Not a URL.
  }
  return `${origin}/`;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Buffer.from(digest).toString('base64url');
}

/** An https origin for the app under test, so specs can see what an https page (like the hosted site) gets (D-148). */
export const HTTPS_APP_ORIGIN = 'https://board.example.test';

/** Serves the built app at HTTPS_APP_ORIGIN by proxying the preview server. Returns the app's URL there. */
export async function serveOverHttps(context: BrowserContext): Promise<string> {
  await context.route(`${HTTPS_APP_ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${APP_ORIGIN}${url.pathname}${url.search}` });
    await route.fulfill({ response });
  });
  return `${HTTPS_APP_ORIGIN}/project-board/`;
}

/**
 * Chromium's Local network access permission, as the app reads it, set by the spec: `setLocalNetwork(page, 'granted')`
 * answers the prompt and fires the change the app listens for.
 */
export async function stubLocalNetwork(context: BrowserContext, state: 'granted' | 'denied' | 'prompt'): Promise<void> {
  await context.addInitScript((initial) => {
    const lna = { state: initial, statuses: [] as { onchange: (() => void) | null }[] };
    (window as unknown as { __lna: typeof lna }).__lna = lna;
    const real = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (async (d: { name: string }) => {
      if (d.name !== 'loopback-network' && d.name !== 'local-network-access') return real(d as PermissionDescriptor);
      const status = { name: d.name, onchange: null as (() => void) | null, get state() { return lna.state; } };
      lna.statuses.push(status);
      return status;
    }) as unknown as typeof navigator.permissions.query;
  }, state);
}

export async function setLocalNetwork(page: Page, state: 'granted' | 'denied' | 'prompt'): Promise<void> {
  await page.evaluate((next) => {
    const lna = (window as unknown as { __lna: { state: string; statuses: { onchange: (() => void) | null }[] } }).__lna;
    lna.state = next;
    for (const s of lna.statuses) s.onchange?.();
  }, state);
}
