import * as z from 'zod/mini';
import { isActionable, todoVerdict } from './chatQuality';

/**
 * §18.9 chat to-dos: what the bridge's `GET /chat/commitments` answers, read as untrusted input. The bridge finds
 * commitments in my own sent messages, plus messages I marked with a reaction. The app only proposes them (D-141, D-142).
 */

/** The contract's version. The app asks with `?v=2` and still reads a v1 bridge's answers (D-164). */
export const CHAT_API_VERSION = 2;
export const CHAT_API_VERSIONS = [1, 2] as const;
/** How far back the app asks. A dismissal outlives this window, so nothing comes back once dismissed. */
export const CHAT_LOOKBACK_DAYS = 14;
/** Found commitments below this confidence are dropped; reacted ones are always kept. */
export const CHAT_MIN_CONFIDENCE = 0.6;
export const MAX_CHAT_COMMITMENTS = 50;

const DAY = 86_400_000;
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const ISOTime = z.iso.datetime({ offset: true });

const text = (max: number, min = 0) => z.pipe(z.pipe(z.string(), z.transform(oneLine)), z.string().check(z.minLength(min), z.maxLength(max)));
const HttpsUrl = () => z.url({ protocol: /^https$/ }).check(z.maxLength(2000));

/** One commitment, contract v1. Optional fields may be absent or null. */
export const ChatCommitmentSchema = z.object({
  /** Stable across reads: the same message always gives the same id (e.g. a hash of channel and message time). */
  id: z.string().check(z.minLength(1), z.maxLength(100)),
  /** The proposed to-do, in my words. */
  text: text(200, 1),
  /** Only https links are ever rendered. */
  permalink: HttpsUrl(),
  /** When the message was sent (from its timestamp). */
  sentAt: ISOTime,
  /** `sent`: found in a message I sent. `reacted`: a message I marked with the agreed reaction. */
  source: z.enum(['sent', 'reacted']),
  /** Any later date is fine, not just today or tomorrow. */
  due: z.nullish(z.iso.date()),
  /** The meeting it's due before, when the message says so: the calendar event's id from `GET /calendar/events`. */
  eventId: z.nullish(z.string().check(z.minLength(1), z.maxLength(200))),
  eventTitle: z.nullish(text(200, 1)),
  eventStart: z.nullish(ISOTime),
  /** A channel's name without "#", or null for direct messages. */
  channelName: z.nullish(text(80, 1)),
  /** The first name of who asked, when someone did. */
  askedBy: z.catch(z.nullish(text(40, 1)), null),
  /** A short quote, if the bridge has one at hand. It stores no message text, so this is often absent. */
  sourceSnippet: z.nullish(text(280)),
  /** How sure the detection is, 0 to 1. Absent means sure. */
  confidence: z.nullish(z.number().check(z.minimum(0), z.maximum(1))),
  /** v2: `resolved` once a later message of mine says it's done. A v1 answer is always open. */
  status: z.pipe(
    z.nullish(z.enum(['open', 'resolved'])),
    z.transform((s: 'open' | 'resolved' | null | undefined) => s ?? 'open'),
  ),
  /** v2: the later message that says it's done. */
  resolvedPermalink: z.catch(z.nullish(HttpsUrl()), null),
  resolvedAt: z.catch(z.nullish(ISOTime), null),
  /** v2: one sentence on what the thread is about. Decorative, so a bad one is dropped on its own. */
  context: z.catch(z.nullish(text(280, 1)), null),
  /** v2: words that say which project it belongs to, for picking a card. */
  topics: z.catch(z.nullish(z.array(text(40, 1)).check(z.maxLength(5))), null),
  /** v2: the message was a reply in a thread. */
  inThread: z.catch(z.nullish(z.boolean()), null),
  /**
   * v2: a real commitment the bridge couldn't name yet ("will try it out" with nothing around it). It comes with the
   * quote, which is what makes it recognizable, and is shown marked unclear. Absent means a specific to-do.
   */
  vague: z.pipe(
    z.catch(z.nullish(z.boolean()), null),
    z.transform((v: boolean | null | undefined) => v === true),
  ),
});

