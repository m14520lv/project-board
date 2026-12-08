import { differenceInCalendarDays } from 'date-fns';
import { dueChip, effectivePlan, isPrioritized, type PlanContext } from './plan';
import type { Item, Project } from './schema';

/** Done items move to "Archived" when more than `days` calendar days separate doneAt's local date and today (§5.4, D-16). */
export function isArchivedDone(item: Item, now: Date, days: number): boolean {
  return item.done && item.doneAt !== null && differenceInCalendarDays(now, new Date(item.doneAt)) > days;
}

export interface SortedItems {
  open: Item[];
  done: Item[];
  archived: Item[];
}

const byOrder = (a: Item, b: Item) => a.order - b.order || a.id.localeCompare(b.id);
const byDoneAtDesc = (a: Item, b: Item) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '') || byOrder(a, b);

/** Open items in board order; done items below them, newest doneAt first; archived split out. Tombstones dropped. */
export function sortItems(items: readonly Item[], now: Date, archiveAfterDays: number): SortedItems {
  const open: Item[] = [];
  const done: Item[] = [];
  const archived: Item[] = [];
  for (const item of items) {
    if (item.deletedAt) continue;
    if (!item.done) open.push(item);
    else if (isArchivedDone(item, now, archiveAfterDays)) archived.push(item);
    else done.push(item);
  }
  return { open: open.sort(byOrder), done: done.sort(byDoneAtDesc), archived: archived.sort(byDoneAtDesc) };
}

/**
 * Collapsed-card summary line (§5.6), e.g. "5 open · 2 today · 1 due soon". Address items count as today; "due soon"
 * counts the other dated items within 3 workdays, so no item counts twice (D-128).
 */
export function projectSummary(project: Project, ctx: PlanContext): string {
  const open = project.items.filter((i) => !i.deletedAt && !i.done && i.kind === 'check');
  if (open.length === 0) return 'Nothing open';
  const planned = open.filter((i) => isPrioritized(effectivePlan(i, ctx).plan));
  const today = planned.length;
  const soon = open.filter((i) => i.due !== null && !planned.includes(i) && dueChip(i.due, ctx).tone === 'soon').length;
  return [`${open.length} open`, today && `${today} today`, soon && `${soon} due soon`].filter(Boolean).join(' · ');
}
