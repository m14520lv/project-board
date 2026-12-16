import { describe, expect, it } from 'vitest';
import { CHAT_SYNC_SHOWN_MS, chatCheckedText, chatSyncText, checkedAgo, readChatRefresh, syncResult, type ChatRefresh } from './chatSync';

// Made-up bridge answers. Wed Dec 2 2026, 9:30 Pacific.
const NOW = new Date('2026-12-02T17:30:00Z');
const T = NOW.getTime();
const answer = (over: Record<string, unknown> = {}) => ({
  accepted: true,
  running: false,
  startedAt: '2026-12-02T17:29:40.000Z',
  finishedAt: '2026-12-02T17:29:55.000Z',
  outcome: 'ok',
  added: 2,
  fetchedAt: '2026-12-02T17:29:55.000Z',
  ...over,
});
const refresh = (over: Partial<ChatRefresh> = {}): ChatRefresh => ({ accepted: true, running: false, finishedAt: null, outcome: 'ok', added: 0, ...over });

describe('readChatRefresh', () => {
  it('reads a finished check, normalizing its time', () => {
    expect(readChatRefresh(answer({ finishedAt: '2026-12-02T09:29:55-08:00' }))).toEqual({ accepted: true, running: false, finishedAt: '2026-12-02T17:29:55.000Z', outcome: 'ok', added: 2 });
  });

  it('reads a running one and drops bad optional fields on their own', () => {
    expect(readChatRefresh({ accepted: true, running: true, finishedAt: null, outcome: null, added: null })).toEqual(refresh({ running: true, outcome: null, added: null }));
    expect(readChatRefresh({ accepted: false, running: false, finishedAt: 'soon', outcome: 'x'.repeat(41), added: -1 })).toEqual({ accepted: false, running: false, finishedAt: null, outcome: null, added: null });
    expect(readChatRefresh({ accepted: true, running: false })).toEqual(refresh({ outcome: null, added: null }));
  });

  it('rejects anything without the two flags', () => {
    for (const bad of [null, 'ok', [], {}, { accepted: 'yes', running: false }, { accepted: true }]) expect(readChatRefresh(bad)).toBeNull();
  });
});

describe('syncResult', () => {
  it('a finished check: when it finished (never later than now) and how many are new', () => {
    expect(syncResult(refresh({ finishedAt: '2026-12-02T17:29:55.000Z', added: 2 }), T)).toEqual({ phase: 'checked', at: T - 5000, added: 2 });
    expect(syncResult(refresh({ finishedAt: '2026-12-02T17:40:00.000Z' }), T)).toEqual({ phase: 'checked', at: T, added: 0 });
    expect(syncResult(refresh({ added: null }), T)).toEqual({ phase: 'checked', at: T, added: 0 });
    expect(syncResult(refresh({ accepted: false, added: 1 }), T)).toEqual({ phase: 'checked', at: T, added: 1 });
  });

  it('access problems say nothing here (the next read does); the network and rate limits say why; anything else is an error', () => {
    for (const outcome of ['needs_connect', 'needs_login', 'no_signin']) expect(syncResult(refresh({ outcome }), T)).toEqual({ phase: 'idle' });
    expect(syncResult(refresh({ outcome: 'needs_network' }), T)).toEqual({ phase: 'failed', at: T, reason: 'needs_network' });
    expect(syncResult(refresh({ outcome: 'rate_limited' }), T)).toEqual({ phase: 'failed', at: T, reason: 'rate_limited' });
    expect(syncResult(refresh({ outcome: 'internal' }), T)).toEqual({ phase: 'failed', at: T, reason: 'error' });
    expect(syncResult(refresh({ outcome: null }), T)).toEqual({ phase: 'failed', at: T, reason: 'error' });
    expect(syncResult(refresh({ running: true }), T)).toEqual({ phase: 'failed', at: T, reason: 'timeout' });
  });
});

describe('sync status text', () => {
  it('checking, then checked with how many are new', () => {
    expect(chatSyncText({ phase: 'checking' }, 'Slack', NOW)).toBe('Checking Slack…');
    expect(chatSyncText({ phase: 'checked', at: T - 5000, added: 2 }, 'Slack', NOW)).toBe('Checked just now · 2 new');
    expect(chatSyncText({ phase: 'checked', at: T - 4 * 60_000, added: 0 }, 'Slack', NOW)).toBe('Checked 4m ago · nothing new');
  });

  it('says why it did not finish, in words', () => {
    const failed = (reason: 'rate_limited' | 'offline' | 'timeout' | 'error' | 'needs_network') => chatSyncText({ phase: 'failed', at: T, reason }, 'Slack', NOW);
    expect(failed('rate_limited')).toBe('Slack asked to wait a moment. It checks again on its own.');
    expect(failed('offline')).toBe('Couldn’t reach the bridge on your Mac.');
    expect(failed('timeout')).toBe('Still checking Slack. New to-dos show up when it’s done.');
    expect(failed('error')).toBe('Couldn’t check Slack just now. It checks again on its own.');
    expect(failed('needs_network'), 'the off-network line comes from the network check').toBeNull();
  });

  it('goes quiet when idle and after a while', () => {
    expect(chatSyncText({ phase: 'idle' }, 'Slack', NOW)).toBeNull();
    expect(chatSyncText({ phase: 'checked', at: T - CHAT_SYNC_SHOWN_MS, added: 2 }, 'Slack', NOW)).toBeNull();
    expect(chatSyncText({ phase: 'failed', at: T - CHAT_SYNC_SHOWN_MS, reason: 'error' }, 'Slack', NOW)).toBeNull();
  });

  it('the quiet line says when the bridge last checked', () => {
    expect(checkedAgo(T - 30_000, NOW)).toBe('just now');
    expect(checkedAgo(T + 30_000, NOW)).toBe('just now');
    expect(checkedAgo(T - 2 * 3_600_000, NOW)).toBe('2h ago');
    expect(checkedAgo(T - 3 * 86_400_000, NOW)).toBe('Nov 29');
    expect(chatCheckedText('2026-12-02T17:26:00.000Z', 'Slack', NOW)).toBe('Checked Slack 4m ago');
  });
});
