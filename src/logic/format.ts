import { format } from 'date-fns';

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
