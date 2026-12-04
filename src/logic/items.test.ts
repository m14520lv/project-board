import { describe, expect, it } from 'vitest';
import { d, makeItem, makeProject, MON_FRI } from '../test/factories';
import { isArchivedDone, projectSummary, sortItems } from './items';
import { planContext } from './plan';

const now = d(2026, 12, 9, 9, 30);
const CTX = planContext(d(2026, 12, 2), MON_FRI);
const doneOn = (y: number, m: number, day: number) => d(y, m, day, 18).toISOString();

describe('isArchivedDone (7 calendar days, D-16)', () => {
  it('keeps items done 7 days ago, archives at 8', () => {
    expect(isArchivedDone(makeItem({ done: true, doneAt: doneOn(2026, 12, 2) }), now, 7)).toBe(false);
    expect(isArchivedDone(makeItem({ done: true, doneAt: doneOn(2026, 12, 1) }), now, 7)).toBe(true);
  });

  it('never archives open items or items without doneAt', () => {
    expect(isArchivedDone(makeItem({ done: false, doneAt: doneOn(2026, 1, 1) }), now, 7)).toBe(false);
    expect(isArchivedDone(makeItem({ done: true, doneAt: null }), now, 7)).toBe(false);
  });
});

describe('sortItems', () => {
  it('orders open by order, done by doneAt newest first, and splits archived', () => {
    const items = [
      makeItem({ id: 'b', order: 2 }),
      makeItem({ id: 'a', order: 1 }),
      makeItem({ id: 'a2', order: 1 }),
      makeItem({ id: 'old', done: true, doneAt: doneOn(2026, 11, 20) }),
      makeItem({ id: 'd1', done: true, doneAt: doneOn(2026, 12, 7) }),
      makeItem({ id: 'd2', done: true, doneAt: doneOn(2026, 12, 8) }),
      makeItem({ id: 'd3', done: true, doneAt: null, order: 5 }),
      makeItem({ id: 'd4', done: true, doneAt: null, order: 4 }),
      makeItem({ id: 'gone', deletedAt: doneOn(2026, 12, 8) }),
    ];
    const s = sortItems(items, now, 7);
    expect(s.open.map((i) => i.id)).toEqual(['a', 'a2', 'b']);
    expect(s.done.map((i) => i.id)).toEqual(['d2', 'd1', 'd4', 'd3']);
    expect(s.archived.map((i) => i.id)).toEqual(['old']);
  });
});

describe('projectSummary', () => {
  it('counts open checklist items only', () => {
    const p = makeProject({
      items: [
        makeItem({ id: '1' }),
        makeItem({ id: '2' }),
        makeItem({ id: '3', kind: 'bullet' }),
        makeItem({ id: '4', done: true, doneAt: doneOn(2026, 12, 8) }),
        makeItem({ id: '5', deletedAt: doneOn(2026, 12, 8) }),
      ],
    });
    expect(projectSummary(p, CTX)).toBe('2 open');
    expect(projectSummary(makeProject(), CTX)).toBe('Nothing open');
  });

  it('adds Today (with Address) and due-soon counts', () => {
    const p = makeProject({
      items: [
        makeItem({ id: '1', plannedFor: '2026-12-02' }),
        makeItem({ id: '2', plannedFor: '2026-12-01' }),
        makeItem({ id: '3', due: '2026-12-02' }),
        makeItem({ id: '4', due: '2026-12-04' }),
        makeItem({ id: '5', due: '2026-12-30' }),
      ],
    });
    expect(projectSummary(p, CTX)).toBe('5 open · 3 today · 2 due soon');
  });
});
