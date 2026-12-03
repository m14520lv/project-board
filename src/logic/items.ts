import { differenceInCalendarDays } from 'date-fns';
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

/** Collapsed-card summary line (§5.6). Plan counts join this in M4. */
export function projectSummary(project: Project): string {
  const open = project.items.filter((i) => !i.deletedAt && !i.done && i.kind === 'check').length;
  return open === 0 ? 'Nothing open' : `${open} open`;
}
