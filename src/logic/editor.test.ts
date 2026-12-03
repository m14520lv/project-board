import { describe, expect, it } from 'vitest';
import { makeBoard, makeItem, makeProject, T0 } from '../test/factories';
import {
  backspaceAction,
  deleteItems,
  documentRows,
  editText,
  enterAction,
  findItem,
  holdOrder,
  indentItems,
  insertItems,
  markdownKind,
  mergeInto,
  moveItems,
  newItem,
  pasteLines,
  pastedLines,
  planPillLabel,
  rangeIds,
  rowsAsText,
  setDone,
  setKind,
  splitItem,
  toggleCheckBullet,
  togglePlan,
  typingGroup,
} from './editor';
import type { BoardData, Item } from './schema';

const T1 = '2026-12-02T18:00:00.000Z';
const NOW = new Date(T1);

const board = (items: Item[], over = {}) => makeBoard([makeProject({ items, ...over }), makeProject({ id: 'p2', items: [makeItem({ id: 'x' })] })]);
const three = () =>
  board([makeItem({ id: 'a', text: 'Alpha', order: 1 }), makeItem({ id: 'b', text: 'Beta', order: 2 }), makeItem({ id: 'c', text: 'Gamma', order: 3 })]);
const items = (b: BoardData) => b.projects[0]!.items;
const ids = (b: BoardData) => documentRows(b.projects[0]!, NOW, 7).map((i) => i.id);
const texts = (b: BoardData) => documentRows(b.projects[0]!, NOW, 7).map((i) => i.text);
const get = (b: BoardData, id: string) => items(b).find((i) => i.id === id)!;

describe('newItem and documentRows', () => {
  it('builds a fresh open row', () => {
    expect(newItem('n', 'bullet', 'Hi', 1, T1)).toMatchObject({ id: 'n', kind: 'bullet', text: 'Hi', indent: 1, done: false, createdAt: T1, updatedAt: T1 });
  });

  it('lists open rows by order, then done rows newest first, without archived or deleted rows', () => {
    const b = board([
      makeItem({ id: 'd1', done: true, doneAt: '2026-12-01T10:00:00.000Z', order: 0 }),
      makeItem({ id: 'o2', order: 2 }),
      makeItem({ id: 'd2', done: true, doneAt: '2026-12-02T10:00:00.000Z', order: 1 }),
      makeItem({ id: 'o1', order: 1 }),
      makeItem({ id: 'old', done: true, doneAt: '2026-11-01T10:00:00.000Z' }),
      makeItem({ id: 'gone', deletedAt: T0 }),
    ]);
    expect(ids(b)).toEqual(['o1', 'o2', 'd2', 'd1']);
  });
});

describe('insertItems', () => {
  it('places rows after a row, in order, and touches the project', () => {
    const b = insertItems(three(), 'p1', 'a', [newItem('n1', 'check', '1', 0, T1), newItem('n2', 'check', '2', 0, T1)], T1);
    expect(ids(b)).toEqual(['a', 'n1', 'n2', 'b', 'c']);
    expect(b.projects[0]!.lastTouchedAt).toBe(T1);
    expect(b.projects[0]!.updatedAt).toBe(T0);
  });

  it('leaves other projects untouched', () => {
    const base = three();
    expect(insertItems(base, 'p1', 'a', [newItem('n', 'check', '', 0, T1)], T1).projects[1]).toBe(base.projects[1]);
  });

  it('appends at the end of open rows when the anchor is null, done, or missing', () => {
    const base = board([makeItem({ id: 'a', order: 1 }), makeItem({ id: 'd', done: true, doneAt: T0, order: 5 })]);
    expect(ids(insertItems(base, 'p1', null, [newItem('n', 'check', '', 0, T1)], T1))).toEqual(['a', 'n', 'd']);
    expect(ids(insertItems(base, 'p1', 'd', [newItem('n', 'check', '', 0, T1)], T1))).toEqual(['a', 'n', 'd']);
    expect(ids(insertItems(base, 'p1', 'nope', [newItem('n', 'check', '', 0, T1)], T1))).toEqual(['a', 'n', 'd']);
    const tied = board([makeItem({ id: 'b', order: 1 }), makeItem({ id: 'a', order: 1 })]);
    expect(ids(insertItems(tied, 'p1', null, [newItem('n', 'check', '', 0, T1)], T1))).toEqual(['a', 'b', 'n']);
    const empty = board([]);
    expect(ids(insertItems(empty, 'p1', null, [newItem('n', 'check', '', 0, T1)], T1))).toEqual(['n']);
  });

  it('returns the same board for no rows or an unknown or deleted project', () => {
    const b = three();
    expect(insertItems(b, 'p1', null, [], T1)).toBe(b);
    expect(insertItems(b, 'zz', null, [newItem('n', 'check', '', 0, T1)], T1)).toBe(b);
    const gone = board([], { deletedAt: T0 });
    expect(insertItems(gone, 'p1', null, [newItem('n', 'check', '', 0, T1)], T1)).toBe(gone);
  });
});

