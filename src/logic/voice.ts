import * as z from 'zod/mini';
import { leads, rankCards } from './chatMatch';
import { insertItems, newItem } from './editor';
import { addNote } from './notes';
import { createProject, liveProjects } from './ops';
import type { PlanContext } from './plan';
import { findInbox, INBOX_ID, INBOX_TITLE } from './quickAdd';
import { setDue, setRepeat } from './schedule';
import { MAX_NOTE_LENGTH, RepeatSchema, type BoardData, type Project } from './schema';

/**
 * Voice actions (§20): the Mac app records, the bridge transcribes and turns the words into proposed actions
 * (`POST /voice/intent`), and the board applies the ones that live on it: to-dos, notes, and status drafts. Slack
 * messages are the Mac app's, which sends only after a confirm; the board never sends them. Everything here is pure.
 */

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const text = (max: number) => z.pipe(z.pipe(z.string(), z.transform(oneLine)), z.string().check(z.minLength(1), z.maxLength(max)));
const Id = z.string().check(z.minLength(1), z.maxLength(200));
const MAX_TODO_LENGTH = 500;

const SlackTargetSchema = z.object({
  kind: z.enum(['user', 'users', 'channel']),
  ids: z.array(z.string().check(z.minLength(1), z.maxLength(40))).check(z.minLength(1), z.maxLength(20)),
  labels: z.array(z.string().check(z.maxLength(80))).check(z.maxLength(20)),
});

export const VoiceActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('slack_message'), to: SlackTargetSchema, text: text(4000) }),
  z.object({
    type: z.literal('todo'),
    cardId: z.nullable(Id),
    text: text(MAX_TODO_LENGTH),
    due: z.optional(z.nullable(z.iso.date())),
    repeat: z.optional(z.nullable(RepeatSchema)),
  }),
  z.object({ type: z.literal('note'), cardId: z.nullable(Id), text: text(MAX_NOTE_LENGTH) }),
  z.object({ type: z.literal('status_draft'), cardId: Id }),
]);

export type VoiceAction = z.output<typeof VoiceActionSchema>;
export type TodoAction = Extract<VoiceAction, { type: 'todo' }>;
export type NoteAction = Extract<VoiceAction, { type: 'note' }>;

/** At most this many actions come from one recording. */
export const MAX_VOICE_ACTIONS = 10;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * One action, or null when it doesn't parse. The kind may come as `type` or `kind`; a missing `cardId` reads as none,
 * so the action goes to the best card or the Inbox.
 */
export function readAction(raw: unknown): VoiceAction | null {
  if (!isRecord(raw)) return null;
  const type = raw.type ?? raw.kind;
  const cardId = raw.cardId === undefined && (type === 'todo' || type === 'note') ? null : raw.cardId;
  const parsed = VoiceActionSchema.safeParse({ ...raw, type, cardId });
  return parsed.success ? parsed.data : null;
}

/** `POST /voice/intent`'s answer: every action that parses, in order. Anything else is dropped one by one. */
export function readIntent(raw: unknown): VoiceAction[] {
  const list = isRecord(raw) && Array.isArray(raw.actions) ? raw.actions : [];
  return list
    .map(readAction)
    .filter((a): a is VoiceAction => a !== null)
    .slice(0, MAX_VOICE_ACTIONS);
}

/** The cards the bridge may pick from: live ones, in board order, by id and title only. */
export function voiceCards(board: BoardData): { id: string; title: string }[] {
  return liveProjects(board).map((p) => ({ id: p.id, title: p.title.trim() || 'Untitled' }));
}

/**
 * A spoken card match goes on a card with at least one title or keyword word in common and 2 points ahead of the next
 * (the D-164 ranking, with a lower bar than chat's, since the toast names the card and Undo is one click).
 */
export const VOICE_CARD_MIN = 2;
export const VOICE_CARD_LEAD = 2;

