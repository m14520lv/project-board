import type { BrowserContext, Page, Route } from '@playwright/test';

/**
 * A fake local tracker bridge for E2E (§17.6), served through Playwright routes on the real bridge URL. All data is
 * made up. It mirrors the real bridge's contract: exact-Origin CORS with the Private Network Access header, bearer
 * tokens, needs_login, idempotent posts, and the pairing page that posts the token back to the opener.
 */
export const BRIDGE = 'http://127.0.0.1:47321';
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
}

export class FakeBridge {
  readonly log: Logged[] = [];
  readonly posts: { id: number; text: string; key: string }[] = [];
  readonly tokens = new Set<string>();
  readonly items = structuredClone(ITEMS);
  readonly updates = structuredClone(UPDATES);
  private byKey = new Map<string, FakeUpdate>();
  allowedOrigin: string;
  state: 'ready' | 'needs_login';
  offline: boolean;

  private constructor(appOrigin: string, opts: FakeBridgeOptions) {
    this.allowedOrigin = opts.allowedOrigin ?? appOrigin;
    this.state = opts.state ?? 'ready';
    this.offline = opts.offline ?? false;
    if (opts.paired) this.tokens.add(BRIDGE_TOKEN);
  }

  /** Install before the page loads. With `paired`, the token is also put in the app's storage. */
  static async install(page: Page, opts: FakeBridgeOptions = {}, appOrigin = 'http://localhost:4173'): Promise<FakeBridge> {
    const bridge = new FakeBridge(appOrigin, opts);
    await bridge.attach(page.context());
    if (opts.paired) {
      await page.addInitScript(([key, token]) => {
        if (!sessionStorage.getItem('fake-bridge-unpaired')) localStorage.setItem(key, token);
      }, [TOKEN_KEY, BRIDGE_TOKEN] as const);
    }
    return bridge;
  }

  itemRequests(): Logged[] {
    return this.log.filter((l) => l.path.startsWith('/items'));
  }

  private async attach(context: BrowserContext) {
    await context.route(`${BRIDGE}/**`, (route) => this.handle(route));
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
    this.log.push({ method: req.method(), path: url.pathname, origin, authorized });
    if (this.offline) return route.abort('connectionrefused');

    if (url.pathname === '/pair' && req.method() === 'GET') return this.pairPage(route, url);
    if (url.pathname === '/pair/approve' && req.method() === 'POST') {
      this.tokens.add(BRIDGE_TOKEN);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ token: BRIDGE_TOKEN }) });
    }

    if (req.method() === 'OPTIONS') {
      if (origin !== this.allowedOrigin) return route.fulfill({ status: 403 });
      return route.fulfill({
        status: 204,
        headers: {
          ...this.cors(origin),
          'access-control-allow-methods': 'GET, POST, DELETE',
          'access-control-allow-headers': 'authorization, content-type',
          'access-control-allow-private-network': 'true',
        },
      });
    }
    if (origin !== this.allowedOrigin) return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"forbidden_origin"}' });

    const info = { name: 'Work tracker', label: 'WT', loginCommand: 'tracker login', loginHint: 'Sign in to the tracker' };
    if (url.pathname === '/health') return this.json(route, 200, { ok: true, version: '1.0.0', ...info, state: this.state, paired: authorized }, origin);
    if (!authorized) return this.json(route, 401, { error: 'unpaired' }, origin);
    if (url.pathname === '/pair' && req.method() === 'DELETE') {
      this.tokens.delete(token!);
      return this.json(route, 200, { ok: true }, origin);
    }
    if (this.state === 'needs_login') return this.json(route, 503, { error: 'needs_login' }, origin);

    if (url.pathname === '/items/search') {
      const q = (url.searchParams.get('q') ?? '').trim();
      const id = /^#?(\d+)$/.exec(q)?.[1] ?? /highlight=(\d+)/.exec(q)?.[1];
      const items = id ? this.items.filter((i) => i.id === Number(id)) : this.items.filter((i) => i.name.toLowerCase().includes(q.toLowerCase()));
      return this.json(route, 200, { items }, origin);
    }
    const m = /^\/items\/(\d+)(\/tldrs)?$/.exec(url.pathname);
    const item = m && this.items.find((i) => i.id === Number(m[1]));
    if (!m || !item) return this.json(route, 404, { error: 'not_found' }, origin);
    if (!m[2]) return this.json(route, 200, { item }, origin);
    if (req.method() === 'GET') return this.json(route, 200, { tldrs: this.updates[item.id] ?? [] }, origin);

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

  /** The Allow page. Like the real one, it posts the token only to the exact app origin it was opened for. */
  private pairPage(route: Route, url: URL) {
    const origin = url.searchParams.get('origin') ?? '';
    const ok = origin === this.allowedOrigin;
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Allow</title></head><body>
<main><h1>Allow Project Board to use Work tracker?</h1>
${ok ? '<button id="allow" type="button">Allow</button><button id="cancel" type="button">Cancel</button>' : '<p>Not allowed.</p>'}</main>
<script>
const origin = ${JSON.stringify(origin)};
document.getElementById('allow')?.addEventListener('click', async () => {
  const { token } = await (await fetch('/pair/approve', { method: 'POST' })).json();
  window.opener.postMessage({ type: 'project-board-bridge:paired', token,
    bridge: { name: 'Work tracker', label: 'WT', loginCommand: 'tracker login', loginHint: 'Sign in to the tracker' } }, origin);
  setTimeout(() => window.close(), 50);
});
document.getElementById('cancel')?.addEventListener('click', () => {
  window.opener.postMessage({ type: 'project-board-bridge:cancel' }, origin);
  window.close();
});
</script></body></html>`;
    return route.fulfill({ status: 200, contentType: 'text/html', body: html });
  }
}
