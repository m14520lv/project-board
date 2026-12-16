import * as z from 'zod/mini';

/**
 * §18.9 "Sync {service} now": the bridge's `POST /chat/refresh` runs a chat check at once (or joins the one already
 * running) and answers when it finished, or `running: true` after its own wait. Its answer is untrusted input.
 */

/** Between asks while the bridge still says `running`. Each ask itself waits up to 45 s on the bridge. */
export const CHAT_SYNC_POLL_MS = 3000;
/** Asks before the app stops waiting: a few minutes in all. The bridge finishes on its own either way. */
export const CHAT_SYNC_MAX_ASKS = 5;
/** How long the result of a sync stays in the status line before the quiet "Checked … ago" returns. */
export const CHAT_SYNC_SHOWN_MS = 10 * 60_000;

const ISOTime = z.iso.datetime({ offset: true });

const ChatRefreshSchema = z.object({
  accepted: z.boolean(),
  running: z.boolean(),
  finishedAt: z.catch(z.nullish(ISOTime), null),
  outcome: z.catch(z.nullish(z.string().check(z.maxLength(40))), null),
  added: z.catch(z.nullish(z.number().check(z.int(), z.minimum(0), z.maximum(10_000))), null),
});

export interface ChatRefresh {
  /** False when a check finished moments ago: the answer is that check's result, and none was started. */
  accepted: boolean;
  /** Still checking after the bridge's wait; ask again. */
  running: boolean;
  finishedAt: string | null;
  /** `ok`, or why the check didn't finish (`needs_network`, `rate_limited`, `needs_connect`, …). */
  outcome: string | null;
  /** New open to-dos the check found. */
  added: number | null;
}

export function readChatRefresh(raw: unknown): ChatRefresh | null {
  const r = ChatRefreshSchema.safeParse(raw);
  if (!r.success) return null;
  const { accepted, running, finishedAt, outcome, added } = r.data;
  return { accepted, running, finishedAt: finishedAt ? new Date(finishedAt).toISOString() : null, outcome: outcome ?? null, added: added ?? null };
}

/** Why a sync didn't finish. `needs_network` shows the feature's own off-network line instead of one of these. */
export type ChatSyncFailure = 'needs_network' | 'rate_limited' | 'offline' | 'timeout' | 'error';

export type ChatSync =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'checked'; at: number; added: number }
  | { phase: 'failed'; at: number; reason: ChatSyncFailure };

/** Outcomes that are about access: the next read says so (Connect chat, sign in), so the sync line says nothing. */
const ACCESS = new Set(['needs_connect', 'needs_login', 'no_signin']);

/** The bridge's final answer → what the status line shows. */
export function syncResult(r: ChatRefresh, now: number): ChatSync {
  if (r.running) return { phase: 'failed', at: now, reason: 'timeout' };
  if (r.outcome === 'ok') {
    const finished = r.finishedAt ? Date.parse(r.finishedAt) : now;
    return { phase: 'checked', at: Math.min(finished, now), added: r.added ?? 0 };
  }
  if (r.outcome !== null && ACCESS.has(r.outcome)) return { phase: 'idle' };
  if (r.outcome === 'needs_network' || r.outcome === 'rate_limited') return { phase: 'failed', at: now, reason: r.outcome };
  return { phase: 'failed', at: now, reason: 'error' };
}

/** "just now", "4m ago", "2h ago", "Dec 3". */
export function checkedAgo(at: number, now: Date): string {
  const ms = Math.max(0, now.getTime() - at);
  if (ms < 60_000) return 'just now';
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ago`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)}h ago`;
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const FAILED: Record<Exclude<ChatSyncFailure, 'needs_network'>, (service: string) => string> = {
  rate_limited: (service) => `${service} asked to wait a moment. It checks again on its own.`,
  offline: () => 'Couldn’t reach the bridge on your Mac.',
  timeout: (service) => `Still checking ${service}. New to-dos show up when it’s done.`,
  error: (service) => `Couldn’t check ${service} just now. It checks again on its own.`,
};

/**
 * The status line during and shortly after a sync: "Checking Slack…", "Checked just now · 2 new", or why it didn't
 * finish. Null when there's nothing to say, and for `needs_network`, whose line comes from the network check.
 */
export function chatSyncText(sync: ChatSync, service: string, now: Date): string | null {
  if (sync.phase === 'checking') return `Checking ${service}…`;
  if (sync.phase === 'idle' || now.getTime() - sync.at >= CHAT_SYNC_SHOWN_MS) return null;
  if (sync.phase === 'checked') return `Checked ${checkedAgo(sync.at, now)} · ${sync.added > 0 ? `${sync.added} new` : 'nothing new'}`;
  return sync.reason === 'needs_network' ? null : FAILED[sync.reason](service);
}

/** The quiet line otherwise: when the bridge last checked, "Checked Slack 4m ago". */
export const chatCheckedText = (fetchedAt: string, service: string, now: Date) => `Checked ${service} ${checkedAgo(Date.parse(fetchedAt), now)}`;
