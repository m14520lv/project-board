import type { ChatCommitment } from './chat';
import { withoutLinks } from './chat';
import { liveNotes } from './notes';
import { liveProjects } from './ops';
import { effectivePlan, type PlanContext } from './plan';
import type { BoardData } from './schema';

/**
 * Asking the board by voice (§20.6): the Mac app sends a spoken question to the bridge (`POST /voice/ask`) with a
 * compact snapshot of the board, made here for that one request and never kept. The answer's references come back as
 * card and item ids, which the page turns into a jump. Everything here is pure.
 */

export const ASK_MAX_CARDS = 150;
export const ASK_MAX_ITEMS = 60;
export const ASK_MAX_NOTES = 5;
export const ASK_MAX_CHAT = 50;
export const ASK_LINE = 300;
/** The bridge refuses any other id, so a card or item with one is left out rather than failing the whole question. */
const SAFE_ID = /^[A-Za-z0-9_.:-]{1,80}$/;

export interface AskItem {
  id: string;
  text: string;
  due?: string;
  /** From the item's date (§6): overdue is the Address plan. */
  plan?: 'overdue' | 'today' | 'tomorrow';
}

export interface AskCard {
  id: string;
  title: string;
  status?: string;
  notes?: string[];
  items: AskItem[];
}

export interface AskChat {
  text: string;
  askedBy?: string;
  due?: string;
  channel?: string;
}

export interface BoardSnapshot {
  today: string;
  cards: AskCard[];
  chat: AskChat[];
}

const line = (text: string) => withoutLinks(text).slice(0, ASK_LINE);
const PLAN_WORD = { address: 'overdue', today: 'today', tomorrow: 'tomorrow' } as const;

/**
 * What a question can be answered from: live cards in board order with their status line, newest notes, and open rows
 * (with each check item's date and plan), and open chat to-dos with who asked. Done rows, archived cards, links, and
 * anything past the caps stay out.
 */
export function boardSnapshot(board: BoardData, ctx: PlanContext, chat: readonly ChatCommitment[]): BoardSnapshot {
  const cards: AskCard[] = [];
  for (const p of liveProjects(board)) {
    if (cards.length === ASK_MAX_CARDS) break;
    if (!SAFE_ID.test(p.id)) continue;
    const items: AskItem[] = [];
    for (const i of [...p.items].sort((a, b) => a.order - b.order)) {
      if (items.length === ASK_MAX_ITEMS) break;
      const text = line(i.text);
      if (i.done || i.deletedAt || !text || !SAFE_ID.test(i.id)) continue;
      const plan = effectivePlan(i, ctx).plan;
      items.push({ id: i.id, text, ...(i.kind === 'check' && i.due ? { due: i.due } : {}), ...(plan !== 'none' ? { plan: PLAN_WORD[plan] } : {}) });
    }
    const current = p.status.current;
    const status = current && !current.deletedAt && !current.archivedAt ? line(current.text) : '';
    const notes = liveNotes(p)
      .slice(0, ASK_MAX_NOTES)
      .map((n) => line(n.text))
      .filter(Boolean);
    cards.push({ id: p.id, title: line(p.title) || 'Untitled', ...(status ? { status } : {}), ...(notes.length ? { notes } : {}), items });
  }
  const todos: AskChat[] = chat
    .filter((c) => c.status === 'open')
    .slice(0, ASK_MAX_CHAT)
    .map((c) => ({ text: line(c.text), ...(c.askedBy ? { askedBy: c.askedBy } : {}), ...(c.due ? { due: c.due } : {}), ...(c.channelName ? { channel: c.channelName } : {}) }));
  return { today: ctx.today, cards, chat: todos };
}

export type AskJump = { projectId: string; itemId: string } | { projectId: string; part: 'title' };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * An answer's reference → where the board jumps: the item when it's still there and its card is open, else the card's
 * title. A card that's gone (or was never sent) is no jump at all.
 */
export function askJump(board: BoardData, raw: unknown): AskJump | null {
  if (!isRecord(raw) || typeof raw.cardId !== 'string') return null;
  const project = liveProjects(board).find((p) => p.id === raw.cardId);
  if (!project) return null;
  const item = typeof raw.itemId === 'string' ? project.items.find((i) => i.id === raw.itemId && !i.deletedAt) : undefined;
  if (item && !project.collapsed) return { projectId: project.id, itemId: item.id };
  return { projectId: project.id, part: 'title' };
}

// --- Dictating into a board field (§20.7) -----------------------------------------------------------------------

export const FIELD_KINDS = ['item', 'title', 'status', 'note', 'draft', 'search', 'quickadd', 'text'] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

/** What the page knows about the focused element, read from the DOM by the caller. */
export interface FieldFacts {
  tag: string;
  type: string;
  readOnly: boolean;
  disabled: boolean;
  /** `data-voice-field`: a kind, or `off` for a field voice must never type into. */
  voiceField: string | null;
  ariaLabel: string | null;
  placeholder: string | null;
  /** The name of the card the field is on, if it's on one. */
  card: string | null;
}

export interface BoardField {
  kind: FieldKind;
  label: string;
}

const TEXT_TYPES = new Set(['text', 'search', '']);
const BASE_LABEL: Record<Exclude<FieldKind, 'text'>, string> = {
  item: 'Item',
  title: 'Card title',
  status: 'Status',
  note: 'Note',
  draft: 'Update draft',
  search: 'Search',
  quickadd: 'Quick add',
};
const ON_A_CARD = new Set<FieldKind>(['item', 'title', 'status', 'note', 'draft']);
const MAX_LABEL = 60;
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** A text field dictation may type into, with its kind and a short label ("Item on Pricing launch"), or null. */
export function boardField(f: FieldFacts): BoardField | null {
  const tag = f.tag.toLowerCase();
  if (tag !== 'textarea' && !(tag === 'input' && TEXT_TYPES.has(f.type.toLowerCase()))) return null;
  if (f.readOnly || f.disabled || f.voiceField === 'off') return null;
  const kind: FieldKind = (FIELD_KINDS as readonly string[]).includes(f.voiceField ?? '') ? (f.voiceField as FieldKind) : 'text';
  const own = (f.ariaLabel ?? '').trim() || (f.placeholder ?? '').trim();
  const base = kind === 'text' ? clip(own || 'Text field', 40) : BASE_LABEL[kind];
  const card = f.card?.trim();
  return { kind, label: clip(card && ON_A_CARD.has(kind) ? `${base} on ${card}` : base, MAX_LABEL) };
}

/**
 * Dictated words as they go in at the caret: one line, cut to what the field takes, with a space before them after a
 * word and after them before one, so "Book|room" takes "the demo" as "Book the demo room".
 */
export function dictationInsert(before: string, after: string, text: string, room: number): string {
  const words = text.replace(/\s+/g, ' ').trim();
  if (!words) return '';
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && /^[\p{L}\p{N}]/u.test(after) ? ' ' : '';
  const full = `${lead}${words}${trail}`;
  return room >= 0 && full.length > room ? full.slice(0, room) : full;
}
