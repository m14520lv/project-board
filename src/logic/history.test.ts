import { describe, expect, it } from 'vitest';
import { makeBoard, makeItem, makeProject, makeStatus, T0 } from '../test/factories';
import { applyChanges, diffBoards, mergeSteps, projectCore } from './history';
import { createProject, deleteProject, renameProject } from './ops';
import type { BoardData } from './schema';

const T1 = '2026-12-02T18:00:00.000Z';
const T2 = '2026-12-02T18:30:00.000Z';

describe('diffBoards', () => {
  it('finds nothing when nothing changed', () => {
    const b = makeBoard([makeProject()]);
    expect(diffBoards(b, b)).toEqual([]);
    expect(diffBoards(b, { ...b, projects: [...b.projects] })).toEqual([]);
  });

  it('records project creation, edits and removal', () => {
    const empty = makeBoard();
    const created = createProject(empty, 'p1', T1, 'New');
    expect(diffBoards(empty, created)).toEqual([{ type: 'project', id: 'p1', before: null, after: projectCore(created.projects[0]!) }]);

    const renamed = renameProject(created, 'p1', 'Renamed', T2);
    const [c] = diffBoards(created, renamed);
    expect(c).toMatchObject({ type: 'project', before: { title: 'New' }, after: { title: 'Renamed' } });

    expect(diffBoards(renamed, empty)).toEqual([{ type: 'project', id: 'p1', before: projectCore(renamed.projects[0]!), after: null }]);
  });

  it('records item and status changes without a project change', () => {
    const p = makeProject({ items: [makeItem()], status: { current: makeStatus(), history: [] } });
    const b = makeBoard([p]);
    const edited: BoardData = {
      ...b,
      projects: [
        {
          ...p,
          items: [{ ...p.items[0]!, text: 'Edited' }, makeItem({ id: 'i2' })],
          status: { current: makeStatus({ id: 's2' }), history: [{ ...p.status.current!, archivedAt: T1 }] },
        },
      ],
    };
    const changes = diffBoards(b, edited);
    expect(changes.map((c) => `${c.type}:${'id' in c ? c.id : ''}`)).toEqual(['item:i1', 'item:i2', 'status:s2', 'status:s1']);
  });

  it('records items and status entries of a new project, and removed items', () => {
    const p = makeProject({ items: [makeItem()], status: { current: makeStatus(), history: [] } });
    const base = makeBoard();
    const changes = diffBoards(base, { ...base, projects: [p] });
    expect(changes.map((c) => c.type)).toEqual(['project', 'item', 'status']);

    const withP = { ...base, projects: [p] };
    const removed = diffBoards(withP, { ...base, projects: [{ ...p, items: [] }] });
    expect(removed).toEqual([{ type: 'item', projectId: 'p1', id: 'i1', before: p.items[0], after: null }]);
  });

  it('records settings changes', () => {
    const b = makeBoard();
    const next = { ...b, settings: { ...b.settings, showColorBars: false } };
    expect(diffBoards(b, next)).toEqual([{ type: 'settings', before: b.settings, after: next.settings }]);
  });
});

describe('mergeSteps', () => {
  it('keeps the earliest before and the latest after per entity', () => {
    const p = makeProject({ items: [makeItem()] });
    const b0 = makeBoard([p]);
    const b1 = renameProject(b0, 'p1', 'One', T1);
    const b2 = renameProject(b1, 'p1', 'Two', T2);
    const withItem = { ...b2, projects: [{ ...b2.projects[0]!, items: [...p.items, makeItem({ id: 'i2' })] }] };
    const merged = mergeSteps(diffBoards(b0, b1), [...diffBoards(b1, b2), ...diffBoards(b2, withItem)]);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({ type: 'project', before: { title: 'Project' }, after: { title: 'Two' } });
    expect(merged[1]).toMatchObject({ type: 'item', id: 'i2', before: null });
    const s = { ...b0, settings: { ...b0.settings, theme: 'dark' as const } };
    expect(mergeSteps(diffBoards(b0, s), diffBoards(s, b0))).toEqual([{ type: 'settings', before: b0.settings, after: b0.settings }]);
    expect(applyChanges(withItem, merged, 'undo', T2).projects[0]!.title).toBe('Project');
  });
});

