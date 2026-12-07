import { differenceInCalendarDays, format } from 'date-fns';

/** Local calendar date as 'YYYY-MM-DD' (§3 ISODate). */
export function toISODate(d: Date): string {
  return format(d, 'yyyy-MM-dd');
}

/** Rail header date, e.g. "Wed, Dec 2" (§8). */
export function formatRailDate(now: Date): string {
  return format(now, 'EEE, MMM d');
}

/** Rail header count, e.g. "4 left". Returns null when nothing is left so the header stays quiet. */
export function formatLeftCount(count: number): string | null {
  return count > 0 ? `${count} left` : null;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const RECENT_DAYS = 6;

/** Card "last edited" label, as in the §5.2 examples (D-54): "Edited just now", "3h ago", "Yesterday", "Mon", "Nov 28". */
export function formatLastEdited(t: string, now: Date): string {
  const then = new Date(t);
  const ms = now.getTime() - then.getTime();
  if (ms < MINUTE) return 'Edited just now';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m ago`;
  const days = differenceInCalendarDays(now, then);
  if (days === 0) return `${Math.floor(ms / HOUR)}h ago`;
  if (days === 1) return 'Yesterday';
  if (days <= RECENT_DAYS) return format(then, 'EEE');
  if (then.getFullYear() === now.getFullYear()) return format(then, 'MMM d');
  return format(then, 'MMM d, yyyy');
}

/** Full timestamp for tooltips, e.g. "Wed, Dec 2, 2026 at 9:14 AM". */
export function formatTimestamp(t: string): string {
  return format(new Date(t), "EEE, MMM d, yyyy 'at' h:mm a");
}

/** Short date for the status row, e.g. "Nov 28" (or "Nov 28, 2025" in another year). */
export function formatShortDate(t: string, now: Date): string {
  const d = new Date(t);
  return d.getFullYear() === now.getFullYear() ? format(d, 'MMM d') : format(d, 'MMM d, yyyy');
}

/** A CSS duration ("1000ms", "0.3s") in milliseconds, or null when it isn't one. */
export function parseDuration(value: string): number | null {
  const m = /^\s*(\d*\.?\d+)(ms|s)\s*$/.exec(value);
  if (!m) return null;
  return Number(m[1]) * (m[2] === 's' ? 1000 : 1);
}
