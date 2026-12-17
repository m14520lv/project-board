import * as z from 'zod/mini';
import { clock } from './calendar';
import { checkedAgo } from './chatSync';

/**
 * §18.9 chat privacy (D-183): what the bridge leaves out of chat to-dos, the pause, the channel picker's list, and what
 * the last run read. The bridge's config is the one source of truth; the app holds these answers in memory only and
 * never saves or syncs them, so channel names never reach the board, storage, or GitHub. All answers are untrusted.
 */

export type PauseChoice = '1h' | 'tomorrow' | 'indefinite';
export const PAUSE_CHOICES: readonly PauseChoice[] = ['1h', 'tomorrow', 'indefinite'];
export const PAUSE_LABELS: Record<PauseChoice, string> = { '1h': 'For 1 hour', tomorrow: 'Until tomorrow', indefinite: 'Until I turn it back on' };

/** Channels one person can leave out, as the bridge allows. */
export const MAX_EXCLUDED = 200;
/** Channels the picker lists at most. */
export const MAX_CHANNELS = 500;

const ISOTime = z.iso.datetime({ offset: true });
const Id = z.string().check(z.regex(/^[CG][A-Z0-9]{2,31}$/));
const Name = z.pipe(z.pipe(z.string(), z.transform((s) => s.replace(/\s+/g, ' ').trim())), z.string().check(z.minLength(1), z.maxLength(80)));
const Count = z.catch(z.number().check(z.int(), z.minimum(0), z.maximum(1_000_000)), 0);

const PauseSchema = z.nullable(z.object({ until: z.nullable(ISOTime) }));

/** While paused: `until` is when it resumes on its own, or null for "until I turn it back on". */
export interface ChatPause {
  until: string | null;
}

export function readPause(raw: unknown): ChatPause | null {
  const r = PauseSchema.safeParse(raw ?? null);
  return r.success && r.data ? { until: r.data.until ? new Date(r.data.until).toISOString() : null } : null;
}

const PrivacySchema = z.object({
  readable: z.catch(z.boolean(), true),
  excludeDms: z.boolean(),
  excludeGroupDms: z.boolean(),
  excludePrivate: z.boolean(),
  channels: z.array(z.object({ id: Id, name: z.catch(z.nullable(Name), null) })).check(z.maxLength(MAX_EXCLUDED)),
  pause: z.catch(z.unknown(), null),
  dropped: z.catch(z.optional(Count), undefined),
});

export interface ChatPrivacy {
  /** False when the bridge's own settings don't parse: it reads nothing until they're saved again. */
  readable: boolean;
  excludeDms: boolean;
  excludeGroupDms: boolean;
  excludePrivate: boolean;
  /** Left-out channels. `name` is null until the bridge has seen it (it never asks Slack about a left-out channel). */
  channels: { id: string; name: string | null }[];
  pause: ChatPause | null;
  /** After a save: how many cached to-dos it dropped. */
  dropped?: number;
}

export function readPrivacy(raw: unknown): ChatPrivacy | null {
  const r = PrivacySchema.safeParse(raw);
  if (!r.success) return null;
  const { readable, excludeDms, excludeGroupDms, excludePrivate, channels, pause, dropped } = r.data;
  return { readable, excludeDms, excludeGroupDms, excludePrivate, channels, pause: readPause(pause), ...(dropped === undefined ? {} : { dropped }) };
}

/** What `PUT /chat/privacy` takes: ids only. */
export interface ChatPrivacyChange {
  excludeDms: boolean;
  excludeGroupDms: boolean;
  excludePrivate: boolean;
  channels: string[];
}

export const privacyChange = (p: ChatPrivacy): ChatPrivacyChange => ({
  excludeDms: p.excludeDms,
  excludeGroupDms: p.excludeGroupDms,
  excludePrivate: p.excludePrivate,
  channels: p.channels.map((c) => c.id),
});

/** One channel more or less left out. The name is kept so the list can show it before the bridge answers. */
export function toggleChannel(p: ChatPrivacy, channel: { id: string; name: string }, leaveOut: boolean): ChatPrivacy {
  const rest = p.channels.filter((c) => c.id !== channel.id);
  return { ...p, channels: leaveOut ? [...rest, { id: channel.id, name: channel.name }] : rest };
}

const ChannelsSchema = z.object({
  channels: z.array(z.object({ id: Id, name: Name, private: z.catch(z.nullable(z.boolean()), null), excluded: z.catch(z.boolean(), false) })).check(z.maxLength(MAX_CHANNELS)),
  paused: z.catch(z.boolean(), false),
});

export interface ChatChannel {
  id: string;
  name: string;
  /** null: the bridge hasn't looked it up. */
  private: boolean | null;
  excluded: boolean;
}

