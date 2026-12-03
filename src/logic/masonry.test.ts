import { describe, expect, it } from 'vitest';
import { masonryLayout } from './masonry';

const o = { minWidth: 300, maxWidth: 380, gap: 16 };

describe('masonryLayout', () => {
  it('fits as many min-width columns as possible, capped at max width', () => {
    expect(masonryLayout([], 1100, o)).toMatchObject({ columns: 3, columnWidth: 356, height: 0 });
    expect(masonryLayout([], 2000, o)).toMatchObject({ columns: 6, columnWidth: 320 });
    expect(masonryLayout([], 615, o).columns).toBe(1);
    expect(masonryLayout([], 616, o).columns).toBe(2);
    expect(masonryLayout([], 700, { ...o, maxWidth: 300 }).columnWidth).toBe(300);
  });

  it('always has one column, never a negative width', () => {
    expect(masonryLayout([100], 200, o)).toMatchObject({ columns: 1, columnWidth: 200 });
    expect(masonryLayout([100], -10, o).columnWidth).toBe(0);
  });

  it('places each card in the shortest column, leftmost on ties, in data order', () => {
    const l = masonryLayout([100, 300, 50, 80, 10], 1100, o);
    expect(l.positions).toEqual([
      { x: 0, y: 0 },
      { x: 372, y: 0 },
      { x: 744, y: 0 },
      { x: 744, y: 66 },
      { x: 0, y: 116 },
    ]);
    expect(l.height).toBe(300);
  });

  it('stacks a single centered column on mobile', () => {
    const l = masonryLayout([100, 50], 800, { ...o, single: 640 });
    expect(l).toEqual({ columns: 1, columnWidth: 640, positions: [{ x: 80, y: 0 }, { x: 80, y: 116 }], height: 166 });
    expect(masonryLayout([], 358, { ...o, single: 640 })).toMatchObject({ columnWidth: 358, height: 0 });
    expect(masonryLayout([], -1, { ...o, single: 640 }).columnWidth).toBe(0);
  });
});
