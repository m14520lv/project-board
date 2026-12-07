import { describe, expect, it } from 'vitest';
import { makeBoard, makeProject, makeStatus, T0 } from '../test/factories';
import { diffBoards, applyChanges } from './history';
import {
  addStatus,
  archivedProjects,
  archiveProject,
  moveProject,
  restoreProject,
  setTheme,
  cleanStatusText,
  createProject,
  deleteProject,
  editStatus,
  findProject,
  liveProjects,
  renameProject,
  setCollapsed,
  setProjectColor,
} from './ops';

const T1 = '2026-12-02T18:00:00.000Z';

describe('board ops', () => {
  it('lists live projects in order, skipping deleted and archived', () => {
    const b = makeBoard([
      makeProject({ id: 'b', order: 2 }),
      makeProject({ id: 'a', order: 1 }),
      makeProject({ id: 'a0', order: 1 }),
      makeProject({ id: 'gone', deletedAt: T0 }),
      makeProject({ id: 'shelved', archivedAt: T0 }),
    ]);
    expect(liveProjects(b).map((p) => p.id)).toEqual(['a', 'a0', 'b']);
    expect(findProject(b, 'a')?.id).toBe('a');
    expect(findProject(b, 'gone')).toBeUndefined();
  });

  it('creates new projects at the start of the board', () => {
    const one = createProject(makeBoard(), 'p1', T1);
    expect(one.projects[0]).toMatchObject({ id: 'p1', title: '', order: 0, lastTouchedAt: T1, createdAt: T1 });
    const two = createProject(one, 'p2', T1, 'Second');
    expect(liveProjects(two).map((p) => p.id)).toEqual(['p2', 'p1']);
  });

  it('renames as a touch, and is a no-op for the same title or a deleted project', () => {
    const b = makeBoard([makeProject({ title: 'A' })]);
    expect(renameProject(b, 'p1', 'B', T1).projects[0]).toMatchObject({ title: 'B', updatedAt: T1, lastTouchedAt: T1 });
    expect(renameProject(b, 'p1', 'A', T1)).toBe(b);
    expect(renameProject(b, 'missing', 'X', T1)).toBe(b);
    const deleted = makeBoard([makeProject({ deletedAt: T0 })]);
    expect(renameProject(deleted, 'p1', 'X', T1)).toBe(deleted);
  });

  it('sets color without touching', () => {
    const b = makeBoard([makeProject()]);
    const colored = setProjectColor(b, 'p1', 'sky', T1);
    expect(colored.projects[0]).toMatchObject({ color: 'sky', updatedAt: T1, lastTouchedAt: T0 });
    expect(setProjectColor(colored, 'p1', 'sky', T1)).toBe(colored);
  });

  it('collapses and expands without touching', () => {
    const b = makeBoard([makeProject()]);
    const closed = setCollapsed(b, 'p1', true, T1);
    expect(closed.projects[0]).toMatchObject({ collapsed: true, updatedAt: T1, lastTouchedAt: T0 });
    expect(setCollapsed(closed, 'p1', true, T1)).toBe(closed);
  });

  it('deletes as a tombstone', () => {
    const b = makeBoard([makeProject()]);
    expect(deleteProject(b, 'p1', T1).projects[0]).toMatchObject({ deletedAt: T1, updatedAt: T1 });
  });
});

