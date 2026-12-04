import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeItem, makeProject, MON_FRI } from '../test/factories';
import { effectivePlan, planContext } from './plan';
import { MARK, railDrop, railModel, railOrder, zoneAt } from './rail';
import { ranks } from './schedule';
import type { BoardData } from './schema';

// Wed Dec 2 2026, next workday Thu Dec 3.
const ctx = planContext(d(2026, 12, 2), MON_FRI);
const T1 = '2026-12-02T18:00:00.000Z';
const TODAY = '2026-12-02';
const NEXT = '2026-12-03';
const PAST = '2026-12-01';

const sample = () =>
  makeBoard([
    makeProject({
      id: 'p1',
      order: 0,
      items: [
        makeItem({ id: 'a1', plannedFor: TODAY, priority: 2, order: 1 }),
        makeItem({ id: 'u1', plannedFor: TODAY, order: 2 }),
        makeItem({ id: 'm1', plannedFor: NEXT, order: 3 }),
        makeItem({ id: 'x1', plannedFor: PAST, priority: 1, order: 4 }),
        makeItem({ id: 'd1', done: true, doneAt: '2026-12-02T17:00:00.000Z' }),
        makeItem({ id: 'd0', done: true, doneAt: '2026-12-01T17:00:00.000Z' }),
        makeItem({ id: 'b1', kind: 'bullet', plannedFor: TODAY }),
        makeItem({ id: 'gone', plannedFor: TODAY, deletedAt: T1 }),
        makeItem({ id: 'odd', done: true, doneAt: null }),
        makeItem({ id: 'free', order: 9 }),
      ],
    }),
    makeProject({
      id: 'p2',
      order: 1,
      items: [
        makeItem({ id: 'a2', plannedFor: TODAY, priority: 3 }),
        makeItem({ id: 'u2', due: TODAY, order: 1 }),
        makeItem({ id: 'x2', due: PAST, order: 2 }),
        makeItem({ id: 'd2', done: true, doneAt: '2026-12-02T19:00:00.000Z' }),
      ],
    }),
    makeProject({ id: 'arch', archivedAt: T1, items: [makeItem({ id: 'z', plannedFor: TODAY })] }),
  ]);

const ids = (rows: { item: { id: string } }[]) => rows.map((r) => r.item.id);
const all = (b: BoardData) => b.projects.flatMap((p) => p.items);
const get = (b: BoardData, id: string) => all(b).find((i) => i.id === id)!;
const shown = (b: BoardData) => [...ranks(b, ctx)].map(([id, n]) => `${id}${n}`).join(' ');

/** Moves `id` to sit just before `beforeId` (or to the end) in the board's current rail order. */
function moved(b: BoardData, id: string, beforeId: string | null): string[] {
  const order = railOrder(railModel(b, ctx)).filter((x) => x !== id);
  order.splice(beforeId === null ? order.length : order.indexOf(beforeId), 0, id);
  return order;
}
const drop = (b: BoardData, projectId: string, id: string, beforeId: string | null) =>
  railDrop(b, { projectId, itemId: id }, moved(b, id, beforeId), ctx, T1);

describe('railModel (§8)', () => {
  it('splits Address, numbered and unnumbered Today, Tomorrow, and done today', () => {
    const m = railModel(sample(), ctx);
    expect(ids(m.address)).toEqual(['x1', 'x2']);
    expect(ids(m.numbered)).toEqual(['a1', 'a2']);
    expect(m.numbered.map((r) => r.rank)).toEqual([2, 3]);
    expect(ids(m.unnumbered)).toEqual(['u1', 'u2']);
    expect(ids(m.tomorrow)).toEqual(['m1']);
    expect(ids(m.done)).toEqual(['d2', 'd1']);
    expect(m.left).toBe(6);
  });

  it('sorts numbered Address rows before unnumbered ones', () => {
    const b = makeBoard([
      makeProject({
        items: [
          makeItem({ id: 'n1', plannedFor: PAST, order: 1 }),
          makeItem({ id: 'r', plannedFor: PAST, priority: 1, order: 2 }),
          makeItem({ id: 'n2', plannedFor: PAST, order: 3 }),
        ],
      }),
    ]);
    expect(ids(railModel(b, ctx).address)).toEqual(['r', 'n1', 'n2']);
  });

  it('lays out zones between markers', () => {
    const order = railOrder(railModel(sample(), ctx));
    expect(order).toEqual(['x1', 'x2', MARK.today, 'a1', 'a2', MARK.divider, 'u1', 'u2', MARK.tomorrow, 'm1']);
    expect(zoneAt(order, 0)).toEqual({ zone: 'address', rows: ['x1', 'x2'] });
    expect(zoneAt(order, 4)).toEqual({ zone: 'numbered', rows: ['a1', 'a2'] });
    expect(zoneAt(order, 7)).toEqual({ zone: 'unnumbered', rows: ['u1', 'u2'] });
    expect(zoneAt(order, 9)).toEqual({ zone: 'tomorrow', rows: ['m1'] });
  });
});