describe('applyChanges', () => {
  it('undoes and redoes a rename with fresh timestamps', () => {
    const b = makeBoard([makeProject({ title: 'A' })]);
    const next = renameProject(b, 'p1', 'B', T1);
    const changes = diffBoards(b, next);

    const undone = applyChanges(next, changes, 'undo', T2);
    expect(undone.projects[0]).toMatchObject({ title: 'A', updatedAt: T2, lastTouchedAt: T0 });
    const redone = applyChanges(undone, changes, 'redo', T2);
    expect(redone.projects[0]).toMatchObject({ title: 'B', updatedAt: T2 });
  });

  it('undoes a creation as a tombstone and redoes it', () => {
    const b = makeBoard();
    const next = createProject(b, 'p1', T1, 'New');
    const changes = diffBoards(b, next);
    const undone = applyChanges(next, changes, 'undo', T2);
    expect(undone.projects[0]).toMatchObject({ id: 'p1', deletedAt: T2, updatedAt: T2 });
    const redone = applyChanges(undone, changes, 'redo', T2);
    expect(redone.projects[0]?.deletedAt).toBeUndefined();
  });

  it('undoes a deletion', () => {
    const b = makeBoard([makeProject()]);
    const next = deleteProject(b, 'p1', T1);
    const undone = applyChanges(next, diffBoards(b, next), 'undo', T2);
    expect(undone.projects[0]?.deletedAt).toBeUndefined();
  });

  it('re-adds a project that no longer exists locally', () => {
    const p = makeProject();
    const changes = diffBoards(makeBoard([p]), makeBoard());
    const restored = applyChanges(makeBoard(), changes, 'undo', T2);
    expect(restored.projects).toEqual([{ ...p, updatedAt: T2 }]);
  });

  it('skips a creation undo when the project is already gone', () => {
    const changes = diffBoards(makeBoard(), createProject(makeBoard(), 'p1', T1));
    expect(applyChanges(makeBoard(), changes, 'undo', T2).projects).toEqual([]);
  });

  it('keeps other devices’ edits to untouched entities', () => {
    const p = makeProject({ items: [makeItem({ id: 'mine' }), makeItem({ id: 'theirs', text: 'old' })] });
    const b = makeBoard([p]);
    const mine = { ...b, projects: [{ ...p, items: [{ ...p.items[0]!, text: 'edited' }, p.items[1]!] }] };
    const changes = diffBoards(b, mine);

    // Meanwhile a sync updated "theirs" and the project title.
    const synced = {
      ...mine,
      projects: [{ ...mine.projects[0]!, title: 'Remote title', items: [mine.projects[0]!.items[0]!, { ...p.items[1]!, text: 'remote' }] }],
    };
    const undone = applyChanges(synced, changes, 'undo', T2);
    const items = undone.projects[0]!.items;
    expect(items.find((i) => i.id === 'mine')?.text).toBe('Task');
    expect(items.find((i) => i.id === 'theirs')?.text).toBe('remote');
    expect(undone.projects[0]!.title).toBe('Remote title');
  });

  it('restores items: tombstones created ones, re-adds removed ones', () => {
    const p = makeProject({ items: [makeItem()] });
    const added = { ...p, items: [...p.items, makeItem({ id: 'i2' })] };
    const changes = diffBoards(makeBoard([p]), makeBoard([added]));
    const undone = applyChanges(makeBoard([added]), changes, 'undo', T2);
    expect(undone.projects[0]!.items.find((i) => i.id === 'i2')).toMatchObject({ deletedAt: T2 });

    const alreadyGone = applyChanges(makeBoard([p]), changes, 'undo', T2);
    expect(alreadyGone.projects[0]!.items).toEqual(p.items);

    const removed = diffBoards(makeBoard([p]), makeBoard([{ ...p, items: [] }]));
    const back = applyChanges(makeBoard([{ ...p, items: [] }]), removed, 'undo', T2);
    expect(back.projects[0]!.items).toEqual([{ ...p.items[0], updatedAt: T2 }]);
  });

  it('restores status entries and re-derives current/history', () => {
    const cur = makeStatus({ id: 'old', createdAt: T0 });
    const p = makeProject({ status: { current: cur, history: [] } });
    const archived = {
      ...p,
      status: { current: makeStatus({ id: 'new', createdAt: T1 }), history: [{ ...cur, archivedAt: T1 }] },
    };
    const changes = diffBoards(makeBoard([p]), makeBoard([archived]));
    const undone = applyChanges(makeBoard([archived]), changes, 'undo', T2);
    expect(undone.projects[0]!.status.current?.id).toBe('old');
    expect(undone.projects[0]!.status.history).toMatchObject([{ id: 'new', deletedAt: T2 }]);
  });

  it('ignores changes for projects that are missing', () => {
    const p = makeProject({ items: [makeItem()] });
    const changes = diffBoards(makeBoard([p]), makeBoard([{ ...p, items: [] }]));
    expect(applyChanges(makeBoard(), changes, 'undo', T2).projects).toEqual([]);
  });

  it('restores settings', () => {
    const b = makeBoard();
    const next = { ...b, settings: { ...b.settings, theme: 'dark' as const } };
    const undone = applyChanges(next, diffBoards(b, next), 'undo', T2);
    expect(undone.settings).toEqual({ ...b.settings, updatedAt: T2 });
  });

  it('keeps a later mute when undoing an older settings change, and keeps project keywords in the core (§18.4)', () => {
    const b = makeBoard();
    const dark = { ...b, settings: { ...b.settings, theme: 'dark' as const } };
    const steps = diffBoards(b, dark);
    const muted = { ...dark, settings: { ...dark.settings, suggestions: { ...dark.settings.suggestions, mutedUntil: T2 } } };
    const undone = applyChanges(muted, steps, 'undo', T2);
    expect(undone.settings).toMatchObject({ theme: b.settings.theme, suggestions: { mutedUntil: T2 } });

    const off = { ...b, settings: { ...b.settings, suggestions: { ...b.settings.suggestions, enabled: false } } };
    expect(applyChanges(off, diffBoards(b, off), 'undo', T2).settings.suggestions.enabled).toBe(true);

    const p = makeProject();
    expect(projectCore({ ...p, keywords: ['pricing'] }).keywords).toEqual(['pricing']);
  });
});

