import { addDays, differenceInCalendarDays, format } from 'date-fns';
import { toISODate } from './format';
import type { Item } from './schema';
import { isWorkday, MAX_SCAN_DAYS, nextWorkday, toLocalDay, workdaysBetween, workdaysUntil, type WorkCalendar } from './workdays';

/** SPEC §6. Plans are derived from `plannedFor`, `due`, and today's date, and never stored. */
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
  source: 'manual' | 'due' | null;
  /** A manual plan past the next workday, shown as a quiet "Planned Mon". */
  later: string | null;
}

const NONE: PlanInfo = { plan: 'none', source: null, later: null };

/** D-12: for plan derivation, a due date on a non-workday counts as the last workday on or before it. */
export function dueAnchor(due: string, cal: WorkCalendar): string {
  let d = toLocalDay(due);
  for (let i = 0; i < MAX_SCAN_DAYS; i++) {
    if (isWorkday(d, cal)) return toISODate(d);
    d = addDays(d, -1);
  }
  return due;
}

/** The plan a due date alone would give, ignoring `autoPlanDismissed`. */
export function duePlan(due: string, ctx: PlanContext): Plan {
  if (due < ctx.today) return 'address';
  const anchor = dueAnchor(due, ctx.cal);
  if (anchor <= ctx.today) return 'today';
  return anchor === ctx.next ? 'tomorrow' : 'none';
}

type PlanFields = Pick<Item, 'done' | 'kind' | 'plannedFor' | 'due' | 'autoPlanDismissed' | 'deletedAt'>;

/** SPEC §6 `effectivePlan`, in order: done, manual plan, due date (unless dismissed), none. */
export function effectivePlan(item: PlanFields, ctx: PlanContext): PlanInfo {
  if (item.done || item.kind !== 'check' || item.deletedAt) return NONE;
  if (item.plannedFor !== null) {
    const p = item.plannedFor;
    if (p < ctx.today) return { plan: 'address', source: 'manual', later: null };
    if (p === ctx.today) return { plan: 'today', source: 'manual', later: null };
    if (p === ctx.next) return { plan: 'tomorrow', source: 'manual', later: null };
    return { plan: 'none', source: 'manual', later: p };
  }
  if (item.due !== null && !item.autoPlanDismissed) {
    const plan = duePlan(item.due, ctx);
    if (plan !== 'none') return { plan, source: 'due', later: null };
  }
  return NONE;
}

/** Today and Address items carry priorities (§7, D-11). */
export const isPrioritized = (plan: Plan) => plan === 'today' || plan === 'address';

/** Pill text (§6, D-14). CSS sets the case. */
export function pillLabel(plan: Exclude<Plan, 'none'>, ctx: PlanContext): string {
  if (plan === 'address') return 'Address';
  if (plan === 'today') return 'Do today';
  return ctx.nextName ? `Do ${ctx.nextName}` : 'Do tomorrow';
}

const RECENT_DAYS = 6;

/** "Fri" within the coming week, else "Dec 12" (or "Dec 12, 2027" in another year). */
export function shortDay(iso: string, ctx: PlanContext): string {
  const d = toLocalDay(iso);
  const days = differenceInCalendarDays(d, toLocalDay(ctx.today));
  if (days >= 0 && days <= RECENT_DAYS) return format(d, 'EEE');
  return format(d, d.getFullYear() === toLocalDay(ctx.today).getFullYear() ? 'MMM d' : 'MMM d, yyyy');
}

/** The quiet label for a manual plan past the next workday (§6). */
export const laterLabel = (iso: string, ctx: PlanContext) => `Planned ${shortDay(iso, ctx)}`;

export type DueTone = 'later' | 'soon' | 'today' | 'overdue';

/** How close a due date is, in workdays (§5.5). */
export const SOON_WORKDAYS = 3;

/** Due chip state and text (§5.5, D-12, D-13). Overdue counts workdays since the real date, at least 1. */
export function dueChip(due: string, ctx: PlanContext): { tone: DueTone; label: string } {
  if (due < ctx.today) return { tone: 'overdue', label: `${Math.max(1, workdaysBetween(due, ctx.today, ctx.cal))}d overdue` };
  if (due === ctx.today) return { tone: 'today', label: 'Today' };
  const tone = workdaysUntil(due, ctx.now, ctx.cal) <= SOON_WORKDAYS ? 'soon' : 'later';
  return { tone, label: shortDay(due, ctx) };
}