describe('railDrop (§8, D-20)', () => {
  it('makes no change for the same place or an unknown item', () => {
    const b = sample();
    expect(drop(b, 'p1', 'a1', 'a2')).toBe(b);
    expect(railDrop(b, { projectId: 'p1', itemId: 'nope' }, railOrder(railModel(b, ctx)), ctx, T1)).toBe(b);
    expect(railDrop(b, { projectId: 'p1', itemId: 'a1' }, ['x1'], ctx, T1)).toBe(b);
  });

  it('reorders the numbered zone, keeping numbers dense', () => {
    const b = sample();
    expect(shown(b)).toBe('x11 a12 a23');
    expect(shown(drop(b, 'p2', 'a2', 'a1'))).toBe('x11 a22 a13');
    expect(shown(drop(b, 'p1', 'a1', MARK.divider))).toBe('x11 a22 a13');
  });

  it('numbers an unnumbered or Tomorrow item dropped into the numbered zone', () => {
    const b = sample();
    expect(shown(drop(b, 'p1', 'u1', 'a2'))).toBe('x11 a12 u13 a24');
    const fromTomorrow = drop(b, 'p1', 'm1', 'a1');
    expect(get(fromTomorrow, 'm1').plannedFor).toBe(TODAY);
    expect(shown(fromTomorrow)).toBe('x11 m12 a13 a24');
  });

  it('numbers into an empty numbered zone after Address numbers', () => {
    const b = makeBoard([makeProject({ items: [makeItem({ id: 'x', plannedFor: PAST, priority: 1 }), makeItem({ id: 'u', plannedFor: TODAY })] })]);
    const order = ['x', MARK.today, 'u', MARK.divider, MARK.tomorrow];
    expect(shown(railDrop(b, { projectId: 'p1', itemId: 'u' }, order, ctx, T1))).toBe('x1 u2');
  });

  it('clears the number below the divider, and re-plans Today ↔ Tomorrow', () => {
    const b = sample();
    const below = drop(b, 'p1', 'a1', 'u2');
    expect(get(below, 'a1')).toMatchObject({ plannedFor: TODAY, priority: null });
    expect(shown(below)).toBe('x11 a22');
    const tomorrow = drop(b, 'p1', 'a1', null);
    expect(get(tomorrow, 'a1')).toMatchObject({ plannedFor: NEXT, priority: null });
    const back = drop(b, 'p1', 'm1', 'u1');
    expect(get(back, 'm1')).toMatchObject({ plannedFor: TODAY, priority: null });
  });

  it('re-plans an Address item dragged into Today (D-20)', () => {
    const b = sample();
    const next = drop(b, 'p1', 'x1', 'u1');
    expect(effectivePlan(get(next, 'x1'), ctx).plan).toBe('today');
    expect(get(next, 'x1').priority).toBeNull();
    const numbered = drop(b, 'p2', 'x2', 'a1');
    expect(effectivePlan(get(numbered, 'x2'), ctx).plan).toBe('today');
    expect(shown(numbered)).toBe('x11 x22 a13 a24');
  });

  it('reorders inside Address only for Address items', () => {
    const b = sample();
    expect(drop(b, 'p1', 'a1', 'x2')).toBe(b);
    const numbered = drop(b, 'p2', 'x2', 'x1');
    expect(effectivePlan(get(numbered, 'x2'), ctx).plan).toBe('address');
    expect(shown(numbered)).toBe('x21 x12 a13 a24');
    const cleared = railDrop(b, { projectId: 'p1', itemId: 'x1' }, ['x2', 'x1', MARK.today, 'a1', 'a2', MARK.divider, 'u1', 'u2', MARK.tomorrow, 'm1'], ctx, T1);
    expect(get(cleared, 'x1').priority).toBeNull();
  });
});
