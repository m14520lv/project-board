import { addDays, differenceInCalendarDays } from 'date-fns';
import { toISODate } from './format';
import type { BoardData, Item, Project, Repeat } from './schema';
import { nextWorkday, toLocalDay, type WorkCalendar } from './workdays';

/**
 * Recurring items (§5.7, D-179). An occurrence is an ordinary check item with a `repeat` rule. Checking it off keeps it
 * as done (history, the rail's Done today, and the archive stay true) and adds the next occurrence as a new item. Its id
 * is the series id plus its date, so two devices checking the same occurrence offline add the same item, not two.
 */

export type RepeatKind = Repeat['every'];
export const REPEAT_KINDS: readonly RepeatKind[] = ['workday', 'week', '2weeks', 'month'];

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const shift = (iso: string, days: number) => toISODate(addDays(toLocalDay(iso), days));
const weekday = (iso: string) => toLocalDay(iso).getDay();

/** The rule's first date strictly after `after`. `anchor`, the occurrence's own date, sets which weeks a fortnight hits. */
export function nextOccurrence(rule: Repeat, after: string, anchor: string, cal: WorkCalendar): string {
  switch (rule.every) {
    case 'workday':
      return nextWorkday(toLocalDay(after), cal);
    case 'week': {
      const from = weekday(after);
      return shift(after, Math.min(...rule.days.map((d) => ((d - from + 6) % 7) + 1)));
    }
    case '2weeks': {
      const gap = differenceInCalendarDays(toLocalDay(after), toLocalDay(anchor));
      return shift(anchor, gap < 0 ? 0 : (Math.floor(gap / 14) + 1) * 14);
    }
    case 'month': {
      const d = toLocalDay(after);
      const at = (month: number) => {
        const last = new Date(d.getFullYear(), month + 1, 0, 12).getDate();
        return toISODate(new Date(d.getFullYear(), month, Math.min(rule.day, last), 12));
      };
      const here = at(d.getMonth());
      return here > after ? here : at(d.getMonth() + 1);
    }
  }
}

/** The rule's first date on or after `start`: where a newly repeating item lands. */
export function firstOccurrence(rule: Repeat, start: string, cal: WorkCalendar): string {
  return nextOccurrence(rule, shift(start, -1), start, cal);
}

/** The rule a choice in the picker makes, from the item's date: its weekday for weeks, its day for months. */
export function ruleFor(kind: RepeatKind, due: string): Repeat {
  if (kind === 'week') return { every: 'week', days: [weekday(due)] };
  if (kind === 'month') return { every: 'month', day: toLocalDay(due).getDate() };
  return { every: kind };
}

export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

/** Weekdays Monday first, the way the picker shows them. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const dayName = (d: number) => DAY_NAMES[d]!;

/** The "on …" part: "on Mon, Thu", "on Wed", "on the 31st"; empty for every workday or every day. */
export function repeatOn(rule: Repeat, due: string | null): string {
  switch (rule.every) {
    case 'workday':
      return '';
    case 'week':
      return rule.days.length === 7 ? '' : `on ${WEEK_ORDER.filter((d) => rule.days.includes(d)).map(dayName).join(', ')}`;
    case '2weeks':
      return due ? `on ${dayName(weekday(due))}` : '';
    case 'month':
      return `on the ${ordinal(rule.day)}`;
  }
}

const EVERY: Record<RepeatKind, string> = { workday: 'every workday', week: 'every week', '2weeks': 'every 2 weeks', month: 'every month' };

/** "every workday", "every week on Mon, Thu", "every day", "every 2 weeks on Wed", "every month on the 31st". */
export function describeRepeat(rule: Repeat, due: string | null): string {
  if (rule.every === 'week' && rule.days.length === 7) return 'every day';
  return [EVERY[rule.every], repeatOn(rule, due)].filter(Boolean).join(' ');
}

