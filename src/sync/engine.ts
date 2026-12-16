import { create } from 'zustand';
import { diffBoards } from '../logic/history';
import { boardCounts, hasContent, mergeBoards, purgeTombstones, resolveConnect, sameBoard, type BoardCounts, type ConnectChoice } from '../logic/merge';
import { saveDelay } from '../logic/save';
import { parseBoard, type BoardData } from '../logic/schema';
import {
  commitMessage,
  CONFLICT_RETRIES,
  conflictBackoff,
  defaultDeviceName,
  maskToken,
  needsUser,
  PULL_INTERVAL_MS,
  PULL_STALE_MS,
  PUSH_DEBOUNCE_MS,
  PUSH_MAX_WAIT_MS,
  RETRY_DEFAULT_MS,
  RETRY_MAX_MS,
  RETRY_MIN_MS,
  type SyncErrorKind,
} from '../logic/sync';
import type { SyncCheck } from '../logic/syncSetup';
import { exportJSON, replaceBoard } from '../logic/transfer';
import { useBoard } from '../store/board';
import { loadSyncMeta, saveSyncMeta, type SyncMeta } from '../store/persist';
import { useToasts } from '../store/toasts';
import { refreshExpired, refreshFailure, readTokens, shouldRefresh, type GitHubTokens } from '../logic/githubAuth';
import * as bridge from '../tracker/bridge';
import { BridgeError } from '../tracker/bridge';
import { checkRepo, getFile, getFileAt, GitHubError, listCommits, putFile, type Commit, type Repo } from './github';

/**
 * §2.2 local-first sync with a private GitHub repo. Off until the user saves a token (D-47); demo mode never starts
 * it (D-42). The token lives only in localStorage and is read at request time; it never enters this store.
 */

const KEY = {
  owner: 'project-board:sync-owner',
  repo: 'project-board:sync-repo',
  token: 'project-board:sync-token',
  device: 'project-board:device-name',
  /** Signed in with GitHub (D-168): the refresh token, beside the access token in `token`. */
  refresh: 'project-board:sync-refresh-token',
  /** Signed in with GitHub: `{login, expiresAt, refreshExpiresAt}`. Nothing secret. */
  auth: 'project-board:sync-auth',
} as const;

interface SignedIn {
  login: string;
  expiresAt: number | null;
  refreshExpiresAt: number | null;
}

function signedIn(): SignedIn | null {
  try {
    const raw = JSON.parse(read(KEY.auth) ?? 'null') as Partial<SignedIn> | null;
    if (!raw || typeof raw.login !== 'string') return null;
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    return { login: raw.login, expiresAt: n(raw.expiresAt), refreshExpiresAt: n(raw.refreshExpiresAt) };
  } catch {
    return null;
  }
}

/** Keeps a GitHub sign-in's tokens exactly where a pasted token lives: this device's localStorage, nowhere else. */
function saveSignIn(tokens: GitHubTokens, login: string): void {
  write(KEY.token, tokens.accessToken);
  write(KEY.refresh, tokens.refreshToken);
  write(KEY.auth, JSON.stringify({ login, expiresAt: tokens.expiresAt, refreshExpiresAt: tokens.refreshExpiresAt }));
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private mode: sync settings won't survive a reload.
  }
}

function repoConfig(): Repo | null {
  const owner = read(KEY.owner);
  const repo = read(KEY.repo);
  const token = read(KEY.token);
  return owner && repo && token ? { owner, repo, token } : null;
}

export interface SyncState {
  enabled: boolean;
  owner: string;
  repo: string;
  /** `••••abcd`, never the token itself (§2.3). */
  tokenHint: string | null;
  /** The GitHub account, when sync was set up with Sign in with GitHub rather than a pasted token (D-168). */
  signedInAs: string | null;
  deviceName: string;
  phase: 'idle' | 'syncing';
  online: boolean;
  pending: number;
  error: SyncErrorKind | null;
  lastSyncedAt: string | null;
  /** Both this device and GitHub have a board: the user picks how to combine them before anything is written. */
  choice: { local: BoardCounts; remote: BoardCounts } | null;
}

export const useSync = create<SyncState>(() => ({
  enabled: false,
  owner: '',
  repo: '',
  tokenHint: null,
  signedInAs: null,
  deviceName: '',
  phase: 'idle',
  online: true,
  pending: 0,
  error: null,
  lastSyncedAt: null,
  choice: null,
}));

