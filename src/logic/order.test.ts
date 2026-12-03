import { describe, expect, it } from 'vitest';
import { orderAfter, orderBefore, orderBetween } from './order';

describe('fractional order (D-26)', () => {
  it('places before the first and after the last', () => {
    expect(orderBefore([])).toBe(0);
    expect(orderBefore([3, 1, 2])).toBe(0);
    expect(orderAfter([])).toBe(0);
    expect(orderAfter([3, 1, 2])).toBe(4);
  });

  it('places between neighbours', () => {
    expect(orderBetween(null, null)).toBe(0);
    expect(orderBetween(null, 2)).toBe(1);
    expect(orderBetween(2, null)).toBe(3);
    expect(orderBetween(1, 2)).toBe(1.5);
  });
});
