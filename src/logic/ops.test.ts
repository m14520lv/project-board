import { describe, expect, it } from 'vitest';
import { makeBoard, makeProject, T0 } from '../test/factories';
import { createProject, deleteProject, findProject, liveProjects, renameProject, setProjectColor } from './ops';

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

  it('deletes as a tombstone', () => {
    const b = makeBoard([makeProject()]);
    expect(deleteProject(b, 'p1', T1).projects[0]).toMatchObject({ deletedAt: T1, updatedAt: T1 });
  });
});
