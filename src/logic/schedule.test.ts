import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeItem, makeProject, MON_FRI } from '../test/factories';
import { effectivePlan, planContext } from './plan';
import { applyTokenEffects, clearPlan, numberedRefs, planFor, ranks, setDue, setPriority, setRepeat } from './schedule';
import type { BoardData, Item, Repeat } from './schema';

// Wed Dec 2 2026; the next workday is Thu Dec 3.
const ctx = planContext(d(2026, 12, 2), MON_FRI);
const T1 = '2026-12-02T18:00:00.000Z';
const TODAY = '2026-12-02';
const NEXT = '2026-12-03';

const board = (items: Item[], more: Item[] = []) =>
  makeBoard([makeProject({ items }), makeProject({ id: 'p2', order: 1, items: more })]);
const all = (b: BoardData) => b.projects.flatMap((p) => p.items);
const get = (b: BoardData, id: string) => all(b).find((i) => i.id === id)!;
const plan = (b: BoardData, id: string) => effectivePlan(get(b, id), ctx).plan;
const shown = (b: BoardData) => [...ranks(b, ctx)].map(([id, n]) => `${id}${n}`).join(' ');

describe('planFor (D-128)', () => {
  it('plans by setting the date, converting non-checks, and skips done and missing rows', () => {
    const b = board([makeItem({ id: 'a' }), makeItem({ id: 'b', kind: 'bullet' }), makeItem({ id: 'd', done: true })]);
    const next = planFor(b, 'p1', ['a', 'b', 'd', 'nope'], 'today', ctx, T1);
    expect(['a', 'b', 'd'].map((id) => [get(next, id).kind, get(next, id).due])).toEqual([
      ['check', TODAY],
      ['check', TODAY],
      ['check', null],
    ]);
    expect(planFor(b, 'p1', ['d'], 'today', ctx, T1)).toBe(b);
  });

  it('leaves a row whose date already gives the plan, even a weekend date (D-12)', () => {
    const b = board([makeItem({ id: 'a', due: TODAY })]);
    expect(planFor(b, 'p1', ['a'], 'today', ctx, T1)).toBe(b);
    const thu = planContext(d(2026, 12, 3), MON_FRI);
    const sat = board([makeItem({ id: 's', due: '2026-12-05' })]);
    expect(planFor(sat, 'p1', ['s'], 'tomorrow', thu, T1)).toBe(sat);
  });

  it('moves Today to tomorrow, dropping the priority', () => {
    const b = board([makeItem({ id: 'a', due: TODAY, priority: 1 })]);
    expect(get(planFor(b, 'p1', ['a'], 'tomorrow', ctx, T1), 'a')).toMatchObject({ due: NEXT, priority: null });
  });

  it('re-plans an Address row to today and keeps its number', () => {
    const b = board([makeItem({ id: 'a', due: '2026-12-01', priority: 2 })]);
    expect(get(planFor(b, 'p1', ['a'], 'today', ctx, T1), 'a')).toMatchObject({ due: TODAY, priority: 2 });
  });

  it('replaces a later date: the do-day is the one date', () => {
    const b = board([makeItem({ id: 'a', due: '2026-12-20' })]);
    expect(get(planFor(b, 'p1', ['a'], 'tomorrow', ctx, T1), 'a').due).toBe(NEXT);
  });

  it('empties the retired fields on the rows it writes', () => {
    const b = board([makeItem({ id: 'a', plannedFor: '2026-12-01', autoPlanDismissed: true })]);
    expect(get(planFor(b, 'p1', ['a'], 'today', ctx, T1), 'a')).toMatchObject({ due: TODAY, plannedFor: null, autoPlanDismissed: false });
  });
});

describe('clearPlan (D-128)', () => {
  it('clears the date of dated open rows, dropping their numbers, and leaves the rest alone', () => {
    const b = board([
      makeItem({ id: 'a', due: '2026-12-01', priority: 1 }),
      makeItem({ id: 'b', due: TODAY }),
      makeItem({ id: 'c', due: '2026-12-10' }),
      makeItem({ id: 'e' }),
      makeItem({ id: 'd', due: TODAY, done: true }),
    ]);
    const next = clearPlan(b, 'p1', ['a', 'b', 'c', 'e', 'd'], ctx, T1);
    expect(['a', 'b', 'c'].map((id) => [get(next, id).due, plan(next, id)])).toEqual([
      [null, 'none'],
      [null, 'none'],
      [null, 'none'],
    ]);
    expect(get(next, 'a').priority).toBeNull();
    expect(get(next, 'e')).toBe(get(b, 'e'));
    expect(get(next, 'd')).toBe(get(b, 'd'));
  });
});

