import { describe, expect, it } from 'vitest';
import { d, makeProject, makeStatus } from '../test/factories';
import { defaultSettings } from './schema';
import { pluralWorkdays, projectStale, stalePill, statusOverdue, thresholdLevel } from './stale';

const settings = defaultSettings('2026-12-02T17:30:00.000Z');
const iso = (date: Date) => date.toISOString();

describe('projectStale (§5.2)', () => {
  const now = d(2026, 12, 2); // Wed
  it('is quiet when touched today, warns at 1 workday, alerts at 2+', () => {
    expect(projectStale(makeProject({ lastTouchedAt: iso(d(2026, 12, 2, 8)) }), now, settings)).toBeNull();
    expect(projectStale(makeProject({ lastTouchedAt: iso(d(2026, 12, 1)) }), now, settings)).toEqual({
      level: 'warn',
      workdays: 1,
      label: '1d',
      tooltip: 'No edits for 1 workday.',
    });
    expect(projectStale(makeProject({ lastTouchedAt: iso(d(2026, 11, 27)) }), now, settings)).toMatchObject({
      level: 'alert',
      label: '3d',
    });
  });

  it('never warns on an archived project', () => {
    expect(projectStale(makeProject({ lastTouchedAt: iso(d(2026, 11, 1)), archivedAt: iso(now) }), now, settings)).toBeNull();
  });
});

describe('statusOverdue (§5.3)', () => {
  const now = d(2026, 12, 2); // Wed
  const withStatus = (created: Date) => makeProject({ status: { current: makeStatus({ createdAt: iso(created) }), history: [] } });

  it('warns at 5 workdays and alerts at 10, with the reason in words', () => {
    expect(statusOverdue(withStatus(d(2026, 11, 26)), now, settings)).toBeNull(); // 4 workdays
    expect(statusOverdue(withStatus(d(2026, 11, 25)), now, settings)).toEqual({
      level: 'warn',
      workdays: 5,
      label: 'Overdue',
      tooltip: 'Status last updated 5 workdays ago. Weekly updates are due every 5 workdays.',
    });
    expect(statusOverdue(withStatus(d(2026, 11, 18)), now, settings)).toMatchObject({
      level: 'alert',
      workdays: 10,
      tooltip: 'Status last updated 10 workdays ago (2+ weeks). Weekly updates are due every 5 workdays.',
    });
  });

  it('measures from project creation when there is no status (D-18)', () => {
    expect(statusOverdue(makeProject({ createdAt: iso(d(2026, 11, 30)) }), now, settings)).toBeNull();
    expect(statusOverdue(makeProject({ createdAt: iso(d(2026, 11, 20)) }), now, settings)).toMatchObject({
      level: 'warn',
      tooltip: 'No status for 8 workdays. Weekly updates are due every 5 workdays.',
    });
  });

  it('never warns on an archived project', () => {
    expect(statusOverdue(makeProject({ createdAt: iso(d(2026, 1, 1)), archivedAt: iso(now) }), now, settings)).toBeNull();
  });
});

describe('thresholdLevel', () => {
  it('staleness: 1 workday warns, 2 alerts (§5.2)', () => {
    const t = { warn: 1, alert: 2 };
    expect(thresholdLevel(0, t)).toBeNull();
    expect(thresholdLevel(1, t)).toBe('warn');
    expect(thresholdLevel(2, t)).toBe('alert');
    expect(thresholdLevel(9, t)).toBe('alert');
  });

  it('status overdue: 5 warns, 10 alerts (§5.3)', () => {
    const t = { warn: 5, alert: 10 };
    expect(thresholdLevel(4, t)).toBeNull();
    expect(thresholdLevel(5, t)).toBe('warn');
    expect(thresholdLevel(9, t)).toBe('warn');
    expect(thresholdLevel(10, t)).toBe('alert');
  });
});

describe('stale pill copy', () => {
  it('pairs a short label with a full sentence', () => {
    expect(stalePill(1)).toEqual({ label: '1d', tooltip: 'No edits for 1 workday.' });
    expect(stalePill(3)).toEqual({ label: '3d', tooltip: 'No edits for 3 workdays.' });
    expect(pluralWorkdays(2)).toBe('2 workdays');
  });
});
