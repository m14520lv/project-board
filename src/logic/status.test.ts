import { describe, expect, it } from 'vitest';
import { makeStatus } from '../test/factories';
import { flattenStatus, historyRows, normalizeStatus, visibleHistory } from './status';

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

describe('history popover rows (D-159)', () => {
  const rows = (s: Parameters<typeof historyRows>[0]) => historyRows(s).map((r) => `${r.entry.id}${r.current ? '*' : ''}`);

  it('puts the current status first, marked current, then visible history newest first', () => {
    const s = normalizeStatus([
      makeStatus({ id: 'old', createdAt: at(1), archivedAt: at(5) }),
      makeStatus({ id: 'now', createdAt: at(5) }),
      makeStatus({ id: 'gone', createdAt: at(3), archivedAt: at(4), deletedAt: at(4) }),
      makeStatus({ id: 'mid', createdAt: at(3), archivedAt: at(5) }),
    ]);
    expect(rows(s)).toEqual(['now*', 'mid', 'old']);
  });

  it('shows only history when there is no current status', () => {
    const s = normalizeStatus([makeStatus({ id: 'a', archivedAt: at(3) })]);
    expect(rows(s)).toEqual(['a']);
    expect(rows({ current: null, history: [] })).toEqual([]);
  });

  it('leaves out a blank or tombstoned current', () => {
    const past = makeStatus({ id: 'p', createdAt: at(1), archivedAt: at(2) });
    expect(rows({ current: makeStatus({ id: 'c', text: '   ' }), history: [past] })).toEqual(['p']);
    expect(rows({ current: makeStatus({ id: 'c', deletedAt: at(3) }), history: [past] })).toEqual(['p']);
  });

  it('keeps an entry marked deleted in the tracker as current (its mark shows beside it)', () => {
    const cur = makeStatus({ id: 'c', externalDeletedAt: at(4) });
    expect(rows({ current: cur, history: [] })).toEqual(['c*']);
  });
});
