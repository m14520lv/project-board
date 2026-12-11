import { describe, expect, it } from 'vitest';
import { makeBoard, makeItem, makeProject, makeStatus, T0 } from '../test/factories';
import { boardCounts, hasContent, mergeBoards, pick, purgeTombstones, resolveConnect, sameBoard } from './merge';

const T1 = '2026-12-03T18:00:00.000Z';
const T2 = '2026-12-04T18:00:00.000Z';

describe('pick', () => {
  it('takes the newer updatedAt, prefers a tombstone on a tie, else this device', () => {
    const a = { id: 'x', updatedAt: T1 };
    const b = { id: 'x', updatedAt: T0 };
    expect(pick(a, b)).toBe(a);
    expect(pick(b, a)).toBe(a);
    const dead = { id: 'x', updatedAt: T1, deletedAt: T1 };
    expect(pick(a, dead)).toBe(dead);
    expect(pick(dead, a)).toBe(dead);
    const same = { id: 'x', updatedAt: T1 };
    expect(pick(a, same)).toBe(a);
  });
});

describe('mergeBoards (D-08)', () => {
  it('merges concurrent edits to different items of the same card from two devices', () => {
    const base = makeProject({ items: [makeItem({ id: 'a', text: 'A' }), makeItem({ id: 'b', text: 'B' })] });
    const phone = makeBoard([{ ...base, items: [makeItem({ id: 'a', text: 'A from phone', updatedAt: T1 }), makeItem({ id: 'b', text: 'B' })] }]);
    const laptop = makeBoard([
      {
        ...base,
        items: [makeItem({ id: 'a', text: 'A' }), makeItem({ id: 'b', text: 'B from laptop', updatedAt: T2 }), makeItem({ id: 'c', text: 'New', updatedAt: T2 })],
      },
    ]);
    const merged = mergeBoards(phone, laptop);
    const texts = merged.projects[0]!.items.map((i) => i.text).sort();
    expect(texts).toEqual(['A from phone', 'B from laptop', 'New']);
    expect(mergeBoards(laptop, phone).projects[0]!.items.map((i) => i.text).sort()).toEqual(texts);
  });

  it('merges project fields by project updatedAt, and lastTouchedAt takes the later value', () => {
    const a = makeBoard([makeProject({ title: 'Old title', updatedAt: T0, lastTouchedAt: T2 })]);
    const b = makeBoard([makeProject({ title: 'New title', color: 'sage', updatedAt: T1, lastTouchedAt: T1 })]);
    const p = mergeBoards(a, b).projects[0]!;
    expect(p.title).toBe('New title');
    expect(p.color).toBe('sage');
    expect(p.lastTouchedAt).toBe(T2);
    expect(mergeBoards(b, a).projects[0]!.lastTouchedAt).toBe(T2);
  });

  it('a "deleted in the tracker" mark merges by updatedAt like any field, both ways (D-150)', () => {
    const entry = makeStatus({ id: 'trk-u1', source: 'tracker', externalId: 'u1', externalItemId: 2062 });
    const plain = makeBoard([makeProject({ status: { current: entry, history: [] } })]);
    const marked = makeBoard([
      makeProject({ status: { current: null, history: [{ ...entry, externalDeletedAt: T1, archivedAt: T1, updatedAt: T1 }] } }),
    ]);
    for (const merged of [mergeBoards(plain, marked), mergeBoards(marked, plain)]) {
      expect(merged.projects[0]!.status.history[0]).toMatchObject({ externalDeletedAt: T1 });
      expect(merged.projects[0]!.status.current).toBeNull();
    }
    const back = makeBoard([makeProject({ status: { current: { ...entry, updatedAt: T2 }, history: [] } })]);
    expect(mergeBoards(marked, back).projects[0]!.status.current?.externalDeletedAt).toBeUndefined();
  });

  it('never resurrects a deleted item or project from a device that missed the delete', () => {
    const stale = makeBoard([makeProject({ id: 'p1', items: [makeItem({ id: 'a' })] }), makeProject({ id: 'p2' })]);
    const fresh = makeBoard([
      makeProject({ id: 'p1', items: [makeItem({ id: 'a', deletedAt: T1, updatedAt: T1 })] }),
      makeProject({ id: 'p2', deletedAt: T1, updatedAt: T1 }),
    ]);
    for (const merged of [mergeBoards(stale, fresh), mergeBoards(fresh, stale)]) {
      expect(merged.projects.find((p) => p.id === 'p1')!.items[0]!.deletedAt).toBe(T1);
      expect(merged.projects.find((p) => p.id === 'p2')!.deletedAt).toBe(T1);
    }
  });

  it('an edit made after a delete wins (undo on the deleting device restamps it)', () => {
    const deleted = makeBoard([makeProject({ items: [makeItem({ id: 'a', deletedAt: T1, updatedAt: T1 })] })]);
    const restored = makeBoard([makeProject({ items: [makeItem({ id: 'a', text: 'Back', updatedAt: T2 })] })]);
    expect(mergeBoards(deleted, restored).projects[0]!.items[0]!.deletedAt).toBeUndefined();
  });

  it('keeps entities only one side has, and rebuilds status from the merged entries', () => {
    const a = makeBoard([
      makeProject({ id: 'p1', status: { current: makeStatus({ id: 's1', text: 'Old', createdAt: T0 }), history: [] } }),
      makeProject({ id: 'only-a' }),
    ]);
    const b = makeBoard([
      makeProject({
        id: 'p1',
        status: {
          current: makeStatus({ id: 's2', text: 'New', createdAt: T1, updatedAt: T1 }),
          history: [makeStatus({ id: 's1', text: 'Old', createdAt: T0, archivedAt: T1, updatedAt: T1 })],
        },
      }),
      makeProject({ id: 'only-b' }),
    ]);
    const merged = mergeBoards(a, b);
    expect(merged.projects.map((p) => p.id).sort()).toEqual(['only-a', 'only-b', 'p1']);
    const status = merged.projects.find((p) => p.id === 'p1')!.status;
    expect(status.current?.id).toBe('s2');
    expect(status.history.map((e) => e.id)).toEqual(['s1']);
  });

  it('settings merge as one entity, newer wins', () => {
    const a = makeBoard();
    const b = { ...makeBoard(), settings: { ...makeBoard().settings, theme: 'dark' as const, updatedAt: T1 } };
    expect(mergeBoards(a, b).settings.theme).toBe('dark');
    expect(mergeBoards(b, a).settings.theme).toBe('dark');
    expect(mergeBoards(a, a).settings).toBe(a.settings);
  });
});

