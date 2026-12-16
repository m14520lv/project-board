import { describe, expect, it } from 'vitest';
import { makeBoard, makeItem, makeProject, MON_FRI, T0 } from '../test/factories';
import { setDone } from './editor';
import { mergeBoards } from './merge';
import {
  describeRepeat,
  firstOccurrence,
  followRepeats,
  nextDue,
  nextOccurrence,
  nextOccurrenceId,
  ordinal,
  repeatOn,
  ruleFor,
  sameRule,
  seriesId,
  settleRepeats,
} from './repeat';
import type { BoardData, Item, Repeat } from './schema';

// Dec 2026: Tue 1, Wed 2, Thu 3, Fri 4, Sat 5, Sun 6, Mon 7. T0 is Wed Dec 2, 9:30 Pacific.
const WEEKLY_MON: Repeat = { every: 'week', days: [1] };
const WORKDAY: Repeat = { every: 'workday' };
const T1 = '2026-12-03T18:00:00.000Z'; // Thu Dec 3
const T2 = '2026-12-04T18:00:00.000Z'; // Fri Dec 4
const LATE = '2026-12-09T18:00:00.000Z'; // Wed Dec 9

const all = (b: BoardData) => b.projects.flatMap((p) => p.items);
const get = (b: BoardData, id: string) => all(b).find((i) => i.id === id);
const boardWith = (...items: Item[]) => makeBoard([makeProject({ items }), makeProject({ id: 'p2', order: 1 })]);

describe('nextOccurrence', () => {
  it('every workday skips weekends and holidays', () => {
    expect(nextOccurrence(WORKDAY, '2026-12-02', '2026-12-02', MON_FRI)).toBe('2026-12-03');
    expect(nextOccurrence(WORKDAY, '2026-12-04', '2026-12-04', MON_FRI)).toBe('2026-12-07');
    expect(nextOccurrence(WORKDAY, '2026-12-04', '2026-12-04', { ...MON_FRI, holidays: ['2026-12-07'] })).toBe('2026-12-08');
  });

  it('weekly picks the nearest chosen weekday after the date, a full week on the same weekday', () => {
    expect(nextOccurrence(WEEKLY_MON, '2026-12-07', '2026-12-07', MON_FRI)).toBe('2026-12-14');
    expect(nextOccurrence(WEEKLY_MON, '2026-12-02', '2026-12-07', MON_FRI)).toBe('2026-12-07');
    const monThu: Repeat = { every: 'week', days: [4, 1] };
    expect(nextOccurrence(monThu, '2026-12-07', '2026-12-07', MON_FRI)).toBe('2026-12-10');
    expect(nextOccurrence(monThu, '2026-12-10', '2026-12-10', MON_FRI)).toBe('2026-12-14');
    expect(nextOccurrence({ every: 'week', days: [0] }, '2026-12-05', '2026-12-05', MON_FRI)).toBe('2026-12-06');
  });

  it('every 2 weeks steps from the anchor, past a late check', () => {
    const rule: Repeat = { every: '2weeks' };
    expect(nextOccurrence(rule, '2026-12-02', '2026-12-02', MON_FRI)).toBe('2026-12-16');
    expect(nextOccurrence(rule, '2026-12-15', '2026-12-02', MON_FRI)).toBe('2026-12-16');
    expect(nextOccurrence(rule, '2026-12-16', '2026-12-02', MON_FRI)).toBe('2026-12-30');
    expect(nextOccurrence(rule, '2026-12-01', '2026-12-02', MON_FRI)).toBe('2026-12-02');
  });

  it('monthly keeps the day, uses the last day of shorter months, and rolls over the year', () => {
    expect(nextOccurrence({ every: 'month', day: 16 }, '2026-12-02', '2026-12-02', MON_FRI)).toBe('2026-12-16');
    expect(nextOccurrence({ every: 'month', day: 2 }, '2026-12-02', '2026-12-02', MON_FRI)).toBe('2027-01-02');
    expect(nextOccurrence({ every: 'month', day: 31 }, '2027-01-31', '2027-01-31', MON_FRI)).toBe('2027-02-28');
    expect(nextOccurrence({ every: 'month', day: 31 }, '2027-02-28', '2027-02-28', MON_FRI)).toBe('2027-03-31');
  });
});

