import { describe, expect, it } from 'vitest';
import { formatLeftCount, formatRailDate, toISODate } from './format';

describe('toISODate', () => {
  it('uses the local calendar date, not UTC', () => {
    expect(toISODate(new Date(2026, 11, 2, 23, 30))).toBe('2026-12-02');
    expect(toISODate(new Date(2027, 0, 1, 0, 5))).toBe('2027-01-01');
  });
});

describe('formatRailDate', () => {
  it('formats weekday, month and day', () => {
    expect(formatRailDate(new Date(2026, 11, 2, 9, 0))).toBe('Wed, Dec 2');
  });

  it('uses the local calendar date near midnight', () => {
    expect(formatRailDate(new Date(2026, 11, 31, 23, 59))).toBe('Thu, Dec 31');
    expect(formatRailDate(new Date(2027, 0, 1, 0, 0))).toBe('Fri, Jan 1');
  });
});

describe('formatLeftCount', () => {
  it('returns null for zero', () => {
    expect(formatLeftCount(0)).toBeNull();
  });

  it('counts remaining items', () => {
    expect(formatLeftCount(1)).toBe('1 left');
    expect(formatLeftCount(4)).toBe('4 left');
  });
});