describe('tracker link and undo (D-109)', () => {
  const link = {
    id: 2062,
    orgId: 1,
    url: 'https://tracker.example.com/2062',
    cached: { name: 'A', status: 'on_track' as const, statusLabel: '', dri: null, shipDate: null, latestUpdate: null, fetchedAt: T0 },
  };

  it('undoing a link change restores the old link on a fresh link clock', () => {
    const before = makeBoard([makeProject()]);
    const after: BoardData = { ...before, projects: [{ ...before.projects[0]!, tracker: link, trackerUpdatedAt: T1 }] };
    const step = diffBoards(before, after);
    expect(step).toHaveLength(1);
    const undone = applyChanges(after, step, 'undo', T2);
    expect(undone.projects[0]).toMatchObject({ tracker: null, trackerUpdatedAt: T2 });
  });

  it('undoing a rename keeps a link that refreshed in the background meanwhile', () => {
    const before = makeBoard([makeProject({ tracker: link })]);
    const renamed = renameProject(before, 'p1', 'New', T1);
    const step = diffBoards(before, renamed);
    const refreshed = { ...link, cached: { ...link.cached, name: 'B' } };
    const later: BoardData = { ...renamed, projects: [{ ...renamed.projects[0]!, tracker: refreshed, trackerUpdatedAt: T1 }] };
    const undone = applyChanges(later, step, 'undo', T2);
    expect(undone.projects[0]).toMatchObject({ title: 'Project', tracker: refreshed, trackerUpdatedAt: T1 });
  });
});
