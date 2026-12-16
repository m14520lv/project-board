import { addDays, startOfWeek } from 'date-fns';
import { dayLoad, DAY_END_HOUR, formatMinutes, formatWhen, ITEM_MINUTES, matchedMeetings, matchProject, meetings } from './calendar';
import { chatDoneKey, chatDoneLabel, chatExpires, chatItemText, chatKey, chatSourceLabel, withoutLinks, type ChatCommitment } from './chat';
import { confidentCard, doneMatch, guessCard, rankCards } from './chatMatch';
import { insertItems, newItem, setDone } from './editor';
import { toISODate } from './format';
import { liveProjects } from './ops';
import { shortDay, tomorrowName, type PlanContext } from './plan';
import { railModel } from './rail';
import { setDue, type ItemRef } from './schedule';
import type { BoardData, CalendarEvent, Project, Settings, SuggestionKind, SuggestionSettings } from './schema';
import { fold } from './search';
import { statusOverdue } from './stale';
import { toLocalDay } from './workdays';

/**
 * §18.4 quiet suggestions. Each one is derived from the board and the calendar on every tick and never stored; only the
 * user's answers (dismissed, muted, kinds off) are. A card shows at most one; board-wide ones live in the rail.
 */

export type SuggestionAction =
  | { type: 'add'; projectId: string; text: string; plan: 'today' | 'tomorrow' }
  /** Turn a meeting's notes into items (AI), with a plain item as the fallback. */
  | { type: 'notes'; projectId: string; eventTitle: string }
  | { type: 'move'; refs: ItemRef[] }
  | { type: 'status'; projectId: string }
  | { type: 'digest' }
  | { type: 'match'; eventTitle: string }
  /** §18.9 a commitment from my own chat messages. With no project, the user picks one when adding. */
  | {
      type: 'chat';
      projectId: string | null;
      text: string;
      /** Any date, not just today or tomorrow (D-142). */
      due: string | null;
      permalink: string;
      /** The link's words: "From Slack thread in #launch-team". */
      source: string;
      /** The link's tooltip: what the thread is about, else the quote. */
      context: string | null;
      /** In the rail, the card "Add to {card}" offers first (D-164). */
      guessId: string | null;
    }
  /** §18.9 a to-do already on a card that a later message says is done. Checking it off is still the user's click. */
  | { type: 'chatDone'; projectId: string; itemId: string; itemText: string; permalink: string | null; source: string };

export interface Suggestion {
  /** Stable while the situation lasts, so a dismissal sticks. */
  key: string;
  kind: SuggestionKind;
  /** The card it belongs to; null for the rail. */
  projectId: string | null;
  text: string;
  detail: string;
  /** A line of its own under the detail: an unclear chat to-do's "Unclear · “will try it out”". */
  note?: string;
  action: SuggestionAction;
  /** When a dismissal can be forgotten: the situation is over by then. */
  expires: string;
}

export interface SuggestOptions {
  /** The bridge can reach the AI right now. */
  ai: boolean;
  /** §18.9 the last chat read on this device. */
  chat?: readonly ChatCommitment[];
  /** The chat service's name, as the bridge gives it. */
  chatService?: string | null;
}

/** Meetings this close are too late to prep for; follow-ups are offered for this long after one ends. */
export const PREP_LEAD_MIN = 15;
export const FOLLOWUP_WINDOW_MIN = 180;
/** The weekly digest shows up on the week's last workday from this hour. */
export const DIGEST_HOUR = 14;

const ms = (t: string) => new Date(t).getTime();
const iso = (t: number) => new Date(t).toISOString();
const DAY = 86_400_000;

export function isMuted(s: SuggestionSettings, now: Date): boolean {
  return !s.enabled || (s.mutedUntil !== null && ms(s.mutedUntil) > now.getTime());
}

/** True when the project already has a row about this meeting. Only matched meetings get here, so the title has words. */
function mentions(project: Project, title: string): boolean {
  const t = fold(title).trim();
  return project.items.some((i) => !i.deletedAt && fold(i.text).includes(t));
}

