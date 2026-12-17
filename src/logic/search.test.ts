import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeItem, makeProject, makeStatus, T0 } from '../test/factories';
import { fold, fuzzyMatch, highlightParts, nameRanges, rankCommands, searchBoard } from './search';

describe('fold', () => {
  it('lowercases and strips accents, one character per character', () => {
    expect(fold('Café Ünïcode')).toBe('cafe unicode');
    expect(fold('İstanbul')).toBe('istanbul');
    expect(fold('ﬁ')).toBe('ﬁ');
    expect(fold('a😀b')).toHaveLength('a😀b'.length);
    // A decomposed accent keeps its slot, so ranges still line up.
    expect(fold('Ce\u0301')).toBe('ce\u0301');
  });

  it('plain ASCII takes a shortcut that folds exactly like the per-character path', () => {
    const ascii = Array.from({ length: 128 }, (_, i) => String.fromCharCode(i)).join('');
    expect(fold(ascii)).toBe(ascii.toLowerCase());
    // One accented letter sends the same characters through the per-character path.
    expect(fold(`${ascii}é`)).toBe(`${ascii.toLowerCase()}e`);
  });
});

describe('fuzzyMatch', () => {
  it('prefers a word start, then any substring, then a tight subsequence', () => {
    const start = fuzzyMatch('pri', 'Finalize pricing page')!;
    const inside = fuzzyMatch('ric', 'Finalize pricing page')!;
    const scattered = fuzzyMatch('fpg', 'Finalize pricing page')!;
    expect(start.ranges).toEqual([[9, 12]]);
    expect(start.score).toBeGreaterThan(inside.score);
    expect(inside.score).toBeGreaterThan(scattered.score);
    expect(fuzzyMatch('fin', 'Finalize')!.score).toBeGreaterThan(start.score);
  });

  it('takes a later word-start occurrence over an earlier mid-word one', () => {
    expect(fuzzyMatch('ice', 'Practice invoice ice')!.ranges).toEqual([[17, 20]]);
  });

  it('needs every word, ignores case and accents, and merges ranges', () => {
    expect(fuzzyMatch('CAFE menu', 'Café lunch menu')!.ranges).toEqual([[0, 4], [11, 15]]);
    expect(fuzzyMatch('cafe pizza', 'Café lunch menu')).toBeNull();
    expect(fuzzyMatch('lun lunch', 'lunch')!.ranges).toEqual([[0, 5]]);
  });

  it('subsequences join adjacent letters into one range', () => {
    expect(fuzzyMatch('rvw', 'review')).toEqual(expect.objectContaining({ ranges: [[0, 1], [2, 3], [5, 6]] }));
    expect(fuzzyMatch('revw', 'review')!.ranges).toEqual([[0, 3], [5, 6]]);
    expect(fuzzyMatch('evw', 'review')!.score).toBeLessThan(fuzzyMatch('rvw', 'review')!.score + 10);
  });

  it('rejects blank queries, short non-substrings, missing letters, and very loose subsequences', () => {
    expect(fuzzyMatch('  ', 'anything')).toBeNull();
    expect(fuzzyMatch('zq', 'zebra quilt')).toBeNull();
    expect(fuzzyMatch('xyz', 'review')).toBeNull();
    expect(fuzzyMatch('abc', 'axxxxxxxxxxxxxxxxxbxxxxxxxxxxxxxxc')).toBeNull();
  });
});

describe('highlightParts', () => {
  it('splits text around the ranges', () => {
    expect(highlightParts('Book flights', [[0, 4]])).toEqual([
      { text: 'Book', hit: true },
      { text: ' flights', hit: false },
    ]);
    expect(highlightParts('ab', [[1, 2]])).toEqual([
      { text: 'a', hit: false },
      { text: 'b', hit: true },
    ]);
  });
});

describe('nameRanges (§17.1 link results)', () => {
  const bold = (q: string, name: string) => highlightParts(name, nameRanges(q, name)).filter((p) => p.hit).map((p) => p.text);

  it('bolds each word at a word start, whatever the order, case, accents, or punctuation', () => {
    expect(bold('glow filter', 'Glow/PBR Store Filters')).toEqual(['Glow', 'Filter']);
    expect(bold('FILTER glow', 'Glow/PBR Store Filters')).toEqual(['Glow', 'Filter']);
    expect(bold('cafe', 'Filtering for the Café menu')).toEqual(['Café']);
    expect(bold('store-filter', 'Restore the Store filter')).toEqual(['Store', 'filter']);
  });

  it('falls back to the stem, then to anywhere in a word, and skips a word found nowhere', () => {
    expect(bold('filters', 'Filtering for the menu')).toEqual(['Filter']);
    expect(bold('class', 'Classes list')).toEqual(['Class']);
    expect(bold('ter', 'Filters')).toEqual(['ter']);
    expect(bold('glow nothing', 'Glow shader')).toEqual(['Glow']);
    expect(nameRanges('  ', 'Glow')).toEqual([]);
  });

  it('merges overlapping words into one range', () => {
    expect(nameRanges('glo glow', 'Glow shader')).toEqual([[0, 4]]);
  });
});

