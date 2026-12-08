import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeEvent, makeItem, makeProject, MON_FRI } from '../test/factories';
import { applyDayPlan, dayPlanRequest, defaultEntries, fitToSlots, parseDayPlan, planDay, type PlanEntry } from './dayplan';
import { planContext } from './plan';
import { ranks } from './schedule';
import type { BoardData } from './schema';

const NOW = d(2026, 12, 2);
const ctx = planContext(NOW, MON_FRI);
const T = NOW.toISOString();
const TODAY = '2026-12-02';
const board: BoardData = {
  ...makeBoard([
    makeProject({
      id: 'a',
      title: 'Spring launch',
      items: [
        makeItem({ id: 'n1', text: 'Numbered', plannedFor: TODAY, priority: 1 }),
        makeItem({ id: 'u1', text: 'Unnumbered', plannedFor: TODAY, order: 1 }),
        makeItem({ id: 'late', text: 'Overdue', plannedFor: '2026-12-01', order: 2 }),
        makeItem({ id: 'tmrw', text: 'Tomorrow', plannedFor: '2026-12-03', order: 3 }),
      ],
    }),
    makeProject({ id: 'b', title: '', items: [makeItem({ id: 'b1', text: 'Other', due: TODAY })] }),
  ]),
  calendar: { events: [makeEvent(d(2026, 12, 2, 10, 0), 60), makeEvent(d(2026, 12, 2, 11, 30), 30, { id: 'e2' })], fetchedAt: T },
};
const t = (h: number, m = 0) => d(2026, 12, 2, h, m).getTime();
const ref = (projectId: string, itemId: string) => ({ projectId, itemId });

describe('Plan my day (§18.7)', () => {
  it('starts from Address, then numbered, then the rest, 30 minutes each', () => {
    expect(defaultEntries(board, ctx)).toEqual([
      { ref: ref('a', 'late'), text: 'Overdue', project: 'Spring launch', minutes: 30 },
      { ref: ref('a', 'n1'), text: 'Numbered', project: 'Spring launch', minutes: 30 },
      { ref: ref('a', 'u1'), text: 'Unnumbered', project: 'Spring launch', minutes: 30 },
      { ref: ref('b', 'b1'), text: 'Other', project: 'Untitled', minutes: 30 },
    ]);
  });

  it('sends today’s items and free time to the model', () => {
    const r = dayPlanRequest(board, ctx);
    expect(r.system).toContain('[{"from":"09:30","to":"10:00"},{"from":"11:00","to":"11:30"},{"from":"12:00","to":"18:00"}]');
    expect(JSON.parse(r.user)).toEqual([
      { ref: 'a/late', project: 'Spring launch', text: 'Overdue', overdue: true },
      { ref: 'a/n1', project: 'Spring launch', text: 'Numbered', overdue: false },
      { ref: 'a/u1', project: 'Spring launch', text: 'Unnumbered', overdue: false },
      { ref: 'b/b1', project: 'Untitled', text: 'Other', overdue: false },
    ]);
  });

  it('checks the model’s order: unknown refs dropped, minutes snapped, missing items appended', () => {
    const raw = {
      order: [
        { ref: 'b/b1', minutes: 100 },
        { ref: 'a/tmrw', minutes: 30 },
        { ref: 'a/u1', minutes: 'long' },
        { ref: 'b/b1', minutes: 15 },
        'junk',
        { ref: 'a/n1', minutes: 7 },
      ],
    };
    expect(parseDayPlan(raw, board, ctx).map((e) => [e.ref.itemId, e.minutes])).toEqual([
      ['b1', 90],
      ['u1', 30],
      ['n1', 15],
      ['late', 30],
    ]);
    expect(parseDayPlan('nope', board, ctx).map((e) => e.ref.itemId)).toEqual(['late', 'n1', 'u1', 'b1']);
  });

  it('lays items into free time in order, skipping gaps too short, and reports what does not fit', () => {
    const e = (id: string, minutes: number): PlanEntry => ({ ref: ref('a', id), text: id, project: 'P', minutes });
    const slots = [
      { start: t(9, 30), end: t(10) },
      { start: t(11), end: t(12) },
    ];
    const plan = fitToSlots([e('a', 15), e('b', 45), e('c', 15), e('d', 60)], slots);
    expect(plan.placed.map((p) => [p.ref.itemId, p.start, p.end])).toEqual([
      ['a', t(9, 30), t(9, 45)],
      ['b', t(11), t(11, 45)],
      ['c', t(11, 45), t(12)],
    ]);
    expect(plan.overflow.map((p) => p.ref.itemId)).toEqual(['d']);
  });

  it('planDay uses today’s free time', () => {
    const plan = planDay(board, defaultEntries(board, ctx), ctx);
    expect(plan.placed.map((p) => p.start)).toEqual([t(9, 30), t(11), t(12), t(12, 30)]);
  });

  it('applying it numbers the items in plan order', () => {
    const out = applyDayPlan(board, parseDayPlan({ order: [{ ref: 'b/b1', minutes: 30 }, { ref: 'a/u1', minutes: 30 }] }, board, ctx), ctx, T);
    const r = ranks(out, ctx);
    expect(['b1', 'u1', 'late', 'n1'].map((id) => r.get(id))).toEqual([1, 2, 3, 4]);
  });
});
