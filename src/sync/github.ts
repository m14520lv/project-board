import { decodeBase64, encodeBase64 } from '../logic/base64';
import { readCreatedRepo, readInstallations, readLogin, readRepos, type Installation, type PickRepo } from '../logic/githubAuth';
import { classifyStatus, rateLimitDelay, type SyncErrorKind } from '../logic/sync';

/**
 * The GitHub contents API, the only network the app ever uses (§2.2, CSP connect-src). The token goes in the
 * Authorization header and nowhere else: never in a URL, a body, a log line, or an error message (§2.3).
 */

export interface Repo {
  owner: string;
  repo: string;
  token: string;
}

export interface RemoteFile {
  sha: string;
  text: string;
}

export interface Commit {
  sha: string;
  message: string;
  date: string;
}

export class GitHubError extends Error {
  constructor(
    readonly kind: SyncErrorKind,
    readonly status: number,
    readonly retryAfterMs: number | null = null,
  ) {
    super(`GitHub ${kind} (${status})`);
    this.name = 'GitHubError';
  }
}

const API = 'https://api.github.com';
const PATH = 'data.json';

function headers(token: string, accept = 'application/vnd.github+json'): HeadersInit {
  return { Accept: accept, Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' };
}

function request(r: Repo, path: string, init: RequestInit & { accept?: string } = {}): Promise<Response> {
  return send(r.token, `/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}${path}`, init);
}

async function send(token: string, path: string, init: RequestInit & { accept?: string } = {}): Promise<Response> {
  const { accept, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      ...rest,
      cache: 'no-store',
      headers: { ...headers(token, accept), ...(rest.body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch {
    throw new GitHubError('network', 0);
  }
  const h = { retryAfter: res.headers.get('retry-after'), remaining: res.headers.get('x-ratelimit-remaining'), reset: res.headers.get('x-ratelimit-reset') };
  const kind = classifyStatus(res.status, h);
  if (kind) throw new GitHubError(kind, res.status, kind === 'rateLimit' ? rateLimitDelay(h, Date.now()) : null);
  return res;
}

async function json<T>(res: Promise<Response>): Promise<T> {
  const r = await res;
  try {
    return (await r.json()) as T;
  } catch {
    throw new GitHubError('server', r.status);
  }
}

interface ContentsResponse {
  sha: string;
  content?: string;
  encoding?: string;
}

async function readContents(r: Repo, query: string): Promise<RemoteFile> {
  const meta = await json<ContentsResponse>(request(r, `/contents/${PATH}${query}`));
  if (meta.encoding === 'base64' && typeof meta.content === 'string') {
    try {
      return { sha: meta.sha, text: decodeBase64(meta.content) };
    } catch {
      throw new GitHubError('invalid', 200);
    }
  }
  // Files over 1 MB come back without content; the raw media type returns the bytes.
  const raw = await request(r, `/contents/${PATH}${query}`, { accept: 'application/vnd.github.raw+json' });
  return { sha: meta.sha, text: await raw.text() };
}

/** The current data.json, or null if the repo exists but the file doesn't yet (first run, D-41). */
export async function getFile(r: Repo): Promise<RemoteFile | null> {
  try {
    return await readContents(r, '');
  } catch (e) {
    if (!(e instanceof GitHubError) || e.kind !== 'notFound') throw e;
    // A 404 is either "no file yet" or "no such repo / no access". Only the first is OK to create.
    await request(r, '');
    return null;
  }
}

/**
 * Sync setup's "Test & turn on sync": the repo answers (else wrong name, or the token wasn't given it), and its files can
 * be read (else Contents permission is missing). Writing is only proven by the first push. Resolves its visibility.
 */
export async function checkRepo(r: Repo): Promise<{ private: boolean }> {
  const repo = await json<{ private?: boolean }>(request(r, ''));
  try {
    await json<unknown>(request(r, `/contents/${PATH}`));
  } catch (e) {
    // No data.json yet (or an empty repo) is fine: the first sync creates it (D-41).
    if (!(e instanceof GitHubError) || e.kind !== 'notFound') throw e;
  }
  return { private: repo.private !== false };
}

/** Writes data.json with the last known sha, so a concurrent write from another device fails with 409 (§2.2). */
export async function putFile(r: Repo, text: string, sha: string | null, message: string): Promise<string> {
  const body = JSON.stringify({ message, content: encodeBase64(text), ...(sha ? { sha } : {}) });
  const res = await json<{ content: { sha: string } }>(request(r, `/contents/${PATH}`, { method: 'PUT', body }));
  return res.content.sha;
}

interface CommitResponse {
  sha: string;
  commit: { message: string; committer?: { date?: string } | null; author?: { date?: string } | null };
}

/** The last 50 commits that touched data.json (§2.2 History). */
export async function listCommits(r: Repo): Promise<Commit[]> {
  const list = await json<CommitResponse[]>(request(r, `/commits?path=${PATH}&per_page=50`));
  return list.map((c) => ({ sha: c.sha, message: c.commit.message, date: c.commit.committer?.date ?? c.commit.author?.date ?? '' }));
}

export function getFileAt(r: Repo, commitSha: string): Promise<RemoteFile> {
  return readContents(r, `?ref=${encodeURIComponent(commitSha)}`);
}

/*
 * Sign in with GitHub (D-168): a GitHub App user token reaches only the repositories the app is installed on, so setup
 * reads who signed in, where the app is installed, and those repositories, and can create the board repo.
 */

export async function getLogin(token: string): Promise<string> {
  const login = readLogin(await json<unknown>(send(token, '/user')));
  if (!login) throw new GitHubError('server', 200);
  return login;
}

export async function listInstallations(token: string): Promise<Installation[]> {
  return readInstallations(await json<unknown>(send(token, '/user/installations?per_page=100')));
}

export async function listInstallationRepos(token: string, installationId: number): Promise<PickRepo[]> {
  return readRepos(await json<unknown>(send(token, `/user/installations/${installationId}/repositories?per_page=100`)));
}

/** A new private repo for the board, empty: the first sync writes data.json. The app is given access to repos it creates. */
export async function createRepo(token: string, name: string): Promise<PickRepo> {
  const body = JSON.stringify({ name, private: true, description: 'Project Board data. Private: it holds your board.', has_issues: false, has_projects: false, has_wiki: false, auto_init: false });
  const repo = readCreatedRepo(await json<unknown>(send(token, '/user/repos', { method: 'POST', body })));
  if (!repo) throw new GitHubError('server', 201);
  return repo;
}
