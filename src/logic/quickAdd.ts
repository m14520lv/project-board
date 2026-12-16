import { insertItems, newItem } from './editor';
import { createProject, liveProjects } from './ops';
import type { PlanContext } from './plan';
import { applyTokenEffects } from './schedule';
import type { BoardData, Project } from './schema';
import { combineEffects, findTokens, stripTokens } from './tokens';

/**
 * Quick add (§10.1, D-181): one field on a phone, saved into a card or the Inbox. The Inbox is an ordinary card named
 * "Inbox", made on first use. Its id is fixed, so two phones making it offline end up with one Inbox after sync.
 */

export const INBOX_ID = 'inbox';
export const INBOX_TITLE = 'Inbox';

export type QuickWhen = 'today' | 'tomorrow' | null;

export interface QuickAddInput {
  text: string;
  /** A project id, or 'inbox'. A card deleted or archived meanwhile falls back to the Inbox. */
  target: string;
  when: QuickWhen;
}

/** The home-screen shortcut's address (`?add=1`). Returns the address without it, or null when it isn't there. */
export function takeAddParam(href: string): string | null {
  const url = new URL(href);
  if (url.searchParams.get('add') !== '1') return null;
  url.searchParams.delete('add');
  return url.toString();
}

const isInbox = (p: Project) => p.title.trim().toLowerCase() === INBOX_TITLE.toLowerCase();

/** The live Inbox: the one this feature made, else the first card someone named "Inbox". */
export function findInbox(board: BoardData): Project | undefined {
  const live = liveProjects(board);
  return live.find((p) => p.id === INBOX_ID) ?? live.find(isInbox);
}

/** The cards to choose from, most recently edited first, without the Inbox (it's always offered first). */
export function captureTargets(board: BoardData): Project[] {
  const inbox = findInbox(board);
  return liveProjects(board)
    .filter((p) => p !== inbox)
    .sort((a, b) => b.lastTouchedAt.localeCompare(a.lastTouchedAt) || a.order - b.order);
}

export interface QuickAddResult {
  board: BoardData;
  projectId: string;
  itemId: string;
  /** The card's name as it was saved into, for the toast. */
  where: string;
}

/**
 * Adds one check item at the end of the card's open rows. Inline tokens work as in a row (`!today`, `@fri`, §5.4); a
 * Today or Tomorrow choice wins over a typed one. Null when there's nothing to add.
 */
export function quickAdd(board: BoardData, input: QuickAddInput, ctx: PlanContext, now: string, ids: { item: string; project: string }): QuickAddResult | null {
  const tokens = findTokens(input.text, ctx);
  const text = stripTokens(input.text, tokens, input.text.length).text.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const effects = combineEffects(tokens);
  if (input.when) effects.plan = input.when;
  if (input.when === 'tomorrow') delete effects.priority;

  let next = board;
  let project = input.target === INBOX_ID ? undefined : liveProjects(board).find((p) => p.id === input.target);
  project ??= findInbox(board);
  if (!project) {
    const id = board.projects.some((p) => p.id === INBOX_ID) ? ids.project : INBOX_ID;
    next = createProject(board, id, now, INBOX_TITLE);
    project = next.projects.at(-1)!;
  }
  next = insertItems(next, project.id, null, [newItem(ids.item, 'check', '', 0, now)], now);
  next = applyTokenEffects(next, project.id, ids.item, text, effects, ctx, now);
  return { board: next, projectId: project.id, itemId: ids.item, where: project.title.trim() || 'Untitled' };
}
