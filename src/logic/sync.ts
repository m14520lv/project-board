import { formatLastEdited, formatShortDate } from './format';

/** §2.2 sync timing. */
export const PUSH_DEBOUNCE_MS = 1500;
export const PUSH_MAX_WAIT_MS = 10_000;
export const PULL_INTERVAL_MS = 60_000;
/** A push first pulls when the last pull is older than this. */
export const PULL_STALE_MS = 30_000;
export const CONFLICT_RETRIES = 3;
/** Rate limits and server errors retry quietly, no sooner than this and no later than the cap. */
export const RETRY_MIN_MS = 5_000;
export const RETRY_DEFAULT_MS = 60_000;
export const RETRY_MAX_MS = 15 * 60_000;

/** 400 ms, 1.2 s, 3.6 s between conflict retries. */
export function conflictBackoff(attempt: number): number {
  return 400 * 3 ** attempt;
}

export interface RateLimitHeaders {
  retryAfter: string | null;
  remaining: string | null;
  reset: string | null;
}

/** How long to back off after a 403/429 rate limit, from GitHub's `retry-after` or `x-ratelimit-reset` headers. */
export function rateLimitDelay(h: RateLimitHeaders, nowMs: number): number {
  const clamp = (ms: number) => Math.min(RETRY_MAX_MS, Math.max(RETRY_MIN_MS, ms));
  const after = Number(h.retryAfter);
  if (h.retryAfter !== null && Number.isFinite(after)) return clamp(after * 1000);
  const reset = Number(h.reset);
  if (h.remaining === '0' && h.reset !== null && Number.isFinite(reset)) return clamp(reset * 1000 - nowMs);
  return RETRY_DEFAULT_MS;
}

/** `renew`: a GitHub sign-in's token needs the bridge to renew it, and the bridge didn't answer (D-168). */
export type SyncErrorKind = 'auth' | 'forbidden' | 'notFound' | 'rateLimit' | 'conflict' | 'server' | 'network' | 'invalid' | 'renew';

/** Maps a GitHub response status to what the app does about it. `null` is success. */
export function classifyStatus(status: number, h: RateLimitHeaders): SyncErrorKind | null {
  if (status >= 200 && status < 300) return null;
  if (status === 401) return 'auth';
  if (status === 429 || (status === 403 && (h.remaining === '0' || h.retryAfter !== null))) return 'rateLimit';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'notFound';
  if (status === 409 || status === 422) return 'conflict';
  return 'server';
}

/** What the user reads in Settings for an error that needs them. Never includes the token. */
export function errorMessage(kind: SyncErrorKind): string {
  switch (kind) {
    case 'auth':
      return 'GitHub didn’t accept the token. It may have expired or been revoked. Paste a new one below. Your changes are safe on this device.';
    case 'forbidden':
      return 'The token can’t write to this repository. Give it Contents: Read and write on the data repo. Your changes are safe on this device.';
    case 'notFound':
      return 'Couldn’t find that repository. Check the owner and name, and that the token has access to it.';
    case 'invalid':
      return 'The data.json on GitHub isn’t a board this app can read, so it won’t be overwritten. Restore a good version from History, or fix the file.';
    case 'renew':
      return 'Your GitHub sign-in renews through the bridge on this Mac, which isn’t answering. Sync picks up again once it runs. Your changes are safe on this device.';
    case 'rateLimit':
    case 'server':
    case 'network':
    case 'conflict':
      return 'Sync will try again shortly. Your changes are safe on this device.';
  }
}

/** Errors that stop sync until the user acts. The rest retry quietly. */
export const needsUser = (kind: SyncErrorKind) => kind === 'auth' || kind === 'forbidden' || kind === 'notFound' || kind === 'invalid';

export function commitMessage(deviceName: string, now: Date): string {
  return `sync: ${deviceName} ${now.toISOString()}`;
}

/** §2.3: a saved token is only ever shown as its last four characters. */
export function maskToken(token: string): string {
  return `••••${token.slice(-4)}`;
}

/** D-07: a per-device default name like "Mac · Safari", from the user agent. */
export function defaultDeviceName(ua: string): string {
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'Device';
  const browser = /\bProjectBoardMac\//.test(ua) ? 'Mac app' : /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${browser}`;
}

export interface SyncSnapshot {
  enabled: boolean;
  phase: 'idle' | 'syncing';
  /** Local changes since the last successful push (D-43). */
  pending: number;
  online: boolean;
  error: SyncErrorKind | null;
  lastSyncedAt: string | null;
  /** Waiting on the connect choice. */
  choosing: boolean;
}

export type IndicatorState = 'local' | 'synced' | 'syncing' | 'pending' | 'error';

const changes = (n: number) => `${n} change${n === 1 ? '' : 's'} waiting`;

/** The header dot's label inside Settings, where "open Settings" would point at the panel it's already in. */
export const settingsSyncLine = (label: string): string => label.replace(/ · open Settings$/, '');

/** The header dot (§2.2, D-48). Quiet retries read as "waiting", never as an error. */
export function syncIndicator(s: SyncSnapshot, now: Date): { state: IndicatorState; label: string } {
  if (!s.enabled) return { state: 'local', label: 'Saved on this device · Sync is off' };
  if (s.error && needsUser(s.error)) return { state: 'error', label: 'Sync error · open Settings' };
  if (s.choosing) return { state: 'error', label: 'Sync needs a choice · open Settings' };
  if (s.phase === 'syncing') return { state: 'syncing', label: 'Syncing…' };
  if (!s.online) return { state: 'pending', label: s.pending > 0 ? `Offline · ${changes(s.pending)}` : 'Offline' };
  if (s.error === 'renew') return { state: 'pending', label: s.pending > 0 ? `${changes(s.pending)} · sign-in needs the bridge` : 'Sign-in needs the bridge to renew' };
  if (s.pending > 0 || s.error) return { state: 'pending', label: s.pending > 0 ? changes(s.pending) : 'Sync will retry shortly' };
  if (!s.lastSyncedAt) return { state: 'syncing', label: 'Syncing…' };
  const ago = formatLastEdited(s.lastSyncedAt, now);
  const when = ago === 'Edited just now' ? 'just now' : ago.endsWith(' ago') ? ago : `on ${formatShortDate(s.lastSyncedAt, now)}`;
  return { state: 'synced', label: `Synced ${when}` };
}