function prep(board: BoardData, ctx: PlanContext): Suggestion[] {
  const t = ctx.now.getTime();
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const { event, project } of matchedMeetings(board, ctx.now)) {
    if (!project || seen.has(project.id) || event.attendees < 2 || ms(event.start) - t < PREP_LEAD_MIN * 60_000) continue;
    seen.add(project.id);
    if (mentions(project, event.title)) continue;
    const day = toISODate(new Date(event.start));
    const morning = new Date(event.start).getHours() < 12;
    const plan = day === ctx.today || morning ? 'today' : 'tomorrow';
    out.push({
      key: `prep:${event.id}:${day}`,
      kind: 'prep',
      projectId: project.id,
      text: `Prep for ${event.title}`,
      detail: formatWhen(event.start, ctx.now),
      action: { type: 'add', projectId: project.id, text: `Prep for ${event.title}`, plan },
      expires: iso(ms(event.end) + DAY),
    });
  }
  return out;
}

function followup(board: BoardData, ctx: PlanContext, opts: SuggestOptions): Suggestion[] {
  const t = ctx.now.getTime();
  const projects = liveProjects(board);
  const out: Suggestion[] = [];
  for (const event of meetings(board)) {
    const ended = ms(event.end);
    if (ended > t || t - ended > FOLLOWUP_WINDOW_MIN * 60_000 || event.attendees < 2) continue;
    const project = matchProject(projects, event);
    if (!project || mentions(project, event.title)) continue;
    const text = `Follow-ups from ${event.title}`;
    out.push({
      key: `followup:${event.id}:${toISODate(new Date(event.start))}`,
      kind: 'followup',
      projectId: project.id,
      text: opts.ai ? `Turn ${event.title} notes into items` : text,
      detail: `Ended ${formatWhen(event.end, ctx.now).replace(/^Today /, '')}`,
      action: opts.ai ? { type: 'notes', projectId: project.id, eventTitle: event.title } : { type: 'add', projectId: project.id, text, plan: 'today' },
      expires: iso(ended + DAY),
    });
  }
  return out;
}

const doneSince = (p: Project, since: string) => p.items.filter((i) => !i.deletedAt && i.done && i.doneAt !== null && i.doneAt > since);

function status(board: BoardData, ctx: PlanContext, opts: SuggestOptions): Suggestion[] {
  if (!opts.ai) return [];
  const out: Suggestion[] = [];
  for (const p of liveProjects(board)) {
    if (!statusOverdue(p, ctx.now, board.settings)) continue;
    const done = doneSince(p, p.status.current?.createdAt ?? p.createdAt).length;
    if (done === 0) continue;
    out.push({
      key: `status:${p.id}:${p.status.current?.id ?? 'none'}`,
      kind: 'status',
      projectId: p.id,
      text: 'Draft a status from what got done',
      detail: `${done} done since the last status`,
      action: { type: 'status', projectId: p.id },
      expires: iso(ctx.now.getTime() + 14 * DAY),
    });
  }
  return out;
}

function overload(board: BoardData, ctx: PlanContext): Suggestion[] {
  if (ctx.now.getHours() >= DAY_END_HOUR) return [];
  const rail = railModel(board, ctx);
  const load = dayLoad(meetings(board), rail.left, ctx.now);
  if (load.overBy < ITEM_MINUTES) return [];
  const movable = rail.unnumbered.filter((r) => r.item.due === ctx.today);
  const n = Math.min(movable.length, Math.ceil(load.overBy / ITEM_MINUTES));
  if (n === 0) return [];
  const refs = movable.slice(-n).map((r) => ({ projectId: r.project.id, itemId: r.item.id }));
  return [
    {
      key: `overload:${ctx.today}`,
      kind: 'overload',
      projectId: null,
      text: `Full day: ${formatMinutes(load.meetingMinutes)} of meetings, ${load.items} items left`,
      detail: `Move ${n} unnumbered ${n === 1 ? 'item' : 'items'} to tomorrow`,
      action: { type: 'move', refs },
      expires: iso(ctx.now.getTime() + 2 * DAY),
    },
  ];
}

export function weekStart(day: Date | string): string {
  return toISODate(startOfWeek(toLocalDay(day), { weekStartsOn: 1 }));
}

export const lastWorkdayOfWeek = (ctx: PlanContext) => weekStart(ctx.next) !== weekStart(ctx.today);

