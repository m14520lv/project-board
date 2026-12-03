import { sortItems } from './items';
import { orderBetween } from './order';
import type { BoardData, Item, ItemKind, Project } from './schema';

/** Pure item-editor operations (§5.4). Untouched items keep their reference, so history.ts diffs only what changed. */

export const MAX_INDENT = 2;
type Indent = Item['indent'];

export function newItem(id: string, kind: ItemKind, text: string, indent: Indent, now: string): Item {
  return {
    id,
    kind,
    text,
    indent,
    order: 0,
    done: false,
    doneAt: null,
    due: null,
    plannedFor: null,
    autoPlanDismissed: false,
    priority: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** Rows in reading order: open rows by `order`, then done rows newest first. Archived rows are not part of the document. */
export function documentRows(project: Project, now: Date, archiveAfterDays: number): Item[] {
  const { open, done } = sortItems(project.items, now, archiveAfterDays);
  return [...open, ...done];
}

const openRows = (items: readonly Item[]) =>
  items.filter((i) => !i.deletedAt && !i.done).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

/**
 * Applies `fn` to the live items of one project. `touch` marks a content edit (§5.2: lastTouchedAt), which item reorders
 * are not. The project's own updatedAt stays, as with status edits (D-08).
 */
function editItems(
  board: BoardData,
  projectId: string,
  now: string,
  touch: boolean,
  fn: (items: Item[]) => Item[],
): BoardData {
  let changed = false;
  const projects = board.projects.map((p) => {
    if (p.id !== projectId || p.deletedAt) return p;
    const items = fn(p.items);
    if (items.length === p.items.length && items.every((it, i) => it === p.items[i])) return p;
    changed = true;
    return touch ? { ...p, items, lastTouchedAt: now } : { ...p, items };
  });
  return changed ? { ...board, projects } : board;
}

/** Maps the listed live items; returning the same object leaves an item untouched. */
function mapSome(board: BoardData, projectId: string, ids: readonly string[], now: string, touch: boolean, fn: (it: Item) => Item) {
  const wanted = new Set(ids);
  return editItems(board, projectId, now, touch, (items) =>
    items.map((it) => {
      if (!wanted.has(it.id) || it.deletedAt) return it;
      const next = fn(it);
      return next === it ? it : { ...next, updatedAt: now };
    }),
  );
}

/** An order just after `afterId` among open rows, or at the end of them (also when `afterId` is done or missing). */
function orderAfterRow(items: readonly Item[], afterId: string | null): number {
  const open = openRows(items);
  const i = afterId === null ? -1 : open.findIndex((it) => it.id === afterId);
  if (i === -1) return orderBetween(open.at(-1)?.order ?? null, null);
  return orderBetween(open[i]!.order, open[i + 1]?.order ?? null);
}

/** Inserts rows (in this order) after `afterId`. Each new row is a content edit. */
export function insertItems(board: BoardData, projectId: string, afterId: string | null, rows: readonly Item[], now: string): BoardData {
  if (rows.length === 0) return board;
  return editItems(board, projectId, now, true, (items) => {
    const out = [...items];
    let after = afterId;
    for (const row of rows) {
      const placed = { ...row, order: orderAfterRow(out, after) };
      out.push(placed);
      after = placed.id;
    }
    return out;
  });
}

export function editText(board: BoardData, projectId: string, id: string, text: string, now: string): BoardData {
  return mapSome(board, projectId, [id], now, true, (it) => (it.text === text ? it : { ...it, text }));
}

/** Enter (§5.4): the text after the caret (and any selected text is dropped) moves to a new row of the same kind below. */
export function splitItem(
  board: BoardData,
  projectId: string,
  id: string,
  start: number,
  end: number,
  newId: string,
  now: string,
): BoardData {
  const item = findItem(board, projectId, id);
  if (!item) return board;
  const head = item.text.slice(0, start);
  const tail = item.text.slice(end);
  const next = editText(board, projectId, id, head, now);
  return insertItems(next, projectId, id, [newItem(newId, item.kind, tail, item.indent, now)], now);
}

export function findItem(board: BoardData, projectId: string, id: string): Item | undefined {
  return board.projects.find((p) => p.id === projectId)?.items.find((i) => i.id === id && !i.deletedAt);
}

/** Only check rows can be done, planned, due, or prioritized (§3), so leaving `check` clears those fields. */
function withKind(it: Item, kind: ItemKind): Item {
  if (it.kind === kind) return it;
  if (kind === 'check') return { ...it, kind };
  return { ...it, kind, done: false, doneAt: null, due: null, plannedFor: null, priority: null };
}

export function setKind(board: BoardData, projectId: string, ids: readonly string[], kind: ItemKind, now: string): BoardData {
  return mapSome(board, projectId, ids, now, true, (it) => withKind(it, kind));
}

/** ⇧⌘L / ⌥L: every row becomes a bullet when all of them are checks, otherwise they all become checks. */
export function toggleCheckBullet(board: BoardData, projectId: string, ids: readonly string[], now: string): BoardData {
  const rows = ids.map((id) => findItem(board, projectId, id)).filter((i) => i !== undefined);
  if (rows.length === 0) return board;
  return setKind(board, projectId, ids, rows.every((r) => r.kind === 'check') ? 'bullet' : 'check', now);
}

export function indentItems(board: BoardData, projectId: string, ids: readonly string[], delta: 1 | -1, now: string): BoardData {
  return mapSome(board, projectId, ids, now, true, (it) => {
    const indent = Math.min(MAX_INDENT, Math.max(0, it.indent + delta)) as Indent;
    return indent === it.indent ? it : { ...it, indent };
  });
}

/** Deletion is a tombstone (§2.2). */
export function deleteItems(board: BoardData, projectId: string, ids: readonly string[], now: string): BoardData {
  return mapSome(board, projectId, ids, now, true, (it) => ({ ...it, deletedAt: now }));
}

/** Backspace at the start of a row: its text joins the end of `intoId`, and the row goes away. */
export function mergeInto(board: BoardData, projectId: string, id: string, intoId: string, now: string): BoardData {
  const item = findItem(board, projectId, id);
  const into = findItem(board, projectId, intoId);
  if (!item || !into || item === into) return board;
  return deleteItems(editText(board, projectId, intoId, into.text + item.text, now), projectId, [id], now);
}

/**
 * ⌃⌘↑ / ⌃⌘↓: moves a block of open rows past its neighbour. Only the neighbour's order changes, and a reorder is not a
 * content edit (§5.2). Done rows sort by doneAt, so they don't move.
 */
export function moveItems(board: BoardData, projectId: string, ids: readonly string[], dir: -1 | 1, now: string): BoardData {
  const project = board.projects.find((p) => p.id === projectId);
  if (!project) return board;
  const open = openRows(project.items);
  const picked = new Set(ids);
  const idx = open.map((it, i) => (picked.has(it.id) ? i : -1)).filter((i) => i !== -1);
  if (idx.length === 0) return board;
  const first = idx[0]!;
  const last = idx.at(-1)!;
  const neighbour = open[dir === -1 ? first - 1 : last + 1];
  if (!neighbour) return board;
  const order =
    dir === -1
      ? orderBetween(open[last]!.order, open[last + 1]?.order ?? null)
      : orderBetween(open[first - 1]?.order ?? null, open[first]!.order);
  return mapSome(board, projectId, [neighbour.id], now, false, (it) => ({ ...it, order }));
}

/**
 * Checking (§5.4) stamps doneAt and clears the plan and priority; unchecking clears doneAt. `order` never changes, so an
 * uncheck returns the row to its old spot (D-24). Only check rows take part.
 */
export function setDone(board: BoardData, projectId: string, ids: readonly string[], done: boolean, now: string): BoardData {
  return mapSome(board, projectId, ids, now, true, (it) => {
    if (it.kind !== 'check' || it.done === done) return it;
    return done ? { ...it, done, doneAt: now, plannedFor: null, priority: null } : { ...it, done, doneAt: null };
  });
}

/**
 * ⌥T / ⌥M: plans open rows for `date`, or clears the plan when every one of them already has it. Planning a bullet or a
 * text row turns it into a check (§3).
 */
export function togglePlan(board: BoardData, projectId: string, ids: readonly string[], date: string, now: string): BoardData {
  const rows = ids.map((id) => findItem(board, projectId, id)).filter((i): i is Item => i !== undefined && !i.done);
  if (rows.length === 0) return board;
  const clear = rows.every((r) => r.plannedFor === date);
  const open = rows.map((r) => r.id);
  return mapSome(board, projectId, open, now, true, (it) =>
    clear ? { ...it, plannedFor: null } : it.plannedFor === date && it.kind === 'check' ? it : { ...withKind(it, 'check'), plannedFor: date },
  );
}

/** Pasted text as lines. One trailing line break, as most copies end with, doesn't make an extra row. */
export function pastedLines(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
}

/**
 * Pastes several lines into a row (§5.4): the first line joins the text before the selection, each later line becomes a
 * row of the same kind and indent, and the text after the selection ends the last row.
 */
export function pasteLines(
  board: BoardData,
  projectId: string,
  id: string,
  start: number,
  end: number,
  lines: readonly string[],
  newIds: readonly string[],
  now: string,
): BoardData {
  const item = findItem(board, projectId, id);
  if (!item || lines.length < 2 || newIds.length < lines.length - 1) return board;
  const head = item.text.slice(0, start);
  const tail = item.text.slice(end);
  const rows = lines.slice(1).map((line, i, rest) => newItem(newIds[i]!, item.kind, i === rest.length - 1 ? line + tail : line, item.indent, now));
  return insertItems(editText(board, projectId, id, head + lines[0], now), projectId, id, rows, now);
}

/** Silent markdown at the start of a row (§5.4): `[] ` or `[ ] ` makes a check, `- ` or `* ` a bullet. */
export function markdownKind(text: string): { kind: ItemKind; text: string } | null {
  const m = /^(\[ ?\]|[-*]) /.exec(text);
  if (!m) return null;
  return { kind: m[1]!.startsWith('[') ? 'check' : 'bullet', text: text.slice(m[0].length) };
}

/** Enter (§5.4, Apple Notes): an empty check or bullet row leaves the list by becoming text; otherwise the row splits. */
export function enterAction(item: Pick<Item, 'kind' | 'text'>): 'exit-list' | 'split' {
  return item.text === '' && item.kind !== 'text' ? 'exit-list' : 'split';
}

/**
 * Backspace with the caret at the start of a row (§5.4, D-29): an empty row is deleted, a marker is removed first, and a
 * text row merges into the row above (or does nothing at the top).
 */
export function backspaceAction(item: Pick<Item, 'kind' | 'text'>, hasPrevious: boolean): 'delete' | 'to-text' | 'merge' | 'none' {
  if (item.text === '') return 'delete';
  if (item.kind !== 'text') return 'to-text';
  return hasPrevious ? 'merge' : 'none';
}

/**
 * The check-and-sink hold (§5.4, D-70): while it lasts, rows keep the order they had when the first check landed, so
 * several quick checks sink together when it ends. Rows that appeared meanwhile sit after their natural predecessor.
 */
export function holdOrder<T extends { id: string }>(rows: readonly T[], held: readonly string[] | null): T[] {
  if (!held) return [...rows];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = held.map((id) => byId.get(id)).filter((r) => r !== undefined);
  const placed = new Set(out.map((r) => r.id));
  rows.forEach((r, i) => {
    if (placed.has(r.id)) return;
    const before = rows.slice(0, i).findLast((p) => placed.has(p.id));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, r);
    placed.add(r.id);
  });
  return out;
}

/**
 * Manual plan pill text (§6, D-14). M4 replaces this with `effectivePlan` (due dates and ADDRESS); until then a plan
 * that isn't today or the next workday shows nothing.
 */
export function planPillLabel(
  item: Pick<Item, 'plannedFor' | 'done'>,
  today: string,
  nextWorkday: string,
  nextWorkdayName: string | null,
): { plan: 'today' | 'tomorrow'; label: string } | null {
  if (item.done || item.plannedFor === null) return null;
  if (item.plannedFor === today) return { plan: 'today', label: 'Do today' };
  if (item.plannedFor === nextWorkday) return { plan: 'tomorrow', label: nextWorkdayName ? `Do ${nextWorkdayName}` : 'Do tomorrow' };
  return null;
}

/** Contiguous ids between two rows of `rows`, inclusive, in reading order. */
export function rangeIds(rows: readonly Pick<Item, 'id'>[], a: string, b: string): string[] {
  const i = rows.findIndex((r) => r.id === a);
  const j = rows.findIndex((r) => r.id === b);
  if (i === -1 || j === -1) return [];
  const [lo, hi] = i <= j ? [i, j] : [j, i];
  return rows.slice(lo, hi + 1).map((r) => r.id);
}

/** Copy and cut write selected rows as plain lines (one per row, no markers). */
export function rowsAsText(rows: readonly Pick<Item, 'text'>[]): string {
  return rows.map((r) => r.text).join('\n');
}

/**
 * Undo grouping for typing (D-68): keystrokes in one row merge into one step until a pause, a switch between inserting
 * and deleting, or the start of a new word (a non-space typed right after a space).
 */
export function typingGroup(rowId: string, inputType: string, data: string | null, charBefore: string, word: number): { key: string; word: number } {
  const deleting = inputType.startsWith('delete');
  const startsWord = !deleting && data !== null && /^\S/.test(data) && /\s/.test(charBefore);
  const nextWord = startsWord ? word + 1 : word;
  return { key: `${rowId}:${deleting ? 'del' : 'ins'}:${nextWord}`, word: nextWord };
}
