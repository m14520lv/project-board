import { DEFAULT_REPO_NAME, isOwner, isRepoName, type RepoRef } from './syncSetup';

/**
 * "Sign in with GitHub" for sync (D-168). The bridge runs GitHub's device flow, since browsers can't call GitHub's OAuth
 * endpoints, and hands this app a GitHub App user token. Pure readers and rules only: every answer from the bridge or
 * GitHub is untrusted and checked field by field. Nothing here ever formats a token for display.
 */

/** A device flow the bridge started: the one-time code to type on GitHub's page. */
export interface DeviceStart {
  flow: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

/** What GitHub hands over once the code is entered. Expiring tokens come with a refresh token (8 h / 6 months). */
export interface GitHubTokens {
  accessToken: string;
  refreshToken: string | null;
  /** Epoch ms, or null for a token that doesn't expire. */
  expiresAt: number | null;
  refreshExpiresAt: number | null;
}

export type DevicePoll = { status: 'pending'; interval: number } | { status: 'denied' } | { status: 'expired' } | { status: 'authorized'; tokens: GitHubTokens };

export const DEVICE_PAGE = 'https://github.com/login/device';
/** Where someone sees, and can revoke, the apps they've signed in to. */
export const AUTHORIZATIONS_URL = 'https://github.com/settings/apps/authorizations';
/** Refresh this long before the access token runs out, so a sync never starts with a token about to die. */
export const REFRESH_EARLY_MS = 10 * 60_000;

const FLOW = /^[A-Za-z0-9_-]{16,64}$/;
const USER_CODE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const TOKEN = /^[A-Za-z0-9_]{20,512}$/;
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

const obj = (raw: unknown): Record<string, unknown> => (raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {});
const whole = (v: unknown, fallback: number, max: number): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? Math.min(v, max) : fallback);

export function readDeviceStart(raw: unknown): DeviceStart | null {
  const r = obj(raw);
  if (typeof r.flow !== 'string' || !FLOW.test(r.flow) || typeof r.userCode !== 'string' || !USER_CODE.test(r.userCode)) return null;
  // Always GitHub's own page, whatever the answer says: the app opens it in a new tab.
  return { flow: r.flow, userCode: r.userCode, verificationUri: DEVICE_PAGE, expiresIn: whole(r.expiresIn, 900, 1800), interval: Math.max(5, whole(r.interval, 5, 120)) };
}

/** The bridge's token answer (device flow or refresh) → tokens with absolute expiry times. */
export function readTokens(raw: unknown, nowMs: number): GitHubTokens | null {
  const r = obj(raw);
  if (typeof r.accessToken !== 'string' || !TOKEN.test(r.accessToken)) return null;
  const refresh = typeof r.refreshToken === 'string' && TOKEN.test(r.refreshToken) ? r.refreshToken : null;
  return {
    accessToken: r.accessToken,
    refreshToken: refresh,
    expiresAt: refresh ? nowMs + whole(r.expiresIn, 28_800, 366 * 86_400) * 1000 : null,
    refreshExpiresAt: refresh ? nowMs + whole(r.refreshTokenExpiresIn, 15_897_600, 366 * 86_400) * 1000 : null,
  };
}

export function readDevicePoll(raw: unknown, nowMs: number): DevicePoll {
  const r = obj(raw);
  if (r.status === 'denied' || r.status === 'expired') return { status: r.status };
  if (r.status === 'authorized') {
    const tokens = readTokens(r, nowMs);
    if (tokens) return { status: 'authorized', tokens };
  }
  return { status: 'pending', interval: Math.max(5, whole(r.interval, 5, 120)) };
}

/** The access token runs out within REFRESH_EARLY_MS (and can be refreshed). */
export function shouldRefresh(t: Pick<GitHubTokens, 'expiresAt' | 'refreshToken'>, nowMs: number): boolean {
  return t.refreshToken !== null && t.expiresAt !== null && t.expiresAt - nowMs <= REFRESH_EARLY_MS;
}

/** The refresh token itself is past its 6 months: only signing in again helps. */
export function refreshExpired(t: Pick<GitHubTokens, 'refreshExpiresAt'>, nowMs: number): boolean {
  return t.refreshExpiresAt !== null && t.refreshExpiresAt <= nowMs;
}

/**
 * A refresh the bridge couldn't do, by its error kind → what sync does next. `auth` (sign in again): it never will on
 * its own, because GitHub retired the refresh token (revoked, or already used), the bridge forgot this browser (a
 * reinstall), sign-in is off on the bridge, or GitHub refuses its app. `renew` (wait quietly): the bridge is away, busy,
 * or GitHub is having a moment.
 */
export function refreshFailure(kind: string): 'auth' | 'renew' {
  return ['signed_out', 'unpaired', 'not_found', 'github_setup', 'bad_request'].includes(kind) ? 'auth' : 'renew';
}

/** What the bridge says about GitHub sign-in on `/health`. Its GitHub App's URL name, when set, links the install page. */
export interface GitHubSignInInfo {
  ready: boolean;
  appSlug: string | null;
}

export function readSignInInfo(capability: unknown, github: unknown): GitHubSignInInfo {
  const slug = obj(github).appSlug;
  return { ready: capability === 'ready', appSlug: typeof slug === 'string' && SLUG.test(slug) ? slug : null };
}

/** GitHub's page to install the app on an account and choose its repositories. */
export const installUrl = (slug: string | null): string | null => (slug && SLUG.test(slug) ? `https://github.com/apps/${slug}/installations/new` : null);