describe('setDue', () => {
  it('sets and clears the date, converting non-checks; the plan follows the date', () => {
    const b = board([makeItem({ id: 'a', due: TODAY }), makeItem({ id: 't', kind: 'text' })]);
    const moved = setDue(b, 'p1', ['a', 't'], NEXT, ctx, T1);
    expect(get(moved, 'a')).toMatchObject({ due: NEXT, plannedFor: null, autoPlanDismissed: false });
    expect(get(moved, 't')).toMatchObject({ kind: 'check', due: NEXT });
    expect(plan(moved, 'a')).toBe('tomorrow');
    expect(setDue(moved, 'p1', ['a'], NEXT, ctx, T1)).toBe(moved);
    expect(get(setDue(moved, 'p1', ['a'], null, ctx, T1), 'a').due).toBeNull();
  });

  it('drops the number when the new date stops the row being Today', () => {
    const b = board([makeItem({ id: 'a', due: TODAY, priority: 1 })]);
    expect(get(setDue(b, 'p1', ['a'], '2026-12-20', ctx, T1), 'a').priority).toBeNull();
    expect(get(setDue(b, 'p1', ['a'], '2026-12-01', ctx, T1), 'a').priority).toBe(1);
  });

  it('a new date keeps the repeat; clearing the date stops it (§5.7)', () => {
    const b = board([makeItem({ id: 'a', due: TODAY, repeat: { every: 'workday' } })]);
    expect(get(setDue(b, 'p1', ['a'], NEXT, ctx, T1), 'a').repeat).toEqual({ every: 'workday' });
    expect(get(setDue(b, 'p1', ['a'], null, ctx, T1), 'a').repeat).toBeNull();
  });
});

describe('setRepeat (§5.7)', () => {
  const weekly: Repeat = { every: 'week', days: [1] };

  it('moves the row to the rule’s first date on or after its own, or today', () => {
    const b = board([makeItem({ id: 'a', due: '2026-12-08' }), makeItem({ id: 'u', kind: 'bullet' }), makeItem({ id: 'w', due: TODAY })]);
    expect(get(setRepeat(b, 'p1', 'a', { every: 'week', days: [1] }, ctx, T1), 'a')).toMatchObject({ due: '2026-12-14', repeat: weekly });
    expect(get(setRepeat(b, 'p1', 'u', { every: 'workday' }, ctx, T1), 'u')).toMatchObject({ kind: 'check', due: TODAY, repeat: { every: 'workday' } });
    expect(get(setRepeat(b, 'p1', 'w', { every: 'month', day: 2 }, ctx, T1), 'w')).toMatchObject({ due: TODAY, updatedAt: T1 });
  });

  it('Never keeps the date; the same rule, done rows, and missing rows change nothing', () => {
    const b = board([makeItem({ id: 'a', due: TODAY, repeat: weekly }), makeItem({ id: 'd', done: true })]);
    expect(get(setRepeat(b, 'p1', 'a', null, ctx, T1), 'a')).toMatchObject({ due: TODAY, repeat: null });
    expect(setRepeat(b, 'p1', 'a', { every: 'week', days: [1] }, ctx, T1)).toBe(b);
    expect(setRepeat(b, 'p1', 'd', weekly, ctx, T1)).toBe(b);
    expect(setRepeat(b, 'p1', 'nope', weekly, ctx, T1)).toBe(b);
  });
});

