import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeItem, makeProject, MON_FRI, T0 } from '../test/factories';
import { planContext } from './plan';
import { captureTargets, findInbox, INBOX_ID, quickAdd, takeAddParam } from './quickAdd';
import type { BoardData } from './schema';

// Wed Dec 2 2026; the next workday is Thu Dec 3.
const ctx = planContext(d(2026, 12, 2), MON_FRI);
const NOW = '2026-12-02T19:00:00.000Z';
const ids = { item: 'new', project: 'fresh' };
const T1 = '2026-12-01T18:00:00.000Z';

const site = makeProject({ id: 'site', title: 'Website', order: 0, lastTouchedAt: T1, items: [makeItem({ id: 'a', order: 1 })] });
const ops = makeProject({ id: 'ops', title: 'Ops', order: 1, lastTouchedAt: T0 });
const old = makeProject({ id: 'old', title: 'Old', order: 2, lastTouchedAt: T1 });
const items = (b: BoardData, pid: string) => b.projects.find((p) => p.id === pid)!.items;

describe('takeAddParam', () => {
  it('drops ?add=1 and keeps the rest of the address', () => {
    expect(takeAddParam('https://me.github.io/project-board/?add=1')).toBe('https://me.github.io/project-board/');
    expect(takeAddParam('https://x.test/b/?demo=1&add=1#top')).toBe('https://x.test/b/?demo=1#top');
    expect(takeAddParam('https://x.test/b/?add=0')).toBeNull();
    expect(takeAddParam('https://x.test/b/')).toBeNull();
  });
});

describe('findInbox and captureTargets', () => {
  it('the Inbox this made wins over a card named Inbox; archived and deleted ones don’t count', () => {
    const named = makeProject({ id: 'n', title: ' inbox ', order: 3 });
    expect(findInbox(makeBoard([site, named]))?.id).toBe('n');
    expect(findInbox(makeBoard([site, named, makeProject({ id: INBOX_ID, title: 'Inbox', order: 4 })]))?.id).toBe(INBOX_ID);
    expect(findInbox(makeBoard([site, { ...named, archivedAt: T0 }, { ...named, id: 'x', deletedAt: T0 }]))).toBeUndefined();
  });

  it('lists cards most recently edited first (board order on a tie), without the Inbox', () => {
    const inbox = makeProject({ id: INBOX_ID, title: 'Inbox', order: 5, lastTouchedAt: NOW });
    expect(captureTargets(makeBoard([site, ops, old, inbox])).map((p) => p.id)).toEqual(['ops', 'site', 'old']);
  });
});

describe('quickAdd', () => {
  it('adds a check item at the end of the card’s open rows', () => {
    const r = quickAdd(makeBoard([site, ops]), { text: '  Call   Ana ', target: 'site', when: null }, ctx, NOW, ids)!;
    expect(r).toMatchObject({ projectId: 'site', itemId: 'new', where: 'Website' });
    expect(items(r.board, 'site').map((i) => [i.id, i.kind, i.text, i.due])).toEqual([
      ['a', 'check', 'Task', null],
      ['new', 'check', 'Call Ana', null],
    ]);
    expect(r.board.projects.find((p) => p.id === 'site')!.lastTouchedAt).toBe(NOW);
  });

  it('Today and Tomorrow set the date, and win over a typed token', () => {
    const today = quickAdd(makeBoard([site]), { text: 'Ship it', target: 'site', when: 'today' }, ctx, NOW, ids)!;
    expect(items(today.board, 'site').at(-1)?.due).toBe('2026-12-02');
    const typed = quickAdd(makeBoard([site]), { text: 'Ship it !2', target: 'site', when: 'tomorrow' }, ctx, NOW, ids)!;
    expect(items(typed.board, 'site').at(-1)).toMatchObject({ text: 'Ship it', due: '2026-12-03', priority: null });
    const ranked = quickAdd(makeBoard([site]), { text: 'Ship it !2', target: 'site', when: 'today' }, ctx, NOW, ids)!;
    expect(items(ranked.board, 'site').at(-1)).toMatchObject({ due: '2026-12-02', priority: 1 });
  });

  it('reads inline tokens like a row does', () => {
    const r = quickAdd(makeBoard([site]), { text: 'Book venue !tm', target: 'site', when: null }, ctx, NOW, ids)!;
    expect(items(r.board, 'site').at(-1)).toMatchObject({ text: 'Book venue', due: '2026-12-03' });
  });

  it('makes the Inbox on first use, with its fixed id, then reuses it', () => {
    const first = quickAdd(makeBoard([site]), { text: 'Idea', target: INBOX_ID, when: null }, ctx, NOW, ids)!;
    expect(first).toMatchObject({ projectId: INBOX_ID, where: 'Inbox' });
    expect(first.board.projects.find((p) => p.id === INBOX_ID)).toMatchObject({ title: 'Inbox', archivedAt: null });
    const second = quickAdd(first.board, { text: 'Another', target: INBOX_ID, when: null }, ctx, NOW, { item: 'n2', project: 'unused' })!;
    expect(second.board.projects).toHaveLength(2);
    expect(items(second.board, INBOX_ID).map((i) => i.text)).toEqual(['Idea', 'Another']);
  });

  it('a deleted Inbox leaves its id taken, so a new one gets a fresh id; a gone card falls back to the Inbox', () => {
    const gone = makeProject({ id: INBOX_ID, title: 'Inbox', deletedAt: T0 });
    const r = quickAdd(makeBoard([site, gone]), { text: 'Idea', target: 'deleted-card', when: null }, ctx, NOW, ids)!;
    expect(r).toMatchObject({ projectId: 'fresh', where: 'Inbox' });
  });

  it('an untitled card reads Untitled; nothing to add is null', () => {
    const blank = makeProject({ id: 'b', title: '' });
    expect(quickAdd(makeBoard([blank]), { text: 'x', target: 'b', when: null }, ctx, NOW, ids)?.where).toBe('Untitled');
    expect(quickAdd(makeBoard([site]), { text: '  !today ', target: 'site', when: null }, ctx, NOW, ids)).toBeNull();
  });
});
