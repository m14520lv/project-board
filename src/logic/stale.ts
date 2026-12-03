import type { Project, Settings } from './schema';
import { workdaysSince } from './workdays';

export type WarnLevel = 'warn' | 'alert';

export interface Thresholds {
  warn: number;
  alert: number;
}

/** Maps a workday count onto the warn/alert thresholds (§5.2 staleness, §5.3 status overdue). */
export function thresholdLevel(workdays: number, t: Thresholds): WarnLevel | null {
  if (workdays >= t.alert) return 'alert';
  if (workdays >= t.warn) return 'warn';
  return null;
}

export function pluralWorkdays(n: number): string {
  return `${n} workday${n === 1 ? '' : 's'}`;
}

/** Stale pill label and tooltip (§5.2). */
export function stalePill(workdays: number): { label: string; tooltip: string } {
  return { label: `${workdays}d`, tooltip: `No edits for ${pluralWorkdays(workdays)}.` };
}

export interface Warning {
  level: WarnLevel;
  workdays: number;
  label: string;
  tooltip: string;
}

type Calendar = Pick<Settings, 'workdays' | 'holidays'>;

/** Card staleness from lastTouchedAt (§5.2). Archived projects never warn (D-22). */
export function projectStale(p: Project, now: Date, s: Calendar & Pick<Settings, 'staleDays'>): Warning | null {
  if (p.archivedAt) return null;
  const n = workdaysSince(p.lastTouchedAt, now, s);
  const level = thresholdLevel(n, s.staleDays);
  return level && { level, workdays: n, ...stalePill(n) };
}

/** Status overdue (§5.3): measured from the current entry, or from project creation when there's none (D-18). */
export function statusOverdue(p: Project, now: Date, s: Calendar & Pick<Settings, 'statusDays'>): Warning | null {
  if (p.archivedAt) return null;
  const current = p.status.current;
  const n = workdaysSince(current?.createdAt ?? p.createdAt, now, s);
  const level = thresholdLevel(n, s.statusDays);
  if (!level) return null;
  const due = `Weekly updates are due every ${pluralWorkdays(s.statusDays.warn)}.`;
  const since = current ? `Status last updated ${pluralWorkdays(n)} ago` : `No status for ${pluralWorkdays(n)}`;
  return { level, workdays: n, label: 'Overdue', tooltip: `${since}${level === 'alert' ? ' (2+ weeks)' : ''}. ${due}` };
}
