import { editText, findItem, mapSome, withKind } from './editor';
import { liveProjects } from './ops';
import { duePlan, effectivePlan, isPrioritized, type PlanContext } from './plan';
import type { BoardData, Item } from './schema';

/** Plans, due dates, and priorities (§5.5, §6, §7). Untouched items keep their reference, as everywhere in logic/. */

export interface ItemRef {
  projectId: string;
  itemId: string;
}

/** A stored priority only counts while the item is Today or Address (§7, D-19), so other writes clear it. */
function settle(it: Item, ctx: PlanContext): Item {
  return it.priority !== null && !isPrioritized(effectivePlan(it, ctx).plan) ? { ...it, priority: null } : it;
}

/** Clearing a plan (§6): a due date that would plan the item again is dismissed until the due date changes. */
function unplanned(it: Item, ctx: PlanContext): Item {
  const dismiss = it.autoPlanDismissed || (it.due !== null && duePlan(it.due, ctx) !== 'none');
  return { ...it, plannedFor: null, priority: null, autoPlanDismissed: dismiss };
}

/** Planning a bullet or a text row turns it into a check (§3). Moving to tomorrow drops the priority. */
function planned(it: Item, date: string, ctx: PlanContext): Item {
  if (it.kind === 'check' && it.plannedFor === date) return it;
  return settle({ ...withKind(it, 'check'), plannedFor: date }, ctx);
}

const openRows = (board: BoardData, projectId: string, ids: readonly string[]) =>
  ids.map((id) => findItem(board, projectId, id)).filter((i): i is Item => i !== undefined && !i.done);

/**
 * ⌥T / ⌥M, the sun and sunrise actions: plans open rows for today or the next workday, or clears the plan when every row
 * already has it (manual or due-driven).
 */
export function togglePlan(
  board: BoardData,
  projectId: string,
  ids: readonly string[],
  target: 'today' | 'tomorrow',
  ctx: PlanContext,
  now: string,
): BoardData {
  const rows = openRows(board, projectId, ids);
  if (rows.length === 0) return board;
  const on = rows.every((r) => effectivePlan(r, ctx).plan === target);
  const date = target === 'today' ? ctx.today : ctx.next;
  return mapSome(board, projectId, rows.map((r) => r.id), now, true, (it) => (on ? unplanned(it, ctx) : planned(it, date, ctx)));
}

/** Plans rows for a day without toggling (inline tokens, the slash menu). */
export function planFor(board: BoardData, projectId: string, ids: readonly string[], target: 'today' | 'tomorrow', ctx: PlanContext, now: string) {
  const date = target === 'today' ? ctx.today : ctx.next;
  return mapSome(board, projectId, openRows(board, projectId, ids).map((r) => r.id), now, true, (it) => planned(it, date, ctx));
}

/** Clicking a pill removes whatever plan the row shows, manual or due-driven (§6). */
export function clearPlan(board: BoardData, projectId: string, ids: readonly string[], ctx: PlanContext, now: string): BoardData {
  const rows = openRows(board, projectId, ids).filter((r) => effectivePlan(r, ctx).plan !== 'none' || r.plannedFor !== null);
  return mapSome(board, projectId, rows.map((r) => r.id), now, true, (it) => unplanned(it, ctx));
}

/** Sets or clears the due date. A new date resets `autoPlanDismissed` (§6). */
export function setDue(
  board: BoardData,
  projectId: string,
  ids: readonly string[],
  due: string | null,
  ctx: PlanContext,
  now: string,
): BoardData {
  return mapSome(board, projectId, openRows(board, projectId, ids).map((r) => r.id), now, true, (it) =>
    it.kind === 'check' && it.due === due ? it : settle({ ...withKind(it, 'check'), due, autoPlanDismissed: false }, ctx),
  );
}

/**
 * Today and Address items with a stored number, in rank order: stored number, then board order (D-19). Only numbered
 * items are looked at, since every card reads this on each keystroke.
 */
export function numberedRefs(board: BoardData, ctx: PlanContext): ItemRef[] {
  const out: { projectId: string; item: Item; p: number }[] = [];
  liveProjects(board).forEach((project, p) => {
    for (const item of project.items) {
      if (item.priority !== null && isPrioritized(effectivePlan(item, ctx).plan)) out.push({ projectId: project.id, item, p });
    }
  });
  return out
    .sort((a, b) => a.item.priority! - b.item.priority! || a.p - b.p || a.item.order - b.item.order || a.item.id.localeCompare(b.item.id))
    .map(({ projectId, item }) => ({ projectId, itemId: item.id }));
}

/** Dense display ranks 1..n, by item id (§7). */
export function ranks(board: BoardData, ctx: PlanContext): Map<string, number> {
  return new Map(numberedRefs(board, ctx).map((r, i) => [r.itemId, i + 1]));
}

const sameRef = (a: ItemRef, b: ItemRef) => a.projectId === b.projectId && a.itemId === b.itemId;

/**
 * Badge picker, ⌥1–9, `!3`, rail drops (§7): puts the item at rank `n` and shifts the others, or clears its number. A
 * non-Today item becomes Do Today; Address stays Address (D-20). Leaving the rank it already shows changes nothing.
 */
export function setPriority(board: BoardData, ref: ItemRef, n: number | null, ctx: PlanContext, now: string): BoardData {
  const item = findItem(board, ref.projectId, ref.itemId);
  if (!item || item.done) return board;
  const plan = effectivePlan(item, ctx).plan;
  const list = numberedRefs(board, ctx);
  const current = list.findIndex((r) => sameRef(r, ref));
  if (n === null && current === -1) return board;
  const others = list.filter((r) => !sameRef(r, ref));
  const at = n === null ? -1 : Math.min(n, others.length + 1) - 1;
  if (at === current && isPrioritized(plan)) return board;

  let next = isPrioritized(plan) || n === null ? board : planFor(board, ref.projectId, [ref.itemId], 'today', ctx, now);
  const order = [...others];
  if (at !== -1) order.splice(at, 0, ref);
  const want = new Map(order.map((r, i) => [r.itemId, i + 1]));
  if (n === null) want.set(ref.itemId, 0);

  const byProject = new Map<string, string[]>();
  for (const r of [...order, ref]) byProject.set(r.projectId, [...(byProject.get(r.projectId) ?? []), r.itemId]);
  for (const [projectId, ids] of byProject) {
    next = mapSome(next, projectId, ids, now, projectId === ref.projectId, (it) => {
      const p = want.get(it.id) || null;
      return it.priority === p ? it : { ...it, priority: p };
    });
  }
  return next;
}

export interface TokenEffects {
  plan?: 'today' | 'tomorrow';
  priority?: number;
  due?: string;
}

/** Inline tokens turning into chips (§5.4): the row gets its stripped text plus each token's effect. */
export function applyTokenEffects(
  board: BoardData,
  projectId: string,
  id: string,
  text: string,
  effects: TokenEffects,
  ctx: PlanContext,
  now: string,
): BoardData {
  let next = editText(board, projectId, id, text, now);
  if (effects.due !== undefined) next = setDue(next, projectId, [id], effects.due, ctx, now);
  if (effects.plan) next = planFor(next, projectId, [id], effects.plan, ctx, now);
  if (effects.priority !== undefined) next = setPriority(next, { projectId, itemId: id }, effects.priority, ctx, now);
  return next;
}
