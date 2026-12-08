import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeItem, makeProject, MON_FRI } from '../test/factories';
import { applyOps, commandRequest, describeOp, MAX_OPS, parseCommand, type CommandOp } from './commands';
import { findItem } from './editor';
import { effectivePlan, planContext } from './plan';
import { ranks } from './schedule';

const NOW = d(2026, 12, 2);
const ctx = planContext(NOW, MON_FRI);
const T = NOW.toISOString();
const board = makeBoard([
  makeProject({
    id: 'a',
    title: 'Spring launch',
    items: [
      makeItem({ id: 'faq', text: 'Write the pricing FAQ', plannedFor: '2026-12-02', priority: 1 }),
      makeItem({ id: 'mail', text: 'Email Sam', order: 1, due: '2026-12-08' }),
      makeItem({ id: 'shut', text: 'Closed', done: true, doneAt: T }),
      makeItem({ id: 'note', text: 'A note', kind: 'bullet' }),
      makeItem({ id: 'gone', text: 'Gone', deletedAt: T }),
    ],
  }),
  makeProject({ id: 'b', title: '', items: [makeItem({ id: 'x', text: '' })] }),
  makeProject({ id: 'z', title: 'Old', archivedAt: T, items: [makeItem({ id: 'old' })] }),
]);

describe('commandRequest (§18.6)', () => {
  it('lists open check items by ref, and only live projects', () => {
    const r = commandRequest(board, ctx, '  move pricing to tomorrow ');
    expect(r.user).toBe('move pricing to tomorrow');
    expect(r.system).toContain('{"ref":"a/faq","project":"Spring launch","text":"Write the pricing FAQ","plan":"today","due":null,"priority":1}');
    expect(r.system).toContain('{"ref":"b/x","project":"Untitled","text":"","plan":"none","due":null,"priority":null}');
    for (const hidden of ['shut', 'note', 'gone', 'old']) expect(r.system).not.toContain(`/${hidden}"`);
  });

  it('caps the item list', () => {
    const big = makeBoard([makeProject({ items: Array.from({ length: 320 }, (_, i) => makeItem({ id: `i${i}`, order: i })) })]);
    expect(commandRequest(big, ctx, 'x').system.match(/\{"ref":/g)).toHaveLength(300);
  });
});

describe('parseCommand', () => {
  it('keeps ops on open items that exist, and collapses repeats', () => {
    const raw = {
      ops: [
        { op: 'plan', ref: 'a/faq', plan: 'tomorrow' },
        { op: 'plan', ref: 'a/faq', plan: 'tomorrow' },
        { op: 'due', ref: 'a/mail', due: null },
        { op: 'done', ref: 'a/mail' },
        { op: 'priority', ref: 'b/x', n: 2 },
        { op: 'add', project: 'b', text: '  Book   room ', plan: 'soon' },
        { op: 'done', ref: 'a/shut' },
        { op: 'done', ref: 'a/note' },
        { op: 'done', ref: 'a/nope' },
        { op: 'done', ref: 'z/old' },
        { op: 'done', ref: 'bad' },
        { op: 'add', project: 'z', text: 'x', plan: null },
        { op: 'add', project: 'a', text: ' ', plan: null },
        { op: 'delete', ref: 'a/faq' },
      ],
    };
    expect(parseCommand(raw, board)).toEqual([
      { op: 'plan', projectId: 'a', itemId: 'faq', plan: 'tomorrow' },
      { op: 'due', projectId: 'a', itemId: 'mail', due: null },
      { op: 'done', projectId: 'a', itemId: 'mail' },
      { op: 'priority', projectId: 'b', itemId: 'x', n: 2 },
      { op: 'add', projectId: 'b', text: 'Book room', plan: null },
    ]);
  });

  it('rejects other shapes and caps the list', () => {
    expect(parseCommand({ ops: 'x' }, board)).toEqual([]);
    expect(parseCommand(null, board)).toEqual([]);
    const many = { ops: Array.from({ length: 40 }, (_, i) => ({ op: 'add', project: 'a', text: `Item ${i}`, plan: null })) };
    expect(parseCommand(many, board)).toHaveLength(MAX_OPS);
  });
});

describe('describeOp', () => {
  const lines = (ops: CommandOp[]) => ops.map((o) => describeOp(board, o, ctx));
  it('says what each op will do, in plain words', () => {
    expect(
      lines([
        { op: 'add', projectId: 'a', text: 'Book room', plan: 'today' },
        { op: 'add', projectId: 'b', text: 'Book room', plan: null },
        { op: 'add', projectId: 'q', text: 'Book room', plan: null },
        { op: 'plan', projectId: 'a', itemId: 'faq', plan: 'none' },
        { op: 'plan', projectId: 'a', itemId: 'faq', plan: 'tomorrow' },
        { op: 'due', projectId: 'a', itemId: 'faq', due: null },
        { op: 'due', projectId: 'a', itemId: 'faq', due: '2026-12-04' },
        { op: 'done', projectId: 'b', itemId: 'x' },
        { op: 'priority', projectId: 'a', itemId: 'faq', n: null },
        { op: 'priority', projectId: 'a', itemId: 'faq', n: 3 },
      ]),
    ).toEqual([
      'Add to Spring launch: Book room, do today',
      'Add to Untitled: Book room',
      'Add to Untitled: Book room',
      'Unplan: Write the pricing FAQ',
      'Do tomorrow: Write the pricing FAQ',
      'Clear due date: Write the pricing FAQ',
      'Due Fri: Write the pricing FAQ',
      'Check off: Untitled item',
      'Clear priority: Write the pricing FAQ',
      'Priority 3: Write the pricing FAQ',
    ]);
  });
});

describe('applyOps', () => {
  it('applies every op in order', () => {
    let n = 0;
    const out = applyOps(
      board,
      [
        { op: 'add', projectId: 'b', text: 'Book room', plan: 'today' },
        { op: 'add', projectId: 'b', text: 'Later', plan: null },
        { op: 'plan', projectId: 'a', itemId: 'faq', plan: 'none' },
        { op: 'plan', projectId: 'a', itemId: 'mail', plan: 'tomorrow' },
        { op: 'due', projectId: 'b', itemId: 'x', due: '2026-12-02' },
        { op: 'priority', projectId: 'b', itemId: 'x', n: 1 },
        { op: 'done', projectId: 'a', itemId: 'mail' },
      ],
      ctx,
      T,
      () => `n${n++}`,
    );
    expect(findItem(out, 'b', 'n0')).toMatchObject({ text: 'Book room', plannedFor: '2026-12-02' });
    expect(findItem(out, 'b', 'n1')).toMatchObject({ text: 'Later', plannedFor: null });
    expect(effectivePlan(findItem(out, 'a', 'faq')!, ctx).plan).toBe('none');
    expect(findItem(out, 'a', 'mail')!.done).toBe(true);
    expect(ranks(out, ctx).get('x')).toBe(1);
  });
});