function digest(board: BoardData, ctx: PlanContext): Suggestion[] {
  if (!lastWorkdayOfWeek(ctx) || ctx.now.getHours() < DIGEST_HOUR) return [];
  const since = toLocalDay(weekStart(ctx.today));
  since.setHours(0, 0, 0, 0);
  const projects = liveProjects(board).filter((p) => doneSince(p, since.toISOString()).length > 0);
  const done = projects.reduce((n, p) => n + doneSince(p, since.toISOString()).length, 0);
  if (done === 0) return [];
  return [
    {
      key: `digest:${weekStart(ctx.today)}`,
      kind: 'digest',
      projectId: null,
      text: `Your week: ${done} done across ${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`,
      detail: 'Open the wrap-up',
      action: { type: 'digest' },
      expires: iso(addDays(ctx.now, 7).getTime()),
    },
  ];
}

const askable = (e: CalendarEvent) => !e.recurring && e.attendees >= 3 && e.title.trim() !== '';

function match(board: BoardData, ctx: PlanContext): Suggestion[] {
  if (liveProjects(board).length === 0) return [];
  const m = matchedMeetings(board, ctx.now).find(({ event, project }) => !project && askable(event) && ms(event.start) > ctx.now.getTime());
  if (!m) return [];
  return [
    {
      key: `match:${m.event.id}`,
      kind: 'match',
      projectId: null,
      text: `Which project is ${m.event.title} for?`,
      detail: formatWhen(m.event.start, ctx.now),
      action: { type: 'match', eventTitle: m.event.title },
      expires: iso(ms(m.event.end) + DAY),
    },
  ];
}

export interface ChatTarget {
  project: Project | null;
  /** With no card for sure, the likeliest one, offered first in the rail. */
  guess: Project | null;
  /** The item's date: the meeting's day, else the commitment's own date. Never before today. */
  due: string | null;
  meeting: { title: string; start: string | null } | null;
}

/**
 * Where a chat commitment goes (§18.9): the card its meeting matches (the synced calendar's title wins over the
 * bridge's copy), else the card its own words and topics match (D-120's matching), else a clear winner of the word
 * ranking (D-164), else none, with the ranking's top card as the rail's guess.
 */
export function chatTarget(board: BoardData, c: ChatCommitment, ctx: PlanContext): ChatTarget {
  const projects = liveProjects(board);
  const event = c.eventId ? board.calendar?.events.find((e) => e.id === c.eventId) : undefined;
  const title = event?.title.trim() || c.eventTitle;
  const meeting = title ? { title, start: event?.start ?? c.eventStart ?? null } : null;
  const ranked = rankCards(projects, c);
  const project = (meeting && matchProject(projects, meeting)) || matchProject(projects, { title: [c.text, ...(c.topics ?? [])].join(' ') }) || confidentCard(ranked);
  const date = meeting?.start ? toISODate(new Date(meeting.start)) : (c.due ?? null);
  return { project, guess: project ? null : guessCard(ranked), due: date !== null && date < ctx.today ? ctx.today : date, meeting };
}

/** "Today", "Tomorrow" (or "Mon"), "Fri", "Dec 18". */
export function dayWord(day: string, ctx: PlanContext): string {
  if (day === ctx.today) return 'Today';
  if (day === ctx.next) return tomorrowName(ctx);
  return shortDay(day, ctx);
}

/** Keeps "Today 11:00 AM" on one line when the detail wraps. */
const together = (t: string) => t.replace(/ /g, '\u00a0');

/** "before Pricing review, Today 11:00 AM", "before Pricing review, due Fri", "Due today", or nothing. */
function chatDetail(meeting: ChatTarget['meeting'], due: string | null, ctx: PlanContext): string {
  const day = due ? dayWord(due, ctx) : null;
  const word = day === 'Today' || day === 'Tomorrow' ? day.toLowerCase() : day;
  if (meeting?.start) return `before ${meeting.title}, ${together(formatWhen(meeting.start, ctx.now))}`;
  if (meeting) return word ? `before ${meeting.title}, ${together(`due ${word}`)}` : `before ${meeting.title}`;
  return word ? together(`Due ${word}`) : '';
}

/** The longest quote an unclear suggestion's detail shows; the full one is the link's tooltip. */
export const UNCLEAR_QUOTE_MAX = 90;

/** "Unclear · “will try it out”": a commitment the bridge couldn't name, recognizable by my own words. */
export function unclearNote(quote: string): string {
  const clipped = quote.length > UNCLEAR_QUOTE_MAX ? `${quote.slice(0, UNCLEAR_QUOTE_MAX - 1).replace(/\s+\S*$/, '')}…` : quote;
  return `Unclear · “${clipped}”`;
}