let meta: SyncMeta = { repo: '', sha: null, linked: false, lastSyncedAt: null, pending: [] };
/** Change count per entity key since the last push, so an edit made during a push isn't cleared by it. */
const pending = new Map<string, number>();
let lastPullAt = 0;
let firstPendingAt = 0;
let pushTimer: number | undefined;
let retryTimer: number | undefined;
let retryCount = 0;
/** After a rate limit, nothing but the retry timer (or the user's Sync now) may call GitHub before this. */
let backoffUntil = 0;
let interval: number | undefined;
let looping = false;
let running = false;
let again = false;
let forcePull = false;
let applying = false;
let started = false;
/** The remote board waiting on the connect choice. */
let choiceRemote: { sha: string | null; board: BoardData } | null = null;

const repoKey = (r: { owner: string; repo: string }) => `${r.owner}/${r.repo}`.toLowerCase();

function persistMeta() {
  meta = { ...meta, pending: [...pending.keys()] };
  saveSyncMeta(meta).catch(() => {});
}

function setPendingCount() {
  useSync.setState({ pending: pending.size });
}

/** What changed, as entity keys. A project whose only change is `lastTouchedAt` rode along with an item edit. */
function keysOf(prev: BoardData, next: BoardData): string[] {
  const keys: string[] = [];
  for (const c of diffBoards(prev, next)) {
    if (c.type === 'settings') keys.push('settings');
    else if (c.type === 'project' && c.before && c.after && sameExceptTouched(c.before, c.after)) continue;
    else keys.push(`${c.type}:${c.id}`);
  }
  return keys;
}

function sameExceptTouched(a: object, b: object): boolean {
  const strip = (x: object) => JSON.stringify({ ...x, lastTouchedAt: null });
  return strip(a) === strip(b);
}

/** Writes a merged board into the store without an undo step, and without counting it as a local change. */
function applyLocal(next: BoardData) {
  const { board } = useBoard.getState();
  if (!board || sameBoard(board, next)) return;
  applying = true;
  try {
    useBoard.setState({ board: next });
  } finally {
    applying = false;
  }
}

class Halt extends Error {}

/**
 * A GitHub sign-in's access token lasts 8 hours; the bridge trades the refresh token for new ones (GitHub's OAuth
 * endpoints can't be called from a page). GitHub retires a refresh token once used, so only one tab may refresh at a
 * time: inside the lock, a token that already changed means another tab did it. `stale` is the token that failed or
 * is about to expire. Failures (`refreshFailure`): one that won't fix itself is `auth` (sign in again); a bridge that
 * doesn't answer is `renew`, which retries quietly.
 */
async function renew(stale: string | null): Promise<void> {
  const go = async () => {
    const current = read(KEY.token);
    if (current && current !== stale) return;
    const refresh = read(KEY.refresh);
    const who = signedIn();
    if (!refresh || !who || refreshExpired(who, Date.now())) throw new GitHubError('auth', 401);
    let raw: unknown;
    try {
      raw = await bridge.githubRefresh(refresh);
    } catch (e) {
      throw new GitHubError(e instanceof BridgeError ? refreshFailure(e.kind) : 'renew', 0);
    }
    const tokens = readTokens(raw, Date.now());
    if (!tokens) throw new GitHubError('renew', 0);
    saveSignIn(tokens, who.login);
  };
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  await (locks ? locks.request('project-board:github-refresh', go) : go());
}

/** Before any GitHub call: a signed-in token close to expiry is renewed first. Pasted tokens are left alone. */
async function freshen(): Promise<void> {
  const who = signedIn();
  if (!who) return;
  if (refreshExpired(who, Date.now())) throw new GitHubError('auth', 401);
  if (shouldRefresh({ expiresAt: who.expiresAt, refreshToken: read(KEY.refresh) }, Date.now())) await renew(read(KEY.token));
}

/** Runs a GitHub call with a fresh token; a signed-in token GitHub rejects anyway (revoked early) is renewed once. */
async function withToken<T>(fn: () => Promise<T>): Promise<T> {
  await freshen();
  const before = read(KEY.token);
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof GitHubError) || e.kind !== 'auth' || !signedIn()) throw e;
    await renew(before);
    return fn();
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

type Pulled = { sha: string | null; board: BoardData | null };

