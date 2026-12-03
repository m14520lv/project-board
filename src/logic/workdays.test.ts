import { describe, expect, it } from 'vitest';
import { d, MON_FRI } from '../test/factories';
import { isWorkday, MAX_SCAN_DAYS, nextWorkday, toLocalDay, workdayNAgo, workdaysBetween, workdaysSince, workdaysUntil } from './workdays';

describe('toLocalDay', () => {
  it('parses ISODate as local noon', () => {
    const x = toLocalDay('2026-03-08');
    expect([x.getFullYear(), x.getMonth(), x.getDate(), x.getHours()]).toEqual([2026, 2, 8, 12]);
  });

  it('maps ISOTime and Date to the local calendar day', () => {
    // 2026-12-03T07:00Z is still Dec 2 in Los Angeles.
    expect(toLocalDay('2026-12-03T07:00:00.000Z').getDate()).toBe(2);
    const src = d(2026, 12, 2, 23, 59);
    const out = toLocalDay(src);
    expect(out.getDate()).toBe(2);
    expect(src.getHours()).toBe(23);
  });
});

describe('isWorkday', () => {
  it('honours weekdays and holidays', () => {
    expect(isWorkday('2026-12-02', MON_FRI)).toBe(true); // Wed
    expect(isWorkday('2026-12-05', MON_FRI)).toBe(false); // Sat
    expect(isWorkday('2026-12-25', { ...MON_FRI, holidays: ['2026-12-25'] })).toBe(false);
    expect(isWorkday(d(2026, 12, 6), { workdays: [0], holidays: [] })).toBe(true); // Sun-only calendar
  });
});

describe('workdaysSince (§4 examples)', () => {
  it('Mon → Tue is 1', () => {
    expect(workdaysSince(d(2026, 11, 30, 17), d(2026, 12, 1, 8), MON_FRI)).toBe(1);
  });

  it('Fri → Sat is 0', () => {
    expect(workdaysSince(d(2026, 12, 4, 17), d(2026, 12, 5, 10), MON_FRI)).toBe(0);
  });

  it('Fri → Mon is 1', () => {
    expect(workdaysSince(d(2026, 12, 4, 17), d(2026, 12, 7, 8), MON_FRI)).toBe(1);
  });

  it('same day is 0, and the future is 0', () => {
    expect(workdaysSince(d(2026, 12, 2, 1), d(2026, 12, 2, 23), MON_FRI)).toBe(0);
    expect(workdaysSince(d(2026, 12, 9), d(2026, 12, 2), MON_FRI)).toBe(0);
  });

  it('skips holidays', () => {
    const cal = { ...MON_FRI, holidays: ['2026-11-26', '2026-11-27'] }; // Thanksgiving Thu + Fri
    expect(workdaysSince(d(2026, 11, 25), d(2026, 11, 30), cal)).toBe(1);
  });

  it('crosses month and year boundaries', () => {
    expect(workdaysSince(d(2026, 11, 30), d(2026, 12, 1), MON_FRI)).toBe(1);
    expect(workdaysSince(d(2026, 12, 31), d(2027, 1, 4), MON_FRI)).toBe(2); // Fri Jan 1, Mon Jan 4
  });

  it('is unaffected by DST transitions', () => {
    // US DST starts Sun Mar 8 2026 and ends Sun Nov 1 2026.
    expect(workdaysSince(d(2026, 3, 6, 23, 30), d(2026, 3, 9, 0, 30), MON_FRI)).toBe(1);
    expect(workdaysSince(d(2026, 10, 30, 23, 30), d(2026, 11, 2, 0, 30), MON_FRI)).toBe(1);
  });

  it('accepts ISO strings', () => {
    expect(workdaysSince('2026-11-27T17:00:00.000Z', d(2026, 12, 2), MON_FRI)).toBe(3);
  });
});

describe('workdaysBetween', () => {
  it('counts a whole week', () => {
    expect(workdaysBetween('2026-11-29', '2026-12-06', MON_FRI)).toBe(5);
  });
});

describe('workdaysUntil', () => {
  it('counts forward, excluding today', () => {
    expect(workdaysUntil('2026-12-04', d(2026, 12, 2), MON_FRI)).toBe(2);
    expect(workdaysUntil('2026-12-07', d(2026, 12, 4), MON_FRI)).toBe(1); // Fri → Mon
  });

  it('is 0 for today', () => {
    expect(workdaysUntil('2026-12-02', d(2026, 12, 2), MON_FRI)).toBe(0);
  });

  it('is negative when overdue', () => {
    expect(workdaysUntil('2026-11-30', d(2026, 12, 2), MON_FRI)).toBe(-2);
    expect(workdaysUntil('2026-12-04', d(2026, 12, 7), MON_FRI)).toBe(-1);
  });
});

describe('nextWorkday', () => {
  it('is the next day midweek', () => {
    expect(nextWorkday(d(2026, 12, 2), MON_FRI)).toBe('2026-12-03');
  });

  it('jumps Friday to Monday, and the weekend to Monday', () => {
    expect(nextWorkday(d(2026, 12, 4), MON_FRI)).toBe('2026-12-07');
    expect(nextWorkday(d(2026, 12, 5), MON_FRI)).toBe('2026-12-07');
  });

  it('skips holidays and crosses the year', () => {
    expect(nextWorkday(d(2026, 12, 31), { ...MON_FRI, holidays: ['2027-01-01'] })).toBe('2027-01-04');
  });

  it('falls back to tomorrow when no workday is reachable', () => {
    const holidays = Array.from({ length: MAX_SCAN_DAYS + 10 }, (_, i) => {
      const x = new Date(2026, 11, 3 + i, 12);
      return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    });
    expect(nextWorkday(d(2026, 12, 2), { workdays: [0, 1, 2, 3, 4, 5, 6], holidays })).toBe('2026-12-03');
  });
});

describe('workdayNAgo', () => {
  it('finds the latest workday with exactly n workdays since', () => {
    const now = d(2026, 12, 2); // Wed
    const one = workdayNAgo(1, now, MON_FRI);
    expect(one.getDate()).toBe(1); // Tue
    const three = workdayNAgo(3, now, MON_FRI);
    expect([three.getMonth(), three.getDate()]).toEqual([10, 27]); // Fri Nov 27
    expect(workdaysSince(three, now, MON_FRI)).toBe(3);
  });

  it('works from a weekend', () => {
    const sat = d(2026, 12, 5);
    expect(workdayNAgo(1, sat, MON_FRI).getDate()).toBe(3); // Thu: (Thu, Sat] contains Fri
  });

  it('falls back to n calendar days when unreachable within the scan cap', () => {
    const now = d(2026, 12, 2);
    // 100 Sundays need ~700 days, beyond MAX_SCAN_DAYS.
    const x = workdayNAgo(100, now, { workdays: [0], holidays: [] });
    expect([x.getMonth(), x.getDate()]).toEqual([7, 24]); // Aug 24
  });
});