describe('rules and words', () => {
  it('firstOccurrence lands on or after the start', () => {
    expect(firstOccurrence(WEEKLY_MON, '2026-12-07', MON_FRI)).toBe('2026-12-07');
    expect(firstOccurrence(WEEKLY_MON, '2026-12-02', MON_FRI)).toBe('2026-12-07');
    expect(firstOccurrence(WORKDAY, '2026-12-05', MON_FRI)).toBe('2026-12-07');
    expect(firstOccurrence({ every: '2weeks' }, '2026-12-05', MON_FRI)).toBe('2026-12-05');
    expect(firstOccurrence({ every: 'month', day: 1 }, '2026-12-02', MON_FRI)).toBe('2027-01-01');
  });

  it('ruleFor takes the weekday or day of the date', () => {
    expect(ruleFor('workday', '2026-12-02')).toEqual({ every: 'workday' });
    expect(ruleFor('week', '2026-12-02')).toEqual({ every: 'week', days: [3] });
    expect(ruleFor('2weeks', '2026-12-02')).toEqual({ every: '2weeks' });
    expect(ruleFor('month', '2026-12-02')).toEqual({ every: 'month', day: 2 });
  });

  it('ordinal', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 30, 31].map(ordinal)).toEqual([
      '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '30th', '31st',
    ]);
  });

  it('describeRepeat says it in words, Monday first', () => {
    expect(describeRepeat(WORKDAY, null)).toBe('every workday');
    expect(describeRepeat({ every: 'week', days: [4, 1, 0] }, null)).toBe('every week on Mon, Thu, Sun');
    expect(describeRepeat({ every: 'week', days: [0, 1, 2, 3, 4, 5, 6] }, null)).toBe('every day');
    expect(describeRepeat({ every: '2weeks' }, '2026-12-02')).toBe('every 2 weeks on Wed');
    expect(describeRepeat({ every: '2weeks' }, null)).toBe('every 2 weeks');
    expect(describeRepeat({ every: 'month', day: 31 }, null)).toBe('every month on the 31st');
  });

  it('repeatOn gives the picker hint, empty when there is no particular day', () => {
    expect(repeatOn(WORKDAY, '2026-12-02')).toBe('');
    expect(repeatOn({ every: 'week', days: [4, 1] }, null)).toBe('on Mon, Thu');
    expect(repeatOn({ every: 'week', days: [0, 1, 2, 3, 4, 5, 6] }, null)).toBe('');
    expect(repeatOn({ every: '2weeks' }, '2026-12-02')).toBe('on Wed');
    expect(repeatOn({ every: '2weeks' }, null)).toBe('');
    expect(repeatOn({ every: 'month', day: 2 }, null)).toBe('on the 2nd');
  });

  it('sameRule, seriesId, and occurrence ids', () => {
    expect(sameRule(WEEKLY_MON, { every: 'week', days: [1] })).toBe(true);
    expect(sameRule(WEEKLY_MON, null)).toBe(false);
    expect(sameRule(null, null)).toBe(true);
    expect(seriesId('abc')).toBe('abc');
    expect(seriesId('abc~2026-12-07')).toBe('abc');
    expect(nextOccurrenceId({ id: 'abc~2026-12-07' }, '2026-12-14')).toBe('abc~2026-12-14');
  });

  it('nextDue goes past both the date and the day it got done', () => {
    expect(nextDue({ due: '2026-12-07', repeat: WEEKLY_MON }, T0, MON_FRI)).toBe('2026-12-14');
    expect(nextDue({ due: '2026-12-02', repeat: WORKDAY }, LATE, MON_FRI)).toBe('2026-12-10');
    expect(nextDue({ due: null, repeat: WORKDAY }, T0, MON_FRI)).toBe('2026-12-03');
  });
});

