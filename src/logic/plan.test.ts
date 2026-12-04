import { describe, expect, it } from 'vitest';
import { d, makeItem, MON_FRI } from '../test/factories';
import { dueAnchor, dueChip, duePlan, effectivePlan, isPrioritized, laterLabel, pillLabel, planContext, shortDay } from './plan';

// Dec 2026: Wed 2, Thu 3, Fri 4, Sat 5, Sun 6, Mon 7, Tue 8.
const wed = planContext(d(2026, 12, 2), MON_FRI);
const fri = planContext(d(2026, 12, 4), MON_FRI);
const sat = planContext(d(2026, 12, 5), MON_FRI);
const friHoliday = planContext(d(2026, 12, 4), { workdays: MON_FRI.workdays, holidays: ['2026-12-07'] });

describe('planContext', () => {
  it('knows today, the next workday, and its name when that is not tomorrow (D-14)', () => {
    expect(wed).toMatchObject({ today: '2026-12-02', next: '2026-12-03', nextName: null });
    expect(fri).toMatchObject({ today: '2026-12-04', next: '2026-12-07', nextName: 'Mon' });
    expect(friHoliday).toMatchObject({ next: '2026-12-08', nextName: 'Tue' });
  });
});

describe('effectivePlan (§6)', () => {
  const plan = (over: Parameters<typeof makeItem>[0], ctx = wed) => effectivePlan(makeItem(over), ctx);

  it('is none for done, deleted, and non-check rows', () => {
    expect(plan({ plannedFor: '2026-12-02', done: true })).toEqual({ plan: 'none', source: null, later: null });
    expect(plan({ plannedFor: '2026-12-02', deletedAt: '2026-12-02T10:00:00.000Z' }).plan).toBe('none');
    expect(plan({ plannedFor: '2026-12-02', kind: 'bullet' }).plan).toBe('none');
    expect(plan({}).plan).toBe('none');
  });

  it('follows a manual plan: past is address, today, the next workday, later is quiet', () => {
    expect(plan({ plannedFor: '2026-12-01' })).toEqual({ plan: 'address', source: 'manual', later: null });
    expect(plan({ plannedFor: '2026-12-02' })).toEqual({ plan: 'today', source: 'manual', later: null });
    expect(plan({ plannedFor: '2026-12-03' })).toEqual({ plan: 'tomorrow', source: 'manual', later: null });
    expect(plan({ plannedFor: '2026-12-07' })).toEqual({ plan: 'none', source: 'manual', later: '2026-12-07' });
    expect(plan({ plannedFor: '2026-12-07' }, fri).plan).toBe('tomorrow');
  });

  it('a manual plan wins over the due date', () => {
    expect(plan({ plannedFor: '2026-12-03', due: '2026-12-01' }).plan).toBe('tomorrow');
  });

  it('derives from the due date unless dismissed', () => {
    expect(plan({ due: '2026-12-01' })).toEqual({ plan: 'address', source: 'due', later: null });
    expect(plan({ due: '2026-12-02' }).plan).toBe('today');
    expect(plan({ due: '2026-12-03' }).plan).toBe('tomorrow');
    expect(plan({ due: '2026-12-04' }).plan).toBe('none');
    expect(plan({ due: '2026-12-02', autoPlanDismissed: true }).plan).toBe('none');
    expect(plan({ due: '2026-12-01', autoPlanDismissed: true }).plan).toBe('none');
  });

  it('plans a weekend due date on the last workday before it, and escalates only after the real date (D-12)', () => {
    expect(duePlan('2026-12-05', planContext(d(2026, 12, 3), MON_FRI))).toBe('tomorrow');
    expect(duePlan('2026-12-05', fri)).toBe('today');
    expect(duePlan('2026-12-06', sat)).toBe('today');
    expect(duePlan('2026-12-05', sat)).toBe('today');
    expect(duePlan('2026-12-04', sat)).toBe('address');
    expect(duePlan('2026-12-07', sat)).toBe('tomorrow');
    expect(dueAnchor('2026-12-06', MON_FRI)).toBe('2026-12-04');
    expect(dueAnchor('2026-12-07', { workdays: MON_FRI.workdays, holidays: ['2026-12-07'] })).toBe('2026-12-04');
  });

  it('keeps a due date with no workday before it', () => {
    expect(dueAnchor('2026-12-06', { workdays: [], holidays: [] })).toBe('2026-12-06');
  });

  it('marks today and address as prioritized', () => {
    expect(['address', 'today', 'tomorrow', 'none'].map((p) => isPrioritized(p as never))).toEqual([true, true, false, false]);
  });
});

describe('labels', () => {
  it('reads DO TODAY, DO TOMORROW, DO MON, DO TUE, and ADDRESS', () => {
    expect(pillLabel('today', wed)).toBe('Do today');
    expect(pillLabel('tomorrow', wed)).toBe('Do tomorrow');
    expect(pillLabel('tomorrow', fri)).toBe('Do Mon');
    expect(pillLabel('tomorrow', friHoliday)).toBe('Do Tue');
    expect(pillLabel('address', wed)).toBe('Address');
  });

  it('shows weekdays within a week, then dates, with the year only when it differs', () => {
    expect(shortDay('2026-12-04', wed)).toBe('Fri');
    expect(shortDay('2026-12-08', wed)).toBe('Tue');
    expect(shortDay('2026-12-09', wed)).toBe('Dec 9');
    expect(shortDay('2026-11-30', wed)).toBe('Nov 30');
    expect(shortDay('2027-01-12', wed)).toBe('Jan 12, 2027');
    expect(laterLabel('2026-12-07', wed)).toBe('Planned Mon');
  });
});

describe('dueChip (§5.5)', () => {
  it('is quiet beyond 3 workdays, amber within, orange today, red when overdue', () => {
    expect(dueChip('2026-12-08', wed)).toEqual({ tone: 'later', label: 'Tue' });
    expect(dueChip('2026-12-07', wed)).toEqual({ tone: 'soon', label: 'Mon' });
    expect(dueChip('2026-12-03', wed)).toEqual({ tone: 'soon', label: 'Thu' });
    expect(dueChip('2026-12-02', wed)).toEqual({ tone: 'today', label: 'Today' });
    expect(dueChip('2026-11-30', wed)).toEqual({ tone: 'overdue', label: '2d overdue' });
  });

  it('counts overdue days in workdays, at least one (D-13)', () => {
    expect(dueChip('2026-12-04', planContext(d(2026, 12, 7), MON_FRI)).label).toBe('1d overdue');
    expect(dueChip('2026-12-05', planContext(d(2026, 12, 6), MON_FRI)).label).toBe('1d overdue');
  });
});