describe('priorities (§7, D-11, D-19, D-20)', () => {
  const ranked = () =>
    board(
      [
        makeItem({ id: 'a', due: TODAY, priority: 1, order: 1 }),
        makeItem({ id: 'b', due: TODAY, priority: 3, order: 2 }),
        makeItem({ id: 'c', due: TODAY, order: 3 }),
        makeItem({ id: 'm', due: NEXT, order: 4 }),
        makeItem({ id: 'stale', due: NEXT, priority: 2, order: 5 }),
        makeItem({ id: 'done', done: true, priority: 1, order: 6 }),
      ],
      [makeItem({ id: 'x', due: '2026-12-01', priority: 3 })],
    );

  it('shows dense ranks across Today and Address, ties by board order', () => {
    expect(shown(ranked())).toBe('a1 b2 x3');
    expect(numberedRefs(ranked(), ctx).map((r) => r.projectId)).toEqual(['p1', 'p1', 'p2']);
  });

  it('breaks full ties by id', () => {
    const b = board([makeItem({ id: 'b', due: TODAY, priority: 1 }), makeItem({ id: 'a', due: TODAY, priority: 1 })]);
    expect(shown(b)).toBe('a1 b2');
  });

  it('inserts at a taken number and shifts the rest', () => {
    const next = setPriority(ranked(), { projectId: 'p1', itemId: 'c' }, 1, ctx, T1);
    expect(shown(next)).toBe('c1 a2 b3 x4');
    expect(get(next, 'x').priority).toBe(4);
    expect(next.projects[1]!.lastTouchedAt).toBe(ranked().projects[1]!.lastTouchedAt);
  });

  it('moves a number down and clamps past the end', () => {
    expect(shown(setPriority(ranked(), { projectId: 'p1', itemId: 'a' }, 2, ctx, T1))).toBe('b1 a2 x3');
    expect(shown(setPriority(ranked(), { projectId: 'p1', itemId: 'a' }, 9, ctx, T1))).toBe('b1 x2 a3');
  });

  it('clears a number and renumbers', () => {
    const next = setPriority(ranked(), { projectId: 'p1', itemId: 'a' }, null, ctx, T1);
    expect(shown(next)).toBe('b1 x2');
    expect(get(next, 'a').priority).toBeNull();
  });

  it('makes a non-Today item Do Today, and keeps Address as Address', () => {
    const next = setPriority(ranked(), { projectId: 'p1', itemId: 'm' }, 2, ctx, T1);
    expect(get(next, 'm')).toMatchObject({ due: TODAY, priority: 2 });
    expect(shown(next)).toBe('a1 m2 b3 x4');
    const x = setPriority(ranked(), { projectId: 'p2', itemId: 'x' }, 1, ctx, T1);
    expect(plan(x, 'x')).toBe('address');
    expect(shown(x)).toBe('x1 a2 b3');
  });

  it('changes nothing when the rank stays, the item is unnumbered and cleared, done, or missing', () => {
    const b = ranked();
    expect(setPriority(b, { projectId: 'p1', itemId: 'b' }, 2, ctx, T1)).toBe(b);
    expect(setPriority(b, { projectId: 'p2', itemId: 'x' }, 7, ctx, T1)).toBe(b);
    expect(setPriority(b, { projectId: 'p1', itemId: 'c' }, null, ctx, T1)).toBe(b);
    expect(setPriority(b, { projectId: 'p1', itemId: 'done' }, 1, ctx, T1)).toBe(b);
    expect(setPriority(b, { projectId: 'p1', itemId: 'nope' }, 1, ctx, T1)).toBe(b);
  });

  it('numbers a Tomorrow item with a stale stored number freshly', () => {
    const next = setPriority(ranked(), { projectId: 'p1', itemId: 'stale' }, 1, ctx, T1);
    expect(shown(next)).toBe('stale1 a2 b3 x4');
  });
});

describe('applyTokenEffects', () => {
  it('writes the stripped text and every effect in one change', () => {
    const b = board([makeItem({ id: 'a', due: TODAY, priority: 1 }), makeItem({ id: 'n', text: 'Ship !2 @fri' })]);
    const next = applyTokenEffects(b, 'p1', 'n', 'Ship', { plan: 'today', priority: 1, due: '2026-12-04' }, ctx, T1);
    // One date: a plan token after a date token wins, since the plan is the day it gets done (D-128).
    expect(get(next, 'n')).toMatchObject({ text: 'Ship', due: TODAY, priority: 1 });
    expect(get(applyTokenEffects(b, 'p1', 'n', 'Ship', { due: '2026-12-04' }, ctx, T1), 'n').due).toBe('2026-12-04');
    expect(shown(next)).toBe('n1 a2');
    expect(get(applyTokenEffects(b, 'p1', 'n', 'Ship', { plan: 'tomorrow' }, ctx, T1), 'n').due).toBe(NEXT);
    expect(applyTokenEffects(b, 'p1', 'n', 'Ship !2 @fri', {}, ctx, T1)).toBe(b);
  });
});