export function sameRule(a: Repeat | null, b: Repeat | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Occurrences share the first occurrence's id, the series id. */
export const seriesId = (id: string) => id.split('~')[0]!;

/** The local day an ISO time falls on. */
const dayOf = (time: string) => toISODate(toLocalDay(time));

/**
 * The next occurrence's date for an occurrence checked off at `doneAt`: after its own date, and after the day it got
 * done, so a late check never adds an occurrence that's already overdue.
 */
export function nextDue(item: Pick<Item, 'due' | 'repeat'> & { repeat: Repeat }, doneAt: string, cal: WorkCalendar): string {
  const doneDay = dayOf(doneAt);
  const anchor = item.due ?? doneDay;
  return nextOccurrence(item.repeat, anchor > doneDay ? anchor : doneDay, anchor, cal);
}

export const nextOccurrenceId = (item: Pick<Item, 'id'>, due: string) => `${seriesId(item.id)}~${due}`;

function spawn(item: Item & { repeat: Repeat }, cal: WorkCalendar, now: string): Item {
  const due = nextDue(item, now, cal);
  return {
    id: nextOccurrenceId(item, due),
    kind: 'check',
    text: item.text,
    indent: item.indent,
    order: item.order,
    done: false,
    doneAt: null,
    due,
    plannedFor: null,
    autoPlanDismissed: false,
    priority: null,
    repeat: item.repeat,
    createdAt: now,
    updatedAt: now,
  };
}

const repeating = (it: Item | undefined): it is Item & { repeat: Repeat } => !!it?.repeat;

/**
 * After `setDone`: each repeating row that just got checked adds its next occurrence (or revives it, if an earlier
 * uncheck took it back), unless that occurrence is already there. Each one that got unchecked takes back an untouched
 * next occurrence; if the next one was edited or done meanwhile, the series has moved on, so the reopened row stops
 * repeating and only one open row carries the rule.
 */
export function followRepeats(before: BoardData, after: BoardData, projectId: string, ids: readonly string[], now: string): BoardData {
  const cal = after.settings;
  const old = new Map(before.projects.find((p) => p.id === projectId)?.items.map((i) => [i.id, i]));
  const follow = (p: Project): Project => {
    let items = p.items;
    const put = (item: Item) => {
      const at = items.findIndex((i) => i.id === item.id);
      items = at === -1 ? [...items, item] : items.map((i, n) => (n === at ? item : i));
    };
    for (const id of ids) {
      const was = old.get(id);
      const row = items.find((i) => i.id === id);
      if (!repeating(row) || !was || was.done === row.done || row.deletedAt) continue;
      if (row.done) {
        const next = spawn(row, cal, now);
        const there = items.find((i) => i.id === next.id);
        if (!there || there.deletedAt) put(next);
        continue;
      }
      const there = items.find((i) => i.id === nextOccurrenceId(row, nextDue(row, was.doneAt!, cal)) && !i.deletedAt);
      if (!there) continue;
      if (!there.done && there.updatedAt === there.createdAt) put({ ...there, deletedAt: now, updatedAt: now });
      else put({ ...row, repeat: null });
    }
    return items === p.items ? p : { ...p, items };
  };
  return { ...after, projects: after.projects.map((p) => (p.id === projectId ? follow(p) : p)) };
}

/**
 * Sync (§2.2, D-179): one device checked an occurrence off while another edited it. Newest-wins alone would reopen it
 * beside the occurrence the check added, so two open rows would carry the rule. When its series has another open
 * occurrence, the done copy wins, taking the newer text and time so every device settles on the same row.
 */
export function settleRepeats(a: readonly Item[], b: readonly Item[], merged: Item[]): Item[] {
  const sides = [new Map(a.map((i) => [i.id, i])), new Map(b.map((i) => [i.id, i]))];
  const open = new Map<string, number>();
  for (const m of merged) if (repeating(m) && !m.done && !m.deletedAt) open.set(seriesId(m.id), (open.get(seriesId(m.id)) ?? 0) + 1);
  let changed = false;
  const out = merged.map((m) => {
    if (!repeating(m) || m.done || m.deletedAt || open.get(seriesId(m.id))! < 2) return m;
    const done = sides.map((s) => s.get(m.id)).find((x) => x?.done && !x.deletedAt);
    if (!done) return m;
    changed = true;
    return { ...done, text: m.text, updatedAt: m.updatedAt };
  });
  return changed ? out : merged;
}