describe('purgeTombstones', () => {
  const now = new Date('2027-01-10T12:00:00.000Z');
  it('drops tombstones older than 30 days and keeps newer ones', () => {
    const old = '2026-12-01T00:00:00.000Z';
    const recent = '2027-01-01T00:00:00.000Z';
    const b = makeBoard([
      makeProject({ id: 'gone', deletedAt: old }),
      makeProject({
        id: 'p',
        items: [makeItem({ id: 'a', deletedAt: old }), makeItem({ id: 'b', deletedAt: recent }), makeItem({ id: 'c' })],
        status: { current: null, history: [makeStatus({ id: 's-old', deletedAt: old }), makeStatus({ id: 's-new' })] },
      }),
      makeProject({ id: 'untouched', items: [makeItem({ id: 'z' })] }),
    ]);
    const out = purgeTombstones(b, now);
    expect(out.projects.map((p) => p.id)).toEqual(['p', 'untouched']);
    expect(out.projects[0]!.items.map((i) => i.id)).toEqual(['b', 'c']);
    expect(out.projects[0]!.status.history.map((e) => e.id)).toEqual(['s-new']);
    expect(out.projects[1]).toBe(b.projects[2]);
  });

  it('returns the same board when there is nothing to purge', () => {
    const b = makeBoard([makeProject({ items: [makeItem()] })]);
    expect(purgeTombstones(b, now)).toBe(b);
  });
});