describe('text edits', () => {
  it('edits text and leaves untouched rows and boards alone', () => {
    const b = three();
    const next = editText(b, 'p1', 'b', 'Bravo', T1);
    expect(get(next, 'b')).toMatchObject({ text: 'Bravo', updatedAt: T1 });
    expect(get(next, 'a')).toBe(get(b, 'a'));
    expect(editText(b, 'p1', 'b', 'Beta', T1)).toBe(b);
    expect(editText(b, 'p1', 'nope', 'x', T1)).toBe(b);
  });

  it('skips deleted rows', () => {
    const b = board([makeItem({ id: 'a', deletedAt: T0 })]);
    expect(editText(b, 'p1', 'a', 'x', T1)).toBe(b);
    expect(findItem(b, 'p1', 'a')).toBeUndefined();
    expect(findItem(b, 'zz', 'a')).toBeUndefined();
  });

  it('splits at the caret, dropping the selection, keeping kind and indent', () => {
    const b = board([makeItem({ id: 'a', text: 'Hello world', kind: 'bullet', indent: 1 })]);
    const next = splitItem(b, 'p1', 'a', 5, 6, 'n', T1);
    expect(texts(next)).toEqual(['Hello', 'world']);
    expect(get(next, 'n')).toMatchObject({ kind: 'bullet', indent: 1 });
    expect(splitItem(b, 'p1', 'nope', 0, 0, 'n', T1)).toBe(b);
  });

  it('merges a row into another', () => {
    const next = mergeInto(three(), 'p1', 'b', 'a', T1);
    expect(texts(next)).toEqual(['AlphaBeta', 'Gamma']);
    expect(get(next, 'b').deletedAt).toBe(T1);
    const b = three();
    expect(mergeInto(b, 'p1', 'a', 'a', T1)).toBe(b);
    expect(mergeInto(b, 'p1', 'nope', 'a', T1)).toBe(b);
    expect(mergeInto(b, 'p1', 'a', 'nope', T1)).toBe(b);
  });

  it('deletes as a tombstone', () => {
    const next = deleteItems(three(), 'p1', ['a', 'c'], T1);
    expect(ids(next)).toEqual(['b']);
    expect(items(next)).toHaveLength(3);
  });
});

describe('kinds', () => {
  it('leaving check clears done, plan, due, and priority; entering check keeps text', () => {
    const b = board([makeItem({ id: 'a', done: true, doneAt: T0, plannedFor: '2026-12-02', due: '2026-12-04', priority: 1 })]);
    expect(get(setKind(b, 'p1', ['a'], 'text', T1), 'a')).toMatchObject({ kind: 'text', done: false, doneAt: null, plannedFor: null, due: null, priority: null });
    const t = board([makeItem({ id: 'a', kind: 'text' })]);
    expect(get(setKind(t, 'p1', ['a'], 'check', T1), 'a')).toMatchObject({ kind: 'check', text: 'Task' });
    expect(setKind(t, 'p1', ['a'], 'text', T1)).toBe(t);
  });

  it('toggles check and bullet across rows', () => {
    const b = board([makeItem({ id: 'a' }), makeItem({ id: 'b', kind: 'text' })]);
    const all = toggleCheckBullet(b, 'p1', ['a', 'b'], T1);
    expect(items(all).map((i) => i.kind)).toEqual(['check', 'check']);
    expect(items(toggleCheckBullet(all, 'p1', ['a', 'b'], T1)).map((i) => i.kind)).toEqual(['bullet', 'bullet']);
    expect(toggleCheckBullet(b, 'p1', ['nope'], T1)).toBe(b);
  });

  it('indents within 0..2', () => {
    const b = board([makeItem({ id: 'a', indent: 0 }), makeItem({ id: 'b', indent: 2 })]);
    expect(items(indentItems(b, 'p1', ['a', 'b'], 1, T1)).map((i) => i.indent)).toEqual([1, 2]);
    expect(items(indentItems(b, 'p1', ['a', 'b'], -1, T1)).map((i) => i.indent)).toEqual([0, 1]);
    expect(indentItems(b, 'p1', ['a'], -1, T1)).toBe(b);
  });
});