export const ChatResponseSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  commitments: z.array(z.unknown()),
  fetchedAt: ISOTime,
  /** v2: the chat service's product name, for "From {name} message". The app never names one itself. */
  serviceName: z.catch(z.nullish(text(40, 1)), null),
});

export type ChatCommitment = z.output<typeof ChatCommitmentSchema>;

export interface ChatRead {
  commitments: ChatCommitment[];
  fetchedAt: string;
  serviceName: string | null;
}

/** A `vague` entry worth showing: open, with its quote, and a commitment rather than small talk or done wording. */
function isUnclear(c: ChatCommitment): boolean {
  const verdict = todoVerdict(c.text);
  return c.status === 'open' && Boolean(c.sourceSnippet) && (verdict === 'ok' || verdict === 'unclear');
}

/** The `since` the app asks with: the start of the lookback window. */
export function chatSince(now: Date): string {
  return new Date(now.getTime() - CHAT_LOOKBACK_DAYS * DAY).toISOString();
}

/**
 * Untrusted bridge answer → commitments. Null when the envelope or its version is wrong. Invalid, duplicate,
 * out-of-window, low-confidence, and vague ("Try it out") entries are dropped, unless the bridge marked one `vague`
 * and sent its quote: then it's kept as an unclear suggestion, open only, whatever its confidence. Small talk,
 * questions, and done wording never are. The newest MAX_CHAT_COMMITMENTS are kept, newest first.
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
    if (c.vague ? !isUnclear(c) : (c.source === 'sent' && c.confidence != null && c.confidence < CHAT_MIN_CONFIDENCE) || !isActionable(c.text)) continue;
    seen.add(c.id);
    out.push(c);
  }
  out.sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt) || (a.id < b.id ? -1 : 1));
  // Resolved ones never crowd out open ones: each gets its own cap.
  const open = out.filter((c) => c.status === 'open').slice(0, MAX_CHAT_COMMITMENTS);
  const resolved = out.filter((c) => c.status === 'resolved').slice(0, MAX_CHAT_COMMITMENTS);
  return {
    commitments: [...open, ...resolved],
    fetchedAt: new Date(envelope.data.fetchedAt).toISOString(),
    serviceName: envelope.data.version === 2 ? (envelope.data.serviceName ?? null) : null,
  };
}

/** The dismissal key. Ids are at most 100 characters, so this fits the 120-character key limit. */
export const chatKey = (id: string) => `chat:${id}`;
/** The "Looks done" answer is its own key: adding the to-do earlier recorded `chat:{id}`. */
export const chatDoneKey = (id: string) => `chatdone:${id}`;

/** A dismissal lasts until the bridge can no longer return the message, plus a day. */
export const chatExpires = (c: Pick<ChatCommitment, 'sentAt'>) => new Date(Date.parse(c.sentAt) + (CHAT_LOOKBACK_DAYS + 1) * DAY).toISOString();

/** The added item keeps the message link in its text, as plain text. */
export const chatItemText = (text: string, permalink: string) => `${text} · ${permalink}`;

/** "#launch-team" for a channel; nothing for a direct message. */
export const channelLabel = (name: string | null | undefined) => (name ? `#${name.replace(/^#+/, '')}` : null);

/** "From Slack thread in #launch-team", "From Slack message": where it came from, named by the bridge, else "chat". */
export function chatSourceLabel(service: string | null | undefined, c: Pick<ChatCommitment, 'channelName' | 'inThread'>): string {
  const where = `From ${service || 'chat'} ${c.inThread ? 'thread' : 'message'}`;
  const channel = channelLabel(c.channelName);
  return channel ? `${where} in ${channel}` : where;
}

/** "You said so in Slack": the link to the message that says a to-do is done. */
export const chatDoneLabel = (service: string | null | undefined) => `You said so in ${service || 'chat'}`;

/** An item's words without the message links Add put there. */
export const withoutLinks = (text: string) =>
  text
    .replace(/\s*·?\s*https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The href for the source link: https only, or nothing. */
export function safePermalink(url: string): string | null {
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}