describe('sameBoard, counts, connect choice', () => {
  it('compares content regardless of entity order', () => {
    const a = makeBoard([makeProject({ id: 'p1', items: [makeItem({ id: 'a' }), makeItem({ id: 'b' })] }), makeProject({ id: 'p2' })]);
    const b = makeBoard([makeProject({ id: 'p2' }), makeProject({ id: 'p1', items: [makeItem({ id: 'b' }), makeItem({ id: 'a' })] })]);
    expect(sameBoard(a, a)).toBe(true);
    expect(sameBoard(a, b)).toBe(true);
    expect(sameBoard(a, makeBoard([makeProject({ id: 'p1' })]))).toBe(false);
  });

  it('counts live projects (archived included) and items, ignoring tombstones', () => {
    const b = makeBoard([
      makeProject({ id: 'p1', items: [makeItem({ id: 'a' }), makeItem({ id: 'b', deletedAt: T0 })] }),
      makeProject({ id: 'p2', archivedAt: T0, items: [makeItem({ id: 'c' })] }),
      makeProject({ id: 'p3', deletedAt: T0, items: [makeItem({ id: 'd' })] }),
    ]);
    expect(boardCounts(b)).toEqual({ projects: 2, items: 2 });
    expect(hasContent(b)).toBe(true);
    expect(hasContent(makeBoard([makeProject({ deletedAt: T0 })]))).toBe(false);
  });

  it('resolves the three connect choices', () => {
    const local = makeBoard([makeProject({ id: 'mine', items: [makeItem({ id: 'a' })] })]);
    const remote = makeBoard([makeProject({ id: 'theirs' })]);
    expect(resolveConnect(local, remote, 'merge', T2).projects.map((p) => p.id).sort()).toEqual(['mine', 'theirs']);
    expect(resolveConnect(local, remote, 'remote', T2)).toBe(remote);
    const kept = resolveConnect(local, remote, 'local', T2);
    expect(kept.projects.find((p) => p.id === 'mine')!.updatedAt).toBe(T2);
    expect(kept.projects.find((p) => p.id === 'theirs')!.deletedAt).toBe(T2);
    // Keeping this device's board wins on the next merge with GitHub's copy, so nothing from GitHub comes back.
    const next = mergeBoards(remote, kept);
    expect(next.projects.filter((p) => !p.deletedAt).map((p) => p.id)).toEqual(['mine']);
  });
});

describe('tracker link merge (D-109)', () => {
  const link = (name: string) => ({
    id: 2062,
    orgId: 1,
    url: 'https://tracker.example.com/2062',
    cached: { name, status: 'on_track' as const, statusLabel: '', dri: null, shipDate: null, latestUpdate: null, fetchedAt: T0 },
  });

  it('merges the link on its own clock, so a background refresh never beats a title edit and vice versa', () => {
    const base = makeProject();
    const laptop = makeBoard([{ ...base, title: 'Renamed', updatedAt: T1 }]);
    const phone = makeBoard([{ ...base, tracker: link('Refreshed'), trackerUpdatedAt: T2 }]);
    for (const merged of [mergeBoards(laptop, phone), mergeBoards(phone, laptop)]) {
      expect(merged.projects[0]).toMatchObject({ title: 'Renamed', tracker: link('Refreshed'), trackerUpdatedAt: T2 });
    }
  });

  it('a newer unlink wins over an older link', () => {
    const base = makeProject({ tracker: link('A'), trackerUpdatedAt: T0 });
    const unlinked = makeBoard([{ ...base, tracker: null, trackerUpdatedAt: T1 }]);
    expect(mergeBoards(makeBoard([base]), unlinked).projects[0]!.tracker).toBeNull();
  });
});

describe('calendar snapshot merge (§18.2)', () => {
  const snap = (fetchedAt: string) => ({ events: [], fetchedAt });
  const withCal = (calendar: ReturnType<typeof snap> | null) => ({ ...makeBoard(), calendar });

  it('keeps the newer read whole, and either side when the other has none', () => {
    const older = snap('2026-12-02T17:00:00.000Z');
    const newer = snap('2026-12-02T18:00:00.000Z');
    expect(mergeBoards(withCal(older), withCal(newer)).calendar).toBe(newer);
    expect(mergeBoards(withCal(newer), withCal(older)).calendar).toBe(newer);
    expect(mergeBoards(withCal(null), withCal(older)).calendar).toBe(older);
    expect(mergeBoards(withCal(older), withCal(null)).calendar).toBe(older);
    expect(mergeBoards(withCal(null), withCal(null)).calendar).toBeNull();
  });
});
