import { addDays, differenceInCalendarDays, format } from 'date-fns';
import { toISODate } from './format';
import type { Item } from './schema';
import { isWorkday, MAX_SCAN_DAYS, nextWorkday, toLocalDay, workdaysBetween, workdaysUntil, type WorkCalendar } from './workdays';

/** SPEC §6. Plans are derived from the item's one date (`due`) and today's date, and never stored (D-128). */
export type Plan = 'address' | 'today' | 'tomorrow' | 'none';

/** Everything plan math needs about "now", computed once per tick so rows don't redo the calendar scans. */
export interface PlanContext {
  today: string;
  next: string;
  /** Weekday shown on the tomorrow pill when the next workday isn't the calendar tomorrow (D-14), e.g. "Mon". */
  nextName: string | null;
  cal: WorkCalendar;
  now: Date;
}

export function planContext(now: Date, cal: WorkCalendar): PlanContext {
  const today = toISODate(toLocalDay(now));
  const next = nextWorkday(now, cal);
  const tomorrow = toISODate(addDays(toLocalDay(now), 1));
  return { today, next, nextName: next === tomorrow ? null : format(toLocalDay(next), 'EEE'), cal, now };
}

export interface PlanInfo {
  plan: Plan;
}

const NONE: PlanInfo = { plan: 'none' };

/** D-12: for plan derivation, a due date on a non-workday counts as the last workday on or before it. */
export function dueAnchor(due: string, cal: WorkCalendar): string {
  let d = toLocalDay(due);
  for (let i = 0; i < MAX_SCAN_DAYS; i++) {
    if (isWorkday(d, cal)) return toISODate(d);
    d = addDays(d, -1);
  }
  return due;
}

/** The plan a date gives: past is Address, today is Today, the next workday is Tomorrow, anything later is none. */
export function duePlan(due: string, ctx: PlanContext): Plan {
  if (due < ctx.today) return 'address';
  const anchor = dueAnchor(due, ctx.cal);
  if (anchor <= ctx.today) return 'today';
  return anchor === ctx.next ? 'tomorrow' : 'none';
}

type PlanFields = Pick<Item, 'done' | 'kind' | 'due' | 'deletedAt'>;

/** SPEC §6 `effectivePlan`: an open check row's one date is the day it gets done, so the plan comes from it alone (D-128). */
export function effectivePlan(item: PlanFields, ctx: PlanContext): PlanInfo {
  if (item.done || item.kind !== 'check' || item.deletedAt || item.due === null) return NONE;
  const plan = duePlan(item.due, ctx);
  return plan === 'none' ? NONE : { plan };
}

/** Today and Address items carry priorities (§7, D-11). */
export const isPrioritized = (plan: Plan) => plan === 'today' || plan === 'address';

/** Pill text (§6, D-14, D-129). CSS sets the case. */
export function pillLabel(plan: Exclude<Plan, 'none'>, ctx: PlanContext): string {
  if (plan === 'address') return 'Address';
  if (plan === 'today') return 'Do today';
  return ctx.nextName ? `Do ${ctx.nextName}` : 'Do tmrw';
}

/** The next workday spelled out for headings (§8): "Tomorrow", or "Mon" when it isn't the calendar tomorrow. */
export const tomorrowName = (ctx: PlanContext) => ctx.nextName ?? 'Tomorrow';

const RECENT_DAYS = 6;

/** "Fri" within the coming week, else "Dec 12" (or "Dec 12, 2027" in another year). */
export function shortDay(iso: string, ctx: PlanContext): string {
  const d = toLocalDay(iso);
  const days = differenceInCalendarDays(d, toLocalDay(ctx.today));
  if (days >= 0 && days <= RECENT_DAYS) return format(d, 'EEE');
  return format(d, d.getFullYear() === toLocalDay(ctx.today).getFullYear() ? 'MMM d' : 'MMM d, yyyy');
}

export type DueTone = 'later' | 'soon' | 'today' | 'overdue';

/** How close a due date is, in workdays (§5.5). */
export const SOON_WORKDAYS = 3;

/** Workdays since a past date, at least 1 (D-13). */
const overdueDays = (due: string, ctx: PlanContext) => Math.max(1, workdaysBetween(due, ctx.today, ctx.cal));

/** The Address pill's tooltip, e.g. "2 days overdue" (§6, D-129). */
export function overdueLabel(due: string, ctx: PlanContext): string {
  const n = overdueDays(due, ctx);
  return `${n} ${n === 1 ? 'day' : 'days'} overdue`;
}

/** Due chip state and text (§5.5, D-12, D-13). Overdue counts workdays since the real date, at least 1. */
export function dueChip(due: string, ctx: PlanContext): { tone: DueTone; label: string } {
  if (due < ctx.today) return { tone: 'overdue', label: `${overdueDays(due, ctx)}d overdue` };
  if (due === ctx.today) return { tone: 'today', label: 'Today' };
  const tone = workdaysUntil(due, ctx.now, ctx.cal) <= SOON_WORKDAYS ? 'soon' : 'later';
  return { tone, label: shortDay(due, ctx) };
}