/** True once the message's link is in a live item anywhere, so an added commitment never comes back. */
const added = (board: BoardData, permalink: string) =>
  liveProjects(board).some((p) => p.items.some((i) => !i.deletedAt && i.text.includes(permalink)));

/** "Looks done — Send the pricing deck" on the item's card, for a resolved to-do that's still open on the board. */
function chatDone(board: BoardData, c: ChatCommitment, service: string | null): Suggestion | null {
  const hit = doneMatch(board, c);
  if (!hit) return null;
  const words = withoutLinks(hit.item.text);
  const itemText = words.length > 80 ? `${words.slice(0, 79).replace(/\s+\S*$/, '')}…` : words || c.text;
  return {
    key: chatDoneKey(c.id),
    kind: 'chat',
    projectId: hit.project.id,
    text: `Looks done — ${itemText}`,
    detail: '',
    action: { type: 'chatDone', projectId: hit.project.id, itemId: hit.item.id, itemText, permalink: c.resolvedPermalink ?? null, source: chatDoneLabel(service) },
    expires: chatExpires(c),
  };
}

function chat(board: BoardData, ctx: PlanContext, list: readonly ChatCommitment[], service: string | null): Suggestion[] {
  const out: Suggestion[] = [];
  for (const c of list) {
    // A resolved one is never offered to add; if it's on a card already, it only asks to check it off.
    if (c.status === 'resolved') {
      const done = chatDone(board, c, service);
      if (done) out.push(done);
      continue;
    }
    if (added(board, c.permalink)) continue;
    const { project, guess, due, meeting } = chatTarget(board, c, ctx);
    const projectId = project?.id ?? null;
    const quote = c.sourceSnippet ? `“${c.sourceSnippet}”` : null;
    out.push({
      key: chatKey(c.id),
      kind: 'chat',
      projectId,
      text: c.text,
      detail: chatDetail(meeting, due, ctx),
      // readChat keeps a vague one only with its quote.
      ...(c.vague && c.sourceSnippet ? { note: unclearNote(c.sourceSnippet) } : {}),
      action: { type: 'chat', projectId, text: c.text, due, permalink: c.permalink, source: chatSourceLabel(service, c), context: c.context || quote, guessId: guess?.id ?? null },
      expires: chatExpires(c),
    });
  }
  return out;
}

/**
 * Add on a chat suggestion: one checkbox row with the message link in its text, dated, plus the dismissal, in one
 * step, so Undo brings the suggestion back. Never called without the user's click.
 */
export function addChatItem(
  board: BoardData,
  s: Pick<Suggestion, 'key' | 'expires'>,
  a: Extract<SuggestionAction, { type: 'chat' }>,
  projectId: string,
  id: string,
  ctx: PlanContext,
  now: string,
): BoardData {
  const row = newItem(id, 'check', chatItemText(a.text, a.permalink), 0, now);
  const inserted = insertItems(board, projectId, null, [row], now);
  if (inserted === board) return board;
  const dated = a.due ? setDue(inserted, projectId, [id], a.due, ctx, now) : inserted;
  return dismissSuggestion(dated, s, new Date(now));
}

/** Mark done on a "Looks done" suggestion: checks the item off and records the answer, in one step for Undo. */
export function markChatDone(board: BoardData, s: Pick<Suggestion, 'key' | 'expires'>, a: Extract<SuggestionAction, { type: 'chatDone' }>, now: string): BoardData {
  const checked = setDone(board, a.projectId, [a.itemId], true, now);
  if (checked === board) return board;
  return dismissSuggestion(checked, s, new Date(now));
}

/** Every live suggestion, minus muted kinds and dismissed keys. Card ones come first, in board order. */
export function suggestions(board: BoardData, ctx: PlanContext, opts: SuggestOptions): Suggestion[] {
  const s = board.settings.suggestions;
  if (isMuted(s, ctx.now)) return [];
  const t = ctx.now.getTime();
  const calendar = board.settings.calendar && board.calendar !== null;
  const all = [
    ...(calendar ? [...prep(board, ctx), ...followup(board, ctx, opts)] : []),
    ...(board.settings.chat ? chat(board, ctx, opts.chat ?? [], opts.chatService ?? null) : []),
    ...status(board, ctx, opts),
    ...(calendar ? [...overload(board, ctx), ...match(board, ctx)] : []),
    ...digest(board, ctx),
  ];
  return all.filter((x) => !s.off.includes(x.kind) && !(s.dismissed[x.key] && ms(s.dismissed[x.key]!) > t));
}

