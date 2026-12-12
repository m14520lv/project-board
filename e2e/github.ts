import { createHash } from 'node:crypto';
import type { BrowserContext, Page, Route } from '@playwright/test';
import type { BoardData } from '../src/logic/schema';

/**
 * An in-memory stand-in for the GitHub contents API (§2.2), shared by every page or context routed to it, so two
 * "devices" can sync against the same repo. No real token and no real network: requests never leave the browser.
 */

export const OWNER = 'octo-example';
export const REPO = 'project-board-data';
/** Fake, but shaped like a fine-grained PAT so a leak would be easy to spot. */
/** Not token-shaped on purpose: the app accepts any string, and the repo's secret scan (D-45) stays exact. */
export const TOKEN = 'fake-e2e-token-not-real-0000-wxyz';

export interface Logged {
  method: string;
  url: string;
  auth: string | null;
  body: string | null;
}

interface Version {
  sha: string;
  text: string;
  message: string;
  date: string;
}

/** Where the GitHub App is installed, for a signed-in token (D-168): the account and the repositories it may use. */
export interface FakeInstallation {
  id: number;
  account: string;
  selection: 'all' | 'selected';
  repos: { name: string; private: boolean; pushedAt?: string }[];
}

type Failure = { status: number; headers?: Record<string, string>; when?: (method: string, path: string) => boolean };

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-github-api-version, accept',
  'access-control-allow-methods': 'GET, PUT, POST, OPTIONS',
  'access-control-expose-headers': 'retry-after, x-ratelimit-remaining, x-ratelimit-reset',
};

const sha = (text: string, n: number) => createHash('sha1').update(`${n}:${text}`).digest('hex');

export class FakeGitHub {
  /** Newest last. Empty means data.json doesn't exist (404). */
  versions: Version[] = [];
  requests: Logged[] = [];
  /** Requests answered with an injected failure. */
  failed: Logged[] = [];
  token = TOKEN;
  repoExists = true;
  /** What the repo endpoint says about visibility (sync setup warns about a public repo). */
  isPrivate = true;
  /** Unreachable: every request fails at the network level, like a dropped connection. */
  down = false;
  /** The signed-in account's login (`GET /user`). */
  login = OWNER;
  /** Where the app is installed. Empty: installed nowhere yet, so a signed-in token sees no repositories. */
  installations: FakeInstallation[] = [];
  /** The app has the Repository creation permission (`POST /user/repos` works once it's installed). */
  canCreate = true;
  /** Every repository `POST /user/repos` made, by name. */
  readonly created: string[] = [];
  private failures: Failure[] = [];
  private beforePut: (() => void) | null = null;
  private n = 0;

  /** data.json starts as `{}` (§2.1 step 2), as a board, or missing. */
  constructor(initial: BoardData | '{}' | null = '{}') {
    if (initial !== null) this.write(initial === '{}' ? '{}\n' : JSON.stringify(initial), 'Initial commit');
  }

  get current(): Version | undefined {
    return this.versions.at(-1);
  }

  /** The board GitHub has now (throws if it's not a board yet). */
  board(): BoardData {
    return JSON.parse(this.current!.text) as BoardData;
  }

  /** Another device's write, straight into the repo. */
  write(text: string, message = 'sync: Other device'): string {
    this.n += 1;
    const v = { sha: sha(text, this.n), text, message, date: new Date(Date.UTC(2026, 11, 2, 17, this.n)).toISOString() };
    this.versions.push(v);
    return v.sha;
  }

  edit(fn: (b: BoardData) => BoardData, message?: string): void {
    this.write(JSON.stringify(fn(this.board())), message);
  }

  /** The next matching request fails with this status (once each). */
  fail(status: number, headers: Record<string, string> = {}, when?: Failure['when']): void {
    this.failures.push({ status, headers, ...(when ? { when } : {}) });
  }

  /** Runs just before the next PUT is handled, e.g. a concurrent write from another device. */
  onNextPut(fn: () => void): void {
    this.beforePut = fn;
  }

  puts(): Logged[] {
    return this.requests.filter((r) => r.method === 'PUT');
  }

  async attach(target: Page | BrowserContext): Promise<void> {
    await target.route('https://api.github.com/**', (route) => this.handle(route));
  }