describe('moveItems', () => {
  it('moves a block past its neighbour by changing only the neighbour, without touching', () => {
    const base = three();
    const up = moveItems(base, 'p1', ['b', 'c'], -1, T1);
    expect(ids(up)).toEqual(['b', 'c', 'a']);
    expect(get(up, 'b')).toBe(get(base, 'b'));
    expect(get(up, 'c')).toBe(get(base, 'c'));
    expect(get(up, 'a').updatedAt).toBe(T1);
    expect(up.projects[0]!.lastTouchedAt).toBe(T0);
    expect(ids(moveItems(three(), 'p1', ['a'], 1, T1))).toEqual(['b', 'a', 'c']);
    expect(ids(moveItems(three(), 'p1', ['b'], 1, T1))).toEqual(['a', 'c', 'b']);
    expect(ids(moveItems(three(), 'p1', ['b'], -1, T1))).toEqual(['b', 'a', 'c']);
  });

  it('does nothing at the edges, for unknown rows, or unknown projects', () => {
    const b = three();
    expect(moveItems(b, 'p1', ['a'], -1, T1)).toBe(b);
    expect(moveItems(b, 'p1', ['c'], 1, T1)).toBe(b);
    expect(moveItems(b, 'p1', ['nope'], 1, T1)).toBe(b);
    expect(moveItems(b, 'zz', ['a'], 1, T1)).toBe(b);
  });
});

describe('done and plan', () => {
  it('checks with doneAt and clears plan and priority; unchecks keeping order', () => {
    const b = board([makeItem({ id: 'a', plannedFor: '2026-12-02', priority: 1, order: 4 }), makeItem({ id: 't', kind: 'text' })]);
    const done = setDone(b, 'p1', ['a', 't'], true, T1);
    expect(get(done, 'a')).toMatchObject({ done: true, doneAt: T1, plannedFor: null, priority: null, order: 4 });
    expect(get(done, 't')).toBe(get(b, 't'));
    expect(get(setDone(done, 'p1', ['a'], false, T1), 'a')).toMatchObject({ done: false, doneAt: null, order: 4 });
    expect(setDone(b, 'p1', ['a'], false, T1)).toBe(b);
  });

  it('plans rows, converting non-checks, and clears when all already have the plan', () => {
    const day = '2026-12-02';
    const b = board([makeItem({ id: 'a' }), makeItem({ id: 'b', kind: 'bullet' }), makeItem({ id: 'd', done: true, doneAt: T0 })]);
    const planned = togglePlan(b, 'p1', ['a', 'b', 'd', 'nope'], day, T1);
    expect(items(planned).map((i) => [i.kind, i.plannedFor])).toEqual([
      ['check', day],
      ['check', day],
      ['check', null],
    ]);
    expect(items(togglePlan(planned, 'p1', ['a', 'b'], day, T1)).map((i) => i.plannedFor)).toEqual([null, null, null]);
    const mixed = togglePlan(planned, 'p1', ['a'], '2026-12-03', T1);
    expect(get(mixed, 'a').plannedFor).toBe('2026-12-03');
    const half = board([makeItem({ id: 'a', plannedFor: day }), makeItem({ id: 'b' })]);
    const both = togglePlan(half, 'p1', ['a', 'b'], day, T1);
    expect(get(both, 'a')).toBe(get(half, 'a'));
    expect(get(both, 'b').plannedFor).toBe(day);
    expect(togglePlan(b, 'p1', ['d'], day, T1)).toBe(b);
  });

  it('labels the manual plan pill', () => {
    const today = '2026-12-02';
    const next = '2026-12-03';
    expect(planPillLabel({ plannedFor: today, done: false }, today, next, null)).toEqual({ plan: 'today', label: 'Do today' });
    expect(planPillLabel({ plannedFor: next, done: false }, today, next, null)).toEqual({ plan: 'tomorrow', label: 'Do tomorrow' });
    expect(planPillLabel({ plannedFor: next, done: false }, today, next, 'Mon')).toEqual({ plan: 'tomorrow', label: 'Do Mon' });
    expect(planPillLabel({ plannedFor: '2026-12-10', done: false }, today, next, null)).toBeNull();
    expect(planPillLabel({ plannedFor: today, done: true }, today, next, null)).toBeNull();
    expect(planPillLabel({ plannedFor: null, done: false }, today, next, null)).toBeNull();
  });
});

