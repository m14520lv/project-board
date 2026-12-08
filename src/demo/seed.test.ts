import { describe, expect, it } from 'vitest';
import { liveProjects } from '../logic/ops';
import { BoardDataSchema } from '../logic/schema';
import { projectStale, statusOverdue } from '../logic/stale';
import { sortItems } from '../logic/items';
import { dueChip, effectivePlan, planContext } from '../logic/plan';
import { railModel } from '../logic/rail';
import { d } from '../test/factories';
import { demoBoard } from './seed';

const moments = {
  'Wed 9:30': d(2026, 12, 2),
  'Mon 00:05': d(2026, 12, 7, 0, 5),
  'Fri 23:59': d(2026, 12, 4, 23, 59),
  'Sat noon': d(2026, 12, 5, 12, 0),
  'Jan 1': d(2027, 1, 1, 8, 0),
};

describe('demo seed (D-42)', () => {
  for (const [name, now] of Object.entries(moments)) {
    describe(name, () => {
      const board = demoBoard(now);
      const projects = liveProjects(board);

      it('is valid board data', () => {
        expect(BoardDataSchema.safeParse(board).success).toBe(true);
      });

      it('has 8 projects of varied length', () => {
        expect(projects).toHaveLength(8);
        const sizes = new Set(projects.map((p) => p.items.length));
        expect(sizes.size).toBeGreaterThanOrEqual(5);
      });

      it('has exactly one 1d and one 3d stale project', () => {
        const stale = projects.map((p) => projectStale(p, now, board.settings)?.label ?? null).filter(Boolean);
        expect(stale.sort()).toEqual(['1d', '3d']);
      });

      it('has exactly one overdue status', () => {
        const overdue = projects.filter((p) => statusOverdue(p, now, board.settings));
        expect(overdue.map((p) => p.id)).toEqual(['demo-vendor']);
      });

      it('has one collapsed card, a long title, long status text, and done plus archived items', () => {
        expect(projects.filter((p) => p.collapsed)).toHaveLength(1);
        expect(projects.some((p) => p.title.length > 60)).toBe(true);
        expect(projects.some((p) => (p.status.current?.text.length ?? 0) > 90)).toBe(true);
        const sorted = projects.map((p) => sortItems(p.items, now, board.settings.archiveDoneAfterDays));
        expect(sorted.some((s) => s.done.length > 0)).toBe(true);
        expect(sorted.some((s) => s.archived.length > 0)).toBe(true);
      });

      it('shows every plan state in the rail, and both date chip tones on the board (M4–M5, D-129)', () => {
        const ctx = planContext(now, board.settings);
        const rail = railModel(board, ctx);
        expect(rail.address.length).toBeGreaterThanOrEqual(2);
        expect(rail.address.some((r) => r.rank !== null)).toBe(true);
        expect(rail.numbered.length).toBeGreaterThanOrEqual(2);
        expect(rail.unnumbered.length).toBeGreaterThanOrEqual(2);
        expect(rail.tomorrow.length).toBeGreaterThanOrEqual(1);
        const chips = projects.flatMap((p) => p.items.filter((i) => i.due && !i.done && effectivePlan(i, ctx).plan === 'none'));
        expect([...new Set(chips.map((i) => dueChip(i.due!, ctx).tone))].sort()).toEqual(['later', 'soon']);
      });

      it('keeps the retired plan fields empty (D-128)', () => {
        const items = projects.flatMap((p) => p.items);
        expect(items.every((i) => i.plannedFor === null && !i.autoPlanDismissed)).toBe(true);
      });

      it('never has timestamps in the future', () => {
        const all = projects.flatMap((p) => [
          p.lastTouchedAt,
          p.createdAt,
          ...p.items.flatMap((i) => [i.createdAt, i.doneAt ?? i.createdAt]),
          ...[p.status.current, ...p.status.history].flatMap((s) => (s ? [s.createdAt] : [])),
        ]);
        for (const t of all) expect(new Date(t).getTime()).toBeLessThanOrEqual(now.getTime());
      });
    });
  }
});
