import { describe, expect, it } from 'vitest';
import { MON_FRI, T0, d, makeBoard, makeProject, makeStatus } from '../test/factories';
import type { BoardData, StatusEntry } from './schema';
import { flattenStatus } from './status';
import {
  applyRefresh,
  backoffMs,
  cacheFrom,
  alreadyPosted,
  canSend,
  formatSynced,
  importUpdates,
  importedEntryId,
  linkProject,
  linkedProjects,
  lastPostedAt,
  markSent,
  postKey,
  readBridgeItem,
  readBridgeUpdate,
  readBridgeUpdates,
  sameCache,
  shipTone,
  trackerRef,
  unlinkProject,
  type BridgeItem,
  type BridgeUpdate,
} from './tracker';

const T1 = '2026-12-03T10:00:00.000Z';
const T2 = '2026-12-04T10:00:00.000Z';

const ITEM: BridgeItem = {
  id: 2062,
  orgId: 4242,
  url: 'https://tracker.example.com/items/2062',
  name: 'Fake item',
  status: 'on_track',
  statusLabel: 'On Track',
  dri: 'Jordan Example',
  shipDate: '2026-12-10',
  latestUpdateId: 'u3',
};

const upd = (id: string, createdAt: string, over: Partial<BridgeUpdate> = {}): BridgeUpdate => ({
  id,
  text: `Update ${id}`,
  createdAt,
  updatedAt: createdAt,
  version: 1,
  ...over,
});

const U1 = upd('u1', '2026-11-20T10:00:00.000Z');
const U2 = upd('u2', '2026-11-27T10:00:00.000Z');
const U3 = upd('u3', '2026-12-02T12:00:00.000Z');

function linkedBoard(status: { current: StatusEntry | null; history: StatusEntry[] } = { current: null, history: [] }): BoardData {
  return linkProject(makeBoard([makeProject({ status })]), 'p1', ITEM, null, T0);
}

const project = (b: BoardData) => b.projects[0]!;

