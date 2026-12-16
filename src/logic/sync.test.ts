import { describe, expect, it } from 'vitest';
import { decodeBase64, encodeBase64 } from './base64';
import {
  classifyStatus,
  commitMessage,
  conflictBackoff,
  defaultDeviceName,
  errorMessage,
  maskToken,
  needsUser,
  rateLimitDelay,
  RETRY_DEFAULT_MS,
  RETRY_MAX_MS,
  RETRY_MIN_MS,
  settingsSyncLine,
  syncIndicator,
  type SyncErrorKind,
  type SyncSnapshot,
} from './sync';

const none = { retryAfter: null, remaining: null, reset: null };

describe('base64 (UTF-8 safe)', () => {
  it('round-trips non-Latin-1 text that plain btoa would throw on', () => {
    const text = '{"title":"Café → 日本 🌱"}';
    expect(() => btoa(text)).toThrow();
    const b64 = encodeBase64(text);
    expect(decodeBase64(b64)).toBe(text);
    expect(decodeBase64(`${b64.slice(0, 10)}\n${b64.slice(10)}\n`)).toBe(text);
  });

  it('handles text longer than one encoding chunk', () => {
    const text = 'é'.repeat(40_000);
    expect(decodeBase64(encodeBase64(text))).toBe(text);
  });

  it('rejects bytes that are not UTF-8', () => {
    expect(() => decodeBase64(btoa('\xff\xfe'))).toThrow();
  });
});

describe('sync timing and errors', () => {
  it('backs off 400 ms, 1.2 s, 3.6 s between conflict retries', () => {
    expect([0, 1, 2].map(conflictBackoff)).toEqual([400, 1200, 3600]);
  });

  it('derives the rate-limit delay from retry-after or x-ratelimit-reset, clamped', () => {
    const now = 1_000_000_000_000;
    expect(rateLimitDelay({ ...none, retryAfter: '30' }, now)).toBe(30_000);
    expect(rateLimitDelay({ ...none, retryAfter: '0' }, now)).toBe(RETRY_MIN_MS);
    expect(rateLimitDelay({ ...none, retryAfter: '99999' }, now)).toBe(RETRY_MAX_MS);
    expect(rateLimitDelay({ ...none, remaining: '0', reset: String((now + 120_000) / 1000) }, now)).toBe(120_000);
    expect(rateLimitDelay({ ...none, remaining: '5', reset: String(now / 1000) }, now)).toBe(RETRY_DEFAULT_MS);
    expect(rateLimitDelay({ ...none, retryAfter: 'soon' }, now)).toBe(RETRY_DEFAULT_MS);
    expect(rateLimitDelay(none, now)).toBe(RETRY_DEFAULT_MS);
  });

  it('classifies GitHub responses', () => {
    expect(classifyStatus(200, none)).toBeNull();
    expect(classifyStatus(201, none)).toBeNull();
    expect(classifyStatus(401, none)).toBe('auth');
    expect(classifyStatus(403, { ...none, remaining: '0' })).toBe('rateLimit');
    expect(classifyStatus(403, { ...none, retryAfter: '60' })).toBe('rateLimit');
    expect(classifyStatus(429, none)).toBe('rateLimit');
    expect(classifyStatus(403, none)).toBe('forbidden');
    expect(classifyStatus(404, none)).toBe('notFound');
    expect(classifyStatus(409, none)).toBe('conflict');
    expect(classifyStatus(422, none)).toBe('conflict');
    expect(classifyStatus(502, none)).toBe('server');
  });

  it('has a message for every error, and only some stop sync', () => {
    const kinds: SyncErrorKind[] = ['auth', 'forbidden', 'notFound', 'invalid', 'rateLimit', 'server', 'network', 'conflict', 'renew'];
    for (const k of kinds) expect(errorMessage(k).length).toBeGreaterThan(10);
    expect(kinds.filter(needsUser)).toEqual(['auth', 'forbidden', 'notFound', 'invalid']);
    expect(errorMessage('auth')).toMatch(/expired or been revoked/);
  });

  it('formats the commit message, masks the token, and names the device', () => {
    expect(commitMessage('Mac · Safari', new Date('2026-12-02T17:30:00.000Z'))).toBe('sync: Mac · Safari 2026-12-02T17:30:00.000Z');
    expect(maskToken('github_pat_ABCDEFGHwxyz')).toBe('••••wxyz');
    const cases: [string, string][] = [
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 'Mac · Safari'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', 'Mac · Chrome'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', 'iPhone · Safari'],
      ['Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1', 'iPad · Safari'],
      ['Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36', 'Android · Chrome'],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0', 'Windows · Edge'],
      ['Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0', 'Linux · Firefox'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Safari/605.1.15 ProjectBoardMac/1.0.0', 'Mac · Mac app'],
      ['curl/8.0', 'Device · Browser'],
    ];
    for (const [ua, name] of cases) expect(defaultDeviceName(ua)).toBe(name);
  });
});

describe('settingsSyncLine', () => {
  it('drops the pointer to Settings and keeps every other label', () => {
    expect(settingsSyncLine('Sync error · open Settings')).toBe('Sync error');
    expect(settingsSyncLine('Sync needs a choice · open Settings')).toBe('Sync needs a choice');
    expect(settingsSyncLine('Offline · 2 changes waiting')).toBe('Offline · 2 changes waiting');
  });
});

describe('syncIndicator (§2.2, D-48)', () => {
  const now = new Date('2026-12-02T17:30:00.000Z');
  const on: SyncSnapshot = { enabled: true, phase: 'idle', pending: 0, online: true, error: null, lastSyncedAt: '2026-12-02T17:28:00.000Z', choosing: false };

  it('covers every state with words, not just color', () => {
    expect(syncIndicator({ ...on, enabled: false }, now)).toEqual({ state: 'local', label: 'Saved on this device · Sync is off' });
    expect(syncIndicator({ ...on, error: 'auth' }, now)).toEqual({ state: 'error', label: 'Sync error · open Settings' });
    expect(syncIndicator({ ...on, choosing: true }, now).state).toBe('error');
    expect(syncIndicator({ ...on, phase: 'syncing' }, now).state).toBe('syncing');
    expect(syncIndicator({ ...on, online: false, pending: 2 }, now)).toEqual({ state: 'pending', label: 'Offline · 2 changes waiting' });
    expect(syncIndicator({ ...on, error: 'renew' }, now)).toEqual({ state: 'pending', label: 'Sign-in needs the bridge to renew' });
    expect(syncIndicator({ ...on, error: 'renew', pending: 1 }, now)).toEqual({ state: 'pending', label: '1 change waiting · sign-in needs the bridge' });
    expect(syncIndicator({ ...on, online: false }, now).label).toBe('Offline');
    expect(syncIndicator({ ...on, pending: 1 }, now)).toEqual({ state: 'pending', label: '1 change waiting' });
    expect(syncIndicator({ ...on, error: 'rateLimit' }, now)).toEqual({ state: 'pending', label: 'Sync will retry shortly' });
    expect(syncIndicator({ ...on, lastSyncedAt: null }, now).state).toBe('syncing');
    expect(syncIndicator(on, now)).toEqual({ state: 'synced', label: 'Synced 2m ago' });
    expect(syncIndicator({ ...on, lastSyncedAt: now.toISOString() }, now).label).toBe('Synced just now');
    expect(syncIndicator({ ...on, lastSyncedAt: '2026-11-20T17:30:00.000Z' }, now).label).toBe('Synced on Nov 20');
  });
});
