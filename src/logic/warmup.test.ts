import { describe, expect, it } from 'vitest';
import { makeBoard, makeItem, makeProject, T0 } from '../test/factories';
import { saveDelay } from './save';
import { warmEditorPath } from './warmup';

describe('warmEditorPath', () => {
  it('simulates one merged typing step (item text and project edit stamp) on the first live item, leaving the board untouched', () => {
    const board = makeBoard([
      makeProject({ id: 'gone', archivedAt: T0, items: [makeItem({ id: 'a' })] }),
      makeProject({ id: 'p1', items: [makeItem({ id: 'x', text: 'Old', deletedAt: T0 }), makeItem({ id: 'y', text: 'Live' })] }),
    ]);
    const snapshot = structuredClone(board);
    expect(warmEditorPath(board, '2026-12-03T10:00:00.000Z')).toBe(2);
    expect(board).toEqual(snapshot);
  });

  it('does nothing on a board without items', () => {
    expect(warmEditorPath(makeBoard([makeProject({ items: [] })]), T0)).toBe(0);
    expect(warmEditorPath(makeBoard(), T0)).toBe(0);
  });
});

describe('saveDelay', () => {
  it('waits the debounce after an edit, but never past the max wait since the first unsaved edit', () => {
    expect(saveDelay(1000, 1000, 400, 2000)).toBe(400);
    expect(saveDelay(1000, 2800, 400, 2000)).toBe(200);
    expect(saveDelay(1000, 3500, 400, 2000)).toBe(0);
  });
});