export function readChannels(raw: unknown): { channels: ChatChannel[]; paused: boolean } | null {
  const r = ChannelsSchema.safeParse(raw);
  return r.success ? r.data : null;
}

/** The picker's search: every word must start a word of the name ("eng w" finds #eng-web). Sorted by name. */
export function filterChannels(channels: readonly ChatChannel[], query: string): ChatChannel[] {
  const words = query.toLowerCase().replace(/^#/, '').split(/[\s#]+/).filter(Boolean);
  const parts = (name: string) => name.toLowerCase().split(/[-_.\s]+/);
  return channels
    .filter((c) => words.every((w) => c.name.toLowerCase().startsWith(w) || parts(c.name).some((p) => p.startsWith(w))))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const Tally = z.catch(z.object({ conversations: Count, messages: Count }), { conversations: 0, messages: 0 });

const AuditSchema = z.object({
  run: z.nullable(
    z.object({
      finishedAt: ISOTime,
      outcome: z.catch(z.string().check(z.maxLength(40)), 'error'),
      read: z.object({ channel: Tally, private: Tally, dm: Tally, group: Tally }),
      channels: z.catch(z.array(Name).check(z.maxLength(MAX_CHANNELS)), []),
      leftOut: Tally,
      toModel: Count,
      contextReads: Count,
    }),
  ),
});

export type ConversationType = 'channel' | 'private' | 'dm' | 'group';
export interface ChatAudit {
  finishedAt: string;
  outcome: string;
  read: Record<ConversationType, { conversations: number; messages: number }>;
  channels: string[];
  leftOut: { conversations: number; messages: number };
  toModel: number;
  contextReads: number;
}

/** `GET /chat/audit` → the last run, or null when there's none yet (or the answer doesn't parse: undefined). */
export function readAudit(raw: unknown): ChatAudit | null | undefined {
  const r = AuditSchema.safeParse(raw);
  return r.success ? r.data.run : undefined;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const TYPE_LABELS: Record<ConversationType, string> = { channel: 'Channels', private: 'Private channels', dm: 'DMs', group: 'Group DMs' };
const TYPES: readonly ConversationType[] = ['channel', 'private', 'dm', 'group'];

/** "What it read": one line per conversation type it read, then what it left out and what went to the AI. No text. */
export function auditLines(a: ChatAudit): string[] {
  const lines = TYPES.filter((t) => a.read[t].messages > 0).map(
    (t) => `${TYPE_LABELS[t]}: ${plural(a.read[t].messages, 'message')} in ${plural(a.read[t].conversations, 'conversation')}`,
  );
  if (!lines.length) lines.push('No new messages.');
  if (a.leftOut.messages > 0) lines.push(`Left out: ${plural(a.leftOut.messages, 'message')} in ${plural(a.leftOut.conversations, 'conversation')}`);
  lines.push(`Sent to the AI: ${plural(a.toModel, 'message')}${a.contextReads > 0 ? `, with ${plural(a.contextReads, 'context read')}` : ''}`);
  return lines;
}

/** "Last check 4m ago", like the row's "Checked Slack 4m ago", plus why it stopped when it didn't finish. */
export const auditHeading = (a: ChatAudit, now: Date) => `Last check ${checkedAgo(Date.parse(a.finishedAt), now)}${a.outcome === 'ok' ? '' : ` · didn’t finish (${a.outcome.replace(/_/g, ' ')})`}`;

/** The Chat to-dos row while paused, in gray: "Paused until 9:30 AM.", "Paused until tomorrow, 8:00 AM.". */
export function pausedText(pause: ChatPause, now: Date): string {
  if (!pause.until) return 'Paused until you turn it back on.';
  const until = new Date(pause.until);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(until) - day(now)) / 86_400_000);
  if (days <= 0) return `Paused until ${clock(pause.until)}.`;
  if (days === 1) return `Paused until tomorrow, ${clock(pause.until)}.`;
  return `Paused until ${until.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${clock(pause.until)}.`;
}

/** The Privacy button's hint: "Reads all your conversations." or "Leaves out DMs and 2 channels." */
export function privacySummary(p: ChatPrivacy): string {
  if (!p.readable) return 'The bridge’s privacy settings can’t be read, so it reads nothing. Save them again.';
  const parts = [
    ...(p.excludeDms ? ['DMs'] : []),
    ...(p.excludeGroupDms ? ['group DMs'] : []),
    ...(p.excludePrivate ? ['private channels'] : []),
    ...(p.channels.length ? [plural(p.channels.length, 'channel')] : []),
  ];
  if (!parts.length) return 'Reads all your conversations.';
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `Leaves out ${list}.`;
}