async function pull(r: Repo): Promise<Pulled> {
  const file = await getFile(r);
  lastPullAt = Date.now();
  if (!file) return { sha: null, board: null };
  let raw: unknown;
  try {
    raw = JSON.parse(file.text);
  } catch {
    throw new GitHubError('invalid', 200);
  }
  const parsed = parseBoard(raw);
  // D-41: `{}` means "not initialized"; anything else that doesn't validate is never overwritten.
  if (parsed.kind === 'error') throw new GitHubError('invalid', 200);
  return { sha: file.sha, board: parsed.kind === 'ok' ? parsed.data : null };
}

async function cycle(): Promise<void> {
  const r = repoConfig();
  const { mode } = useBoard.getState();
  if (!r || mode !== 'local' || !useBoard.getState().board) return;
  if (useSync.getState().choice || Date.now() < backoffUntil) return;
  if (!navigator.onLine) {
    useSync.setState({ online: false });
    return;
  }
  useSync.setState({ online: true, phase: 'syncing' });

  const wantPull = forcePull || !meta.linked || Date.now() - lastPullAt > PULL_STALE_MS;
  forcePull = false;
  let remote: Pulled | null = wantPull ? await pull(r) : null;

  for (let attempt = 0; ; attempt++) {
    const local = useBoard.getState().board as BoardData;
    let next = local;
    let sha = meta.sha;
    if (remote) {
      sha = remote.sha;
      if (remote.board && !meta.linked && hasContent(local) && hasContent(remote.board) && !sameBoard(local, remote.board)) {
        choiceRemote = { sha: remote.sha, board: remote.board };
        useSync.setState({ choice: { local: boardCounts(local), remote: boardCounts(remote.board) } });
        throw new Halt();
      }
      if (remote.board) next = mergeBoards(local, remote.board);
    }
    next = purgeTombstones(next, new Date());
    applyLocal(next);

    const upToDate = remote ? remote.board !== null && sameBoard(next, remote.board) : pending.size === 0;
    const snapshot = new Map(pending);
    if (upToDate) {
      meta = { ...meta, sha, linked: true };
      done(snapshot);
      return;
    }
    try {
      const newSha = await putFile(r, exportJSON(next), sha, commitMessage(useSync.getState().deviceName, new Date()));
      meta = { ...meta, sha: newSha, linked: true };
      done(snapshot);
      return;
    } catch (e) {
      if (!(e instanceof GitHubError) || e.kind !== 'conflict' || attempt >= CONFLICT_RETRIES - 1) throw e;
      // Another device wrote first: fetch theirs, merge, and try again (§2.2).
      await sleep(conflictBackoff(attempt));
      remote = await pull(r);
    }
  }
}

/** A push or an up-to-date check succeeded: clear the changes it covered, keep any made since. */
function done(snapshot: Map<string, number>) {
  backoffUntil = 0;
  for (const [key, n] of snapshot) if (pending.get(key) === n) pending.delete(key);
  const now = new Date().toISOString();
  meta = { ...meta, lastSyncedAt: now };
  retryCount = 0;
  persistMeta();
  useSync.setState({ lastSyncedAt: now, error: null, pending: pending.size });
  if (pending.size > 0) schedulePush();
}

function scheduleRetry(ms: number) {
  window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => void run(), ms);
}

async function run(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  window.clearTimeout(pushTimer);
  pushTimer = undefined;
  try {
    do {
      again = false;
      try {
        await withToken(cycle);
      } catch (e) {
        if (e instanceof Halt) break;
        const kind: SyncErrorKind = e instanceof GitHubError ? e.kind : 'server';
        useSync.setState({ error: kind });
        if (needsUser(kind)) break;
        // Rate limits, server errors, and lost connections back off quietly and keep the queue (§2.2).
        const wait =
          kind === 'rateLimit' && e instanceof GitHubError && e.retryAfterMs !== null
            ? e.retryAfterMs
            : Math.min(RETRY_MAX_MS, Math.max(RETRY_MIN_MS, RETRY_MIN_MS * 2 ** retryCount));
        retryCount += 1;
        if (kind === 'network') useSync.setState({ online: navigator.onLine });
        if (kind === 'rateLimit') backoffUntil = Date.now() + wait;
        scheduleRetry(kind === 'rateLimit' ? wait : Math.min(wait, RETRY_DEFAULT_MS));
        break;
      }
    } while (again);
  } finally {
    running = false;
    useSync.setState({ phase: 'idle' });
  }
}

function schedulePush() {
  const s = useSync.getState();
  if (!s.enabled || (s.error && needsUser(s.error))) return;
  const at = Date.now();
  if (pushTimer === undefined) firstPendingAt = at;
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    pushTimer = undefined;
    void run();
  }, saveDelay(firstPendingAt, at, PUSH_DEBOUNCE_MS, PUSH_MAX_WAIT_MS));
}

