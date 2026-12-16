import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeItem, makeProject, makeStatus, MON_FRI, T0 } from '../test/factories';
import { boardExport, exportFileName, projectExport, todayExport } from './exportText';
import { planContext } from './plan';

// Wed Dec 2 2026; the next workday is Thu Dec 3.
const ctx = planContext(d(2026, 12, 2), MON_FRI);
const MD = { format: 'markdown', done: false } as const;
const TEXT = { format: 'text', done: false } as const;

const website = makeProject({
  id: 'p1',
  title: 'Website',
  status: { current: makeStatus({ text: 'Shipping\n Friday' }), history: [] },
  items: [
    makeItem({ id: 'a', order: 1, text: 'Ship the review doc', due: '2026-12-02', priority: 1 }),
    makeItem({ id: 'b', order: 2, text: 'Fix footer', due: '2026-12-01' }),
    makeItem({ id: 'c', order: 3, text: 'Draft plan', due: '2026-12-03' }),
    makeItem({ id: 'e', order: 4, text: 'Book venue', due: '2026-12-04', repeat: { every: 'week', days: [5] } }),
    makeItem({ id: 'f', order: 5, text: 'Later', due: '2026-12-18' }),
    makeItem({ id: 'n', order: 6, text: 'Unplanned' }),
    makeItem({ id: 'g', order: 7, kind: 'bullet', text: 'Loose note', indent: 1 }),
    makeItem({ id: 'h', order: 8, kind: 'text', text: '# Not a heading\n- not a list\n1. not a step\nplain' }),
    makeItem({ id: 'i', order: 9, text: '  ' }),
    makeItem({ id: 'm', order: 10, text: 'Two lines\n- more' }),
    makeItem({ id: 'j', order: 11, text: 'Sent the deck', done: true, doneAt: T0, repeat: { every: 'workday' } }),
    makeItem({ id: 'k', order: 12, text: 'Long ago', done: true, doneAt: '2026-11-01T18:00:00.000Z' }),
    makeItem({ id: 'l', order: 13, text: 'Deleted', deletedAt: T0 }),
  ],
});
const ops = makeProject({
  id: 'p2',
  order: 1,
  title: '  ',
  items: [makeItem({ id: 's', text: 'Standup', due: '2026-12-02', repeat: { every: 'workday' } })],
});
const archived = makeProject({ id: 'p3', order: 2, title: 'Old', archivedAt: T0 });
const board = makeBoard([website, ops, archived]);

const WEBSITE_MD = [
  '- [ ] Ship the review doc — Today, #1',
  '- [ ] Fix footer — Address, 1 day overdue',
  '- [ ] Draft plan — Tomorrow',
  '- [ ] Book venue — due Fri, repeats every week on Fri',
  '- [ ] Later — due Dec 18',
  '- [ ] Unplanned',
  '  - Loose note',
  '\\# Not a heading',
  '\\- not a list',
  '1\\. not a step',
  'plain',
  '- [ ] Two lines',
  '      \\- more',
];

describe('projectExport', () => {
  it('Markdown: title, status, open items with their dates in board order', () => {
    expect(projectExport(board, 'p1', ctx, MD)).toBe(['# Website', '*Status (Dec 2):* Shipping Friday', '', ...WEBSITE_MD].join('\n'));
  });

  it('done items, when asked, follow the open ones; archived ones never show', () => {
    expect(projectExport(board, 'p1', ctx, { ...MD, done: true })).toBe(
      ['# Website', '*Status (Dec 2):* Shipping Friday', '', ...WEBSITE_MD, '- [x] Sent the deck'].join('\n'),
    );
  });

  it('plain text for chat', () => {
    expect(projectExport(board, 'p1', ctx, { ...TEXT, done: true })).toBe(
      [
        'Website',
        'Status (Dec 2): Shipping Friday',
        '',
        '○ Ship the review doc — Today, #1',
        '○ Fix footer — Address, 1 day overdue',
        '○ Draft plan — Tomorrow',
        '○ Book venue — due Fri, repeats every week on Fri',
        '○ Later — due Dec 18',
        '○ Unplanned',
        '  • Loose note',
        '# Not a heading',
        '- not a list',
        '1. not a step',
        'plain',
        '○ Two lines',
        '  - more',
        '✓ Sent the deck',
      ].join('\n'),
    );
  });

  it('an untitled, empty card; a blank status; a missing card', () => {
    const empty = makeBoard([makeProject({ title: '', status: { current: makeStatus({ text: ' ' }), history: [] } })]);
    expect(projectExport(empty, 'p1', ctx, MD)).toBe('# Untitled\n\nNothing open.');
    expect(projectExport(board, 'nope', ctx, MD)).toBe('');
  });
});

describe('boardExport', () => {
  it('every live card in board order, under a dated heading', () => {
    const md = boardExport(board, ctx, MD);
    expect(md.startsWith('# Projects · Wed, Dec 2\n\n## Website\n*Status (Dec 2):* Shipping Friday\n')).toBe(true);
    expect(md.endsWith('      \\- more\n\n## Untitled\n\n- [ ] Standup — Today, repeats every workday')).toBe(true);
    expect(md).not.toContain('Old');
    expect(boardExport(board, ctx, TEXT).split('\n').slice(0, 3)).toEqual(['Projects · Wed, Dec 2', '', 'Website']);
  });

  it('an empty board', () => {
    expect(boardExport(makeBoard(), ctx, MD)).toBe('# Projects · Wed, Dec 2\n\nNo projects.');
  });
});

describe('todayExport', () => {
  it('the rail’s sections with each item’s card', () => {
    expect(todayExport(board, ctx, MD)).toBe(
      [
        '# Today · Wed, Dec 2',
        '',
        '## Address',
        '- [ ] Fix footer — Website, 1 day overdue',
        '',
        '## Today',
        '- [ ] Ship the review doc — Website, #1',
        '- [ ] Standup — Untitled, repeats every workday',
        '',
        '## Tomorrow',
        '- [ ] Draft plan — Website',
      ].join('\n'),
    );
  });

  it('Done today, when asked, in plain text', () => {
    expect(todayExport(board, ctx, { ...TEXT, done: true }).split('\n').slice(-2)).toEqual(['Done today', '✓ Sent the deck — Website']);
  });

  it('nothing planned', () => {
    expect(todayExport(makeBoard(), ctx, TEXT)).toBe('Today · Wed, Dec 2\n\nNothing planned.');
  });
});

describe('exportFileName', () => {
  it('slugs the scope and picks the extension', () => {
    expect(exportFileName('Today', 'markdown', '2026-12-02')).toBe('project-board-today-2026-12-02.md');
    expect(exportFileName('Café — Q1 Plan!', 'text', '2026-12-02')).toBe('project-board-cafe-q1-plan-2026-12-02.txt');
    expect(exportFileName('!!!', 'text', '2026-12-02')).toBe('project-board-card-2026-12-02.txt');
    expect(exportFileName('a'.repeat(60), 'markdown', '2026-12-02')).toBe(`project-board-${'a'.repeat(40)}-2026-12-02.md`);
  });
});
