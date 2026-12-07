import { describe, expect, it } from 'vitest';
import { d } from '../test/factories';
import { formatLastEdited, formatLeftCount, formatRailDate, formatShortDate, formatTimestamp, parseDuration, toISODate } from './format';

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

describe('formatLastEdited', () => {
  const now = d(2026, 12, 2, 9, 30);
  const at = (date: Date) => date.toISOString();

  it('says "Edited just now" under a minute, and for clock skew', () => {
    expect(formatLastEdited(at(d(2026, 12, 2, 9, 29)), now)).toBe('1m ago');
    expect(formatLastEdited(new Date(now.getTime() - 30_000).toISOString(), now)).toBe('Edited just now');
    expect(formatLastEdited(new Date(now.getTime() + 60_000).toISOString(), now)).toBe('Edited just now');
  });

  it('uses minutes, then hours on the same day', () => {
    expect(formatLastEdited(at(d(2026, 12, 2, 9, 5)), now)).toBe('25m ago');
    expect(formatLastEdited(at(d(2026, 12, 2, 6, 15)), now)).toBe('3h ago');
    expect(formatLastEdited(at(d(2026, 12, 2, 0, 5)), now)).toBe('9h ago');
  });

  it('uses "Yesterday", then the weekday within a week', () => {
    expect(formatLastEdited(at(d(2026, 12, 1, 23, 0)), now)).toBe('Yesterday');
    expect(formatLastEdited(at(d(2026, 11, 30, 12, 0)), now)).toBe('Mon');
    expect(formatLastEdited(at(d(2026, 11, 26, 12, 0)), now)).toBe('Thu');
  });

  it('uses a date after a week, with the year when it differs', () => {
    expect(formatLastEdited(at(d(2026, 11, 25, 12, 0)), now)).toBe('Nov 25');
    expect(formatLastEdited(at(d(2025, 12, 20, 12, 0)), now)).toBe('Dec 20, 2025');
  });
});

describe('formatTimestamp / formatShortDate', () => {
  it('formats a full timestamp', () => {
    expect(formatTimestamp(d(2026, 12, 2, 9, 14).toISOString())).toBe('Wed, Dec 2, 2026 at 9:14 AM');
  });

  it('formats a short date, adding the year when needed', () => {
    const now = d(2026, 12, 2);
    expect(formatShortDate(d(2026, 11, 28).toISOString(), now)).toBe('Nov 28');
    expect(formatShortDate(d(2025, 11, 28).toISOString(), now)).toBe('Nov 28, 2025');
  });
});

describe('parseDuration', () => {
  it('reads ms and s, and rejects anything else', () => {
    expect(parseDuration(' 1000ms')).toBe(1000);
    expect(parseDuration('0.3s')).toBe(300);
    expect(parseDuration('.5s')).toBe(500);
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('fast')).toBeNull();
  });
});
