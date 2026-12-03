import { addDays } from 'date-fns';
import { toISODate } from './format';

/** SPEC §4. All day math works on local calendar days anchored at noon, so DST shifts never change the day. */
export interface WorkCalendar {
  workdays: readonly number[];
  holidays: readonly string[];
}

/** Safety cap for scans, so a calendar with no reachable workday can't loop forever. */
export const MAX_SCAN_DAYS = 400;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Local noon on the calendar day of `input` (an ISODate, an ISOTime, or a Date). */
export function toLocalDay(input: Date | string): Date {
  if (typeof input === 'string') {
    const m = ISO_DATE.exec(input);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
    input = new Date(input);
  }
  const d = new Date(input.getTime());
  d.setHours(12, 0, 0, 0);
  return d;
}

export function isWorkday(day: Date | string, cal: WorkCalendar): boolean {
  const d = toLocalDay(day);
  return cal.workdays.includes(d.getDay()) && !cal.holidays.includes(toISODate(d));
}

/** Workdays in the half-open range (from, to]. Zero when `to` is not after `from`. */
export function workdaysBetween(from: Date | string, to: Date | string, cal: WorkCalendar): number {
  const end = toISODate(toLocalDay(to));
  let d = addDays(toLocalDay(from), 1);
  let count = 0;
  while (toISODate(d) <= end) {
    if (isWorkday(d, cal)) count++;
    d = addDays(d, 1);
  }
  return count;
}

/** Workdays in (date(t), today]: excludes the touch day, includes today. */
export function workdaysSince(t: Date | string, now: Date, cal: WorkCalendar): number {
  return workdaysBetween(t, now, cal);
}

/** Workdays in (today, due]. Negative when the due date has passed: −(workdays in (due, today]). */
export function workdaysUntil(due: Date | string, now: Date, cal: WorkCalendar): number {
  const today = toISODate(toLocalDay(now));
  const dueDay = toISODate(toLocalDay(due));
  if (dueDay > today) return workdaysBetween(now, due, cal);
  if (dueDay < today) return -workdaysBetween(due, now, cal);
  return 0;
}

/** The first workday after today, as an ISODate. Falls back to tomorrow if none is found within the scan cap. */
export function nextWorkday(now: Date, cal: WorkCalendar): string {
  let d = toLocalDay(now);
  for (let i = 0; i < MAX_SCAN_DAYS; i++) {
    d = addDays(d, 1);
    if (isWorkday(d, cal)) return toISODate(d);
  }
  return toISODate(addDays(toLocalDay(now), 1));
}

/** The latest workday day `d` with workdaysSince(d) === n, as a local Date at noon. Used to build realistic demo data. */
export function workdayNAgo(n: number, now: Date, cal: WorkCalendar): Date {
  let d = toLocalDay(now);
  for (let i = 0; i < MAX_SCAN_DAYS; i++) {
    d = addDays(d, -1);
    if (isWorkday(d, cal) && workdaysBetween(d, now, cal) === n) return d;
  }
  return addDays(toLocalDay(now), -n);
}
