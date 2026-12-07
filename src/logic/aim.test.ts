import { describe, expect, it } from 'vitest';
import { inBox, inSafeArea, inTriangle } from './aim';

const menu = { left: 0, top: 22, right: 74, bottom: 48 };

describe('inBox', () => {
  it('includes edges and slack', () => {
    expect(inBox({ x: 0, y: 22 }, menu)).toBe(true);
    expect(inBox({ x: -3, y: 30 }, menu)).toBe(false);
    expect(inBox({ x: -3, y: 30 }, menu, 4)).toBe(true);
    expect(inBox({ x: 40, y: 52 }, menu, 4)).toBe(true);
    expect(inBox({ x: 40, y: 53 }, menu, 4)).toBe(false);
  });
});

describe('inTriangle', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 10, y: 0 };
  const c = { x: 0, y: 10 };
  it('works in both windings and on edges', () => {
    expect(inTriangle({ x: 2, y: 2 }, a, b, c)).toBe(true);
    expect(inTriangle({ x: 2, y: 2 }, a, c, b)).toBe(true);
    expect(inTriangle({ x: 5, y: 0 }, a, b, c)).toBe(true);
    expect(inTriangle({ x: 8, y: 8 }, a, b, c)).toBe(false);
    expect(inTriangle({ x: -1, y: 2 }, a, b, c)).toBe(false);
  });
});

describe('inSafeArea', () => {
  // The pointer left an 18 px marker (x 4..22, y 0..20) through its right side; the menu sits 2 px below the marker.
  const apex = { x: 23, y: 12 };
  it('keeps a diagonal toward the far end of the menu', () => {
    expect(inSafeArea({ x: 40, y: 18 }, apex, menu, 8)).toBe(true);
    expect(inSafeArea({ x: 70, y: 20 }, apex, menu, 8)).toBe(true);
  });
  it('keeps a pointer slightly outside the menu’s edges', () => {
    expect(inSafeArea({ x: 79, y: 35 }, apex, menu, 8)).toBe(true);
    expect(inSafeArea({ x: 30, y: 55 }, apex, menu, 8)).toBe(true);
  });
  it('drops a move away from the menu', () => {
    expect(inSafeArea({ x: 60, y: 8 }, apex, menu, 8)).toBe(false);
    expect(inSafeArea({ x: 95, y: 35 }, apex, menu, 8)).toBe(false);
    expect(inSafeArea({ x: 30, y: 70 }, apex, menu, 8)).toBe(false);
  });
});