describe('paste', () => {
  it('splits text into lines, ignoring one trailing break', () => {
    expect(pastedLines('a\r\nb\rc\n')).toEqual(['a', 'b', 'c']);
    expect(pastedLines('one')).toEqual(['one']);
  });

  it('pastes lines as rows of the same kind and indent, around the selection', () => {
    const b = board([makeItem({ id: 'a', text: 'Head|Tail', kind: 'bullet', indent: 1 })]);
    const next = pasteLines(b, 'p1', 'a', 4, 5, ['one', 'two', 'three'], ['n1', 'n2'], T1);
    expect(texts(next)).toEqual(['Headone', 'two', 'threeTail']);
    expect(get(next, 'n2')).toMatchObject({ kind: 'bullet', indent: 1 });
    expect(pasteLines(b, 'p1', 'a', 0, 0, ['one'], [], T1)).toBe(b);
    expect(pasteLines(b, 'p1', 'a', 0, 0, ['one', 'two'], [], T1)).toBe(b);
    expect(pasteLines(b, 'p1', 'nope', 0, 0, ['one', 'two'], ['n'], T1)).toBe(b);
  });
});

describe('typing rules', () => {
  it('reads markdown prefixes', () => {
    expect(markdownKind('[] Buy')).toEqual({ kind: 'check', text: 'Buy' });
    expect(markdownKind('[ ] Buy')).toEqual({ kind: 'check', text: 'Buy' });
    expect(markdownKind('- Note')).toEqual({ kind: 'bullet', text: 'Note' });
    expect(markdownKind('* ')).toEqual({ kind: 'bullet', text: '' });
    expect(markdownKind('-Note')).toBeNull();
    expect(markdownKind('a - b')).toBeNull();
  });

  it('decides Enter and Backspace', () => {
    expect(enterAction({ kind: 'check', text: '' })).toBe('exit-list');
    expect(enterAction({ kind: 'text', text: '' })).toBe('split');
    expect(enterAction({ kind: 'bullet', text: 'x' })).toBe('split');
    expect(backspaceAction({ kind: 'check', text: '' }, true)).toBe('delete');
    expect(backspaceAction({ kind: 'check', text: 'x' }, true)).toBe('to-text');
    expect(backspaceAction({ kind: 'text', text: 'x' }, true)).toBe('merge');
    expect(backspaceAction({ kind: 'text', text: 'x' }, false)).toBe('none');
  });

  it('groups typing by row, direction, and word', () => {
    expect(typingGroup('r', 'insertText', 'a', 'x', 0)).toEqual({ key: 'r:ins:0', word: 0 });
    expect(typingGroup('r', 'insertText', ' ', 'a', 0)).toEqual({ key: 'r:ins:0', word: 0 });
    expect(typingGroup('r', 'insertText', 'b', ' ', 0)).toEqual({ key: 'r:ins:1', word: 1 });
    expect(typingGroup('r', 'deleteContentBackward', null, ' ', 1)).toEqual({ key: 'r:del:1', word: 1 });
    expect(typingGroup('r', 'insertFromPaste', null, ' ', 1)).toEqual({ key: 'r:ins:1', word: 1 });
  });
});

describe('selection helpers', () => {
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('takes inclusive ranges in either direction', () => {
    expect(rangeIds(rows, 'a', 'b')).toEqual(['a', 'b']);
    expect(rangeIds(rows, 'c', 'b')).toEqual(['b', 'c']);
    expect(rangeIds(rows, 'a', 'zz')).toEqual([]);
  });

  it('writes rows as plain lines', () => {
    expect(rowsAsText([{ text: 'One' }, { text: 'Two' }])).toBe('One\nTwo');
  });

  it('holds the order from the first check, placing new rows after their predecessor', () => {
    expect(holdOrder(rows, null)).toEqual(rows);
    const now = [{ id: 'b' }, { id: 'n' }, { id: 'c' }, { id: 'a' }];
    expect(holdOrder(now, ['a', 'b', 'c']).map((r) => r.id)).toEqual(['a', 'b', 'n', 'c']);
    expect(holdOrder([{ id: 'n' }, { id: 'a' }], ['a', 'gone']).map((r) => r.id)).toEqual(['n', 'a']);
  });
});
