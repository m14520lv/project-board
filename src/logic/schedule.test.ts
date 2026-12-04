import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeItem, makeProject, MON_FRI } from '../test/factories';
import { effectivePlan, planContext } from './plan';
import { applyTokenEffects, clearPlan, numberedRefs, planFor, ranks, setDue, setPriority, togglePlan } from './schedule';
import type { BoardData, Item } from './schema';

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

describe('togglePlan', () => {
  it('plans rows, converting non-checks, and skips done rows', () => {
    const b = board([makeItem({ id: 'a' }), makeItem({ id: 'b', kind: 'bullet' }), makeItem({ id: 'd', done: true })]);
    const next = togglePlan(b, 'p1', ['a', 'b', 'd', 'nope'], 'today', ctx, T1);
    expect(['a', 'b', 'd'].map((id) => [get(next, id).kind, get(next, id).plannedFor])).toEqual([
      ['check', TODAY],
      ['check', TODAY],
      ['check', null],
    ]);
    expect(togglePlan(b, 'p1', ['d'], 'today', ctx, T1)).toBe(b);
  });

  it('clears when every row already has the plan, and keeps rows that do', () => {
    const b = board([makeItem({ id: 'a', plannedFor: TODAY }), makeItem({ id: 'b' })]);
    const both = togglePlan(b, 'p1', ['a', 'b'], 'today', ctx, T1);
    expect(get(both, 'a')).toBe(get(b, 'a'));
    expect(get(both, 'b').plannedFor).toBe(TODAY);
    const off = togglePlan(both, 'p1', ['a', 'b'], 'today', ctx, T1);
    expect([get(off, 'a').plannedFor, get(off, 'b').plannedFor]).toEqual([null, null]);
  });

  it('moves Today to tomorrow, dropping the priority', () => {
    const b = board([makeItem({ id: 'a', plannedFor: TODAY, priority: 1 })]);
    expect(get(togglePlan(b, 'p1', ['a'], 'tomorrow', ctx, T1), 'a')).toMatchObject({ plannedFor: NEXT, priority: null });
  });

  it('re-plans an Address row to today and keeps its number', () => {
    const b = board([makeItem({ id: 'a', plannedFor: '2026-12-01', priority: 2 })]);
    expect(get(togglePlan(b, 'p1', ['a'], 'today', ctx, T1), 'a')).toMatchObject({ plannedFor: TODAY, priority: 2 });
  });

  it('clearing a due-driven plan dismisses it; a manual clear leaves far due dates alone (§6)', () => {
    const b = board([makeItem({ id: 'a', due: TODAY, priority: 1 }), makeItem({ id: 'b', plannedFor: TODAY, due: '2026-12-20' })]);
    const off = togglePlan(b, 'p1', ['a'], 'today', ctx, T1);
    expect(get(off, 'a')).toMatchObject({ plannedFor: null, priority: null, autoPlanDismissed: true });
    expect(plan(off, 'a')).toBe('none');
    expect(get(togglePlan(b, 'p1', ['b'], 'today', ctx, T1), 'b').autoPlanDismissed).toBe(false);
  });
});

describe('planFor and clearPlan', () => {
  it('plans without toggling', () => {
    const b = board([makeItem({ id: 'a', plannedFor: TODAY })]);
    expect(planFor(b, 'p1', ['a'], 'today', ctx, T1)).toBe(b);
    expect(get(planFor(b, 'p1', ['a'], 'tomorrow', ctx, T1), 'a').plannedFor).toBe(NEXT);
  });

  it('clears manual, due-driven, and later plans, and nothing else', () => {
    const b = board([
      makeItem({ id: 'a', plannedFor: '2026-12-01' }),
      makeItem({ id: 'b', due: '2026-12-01' }),
      makeItem({ id: 'c', plannedFor: '2026-12-10' }),
      makeItem({ id: 'e' }),
    ]);
    const next = clearPlan(b, 'p1', ['a', 'b', 'c', 'e'], ctx, T1);
    expect(['a', 'b', 'c'].map((id) => plan(next, id))).toEqual(['none', 'none', 'none']);
    expect(get(next, 'c').plannedFor).toBeNull();
    expect(get(next, 'b').autoPlanDismissed).toBe(true);
    expect(get(next, 'e')).toBe(get(b, 'e'));
  });
});

describe('setDue', () => {
  it('sets and clears the date, resetting a dismissal, converting non-checks', () => {
    const b = board([makeItem({ id: 'a', due: TODAY, autoPlanDismissed: true }), makeItem({ id: 't', kind: 'text' })]);
    const moved = setDue(b, 'p1', ['a', 't'], NEXT, ctx, T1);
    expect(get(moved, 'a')).toMatchObject({ due: NEXT, autoPlanDismissed: false });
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
});

describe('priorities (§7, D-11, D-19, D-20)', () => {
  const ranked = () =>
    board(
      [
        makeItem({ id: 'a', plannedFor: TODAY, priority: 1, order: 1 }),
        makeItem({ id: 'b', plannedFor: TODAY, priority: 3, order: 2 }),
        makeItem({ id: 'c', plannedFor: TODAY, order: 3 }),
        makeItem({ id: 'm', plannedFor: NEXT, order: 4 }),
        makeItem({ id: 'stale', plannedFor: NEXT, priority: 2, order: 5 }),
        makeItem({ id: 'done', done: true, priority: 1, order: 6 }),
      ],
      [makeItem({ id: 'x', plannedFor: '2026-12-01', priority: 3 })],
    );

  it('shows dense ranks across Today and Address, ties by board order', () => {
    expect(shown(ranked())).toBe('a1 b2 x3');
    expect(numberedRefs(ranked(), ctx).map((r) => r.projectId)).toEqual(['p1', 'p1', 'p2']);
  });

  it('breaks full ties by id', () => {
    const b = board([makeItem({ id: 'b', plannedFor: TODAY, priority: 1 }), makeItem({ id: 'a', plannedFor: TODAY, priority: 1 })]);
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
    expect(get(next, 'm')).toMatchObject({ plannedFor: TODAY, priority: 2 });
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
    const b = board([makeItem({ id: 'a', plannedFor: TODAY, priority: 1 }), makeItem({ id: 'n', text: 'Ship !2 @fri' })]);
    const next = applyTokenEffects(b, 'p1', 'n', 'Ship', { plan: 'today', priority: 1, due: '2026-12-04' }, ctx, T1);
    expect(get(next, 'n')).toMatchObject({ text: 'Ship', plannedFor: TODAY, due: '2026-12-04', priority: 1 });
    expect(shown(next)).toBe('n1 a2');
    expect(get(applyTokenEffects(b, 'p1', 'n', 'Ship', { plan: 'tomorrow' }, ctx, T1), 'n').plannedFor).toBe(NEXT);
    expect(applyTokenEffects(b, 'p1', 'n', 'Ship !2 @fri', {}, ctx, T1)).toBe(b);
  });
});