export function readLogin(raw: unknown): string | null {
  const login = obj(raw).login;
  return typeof login === 'string' && isOwner(login) ? login : null;
}

export interface Installation {
  id: number;
  account: string;
  /** `all`: every repo on the account; `selected`: only the ones picked on GitHub. */
  selection: 'all' | 'selected';
}

export function readInstallations(raw: unknown): Installation[] {
  const list = obj(raw).installations;
  if (!Array.isArray(list)) return [];
  const out: Installation[] = [];
  for (const i of list) {
    const r = obj(i);
    const account = obj(r.account).login;
    if (typeof r.id !== 'number' || !Number.isInteger(r.id) || r.id <= 0 || typeof account !== 'string' || !isOwner(account)) continue;
    out.push({ id: r.id, account, selection: r.repository_selection === 'all' ? 'all' : 'selected' });
  }
  return out;
}

export interface PickRepo extends RepoRef {
  private: boolean;
  /** Last push, for ordering: the most recently used first. */
  pushedAt: string;
}

function readRepo(raw: unknown): PickRepo | null {
  const r = obj(raw);
  const owner = obj(r.owner).login;
  if (typeof owner !== 'string' || !isOwner(owner) || typeof r.name !== 'string' || !isRepoName(r.name)) return null;
  return { owner, repo: r.name, private: r.private !== false, pushedAt: typeof r.pushed_at === 'string' ? r.pushed_at : '' };
}

/** `GET /user/installations/{id}/repositories` → `{repositories}`; `POST /user/repos` → one repo. */
export function readRepos(raw: unknown): PickRepo[] {
  const list = obj(raw).repositories;
  return Array.isArray(list) ? list.map(readRepo).filter((r): r is PickRepo => r !== null) : [];
}

export const readCreatedRepo = (raw: unknown): PickRepo | null => readRepo(raw);

/**
 * The picker's order: a repo named like a board repo first (the default name, then any `*board*`), then the most
 * recently pushed. Duplicates (two installations on one account) are dropped.
 */
export function sortRepos(list: readonly PickRepo[]): PickRepo[] {
  const seen = new Set<string>();
  const unique = list.filter((r) => {
    const k = `${r.owner}/${r.repo}`.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const rank = (r: PickRepo) => (r.repo.toLowerCase() === DEFAULT_REPO_NAME ? 0 : /board/i.test(r.repo) ? 1 : 2);
  return unique.sort((a, b) => rank(a) - rank(b) || (b.pushedAt < a.pushedAt ? -1 : b.pushedAt > a.pushedAt ? 1 : 0) || a.repo.localeCompare(b.repo));
}

/** The board repo to suggest: `project-board-data`, or `-2`, `-3`… if that's taken. */
export function suggestRepoName(taken: readonly string[]): string {
  const names = new Set(taken.map((t) => t.toLowerCase()));
  if (!names.has(DEFAULT_REPO_NAME)) return DEFAULT_REPO_NAME;
  for (let n = 2; ; n++) if (!names.has(`${DEFAULT_REPO_NAME}-${n}`)) return `${DEFAULT_REPO_NAME}-${n}`;
}

/**
 * The repo to preselect: the one with the default name, else the only one. `existing` (Bring your board, §19.1): the
 * person already has a board repo, so the first of the sorted list (board-like names, then the latest push) instead of
 * Create.
 */
export function preselectRepo(list: readonly PickRepo[], existing = false): PickRepo | null {
  return list.find((r) => r.repo.toLowerCase() === DEFAULT_REPO_NAME) ?? (list.length === 1 || existing ? (list[0] ?? null) : null);
}

/**
 * Why signing in stopped, in plain words, with the fix. `setup`: the bridge's GitHub App isn't registered right (only
 * its owner can fix it); `bridge`: the bridge didn't answer; `create`: GitHub refused to make the repo.
 */
export type SignInProblem = 'denied' | 'expired' | 'setup' | 'bridge' | 'pairing' | 'github' | 'nameTaken' | 'createForbidden' | 'badName';

export function signInMessage(p: SignInProblem): { title: string; fix: string } {
  switch (p) {
    case 'denied':
      return { title: 'GitHub sign-in was cancelled.', fix: 'Start again whenever you’re ready.' };
    case 'expired':
      return { title: 'That code expired.', fix: 'Codes last 15 minutes. Get a new one and enter it on GitHub.' };
    case 'setup':
      return {
        title: 'Sign-in isn’t set up on this bridge yet.',
        fix: 'Its GitHub App needs “Enable Device Flow” turned on and the right Client ID. Use a token instead for now.',
      };
    case 'bridge':
      return { title: 'Couldn’t reach the bridge on this Mac.', fix: 'Check that it’s running, then try again. You can also use a token instead.' };
    case 'pairing':
      return { title: 'This browser wasn’t allowed on the bridge.', fix: 'Try again, and click Allow on the bridge’s page.' };
    case 'github':
      return { title: 'GitHub had a problem answering.', fix: 'Try again in a moment.' };
    case 'nameTaken':
      return { title: 'You already have a repository with that name.', fix: 'Pick it from the list, or choose another name.' };
    case 'createForbidden':
      return {
        title: 'GitHub didn’t let Project Board create a repository.',
        fix: 'Install it on your account first (the step above), or create the repository on GitHub and choose it.',
      };
    case 'badName':
      return { title: 'That isn’t a repository name GitHub accepts.', fix: 'Use letters, numbers, dots, dashes, or underscores.' };
  }
}
