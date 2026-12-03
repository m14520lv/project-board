import { describe, expect, it } from 'vitest';
import { makeStatus } from '../test/factories';
import { flattenStatus, normalizeStatus, visibleHistory } from './status';

const at = (day: number) => `2026-11-${String(day).padStart(2, '0')}T17:00:00.000Z`;

describe('status normalization (D-08)', () => {
  it('flattens current + history', () => {
    const cur = makeStatus({ id: 'c' });
    const old = makeStatus({ id: 'o', archivedAt: at(2) });
    expect(flattenStatus({ current: cur, history: [old] })).toEqual([cur, old]);
    expect(flattenStatus({ current: null, history: [old] })).toEqual([old]);
  });

  it('picks the newest live entry as current, the rest newest first', () => {
    const a = makeStatus({ id: 'a', createdAt: at(1), archivedAt: at(5) });
    const b = makeStatus({ id: 'b', createdAt: at(5) });
    const c = makeStatus({ id: 'c', createdAt: at(9), deletedAt: at(9) });
    const tie = makeStatus({ id: 'aa', createdAt: at(1), archivedAt: at(5) });
    const s = normalizeStatus([a, b, c, tie]);
    expect(s.current?.id).toBe('b');
    expect(s.history.map((e) => e.id)).toEqual(['c', 'a', 'aa']);
    expect(visibleHistory(s).map((e) => e.id)).toEqual(['a', 'aa']);
  });

  it('has no current when everything is archived', () => {
    expect(normalizeStatus([makeStatus({ archivedAt: at(3) })]).current).toBeNull();
  });
});
