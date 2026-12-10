import { z } from 'zod';

/**
 * §18.9 chat to-dos: what the bridge's `GET /chat/commitments` answers, read as untrusted input. The bridge finds
 * commitments in my own sent messages, plus messages I marked with a reaction. The app only proposes them (D-141, D-142).
 */

/** The contract's version. The app sends it as `?v=` and reads only answers that carry it. */
export const CHAT_API_VERSION = 1;
/** How far back the app asks. A dismissal outlives this window, so nothing comes back once dismissed. */
export const CHAT_LOOKBACK_DAYS = 14;
/** Found commitments below this confidence are dropped; reacted ones are always kept. */
export const CHAT_MIN_CONFIDENCE = 0.6;
export const MAX_CHAT_COMMITMENTS = 50;

const DAY = 86_400_000;
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const ISOTime = z.iso.datetime({ offset: true });

const text = (max: number, min = 0) => z.string().transform(oneLine).pipe(z.string().min(min).max(max));

/** One commitment, contract v1. Optional fields may be absent or null. */
export const ChatCommitmentSchema = z.object({
  /** Stable across reads: the same message always gives the same id (e.g. a hash of channel and message time). */
  id: z.string().min(1).max(100),
  /** The proposed to-do, in my words. */
  text: text(200, 1),
  /** Only https links are ever rendered. */
  permalink: z.url({ protocol: /^https$/ }).max(2000),
  /** When the message was sent (from its timestamp). */
  sentAt: ISOTime,
  /** `sent`: found in a message I sent. `reacted`: a message I marked with the agreed reaction. */
  source: z.enum(['sent', 'reacted']),
  /** Any later date is fine, not just today or tomorrow. */
  due: z.iso.date().nullish(),
  /** The meeting it's due before, when the message says so: the calendar event's id from `GET /calendar/events`. */
  eventId: z.string().min(1).max(200).nullish(),
  eventTitle: text(200, 1).nullish(),
  eventStart: ISOTime.nullish(),
  /** A channel's name without "#", or null for direct messages. */
  channelName: text(80, 1).nullish(),
  /** A short quote, if the bridge has one at hand. It stores no message text, so this is often absent. */
  sourceSnippet: text(280).nullish(),
  /** How sure the detection is, 0 to 1. Absent means sure. */
  confidence: z.number().min(0).max(1).nullish(),
});

export const ChatResponseSchema = z.object({
  version: z.literal(CHAT_API_VERSION),
  commitments: z.array(z.unknown()),
  fetchedAt: ISOTime,
});

export type ChatCommitment = z.output<typeof ChatCommitmentSchema>;

export interface ChatRead {
  commitments: ChatCommitment[];
  fetchedAt: string;
}

/** The `since` the app asks with: the start of the lookback window. */
export function chatSince(now: Date): string {
  return new Date(now.getTime() - CHAT_LOOKBACK_DAYS * DAY).toISOString();
}

/**
 * Untrusted bridge answer → commitments. Null when the envelope or its version is wrong. Invalid, duplicate,
 * out-of-window, and low-confidence entries are dropped; the newest MAX_CHAT_COMMITMENTS are kept, newest first.
 */
export function readChat(raw: unknown, now: Date): ChatRead | null {
  const envelope = ChatResponseSchema.safeParse(raw);
  if (!envelope.success) return null;
  const since = Date.parse(chatSince(now));
  const until = now.getTime() + DAY;
  const seen = new Set<string>();
  const out: ChatCommitment[] = [];
  for (const r of envelope.data.commitments) {
    const parsed = ChatCommitmentSchema.safeParse(r);
    if (!parsed.success) continue;
    const c = parsed.data;
    const sent = Date.parse(c.sentAt);
    if (seen.has(c.id) || sent < since || sent > until) continue;
    if (c.source === 'sent' && c.confidence != null && c.confidence < CHAT_MIN_CONFIDENCE) continue;
    seen.add(c.id);
    out.push(c);
  }
  out.sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt) || (a.id < b.id ? -1 : 1));
  return { commitments: out.slice(0, MAX_CHAT_COMMITMENTS), fetchedAt: new Date(envelope.data.fetchedAt).toISOString() };
}

/** The dismissal key. Ids are at most 100 characters, so this fits the 120-character key limit. */
export const chatKey = (id: string) => `chat:${id}`;

/** A dismissal lasts until the bridge can no longer return the message, plus a day. */
export const chatExpires = (c: Pick<ChatCommitment, 'sentAt'>) => new Date(Date.parse(c.sentAt) + (CHAT_LOOKBACK_DAYS + 1) * DAY).toISOString();

/** The added item keeps the message link in its text, as plain text. */
export const chatItemText = (text: string, permalink: string) => `${text} · ${permalink}`;

/** "#launch-team" for a channel; nothing for a direct message. */
export const channelLabel = (name: string | null | undefined) => (name ? `#${name.replace(/^#+/, '')}` : null);

/** The href for "Open message": https only, or nothing. */
export function safePermalink(url: string): string | null {
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}