describe('searchBoard', () => {
  const now = d(2026, 12, 20);
  const board = makeBoard([
    makeProject({
      id: 'p1',
      title: 'Pricing launch',
      order: 1,
      status: { current: makeStatus({ id: 's1', text: 'Pricing copy is late' }), history: [makeStatus({ id: 's0', text: 'Pricing kickoff', archivedAt: T0 })] },
      items: [
        makeItem({ id: 'a', text: 'Finalize pricing page' }),
        makeItem({ id: 'b', text: 'Pricing done last week', done: true, doneAt: '2026-12-18T17:00:00.000Z' }),
        makeItem({ id: 'c', text: 'Pricing archived', done: true, doneAt: '2026-12-01T17:00:00.000Z' }),
        makeItem({ id: 'x', text: 'Pricing deleted', deletedAt: T0 }),
      ],
    }),
    makeProject({
      id: 'p2',
      title: 'Old pricing',
      order: 2,
      archivedAt: T0,
      status: { current: makeStatus({ id: 's9', text: 'Gone', deletedAt: T0 }), history: [] },
      items: [makeItem({ id: 'd', text: 'Pricing in an archived project' })],
    }),
    makeProject({ id: 'p3', title: 'Pricing deleted', deletedAt: T0 }),
    makeProject({ id: 'p4', title: 'Hiring', order: 0 }),
  ]);

  it('finds titles, statuses, and items, grouped by project, archived ones included', () => {
    const groups = searchBoard(board, 'pricing', now);
    expect(groups.map((g) => [g.project.id, g.archived])).toEqual([
      ['p1', false],
      ['p2', true],
    ]);
    const hits = groups[0]!.hits;
    expect(hits[0]).toMatchObject({ kind: 'project', text: 'Pricing launch' });
    expect(hits.map((h) => (h.kind === 'item' ? h.itemId : h.kind === 'status' ? h.entryId : h.kind))).toEqual(['project', 's1', 's0', 'a', 'b', 'c'].sort((x, y) => order(x) - order(y)));
    expect(hits.find((h) => h.kind === 'status' && h.entryId === 's1')).toMatchObject({ current: true });
    expect(hits.find((h) => h.kind === 'status' && h.entryId === 's0')).toMatchObject({ current: false });
    expect(hits.find((h) => h.kind === 'item' && h.itemId === 'c')).toMatchObject({ done: true, archived: true });
    expect(hits.find((h) => h.kind === 'item' && h.itemId === 'b')).toMatchObject({ done: true, archived: false });

    function order(id: string) {
      // Title first (word start + bonus), then the statuses and the open item, then done, then archived.
      const h = hits.find((x) => (x.kind === 'item' ? x.itemId : x.kind === 'status' ? x.entryId : x.kind) === id)!;
      return -h.match.score;
    }
  });

  it('returns nothing for a blank query and caps the total', () => {
    expect(searchBoard(board, ' ', now)).toEqual([]);
    const capped = searchBoard(board, 'pricing', now, 3);
    expect(capped.flatMap((g) => g.hits)).toHaveLength(3);
    expect(capped).toHaveLength(1);
  });

  it('breaks ties between groups by board order', () => {
    const tie = makeBoard([makeProject({ id: 'b', title: 'Alpha', order: 2 }), makeProject({ id: 'a', title: 'Alpha', order: 1 })]);
    expect(searchBoard(tie, 'alpha', now).map((g) => g.project.id)).toEqual(['a', 'b']);
  });
});

describe('rankCommands', () => {
  const commands = [
    { id: 'new', label: 'New project' },
    { id: 'theme', label: 'Toggle theme', keywords: 'dark light mode' },
    { id: 'export', label: 'Export JSON', keywords: 'backup download' },
  ];

  it('lists everything in order with no query', () => {
    expect(rankCommands(commands, '').map((r) => r.command.id)).toEqual(['new', 'theme', 'export']);
  });

  it('matches labels, then keywords, best first', () => {
    expect(rankCommands(commands, 'exp').map((r) => r.command.id)).toEqual(['export']);
    const dark = rankCommands(commands, 'dark');
    expect(dark.map((r) => r.command.id)).toEqual(['theme']);
    expect(dark[0]!.match!.ranges).toEqual([]);
    expect(rankCommands(commands, 'project new')[0]!.command.id).toBe('new');
    expect(rankCommands(commands, 'zzz')).toEqual([]);
    // "t" starts a word in "Toggle theme", so it outranks the mid-word "t" in "New project" and "Export".
    expect(rankCommands(commands, 't')[0]!.command.id).toBe('theme');
    expect(rankCommands(commands, 't')).toHaveLength(3);
  });
});