function pullNow() {
  if (!useSync.getState().enabled || document.visibilityState !== 'visible') return;
  forcePull = true;
  void run();
}

/** Pulls every PULL_INTERVAL_MS while visible; a hidden tab keeps no timer, and becoming visible pulls at once. */
function startLoops() {
  looping = true;
  window.clearInterval(interval);
  interval = document.visibilityState === 'visible' ? window.setInterval(pullNow, PULL_INTERVAL_MS) : undefined;
}

function stopLoops() {
  looping = false;
  window.clearInterval(interval);
  window.clearTimeout(pushTimer);
  window.clearTimeout(retryTimer);
  interval = pushTimer = retryTimer = undefined;
}

/** Called once the local board has loaded (local mode only). */
export async function startSync(): Promise<void> {
  if (started) return;
  started = true;
  const device = read(KEY.device) ?? defaultDeviceName(navigator.userAgent);
  const token = read(KEY.token);
  useSync.setState({
    owner: read(KEY.owner) ?? '',
    repo: read(KEY.repo) ?? '',
    tokenHint: token ? maskToken(token) : null,
    signedInAs: token ? (signedIn()?.login ?? null) : null,
    deviceName: device,
    online: navigator.onLine,
  });

  const saved = await loadSyncMeta().catch(() => undefined);
  const r = repoConfig();
  if (saved && r && saved.repo === repoKey(r)) {
    meta = saved;
    for (const key of saved.pending) pending.set(key, 1);
    useSync.setState({ lastSyncedAt: saved.lastSyncedAt, pending: pending.size });
  }

  useBoard.subscribe((s, prev) => {
    if (applying || s.mode !== 'local' || !s.board || !prev.board || s.board === prev.board) return;
    if (!useSync.getState().enabled) return;
    for (const key of keysOf(prev.board, s.board)) pending.set(key, (pending.get(key) ?? 0) + 1);
    persistMeta();
    setPendingCount();
    schedulePush();
  });
  window.addEventListener('focus', pullNow);
  document.addEventListener('visibilitychange', () => {
    if (looping) startLoops();
    if (document.visibilityState === 'visible') pullNow();
  });
  window.addEventListener('online', () => {
    useSync.setState({ online: true });
    if (useSync.getState().enabled) void run();
  });
  window.addEventListener('offline', () => useSync.setState({ online: false }));

  if (r) {
    useSync.setState({ enabled: true });
    startLoops();
    void run();
  }
}

/** Settings → Sync → Save. The token field is cleared by the caller; from here on only its hint is shown. */
export function connect(owner: string, repo: string, token: string | null): void {
  const o = owner.trim();
  const n = repo.trim();
  write(KEY.owner, o);
  write(KEY.repo, n);
  if (token !== null) write(KEY.token, token.trim());
  const r = repoConfig();
  if (!r) {
    useSync.setState({ owner: o, repo: n });
    return;
  }
  if (meta.repo !== repoKey(r)) {
    // A different repo starts over: nothing has been pushed there, so every live entity counts as a change.
    meta = { repo: repoKey(r), sha: null, linked: false, lastSyncedAt: null, pending: [] };
    pending.clear();
  }
  choiceRemote = null;
  lastPullAt = 0;
  useSync.setState({ enabled: true, owner: o, repo: n, tokenHint: maskToken(r.token), signedInAs: signedIn()?.login ?? null, error: null, choice: null, lastSyncedAt: meta.lastSyncedAt });
  persistMeta();
  startLoops();
  void run();
}

/**
 * Sync setup → Test & turn on sync: checks the repo with this token before saving anything, then connects. With no new
 * token (Change, keeping the saved one) it checks with the saved one. The token is only ever sent to GitHub.
 */
export async function checkAndConnect(owner: string, repo: string, token: string | null): Promise<SyncCheck> {
  const t = token?.trim() || read(KEY.token);
  if (!t) return { kind: 'error', error: 'auth' };
  const r = { owner: owner.trim(), repo: repo.trim(), token: t };
  try {
    const { private: isPrivate } = await checkRepo(r);
    // A pasted token replaces a GitHub sign-in on this device.
    if (token?.trim()) {
      write(KEY.refresh, null);
      write(KEY.auth, null);
    }
    connect(r.owner, r.repo, token?.trim() ? t : null);
    return { kind: 'ok', private: isPrivate };
  } catch (e) {
    return { kind: 'error', error: e instanceof GitHubError ? e.kind : 'server' };
  }
}

