import { describe, expect, it } from 'vitest';
import { makeBoard, makeItem, makeProject, makeStatus, T0 } from '../test/factories';
import { describeImport, exportJSON, readImport, replaceBoard } from './transfer';

const T1 = '2026-12-03T18:00:00.000Z';

describe('export and import JSON', () => {
  it('round-trips a board and summarizes it', () => {
    const b = makeBoard([
      makeProject({ items: [makeItem({ id: 'a' }), makeItem({ id: 'b', done: true }), makeItem({ id: 'c', kind: 'text' }), makeItem({ id: 'x', deletedAt: T0 })] }),
      makeProject({ id: 'p2', archivedAt: T0 }),
      makeProject({ id: 'p3', deletedAt: T0 }),
    ]);
    const text = exportJSON(b);
    expect(text.endsWith('}\n')).toBe(true);
    const r = readImport(text);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data).toEqual(b);
    expect(r.summary).toEqual({ projects: 1, archived: 1, items: 3, open: 1 });
    expect(describeImport(r.summary)).toBe('1 project (plus 1 archived) and 3 items, 1 open.');
    expect(describeImport({ projects: 2, archived: 0, items: 1, open: 0 })).toBe('2 projects and 1 item, 0 open.');
  });

  it('rejects non-JSON, empty, and invalid files without throwing', () => {
    expect(readImport('nope')).toEqual({ kind: 'error', message: 'That file isn’t JSON.' });
    expect(readImport('{}')).toEqual({ kind: 'error', message: 'That file has no board in it.' });
    expect(readImport('{"schemaVersion": 1}').kind).toBe('error');
  });
});

describe('replaceBoard (D-09)', () => {
  it('restamps everything imported and tombstones what the file lacks', () => {
    const current = makeBoard([
      makeProject({
        id: 'keep',
        items: [makeItem({ id: 'k' }), makeItem({ id: 'old' }), makeItem({ id: 'dead', deletedAt: T0 })],
        status: { current: makeStatus({ id: 's-old' }), history: [] },
      }),
      makeProject({ id: 'drop' }),
    ]);
    const incoming = makeBoard([
      makeProject({ id: 'keep', title: 'Imported', items: [makeItem({ id: 'k', text: 'New' })], status: { current: makeStatus({ id: 's-new' }), history: [makeStatus({ id: 's-h' })] } }),
      makeProject({ id: 'fresh' }),
    ]);
    const out = replaceBoard(current, incoming, T1);
    const keep = out.projects.find((p) => p.id === 'keep')!;
    expect(keep).toMatchObject({ title: 'Imported', updatedAt: T1 });
    expect(keep.items.map((i) => [i.id, i.updatedAt, i.deletedAt])).toEqual([
      ['k', T1, undefined],
      ['old', T1, T1],
      ['dead', T0, T0],
    ]);
    expect(keep.status.current).toMatchObject({ id: 's-new', updatedAt: T1 });
    expect(keep.status.history.map((s) => [s.id, s.deletedAt])).toEqual([
      ['s-h', undefined],
      ['s-old', T1],
    ]);
    expect(out.projects.find((p) => p.id === 'fresh')!.updatedAt).toBe(T1);
    expect(out.projects.find((p) => p.id === 'drop')).toMatchObject({ deletedAt: T1, updatedAt: T1 });
    expect(out.settings.updatedAt).toBe(T1);
  });

  it('handles an incoming project with no status', () => {
    const out = replaceBoard(makeBoard([]), makeBoard([makeProject({ id: 'n' })]), T1);
    expect(out.projects[0]!.status).toEqual({ current: null, history: [] });
  });
});