const CARD_ORDER: SuggestionKind[] = ['followup', 'chat', 'prep', 'status'];

/** At most this many cards show a suggestion at once, so the board never fills up with them. */
export const MAX_CARD_SUGGESTIONS = 2;

/**
 * A fresh follow-up beats a chat to-do, which beats prep, which beats a status draft; within a kind, the sooner one (its
 * meeting ends first).
 */
/** A to-do already done in chat says something about the board as it is, so it goes before new ones. */
const doneFirst = (x: Suggestion) => (x.action?.type === 'chatDone' ? 0 : 1);
const rank = (a: Suggestion, b: Suggestion) =>
  CARD_ORDER.indexOf(a.kind) - CARD_ORDER.indexOf(b.kind) || doneFirst(a) - doneFirst(b) || ms(a.expires) - ms(b.expires) || (a.key < b.key ? -1 : 1);

/** Each card's best suggestion, kept for only the MAX_CARD_SUGGESTIONS most pressing cards. */
export function cardSuggestions(list: readonly Suggestion[]): Map<string, Suggestion> {
  const best = new Map<string, Suggestion>();
  for (const x of list) {
    if (x.projectId === null || !CARD_ORDER.includes(x.kind)) continue;
    const cur = best.get(x.projectId);
    if (!cur || rank(x, cur) < 0) best.set(x.projectId, x);
  }
  return new Map([...best.values()].sort(rank).slice(0, MAX_CARD_SUGGESTIONS).map((x) => [x.projectId!, x]));
}

export function cardSuggestion(list: readonly Suggestion[], projectId: string): Suggestion | null {
  return cardSuggestions(list).get(projectId) ?? null;
}

export const railSuggestions = (list: readonly Suggestion[]) => list.filter((x) => x.projectId === null);

/** Expired dismissals are dropped whenever the settings are written, so the map stays small. */
function pruned(dismissed: Record<string, string>, now: Date): Record<string, string> {
  return Object.fromEntries(Object.entries(dismissed).filter(([, until]) => ms(until) > now.getTime()));
}

function withSuggestions(board: BoardData, next: SuggestionSettings, now: Date): BoardData {
  const settings: Settings = { ...board.settings, suggestions: { ...next, dismissed: pruned(next.dismissed, now) }, updatedAt: now.toISOString() };
  return { ...board, settings };
}

export function dismissSuggestion(board: BoardData, x: Pick<Suggestion, 'key' | 'expires'>, now: Date): BoardData {
  const s = board.settings.suggestions;
  return withSuggestions(board, { ...s, dismissed: { ...s.dismissed, [x.key]: x.expires } }, now);
}

/** "Mute for 1 hour", "Mute for today" (until just before midnight). */
export function muteUntil(choice: 'hour' | 'today', now: Date): string {
  if (choice === 'hour') return iso(now.getTime() + 3_600_000);
  const end = new Date(now);
  end.setHours(23, 59, 0, 0);
  return end.toISOString();
}

export function setMuted(board: BoardData, until: string | null, now: Date): BoardData {
  return withSuggestions(board, { ...board.settings.suggestions, mutedUntil: until }, now);
}

export function setSuggestionsEnabled(board: BoardData, enabled: boolean, now: Date): BoardData {
  return withSuggestions(board, { ...board.settings.suggestions, enabled, mutedUntil: enabled ? null : board.settings.suggestions.mutedUntil }, now);
}

export function setKindOff(board: BoardData, kind: SuggestionKind, off: boolean, now: Date): BoardData {
  const s = board.settings.suggestions;
  const rest = s.off.filter((k) => k !== kind);
  return withSuggestions(board, { ...s, off: off ? [...rest, kind] : rest }, now);
}

export const SUGGESTION_LABELS: Record<SuggestionKind, string> = {
  prep: 'Prep before meetings',
  followup: 'Follow-ups after meetings',
  chat: 'To-dos from chat',
  overload: 'Full-day warnings',
  status: 'Status drafts',
  digest: 'Friday wrap-up',
  match: 'Matching meetings to projects',
};