  private async handle(route: Route): Promise<void> {
    const req = route.request();
    const method = req.method();
    if (this.down) return route.abort('internetdisconnected');
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(req.url());
    const auth = (await req.allHeaders())['authorization'] ?? null;
    this.requests.push({ method, url: req.url(), auth, body: req.postData() });

    const reply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
      route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

    const i = this.failures.findIndex((f) => !f.when || f.when(method, url.pathname));
    if (i !== -1) {
      const [f] = this.failures.splice(i, 1);
      this.failed.push(this.requests.at(-1)!);
      return reply(f!.status, { message: 'Injected failure' }, f!.headers);
    }
    if (auth !== `Bearer ${this.token}`) return reply(401, { message: 'Bad credentials' });

    const account = this.account(method, url, req.postData());
    if (account) return reply(account.status, account.body);

    const base = `/repos/${OWNER}/${REPO}`;
    if (!this.repoExists || !url.pathname.startsWith(base)) return reply(404, { message: 'Not Found' });
    const rest = url.pathname.slice(base.length);

    if (rest === '' && method === 'GET') return reply(200, { full_name: `${OWNER}/${REPO}`, private: this.isPrivate });

    if (rest === '/contents/data.json' && method === 'GET') {
      const ref = url.searchParams.get('ref');
      const v = ref ? this.versions.find((x) => x.sha === ref) : this.current;
      if (!v) return reply(404, { message: 'Not Found' });
      return reply(200, { sha: v.sha, encoding: 'base64', content: Buffer.from(v.text, 'utf8').toString('base64').replace(/.{60}/g, '$&\n') });
    }

    if (rest === '/contents/data.json' && method === 'PUT') {
      this.beforePut?.();
      this.beforePut = null;
      const body = JSON.parse(req.postData() ?? '{}') as { message: string; content: string; sha?: string };
      const head = this.current;
      if (head ? body.sha !== head.sha : body.sha !== undefined) return reply(409, { message: 'data.json does not match' });
      const text = Buffer.from(body.content, 'base64').toString('utf8');
      const next = this.write(text, body.message);
      return reply(head ? 200 : 201, { content: { sha: next }, commit: { sha: `c-${next}` } });
    }

    if (rest === '/commits' && method === 'GET') {
      const list = [...this.versions].reverse().slice(0, 50);
      return reply(
        200,
        list.map((v) => ({ sha: v.sha, commit: { message: v.message, committer: { date: v.date }, author: { date: v.date } } })),
      );
    }

    return reply(404, { message: 'Not Found' });
  }

  /** The account endpoints sign-in uses: who, where the app is installed, its repositories, and creating one. */
  private account(method: string, url: URL, body: string | null): { status: number; body: unknown } | null {
    const repo = (owner: string, r: FakeInstallation['repos'][number]) => ({
      name: r.name,
      full_name: `${owner}/${r.name}`,
      owner: { login: owner },
      private: r.private,
      pushed_at: r.pushedAt ?? '2026-11-01T00:00:00Z',
    });
    if (url.pathname === '/user' && method === 'GET') return { status: 200, body: { login: this.login, id: 1 } };
    if (url.pathname === '/user/installations' && method === 'GET') {
      return {
        status: 200,
        body: {
          total_count: this.installations.length,
          installations: this.installations.map((i) => ({ id: i.id, account: { login: i.account }, repository_selection: i.selection })),
        },
      };
    }
    const m = /^\/user\/installations\/(\d+)\/repositories$/.exec(url.pathname);
    if (m && method === 'GET') {
      const i = this.installations.find((x) => x.id === Number(m[1]));
      if (!i) return { status: 404, body: { message: 'Not Found' } };
      return { status: 200, body: { total_count: i.repos.length, repositories: i.repos.map((r) => repo(i.account, r)) } };
    }
    if (url.pathname === '/user/repos' && method === 'POST') {
      const { name, private: priv } = JSON.parse(body ?? '{}') as { name: string; private: boolean };
      const home = this.installations.find((i) => i.account === this.login);
      if (!this.canCreate || !home) return { status: 403, body: { message: 'Resource not accessible by integration' } };
      if (this.installations.some((i) => i.repos.some((r) => r.name.toLowerCase() === name.toLowerCase())) || (name === REPO && this.repoExists)) {
        return { status: 422, body: { message: 'Repository creation failed.', errors: [{ field: 'name', message: 'name already exists on this account' }] } };
      }
      this.created.push(name);
      const made = { name, private: priv !== false };
      home.repos.push(made);
      if (this.login === OWNER && name === REPO) {
        this.repoExists = true;
        this.isPrivate = made.private;
        this.versions = [];
      }
      return { status: 201, body: repo(this.login, made) };
    }
    return null;
  }
}