/**
 * Sign in with GitHub → the chosen repo: checks it with the new token, then keeps the tokens and turns sync on. Nothing
 * is stored if the check fails.
 */
export async function connectSignedIn(owner: string, repo: string, tokens: GitHubTokens, login: string): Promise<SyncCheck> {
  try {
    const { private: isPrivate } = await checkRepo({ owner, repo, token: tokens.accessToken });
    saveSignIn(tokens, login);
    connect(owner, repo, tokens.accessToken);
    return { kind: 'ok', private: isPrivate };
  } catch (e) {
    return { kind: 'error', error: e instanceof GitHubError ? e.kind : 'server' };
  }
}

/** Change, while signed in: the current sign-in (renewed if due), so the repo picker needs no new code. Null if it can't. */
export async function currentSignIn(): Promise<{ tokens: GitHubTokens; login: string } | null> {
  try {
    await freshen();
  } catch {
    return null;
  }
  const who = signedIn();
  const token = read(KEY.token);
  if (!who || !token) return null;
  return { tokens: { accessToken: token, refreshToken: read(KEY.refresh), expiresAt: who.expiresAt, refreshExpiresAt: who.refreshExpiresAt }, login: who.login };
}

/** §2.3 Forget token (and Sign out of GitHub): sync stops; the board stays on this device. */
export function forgetToken(): void {
  write(KEY.token, null);
  write(KEY.refresh, null);
  write(KEY.auth, null);
  stopLoops();
  choiceRemote = null;
  useSync.setState({ enabled: false, tokenHint: null, signedInAs: null, error: null, choice: null, phase: 'idle' });
}

export function setDeviceName(name: string): void {
  const v = name.trim() || defaultDeviceName(navigator.userAgent);
  write(KEY.device, v);
  useSync.setState({ deviceName: v });
}

/** The connect choice (merge both, keep this device, keep GitHub). Nothing is written to either side before it. */
export function resolveChoice(choice: ConnectChoice | null): void {
  const remote = choiceRemote;
  choiceRemote = null;
  if (choice === null || !remote) {
    // Cancel: sync stays off and nothing on either side changes.
    if (choice === null) forgetToken();
    useSync.setState({ choice: null });
    return;
  }
  const local = useBoard.getState().board;
  if (!local) return;
  const next = resolveConnect(local, remote.board, choice, new Date().toISOString());
  meta = { ...meta, sha: remote.sha, linked: true };
  lastPullAt = Date.now();
  applyLocal(next);
  pending.clear();
  // Keeping GitHub's board needs no write; the other two push the result.
  if (choice !== 'remote') pending.set('connect', 1);
  persistMeta();
  useSync.setState({ choice: null, pending: pending.size });
  void run();
}

/** "Sync now" (⌘K, Settings): pull and push right away. */
export function syncNow(): void {
  if (!useSync.getState().enabled) return;
  window.clearTimeout(retryTimer);
  backoffUntil = 0;
  useSync.setState({ error: null });
  forcePull = true;
  void run();
}

export const isSyncEnabled = () => useSync.getState().enabled;

function requireRepo(): Repo {
  const r = repoConfig();
  if (!r) throw new GitHubError('auth', 0);
  return r;
}

export function loadHistory(): Promise<Commit[]> {
  return withToken(() => listCommits(requireRepo()));
}

export async function loadVersion(sha: string): Promise<BoardData> {
  const file = await withToken(() => getFileAt(requireRepo(), sha));
  let raw: unknown;
  try {
    raw = JSON.parse(file.text);
  } catch {
    throw new GitHubError('invalid', 200);
  }
  const parsed = parseBoard(raw);
  if (parsed.kind !== 'ok') throw new GitHubError('invalid', 200);
  return parsed.data;
}

/** Restore writes that version as a new commit, stamped now so it wins on every device (D-09). Undoable. */
export function restoreVersion(version: BoardData, label: string): void {
  const { commit, breakGroup, revert } = useBoard.getState();
  breakGroup();
  const step = commit((b, t) => replaceBoard(b, version, t));
  if (step) useToasts.getState().show(`Restored the version from ${label}`, { label: 'Undo', run: () => revert(step) });
  window.clearTimeout(pushTimer);
  pushTimer = undefined;
  void run();
}
