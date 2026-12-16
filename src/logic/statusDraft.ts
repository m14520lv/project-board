import * as z from 'zod/mini';
import { MAX_STATUS_CHARS } from './ai';
import { withoutLinks, type ChatCommitment } from './chat';
import { doneMatch } from './chatMatch';
import { formatShortDate, toISODate } from './format';
import { cleanStatusText } from './ops';
import type { PlanContext } from './plan';
import type { BoardData, Item, Project } from './schema';
import { flattenStatus } from './status';
import { chatTarget } from './suggest';

/**
 * §18.6 Draft my update (D-176): what a linked card sends the bridge's `POST /assist/status-draft`, and how its answer
 * is read. Only this card's own words go, only for this request: its title, the last update the item got, the items
 * checked off since then, the open ones with their dates, and the ids of chat to-dos already resolved for it (the
 * bridge holds their text). Item links never leave the device.
 */

export type DraftLength = 'short' | 'normal';
export const DRAFT_LENGTHS: readonly DraftLength[] = ['short', 'normal'];
/** With nothing sent to the item yet, the draft looks back this far, like chat to-dos do. */
export const DRAFT_LOOKBACK_DAYS = 14;
export const MAX_DRAFT_DONE = 25;
export const MAX_DRAFT_NEXT = 12;
export const MAX_DRAFT_CHAT = 10;
export const MAX_DRAFT_ITEM_CHARS = 300;
export const MAX_DRAFT_TITLE_CHARS = 200;
export const MAX_DRAFT_PREVIOUS_CHARS = 1000;

const DAY = 86_400_000;

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

export interface LastUpdate {
  at: string;
  text: string;
}

/**
 * The newest update the linked item has from this card's history: one of mine that was posted (at its `sentAt`) or an
 * import (at its `createdAt`). Updates deleted from the item, and tombstones, don't count.
 */
export function lastUpdate(project: Project): LastUpdate | null {
  let last: LastUpdate | null = null;
  for (const e of flattenStatus(project.status)) {
    if (e.deletedAt || e.externalDeletedAt) continue;
    const at = e.sentAt ?? (e.source === 'tracker' ? e.createdAt : null);
    if (at && (!last || at > last.at)) last = { at, text: e.text };
  }
  return last;
}

/** Where "done since the last update" starts: that update, else DRAFT_LOOKBACK_DAYS ago. */
export function draftSince(project: Project, now: Date): string {
  return lastUpdate(project)?.at ?? new Date(now.getTime() - DRAFT_LOOKBACK_DAYS * DAY).toISOString();
}

/** An item's words without its links, clipped; empty when only a link was there. */
const words = (i: Item) => clip(withoutLinks(i.text), MAX_DRAFT_ITEM_CHARS);
const live = (p: Project) => p.items.filter((i) => !i.deletedAt && i.kind === 'check');

export interface DraftItem {
  text: string;
  /** `YYYY-MM-DD`: the day it was checked off (done) or is due (next). */
  date: string | null;
}

/** Checkboxes ticked after `since`, archived ones included, newest first. */
export function doneSince(project: Project, since: string): DraftItem[] {
  return live(project)
    .filter((i) => i.done && i.doneAt !== null && i.doneAt > since)
    .sort((a, b) => b.doneAt!.localeCompare(a.doneAt!))
    .map((i) => ({ text: words(i), date: toISODate(new Date(i.doneAt!)) }))
    .filter((i) => i.text)
    .slice(0, MAX_DRAFT_DONE);
}

/** Open checkboxes, the dated ones first (soonest first), then numbered, then the card's own order. */
export function nextUp(project: Project): DraftItem[] {
  const rank = (i: Item) => [i.due ?? '9999-99-99', i.priority ?? Number.MAX_SAFE_INTEGER, i.order] as const;
  return live(project)
    .filter((i) => !i.done)
    .sort((a, b) => {
      const [ad, ap, ao] = rank(a);
      const [bd, bp, bo] = rank(b);
      return ad.localeCompare(bd) || ap - bp || ao - bo;
    })
    .map((i) => ({ text: words(i), date: i.due }))
    .filter((i) => i.text)
    .slice(0, MAX_DRAFT_NEXT);
}

/**
 * Chat to-dos resolved after `since` that belong to this card: an item here holds its link, it's the open item a done
 * message matched (§18.9), or the card the to-do itself points to (D-164). Matching stays on the device; only ids go.
 */
export function draftChatIds(board: BoardData, project: Project, list: readonly ChatCommitment[], ctx: PlanContext, since: string): string[] {
  const out: string[] = [];
  for (const c of list) {
    if (c.status !== 'resolved' || (c.resolvedAt ?? c.sentAt) <= since) continue;
    const here =
      project.items.some((i) => !i.deletedAt && i.text.includes(c.permalink)) ||
      doneMatch(board, c)?.project.id === project.id ||
      chatTarget(board, c, ctx).project?.id === project.id;
    if (here) out.push(c.id);
    if (out.length === MAX_DRAFT_CHAT) break;
  }
  return out;
}

export interface StatusDraftRequest {
  v: 1;
  title: string;
  length: DraftLength;
  /** The person's local date, for "by Fri". */
  today: string;
  since: string;
  /** The item's last update, for voice and so the draft doesn't repeat it. */
  lastUpdate: string | null;
  done: DraftItem[];
  next: DraftItem[];
  chatIds: string[];
}

/** The request body. `chat` is this device's in-memory commitments, or null when Chat to-dos is off. */
export function statusDraftRequest(board: BoardData, project: Project, ctx: PlanContext, length: DraftLength, chat: readonly ChatCommitment[] | null): StatusDraftRequest {
  const since = draftSince(project, ctx.now);
  const last = lastUpdate(project);
  return {
    v: 1,
    title: clip(cleanStatusText(project.title) || 'Untitled', MAX_DRAFT_TITLE_CHARS),
    length,
    today: ctx.today,
    since,
    lastUpdate: last ? clip(cleanStatusText(last.text), MAX_DRAFT_PREVIOUS_CHARS) : null,
    done: doneSince(project, since),
    next: nextUp(project),
    chatIds: chat ? draftChatIds(board, project, chat, ctx, since) : [],
  };
}

const DraftAnswer = z.object({
  draft: z.string(),
  /** How many of the chat ids the bridge found and used. */
  chat: z.catch(z.optional(z.number().check(z.int(), z.minimum(0))), undefined),
});

export interface StatusDraft {
  text: string;
  chat: number;
}

/** The bridge's answer → one line of status text, or null when there's nothing usable. */
export function readStatusDraft(raw: unknown): StatusDraft | null {
  const r = DraftAnswer.safeParse(raw);
  if (!r.success) return null;
  const text = clip(cleanStatusText(r.data.draft), MAX_STATUS_CHARS);
  return text ? { text, chat: r.data.chat ?? 0 } : null;
}

/** The remembered length, per device; anything unknown is 'normal'. */
export function readDraftLength(raw: string | null): DraftLength {
  return raw === 'short' ? 'short' : 'normal';
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The gray line under the draft: what it was written from. */
export function draftBasis(req: Pick<StatusDraftRequest, 'since' | 'done' | 'next'>, chat: number, now: Date): string {
  const parts = [
    req.done.length ? count(req.done.length, 'item done', 'items done') : null,
    chat ? `${chat} done in chat` : null,
  ].filter((p): p is string => p !== null);
  const since = formatShortDate(req.since, now);
  if (parts.length) return `From ${parts.join(' and ')} since ${since}`;
  return req.next.length ? `Nothing checked off since ${since}; from what’s next` : `Nothing checked off since ${since}`;
}