describe('reading bridge responses', () => {
  it('accepts a full item and fills safe defaults', () => {
    expect(readBridgeItem(ITEM)).toEqual(ITEM);
    expect(readBridgeItem({ ...ITEM, status: 'weird', statusLabel: 5, dri: '', shipDate: 'soon', latestUpdateId: '' })).toEqual({
      ...ITEM,
      status: 'unknown',
      statusLabel: '',
      dri: null,
      shipDate: null,
      latestUpdateId: null,
    });
  });

  it('rejects unusable items, and any non-https link', () => {
    for (const bad of [null, 'x', { ...ITEM, id: 0 }, { ...ITEM, orgId: 1.5 }, { ...ITEM, name: 1 }, { ...ITEM, url: 'javascript:alert(1)' }, { ...ITEM, url: 3 }]) {
      expect(readBridgeItem(bad)).toBeNull();
    }
  });

  it('reads updates newest first, normalizing times and skipping bad rows', () => {
    const list = readBridgeUpdates([
      { id: 'a', text: 'old', createdAt: '2026-11-01T00:00:00Z' },
      { id: 'b', text: 'new', createdAt: '2026-11-02T00:00:00Z', updatedAt: '2026-11-03T00:00:00Z', version: 2 },
      { id: '', text: 'x', createdAt: T0 },
      { id: 'c', text: '  ', createdAt: T0 },
      { id: 'd', text: 'x', createdAt: 'never' },
      null,
    ]);
    expect(list.map((u) => u.id)).toEqual(['b', 'a']);
    expect(list[1]).toEqual({ id: 'a', text: 'old', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', version: 1 });
    expect(list[0]!.version).toBe(2);
    expect(readBridgeUpdates({})).toEqual([]);
    expect(readBridgeUpdate(7)).toBeNull();
  });
});

describe('cache', () => {
  it('is built from the item and the newest update', () => {
    expect(cacheFrom(ITEM, U3, T0)).toEqual({
      name: 'Fake item',
      status: 'on_track',
      statusLabel: 'On Track',
      dri: 'Jordan Example',
      shipDate: '2026-12-10',
      latestUpdate: { id: 'u3', text: 'Update u3', createdAt: U3.createdAt },
      fetchedAt: T0,
    });
    expect(cacheFrom(ITEM, null, T0).latestUpdate).toBeNull();
  });

  it('compares content only, not the fetch time', () => {
    expect(sameCache(cacheFrom(ITEM, U3, T0), cacheFrom(ITEM, U3, T1))).toBe(true);
    expect(sameCache(cacheFrom(ITEM, U3, T0), cacheFrom({ ...ITEM, status: 'at_risk' }, U3, T0))).toBe(false);
  });
});

describe('link and unlink', () => {
  it('links without touching the card or its own clock', () => {
    const b = linkedBoard();
    const p = project(b);
    expect(p.tracker).toEqual({ id: 2062, orgId: 4242, url: ITEM.url, cached: cacheFrom(ITEM, null, T0) });
    expect(p.trackerUpdatedAt).toBe(T0);
    expect(p.lastTouchedAt).toBe(makeProject().lastTouchedAt);
    expect(p.updatedAt).toBe(makeProject().updatedAt);
  });

  it('relinking the same item, or unlinking twice, changes nothing', () => {
    const b = linkedBoard();
    expect(linkProject(b, 'p1', ITEM, null, T1)).toBe(b);
    const un = unlinkProject(b, 'p1', T1);
    expect(project(un).tracker).toBeNull();
    expect(project(un).trackerUpdatedAt).toBe(T1);
    expect(unlinkProject(un, 'p1', T2)).toBe(un);
  });

  it('ignores deleted and unknown projects', () => {
    const b = makeBoard([makeProject({ deletedAt: T0 })]);
    expect(linkProject(b, 'p1', ITEM, null, T1)).toBe(b);
    expect(linkProject(b, 'nope', ITEM, null, T1)).toBe(b);
  });

  it('linkedProjects skips archived and deleted cards', () => {
    const b = makeBoard([
      makeProject({ id: 'a', tracker: project(linkedBoard()).tracker }),
      makeProject({ id: 'b', tracker: project(linkedBoard()).tracker, archivedAt: T0 }),
      makeProject({ id: 'c', tracker: project(linkedBoard()).tracker, deletedAt: T0 }),
      makeProject({ id: 'd' }),
    ]);
    expect(linkedProjects(b).map((p) => p.id)).toEqual(['a']);
  });
});

describe('importUpdates', () => {
  it('imports as tracker entries with stable ids; only the newest stays unarchived', () => {
    const out = importUpdates([], [U3, U2, U1]);
    expect(out.map((e) => e.id).sort()).toEqual(['trk-u1', 'trk-u2', 'trk-u3']);
    const newest = out.find((e) => e.id === 'trk-u3')!;
    expect(newest).toEqual({
      id: 'trk-u3',
      text: 'Update u3',
      createdAt: U3.createdAt,
      updatedAt: U3.updatedAt,
      source: 'tracker',
      externalId: 'u3',
      externalVersion: 1,
    });
    const old = out.find((e) => e.id === 'trk-u1')!;
    expect(old.archivedAt).toBe(U3.createdAt);
    expect(old.updatedAt).toBe(U3.createdAt);
  });

  it('is idempotent and deterministic: a second import, or another device, produces the same entities', () => {
    const once = importUpdates([], [U3, U2, U1]);
    expect(importUpdates(once, [U3, U2, U1])).toBe(once);
    const byId = (list: StatusEntry[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(importUpdates([], [U1, U2, U3]))).toEqual(byId(once));
  });

  it('dedupes by update id', () => {
    const out = importUpdates([], [U1, { ...U1 }]);
    expect(out).toHaveLength(1);
  });

  it('archives the previous newest when a newer update arrives', () => {
    const first = importUpdates([], [U2]);
    const next = importUpdates(first, [U3, U2]);
    expect(next.find((e) => e.id === 'trk-u2')!.archivedAt).toBe(U3.createdAt);
    expect(next.find((e) => e.id === 'trk-u3')!.archivedAt).toBeUndefined();
  });

  it('follows edits by version or text, keeping the latest timestamp', () => {
    const first = importUpdates([], [U3]);
    const edited = importUpdates(first, [{ ...U3, text: 'Edited', version: 2, updatedAt: T1 }]);
    expect(edited[0]).toMatchObject({ text: 'Edited', externalVersion: 2, updatedAt: T1 });
    const sameTextNewVersion = importUpdates(first, [{ ...U3, version: 3 }]);
    expect(sameTextNewVersion[0]!.externalVersion).toBe(3);
    expect(sameTextNewVersion[0]!.updatedAt).toBe(U3.updatedAt);
  });

  it('keeps a deleted import deleted', () => {
    const first = importUpdates([], [U3]).map((e) => ({ ...e, deletedAt: T1, updatedAt: T1 }));
    expect(importUpdates(first, [{ ...U3, text: 'Edited', version: 2 }])).toBe(first);
  });

  it('never imports an update this app posted, even as the newest', () => {
    const mine = makeStatus({ id: 'local', createdAt: T1, updatedAt: T1, sentAt: T1, sentExternalId: 'u3' });
    const out = importUpdates([mine], [U3, U2]);
    expect(out.map((e) => e.id).sort()).toEqual(['local', 'trk-u2']);
    expect(out.find((e) => e.id === 'trk-u2')!.archivedAt).toBeUndefined();
    expect(importUpdates([mine], [U3])).toEqual([mine]);
  });

  it('leaves local entries alone', () => {
    const local = makeStatus({ id: 'l1', createdAt: T0 });
    const out = importUpdates([local], [U3]);
    expect(out.find((e) => e.id === 'l1')).toBe(local);
  });

  it('nothing to import returns the same array', () => {
    const list: StatusEntry[] = [];
    expect(importUpdates(list, [])).toBe(list);
  });
});

describe('applyRefresh', () => {
  it('imports, and a newer import becomes current (resetting the overdue clock) without touching the card', () => {
    const local = makeStatus({ id: 'l1', createdAt: '2026-11-30T10:00:00.000Z', updatedAt: '2026-11-30T10:00:00.000Z' });
    const b = applyRefresh(linkedBoard({ current: local, history: [] }), 'p1', ITEM, [U3, U2], T1);
    const p = project(b);
    expect(p.status.current?.id).toBe(importedEntryId('u3'));
    expect(p.status.history.map((e) => e.id)).toEqual(['l1', 'trk-u2']);
    expect(p.lastTouchedAt).toBe(makeProject().lastTouchedAt);
    expect(p.tracker?.cached.latestUpdate?.id).toBe('u3');
    expect(p.trackerUpdatedAt).toBe(T1);
  });

  it('an older import goes to history and the newer local status stays current', () => {
    const local = makeStatus({ id: 'l1', createdAt: T1, updatedAt: T1 });
    const p = project(applyRefresh(linkedBoard({ current: local, history: [] }), 'p1', ITEM, [U3], T1));
    expect(p.status.current?.id).toBe('l1');
    expect(p.status.history.map((e) => e.id)).toEqual(['trk-u3']);
  });

  it('a refresh with nothing new writes nothing, so sync stays quiet', () => {
    const once = applyRefresh(linkedBoard(), 'p1', ITEM, [U3], T1);
    expect(applyRefresh(once, 'p1', ITEM, [U3], T2)).toBe(once);
  });

  it('updates the cache when the item changes, including its link', () => {
    const once = applyRefresh(linkedBoard(), 'p1', ITEM, [], T1);
    const moved = applyRefresh(once, 'p1', { ...ITEM, orgId: 7, url: 'https://tracker.example.com/7/2062' }, [], T2);
    expect(project(moved).tracker).toMatchObject({ orgId: 7, url: 'https://tracker.example.com/7/2062' });
    const status = applyRefresh(once, 'p1', { ...ITEM, status: 'off_track' }, [], T2);
    expect(project(status).tracker?.cached.status).toBe('off_track');
    expect(project(status).trackerUpdatedAt).toBe(T2);
    const url = applyRefresh(once, 'p1', { ...ITEM, url: 'https://tracker.example.com/other' }, [], T2);
    expect(project(url).tracker?.url).toBe('https://tracker.example.com/other');
  });

  it('ignores a result for a link that changed in flight', () => {
    const b = linkedBoard();
    expect(applyRefresh(b, 'p1', { ...ITEM, id: 99 }, [U3], T1)).toBe(b);
    const un = unlinkProject(b, 'p1', T1);
    expect(applyRefresh(un, 'p1', ITEM, [U3], T2)).toBe(un);
  });
});

describe('sending', () => {
  it('canSend: local, live, unsent entries on linked projects only', () => {
    const linked = project(linkedBoard());
    const e = makeStatus();
    expect(canSend(linked, e)).toBe(true);
    expect(canSend(makeProject(), e)).toBe(false);
    expect(canSend(linked, { ...e, source: 'tracker' })).toBe(false);
    expect(canSend(linked, { ...e, sentAt: T0 })).toBe(false);
    expect(canSend(linked, { ...e, deletedAt: T0 })).toBe(false);
  });

  it('postKey is stable per entry and text, safe for a header, and changes when the text does', () => {
    const e = makeStatus({ id: 'abc/12:3', text: 'Hello' });
    expect(postKey(e)).toBe(postKey({ ...e }));
    expect(postKey(e)).toMatch(/^pb-abc123-[0-9a-f]{8}$/);
    expect(postKey({ ...e, text: 'Hello!' })).not.toBe(postKey(e));
    expect(postKey({ ...e, id: 'x'.repeat(100) }).length).toBeLessThanOrEqual(80);
  });

  it('markSent stamps the entry once, and a duplicate import of it is tombstoned', () => {
    const mine = makeStatus({ id: 'mine', createdAt: T1, updatedAt: T1 });
    const older = makeStatus({ id: 'older', archivedAt: T0 });
    const raced = applyRefresh(linkedBoard({ current: mine, history: [older] }), 'p1', ITEM, [upd('u9', T1)], T1);
    expect(flattenStatus(project(raced).status)).toHaveLength(3);
    const sent = markSent(raced, 'p1', 'mine', upd('u9', T1), T2);
    const entries = flattenStatus(project(sent).status);
    expect(entries.find((e) => e.id === 'mine')).toMatchObject({ sentAt: T2, sentExternalId: 'u9', updatedAt: T2 });
    expect(entries.find((e) => e.id === 'trk-u9')).toMatchObject({ deletedAt: T2 });
    expect(entries.find((e) => e.id === 'older')).toBe(older);
    expect(project(sent).status.current?.id).toBe('mine');
    expect(markSent(sent, 'p1', 'mine', upd('u10', T2), T2)).toBe(sent);
    expect(markSent(sent, 'p1', 'missing', upd('u10', T2), T2)).toBe(sent);
  });

  it('lastPostedAt: the newest live sent entry', () => {
    expect(lastPostedAt(project(linkedBoard()))).toBeNull();
    const a = makeStatus({ id: 'a', archivedAt: T1, sentAt: T0 });
    const b = makeStatus({ id: 'b', createdAt: T1, updatedAt: T1, sentAt: T2 });
    const gone = makeStatus({ id: 'gone', archivedAt: T1, sentAt: T2.replace('04', '05'), deletedAt: T2 });
    const older = makeStatus({ id: 'older', archivedAt: T1, sentAt: T1 });
    expect(lastPostedAt(project(linkedBoard({ current: b, history: [a, gone, older] })))).toBe(T2);
    expect(lastPostedAt(project(linkedBoard({ current: null, history: [older, a] })))).toBe(T1);
  });

  it('alreadyPosted: the same text (ignoring spacing) as a sent entry, an import, or the latest update', () => {
    const mine = makeStatus({ id: 'mine', text: 'Beta  is out', createdAt: T2, updatedAt: T2 });
    const board = (history: StatusEntry[], latest: string | null = null) => {
      const b = linkedBoard({ current: mine, history });
      const p = project(b);
      return { ...p, tracker: { ...p.tracker!, cached: { ...p.tracker!.cached, latestUpdate: latest === null ? null : { id: 'u1', text: latest, createdAt: T0 } } } };
    };
    expect(alreadyPosted(board([]), mine)).toBeNull();
    expect(alreadyPosted(board([], ' Beta is out ')!, mine)).toBe(T0);
    expect(alreadyPosted(board([], 'Something else'), mine)).toBeNull();
    const sent = makeStatus({ id: 's', text: 'Beta is out', archivedAt: T1, sentAt: T1 });
    expect(alreadyPosted(board([sent], 'Beta is out'), mine)).toBe(T1);
    const imported = makeStatus({ id: 'trk-u2', text: 'Beta is out', source: 'tracker', createdAt: T1, updatedAt: T1, archivedAt: T1 });
    expect(alreadyPosted(board([imported]), mine)).toBe(T1);
    const unsent = makeStatus({ id: 'u', text: 'Beta is out', archivedAt: T1 });
    const deleted = { ...sent, id: 'd', deletedAt: T1 };
    expect(alreadyPosted(board([unsent, deleted]), mine)).toBeNull();
    expect(alreadyPosted(board([sent, { ...imported, createdAt: T0 }]), mine)).toBe(T1);
    expect(alreadyPosted(makeProject(), mine)).toBeNull();
  });

  it('after sending, the next import skips my own update', () => {
    const mine = makeStatus({ id: 'mine', createdAt: T1, updatedAt: T1 });
    const sent = markSent(linkedBoard({ current: mine, history: [] }), 'p1', 'mine', upd('u9', T1), T1);
    const refreshed = applyRefresh(sent, 'p1', ITEM, [upd('u9', T1), U3], T2);
    expect(flattenStatus(project(refreshed).status).map((e) => e.id).sort()).toEqual(['mine', 'trk-u3']);
  });
});

describe('display helpers', () => {
  it('trackerRef', () => {
    expect(trackerRef('WT', 2062)).toBe('WT #2062');
  });

  it('shipTone: past is red, within 5 workdays amber, later plain', () => {
    const now = d(2026, 12, 2);
    expect(shipTone(null, now, MON_FRI)).toBeNull();
    expect(shipTone('2026-12-01', now, MON_FRI)).toBe('past');
    expect(shipTone('2026-12-02', now, MON_FRI)).toBe('soon');
    expect(shipTone('2026-12-09', now, MON_FRI)).toBe('soon');
    expect(shipTone('2026-12-10', now, MON_FRI)).toBe('normal');
  });

  it('formatSynced', () => {
    const now = new Date(T2);
    const at = (ms: number) => now.getTime() - ms;
    expect(formatSynced(null, now)).toBe('Not synced yet');
    expect(formatSynced(at(10_000), now)).toBe('Synced just now');
    expect(formatSynced(at(3 * 60_000), now)).toBe('Synced 3m ago');
    expect(formatSynced(at(2 * 3_600_000), now)).toBe('Synced 2h ago');
    expect(formatSynced('2026-12-01T10:00:00.000Z', now)).toBe('Synced Dec 1');
    expect(formatSynced(now.getTime() + 5000, now)).toBe('Synced just now');
  });

  it('backoffMs doubles from one minute and caps at 30', () => {
    expect([0, 1, 2, 3, 5, 6, 9].map((n) => backoffMs(n) / 60_000)).toEqual([0, 1, 2, 4, 16, 30, 30]);
  });
});