describe('status ops', () => {
  const OLD = '2026-11-20T17:00:00.000Z';
  const older = makeStatus({ id: 's0', text: 'Kickoff', createdAt: '2026-11-10T17:00:00.000Z', archivedAt: OLD, updatedAt: OLD });
  const withStatus = () => makeBoard([makeProject({ status: { current: makeStatus({ createdAt: OLD, updatedAt: OLD }), history: [older] } })]);

  it('cleans status text to one trimmed line', () => {
    expect(cleanStatusText('  Waiting on\n legal   review ')).toBe('Waiting on legal review');
  });

  it('archives the current status into history and writes the new one as a touch', () => {
    const next = addStatus(withStatus(), 'p1', 's2', '  Signed!  ', T1).projects[0]!;
    expect(next.status.current).toEqual({ id: 's2', text: 'Signed!', createdAt: T1, updatedAt: T1 });
    expect(next.status.history.map((e) => e.id)).toEqual(['s1', 's0']);
    expect(next.status.history[0]).toMatchObject({ text: 'On track', createdAt: OLD, archivedAt: T1, updatedAt: T1 });
    expect(next.status.history[1]).toBe(older);
    expect(next).toMatchObject({ lastTouchedAt: T1, updatedAt: T0 });
  });

  it('adds a first status without archiving anything', () => {
    const next = addStatus(makeBoard([makeProject()]), 'p1', 's1', 'Started', T1).projects[0]!;
    expect(next.status).toEqual({ current: { id: 's1', text: 'Started', createdAt: T1, updatedAt: T1 }, history: [] });
  });

  it('ignores an empty new status or an unknown project', () => {
    const b = withStatus();
    expect(addStatus(b, 'p1', 's2', ' \n ', T1)).toBe(b);
    expect(addStatus(b, 'missing', 's2', 'Hi', T1)).toBe(b);
  });

  it('quick-fixes the current text in place, keeping its date', () => {
    const next = editStatus(withStatus(), 'p1', 'On track for the 14th', T1).projects[0]!;
    expect(next.status.current).toMatchObject({ id: 's1', text: 'On track for the 14th', createdAt: OLD, updatedAt: T1 });
    expect(next.status.history).toEqual([older]);
    expect(next).toMatchObject({ lastTouchedAt: T1, updatedAt: T0 });
  });

  it('ignores a quick fix that is empty, unchanged, or has no current status', () => {
    const b = withStatus();
    expect(editStatus(b, 'p1', '  ', T1)).toBe(b);
    expect(editStatus(b, 'p1', ' On track ', T1)).toBe(b);
    const none = makeBoard([makeProject()]);
    expect(editStatus(none, 'p1', 'Hi', T1)).toBe(none);
  });

  it('undoes a new status back to the archived one, touch included', () => {
    const before = withStatus();
    const after = addStatus(before, 'p1', 's2', 'Signed', T1);
    const undone = applyChanges(after, diffBoards(before, after), 'undo', '2026-12-02T18:05:00.000Z').projects[0]!;
    expect(undone.status.current).toMatchObject({ id: 's1', text: 'On track' });
    expect(undone.status.current?.archivedAt).toBeUndefined();
    expect(undone.status.history.map((e) => [e.id, Boolean(e.deletedAt)])).toEqual([
      ['s2', true],
      ['s0', false],
    ]);
    expect(undone.lastTouchedAt).toBe(T0);
  });
});

describe('M7 board ops', () => {
  const board = makeBoard([
    makeProject({ id: 'a', order: 0 }),
    makeProject({ id: 'b', order: 1 }),
    makeProject({ id: 'c', order: 2 }),
    makeProject({ id: 'z', order: 3, archivedAt: T0 }),
    makeProject({ id: 'y', order: 4, archivedAt: T1 }),
    makeProject({ id: 'x', order: 5, archivedAt: T1, deletedAt: T1 }),
  ]);
  const ids = (b: typeof board) => liveProjects(b).map((p) => p.id);

  it('lists archived projects, newest archive first, without deleted ones', () => {
    expect(archivedProjects(board).map((p) => p.id)).toEqual(['y', 'z']);
    const tie = makeBoard([makeProject({ id: 'n', archivedAt: T0 }), makeProject({ id: 'm', archivedAt: T0 })]);
    expect(archivedProjects(tie).map((p) => p.id)).toEqual(['m', 'n']);
  });

  it('archives and restores without touching, keeping the board position', () => {
    const archived = archiveProject(board, 'b', T1);
    expect(ids(archived)).toEqual(['a', 'c']);
    const b = findProject(archived, 'b')!;
    expect(b).toMatchObject({ archivedAt: T1, updatedAt: T1, lastTouchedAt: T0 });
    expect(archiveProject(archived, 'b', T1)).toBe(archived);
    const restored = restoreProject(archived, 'b', T1);
    expect(ids(restored)).toEqual(['a', 'b', 'c']);
    expect(findProject(restored, 'b')).toMatchObject({ archivedAt: null, lastTouchedAt: T0 });
    expect(restoreProject(board, 'a', T1)).toBe(board);
  });

  it('moves a project to an index by changing only its own order', () => {
    expect(ids(moveProject(board, 'a', 2, T1))).toEqual(['b', 'c', 'a']);
    expect(ids(moveProject(board, 'c', 0, T1))).toEqual(['c', 'a', 'b']);
    expect(ids(moveProject(board, 'a', 1, T1))).toEqual(['b', 'a', 'c']);
    expect(ids(moveProject(board, 'c', 99, T1))).toEqual(['a', 'b', 'c']);
    const moved = moveProject(board, 'a', 1, T1);
    expect(diffBoards(board, moved)).toHaveLength(1);
    expect(findProject(moved, 'a')).toMatchObject({ order: 1.5, updatedAt: T1, lastTouchedAt: T0 });
    expect(moveProject(board, 'b', 1, T1)).toBe(board);
    expect(moveProject(board, 'z', 0, T1)).toBe(board);
    expect(moveProject(board, 'a', -3, T1)).toBe(board);
  });

  it('sets the theme as a settings change', () => {
    const dark = setTheme(board, 'dark', T1);
    expect(dark.settings).toMatchObject({ theme: 'dark', updatedAt: T1 });
    expect(setTheme(dark, 'dark', T1)).toBe(dark);
    expect(applyChanges(dark, diffBoards(board, dark), 'undo', T1).settings.theme).toBe('auto');
  });
});