describe('checking a repeating item (setDone)', () => {
  const standup = makeItem({ id: 's', text: 'Standup notes', due: '2026-12-02', repeat: WORKDAY, order: 3, indent: 1, priority: 2 });

  it('keeps the done occurrence and adds the next one in its place', () => {
    const next = setDone(boardWith(standup), 'p1', ['s'], true, T0);
    expect(get(next, 's')).toMatchObject({ done: true, doneAt: T0, due: '2026-12-02', repeat: WORKDAY, priority: null });
    expect(get(next, 's~2026-12-03')).toEqual({
      ...makeItem({ id: 's~2026-12-03', text: 'Standup notes', order: 3, indent: 1 }),
      due: '2026-12-03',
      repeat: WORKDAY,
      createdAt: T0,
      updatedAt: T0,
    });
  });

  it('a late check adds the first occurrence after today, not an overdue one', () => {
    const next = setDone(boardWith(standup), 'p1', ['s'], true, LATE);
    expect(get(next, 's~2026-12-10')?.due).toBe('2026-12-10');
  });

  it('never adds the same occurrence twice, and revives one an uncheck took back', () => {
    const there = makeItem({ id: 's~2026-12-03', text: 'Edited', due: '2026-12-03', repeat: WORKDAY, updatedAt: T1 });
    const kept = setDone(boardWith(standup, there), 'p1', ['s'], true, T0);
    expect(all(kept).filter((i) => !i.done)).toEqual([there]);

    const gone = { ...there, deletedAt: T0, updatedAt: T0 };
    const later = '2026-12-02T20:00:00.000Z';
    const revived = setDone(boardWith(standup, gone), 'p1', ['s'], true, later);
    expect(get(revived, 's~2026-12-03')).toMatchObject({ text: 'Standup notes', updatedAt: later });
    expect(get(revived, 's~2026-12-03')?.deletedAt).toBeUndefined();
  });

  it('unchecking takes back an untouched next occurrence', () => {
    const done = setDone(boardWith(standup), 'p1', ['s'], true, T0);
    const back = setDone(done, 'p1', ['s'], false, T1);
    expect(get(back, 's')).toMatchObject({ done: false, repeat: WORKDAY });
    expect(get(back, 's~2026-12-03')).toMatchObject({ deletedAt: T1, updatedAt: T1 });
  });

  it('if the next occurrence was edited or done, the reopened row stops repeating', () => {
    const done = setDone(boardWith(standup), 'p1', ['s'], true, T0);
    const edited = { ...done, projects: done.projects.map((p) => ({ ...p, items: p.items.map((i) => (i.id === 's~2026-12-03' ? { ...i, text: 'x', updatedAt: T1 } : i)) })) };
    const back = setDone(edited, 'p1', ['s'], false, T2);
    expect(get(back, 's')).toMatchObject({ done: false, repeat: null });
    expect(get(back, 's~2026-12-03')).toMatchObject({ text: 'x' });

    const nextDone = setDone(done, 'p1', ['s~2026-12-03'], true, T1);
    expect(get(setDone(nextDone, 'p1', ['s'], false, T2), 's')?.repeat).toBeNull();
  });

  it('with no next occurrence (deleted), the reopened row keeps repeating', () => {
    const done = setDone(boardWith(standup), 'p1', ['s'], true, T0);
    const deleted = { ...done, projects: done.projects.map((p) => ({ ...p, items: p.items.filter((i) => i.id !== 's~2026-12-03') })) };
    expect(get(setDone(deleted, 'p1', ['s'], false, T1), 's')?.repeat).toEqual(WORKDAY);
  });

  it('leaves plain rows, unchanged rows, and other projects alone', () => {
    const plain = makeItem({ id: 'a' });
    const b = boardWith(plain, standup);
    const next = setDone(b, 'p1', ['a'], true, T0);
    expect(all(next)).toHaveLength(2);
    expect(next.projects[1]).toBe(b.projects[1]);
    expect(setDone(b, 'p1', ['s'], false, T0)).toBe(b);
    expect(followRepeats(b, b, 'p1', ['s', 'missing'], T0).projects[0]).toBe(b.projects[0]);
  });
});

describe('sync: a check on one device, an edit on another (settleRepeats)', () => {
  const open = makeItem({ id: 's', text: 'Standup', due: '2026-12-02', repeat: WORKDAY });

  it('the done copy wins once the series has its next occurrence, with the newer text and time', () => {
    const phone = setDone(boardWith(open), 'p1', ['s'], true, T0);
    const laptop = boardWith({ ...open, text: 'Standup notes', updatedAt: T1 });
    for (const merged of [mergeBoards(phone, laptop), mergeBoards(laptop, phone)]) {
      expect(get(merged, 's')).toMatchObject({ done: true, doneAt: T0, text: 'Standup notes', updatedAt: T1 });
      expect(all(merged).filter((i) => !i.done).map((i) => i.id)).toEqual(['s~2026-12-03']);
    }
    const once = mergeBoards(phone, laptop);
    expect(mergeBoards(once, laptop)).toEqual(once);
  });

  it('changes nothing otherwise', () => {
    const merged = [open, makeItem({ id: 'b' })];
    expect(settleRepeats([open], [open], merged)).toBe(merged);
    const doneOnly = { ...open, done: true, doneAt: T0 };
    expect(settleRepeats([doneOnly], [open], [open])).toEqual([open]);
    const twin = { ...open, id: 's~2026-12-03' };
    expect(settleRepeats([open, twin], [open, twin], [open, twin])).toEqual([open, twin]);
    const deadDone = { ...doneOnly, deletedAt: T0 };
    expect(settleRepeats([deadDone, twin], [open, twin], [open, twin])).toEqual([open, twin]);
  });
});