/** The card a voice to-do or note belongs on: the one the bridge named if it's live, else a clear winner, else none. */
export function voiceCard(board: BoardData, cardId: string | null, words: string): Project | null {
  const live = liveProjects(board);
  const named = cardId ? live.find((p) => p.id === cardId) : undefined;
  if (named) return named;
  return leads(rankCards(live, { text: words }), VOICE_CARD_MIN, VOICE_CARD_LEAD);
}

export interface VoiceApplied {
  board: BoardData;
  projectId: string;
  /** The card's name as it was saved into, for the toast and the Mac app's confirmation. */
  where: string;
}

const cardName = (p: Project) => p.title.trim() || 'Untitled';

/** The matched card, or the Inbox (§10.1), made on first use with its fixed id. */
function target(board: BoardData, cardId: string | null, words: string, now: string, newId: string): { board: BoardData; project: Project } {
  const project = voiceCard(board, cardId, words) ?? findInbox(board);
  if (project) return { board, project };
  const id = board.projects.some((p) => p.id === INBOX_ID) ? newId : INBOX_ID;
  const next = createProject(board, id, now, INBOX_TITLE);
  return { board: next, project: next.projects.at(-1)! };
}

/**
 * Adds a voice to-do as a check item at the end of its card's open rows. A date before today becomes today, as for chat
 * to-dos; a repeat moves the date to the rule's first day (§5.7), from today when there's no date.
 */
export function applyVoiceTodo(board: BoardData, action: TodoAction, ctx: PlanContext, now: string, ids: { item: string; project: string }): VoiceApplied {
  const { board: withCard, project } = target(board, action.cardId, action.text, now, ids.project);
  let next = insertItems(withCard, project.id, null, [newItem(ids.item, 'check', action.text, 0, now)], now);
  if (action.due) next = setDue(next, project.id, [ids.item], action.due < ctx.today ? ctx.today : action.due, ctx, now);
  if (action.repeat) next = setRepeat(next, project.id, ids.item, action.repeat, ctx, now);
  return { board: next, projectId: project.id, where: cardName(project) };
}

export function applyVoiceNote(board: BoardData, action: NoteAction, now: string, ids: { note: string; project: string }): VoiceApplied {
  const { board: withCard, project } = target(board, action.cardId, action.text, now, ids.project);
  return { board: addNote(withCard, project.id, ids.note, action.text, 'voice', now), projectId: project.id, where: cardName(project) };
}

export type SpokenCommand = { kind: 'send' } | { kind: 'cancel' } | { kind: 'change_to'; name: string } | { kind: 'make_it'; text: string };

/**
 * What someone says to a proposed message: "send it", "cancel", "change to Sam", "make it see you at 3". Politeness and
 * trailing punctuation don't matter; anything else is null (not a command).
 */
export function parseSpokenCommand(transcript: string): SpokenCommand | null {
  const said = oneLine(transcript)
    .replace(/[.!?,;:]+$/, '')
    .replace(/^(?:okay|ok|yes|yeah|please)[,\s]+/i, '')
    .replace(/[,\s]+please$/i, '')
    .trim();
  const lower = said.toLowerCase();
  if (/^send(?: it)?(?: now)?$/.test(lower)) return { kind: 'send' };
  if (/^(?:cancel|discard)(?: it| that)?$/.test(lower)) return { kind: 'cancel' };
  const to = /^change (?:it )?to\s+@?(.+)$/i.exec(said);
  if (to) return { kind: 'change_to', name: to[1]! };
  const make = /^make it (?:say\s+)?(.+)$/i.exec(said);
  if (make) return { kind: 'make_it', text: make[1]! };
  return null;
}

/** Words as a person counts them: runs of letters or digits, so "—" or "…" alone isn't one. */
export function wordCount(textValue: string): number {
  return textValue.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const thousands = (n: number) => Math.round(n).toLocaleString('en-US');

/** "412,300 of 500,000 words left". Never below zero. */
export function formatQuota(used: number, limit: number): string {
  return `${thousands(Math.max(0, limit - used))} of ${thousands(limit)} words left`;
}
