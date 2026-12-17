import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeItem, makeProject, makeStatus, MON_FRI, T0 } from '../test/factories';
import { readChat, type ChatCommitment } from './chat';
import { planContext } from './plan';
import {
  ASK_LINE,
  ASK_MAX_CARDS,
  ASK_MAX_CHAT,
  ASK_MAX_ITEMS,
  ASK_MAX_NOTES,
  askJump,
  boardField,
  boardSnapshot,
  dictationInsert,
  FIELD_KINDS,
  type FieldFacts,
} from './voiceAsk';

// Wed Dec 2 2026. Every card, item, name, and message is made up.
const NOW = d(2026, 12, 2);
const ctx = planContext(NOW, MON_FRI);
const LINK = 'https://chat.example.com/archives/C0000/p2000';

const commitment = (over: Record<string, unknown> = {}): ChatCommitment =>
  readChat({ version: 2, fetchedAt: NOW.toISOString(), commitments: [{ id: 'm-1', text: 'Send Sam the numbers', permalink: LINK, sentAt: d(2026, 12, 1).toISOString(), source: 'sent', ...over }] }, NOW)!
    .commitments[0]!;

const note = (id: string, text: string, createdAt: string, deletedAt?: string) => ({ id, text, source: 'voice' as const, createdAt, updatedAt: createdAt, ...(deletedAt ? { deletedAt } : {}) });

const launch = makeProject({
  id: 'launch',
  title: 'Launch  review',
  order: 0,
  status: { current: makeStatus({ text: 'On track · https://x.example/doc' }), history: [] },
  notes: [note('n1', 'Room booked', '2026-12-01T10:00:00.000Z'), note('n2', 'Gone', '2026-12-01T11:00:00.000Z', T0), note('n3', 'Newest', '2026-12-02T10:00:00.000Z')],
  items: [
    makeItem({ id: 'i-late', text: 'Send the deck', due: '2026-12-01', order: 2 }),
    makeItem({ id: 'i-today', text: 'Book the room https://rooms.example/1', due: '2026-12-02', order: 1 }),
    makeItem({ id: 'i-tomorrow', text: 'Confirm catering', due: '2026-12-03', order: 3 }),
    makeItem({ id: 'i-later', text: 'Retro', due: '2026-12-20', order: 4 }),
    makeItem({ id: 'i-bullet', kind: 'bullet', text: 'Venue: Hall B', order: 5 }),
    makeItem({ id: 'i-done', text: 'Done thing', done: true, order: 6 }),
    makeItem({ id: 'i-gone', text: 'Deleted', deletedAt: T0, order: 7 }),
    makeItem({ id: 'i-empty', text: '   ', order: 8 }),
    makeItem({ id: 'has space', text: 'Odd id', order: 9 }),
  ],
});
const quiet = makeProject({ id: 'quiet', title: '', order: 1, status: { current: makeStatus({ text: 'Old', archivedAt: T0 }), history: [] } });
const archived = makeProject({ id: 'old', title: 'Old', order: 2, archivedAt: T0 });

describe('boardSnapshot (§20.6)', () => {
  it('live cards in order with their status, newest notes, and open rows with dates and plans; links and done rows stay out', () => {
    const snap = boardSnapshot(makeBoard([quiet, launch, archived]), ctx, [commitment({ askedBy: 'Sam', due: '2026-12-04', channelName: 'pricing' }), commitment({ id: 'm-2', text: 'Call Pat', status: 'resolved' })]);
    expect(snap.today).toBe('2026-12-02');
    expect(snap.cards).toEqual([
      {
        id: 'launch',
        title: 'Launch review',
        status: 'On track',
        notes: ['Newest', 'Room booked'],
        items: [
          { id: 'i-today', text: 'Book the room', due: '2026-12-02', plan: 'today' },
          { id: 'i-late', text: 'Send the deck', due: '2026-12-01', plan: 'overdue' },
          { id: 'i-tomorrow', text: 'Confirm catering', due: '2026-12-03', plan: 'tomorrow' },
          { id: 'i-later', text: 'Retro', due: '2026-12-20' },
          { id: 'i-bullet', text: 'Venue: Hall B' },
        ],
      },
      { id: 'quiet', title: 'Untitled', items: [] },
    ]);
    expect(snap.chat).toEqual([{ text: 'Send Sam the numbers', askedBy: 'Sam', due: '2026-12-04', channel: 'pricing' }]);
  });

  it('caps cards, items, notes, chat, and line length, and skips ids the bridge would refuse', () => {
    const long = 'x'.repeat(ASK_LINE + 50);
    const many = makeProject({
      id: 'many',
      title: long,
      notes: Array.from({ length: 8 }, (_, i) => note(`n${i}`, `Note ${i}`, `2026-12-01T0${i}:00:00.000Z`)),
      items: Array.from({ length: ASK_MAX_ITEMS + 5 }, (_, i) => makeItem({ id: `i${i}`, text: `Item ${i}`, order: i })),
    });
    const cards = [many, makeProject({ id: 'bad id', title: 'Skipped' }), ...Array.from({ length: ASK_MAX_CARDS + 5 }, (_, i) => makeProject({ id: `c${i}`, title: `Card ${i}`, order: i + 1 }))];
    const chat = Array.from({ length: ASK_MAX_CHAT + 5 }, (_, i) => commitment({ id: `m${i}`, text: `Promise ${i}` }));
    const snap = boardSnapshot(makeBoard(cards), ctx, chat);
    expect(snap.cards).toHaveLength(ASK_MAX_CARDS);
    expect(snap.cards.some((c) => c.id === 'bad id')).toBe(false);
    expect(snap.cards[0]!.title).toHaveLength(ASK_LINE);
    expect(snap.cards[0]!.items).toHaveLength(ASK_MAX_ITEMS);
    expect(snap.cards[0]!.notes).toHaveLength(ASK_MAX_NOTES);
    expect(snap.chat).toHaveLength(ASK_MAX_CHAT);
  });
});

describe('askJump', () => {
  const board = makeBoard([launch, makeProject({ id: 'folded', collapsed: true, items: [makeItem({ id: 'f1' })] }), archived]);

  it('goes to the item on an open card, else the card’s title', () => {
    expect(askJump(board, { cardId: 'launch', itemId: 'i-today' })).toEqual({ projectId: 'launch', itemId: 'i-today' });
    expect(askJump(board, { cardId: 'launch', itemId: 'i-gone' })).toEqual({ projectId: 'launch', part: 'title' });
    expect(askJump(board, { cardId: 'launch', itemId: null })).toEqual({ projectId: 'launch', part: 'title' });
    expect(askJump(board, { cardId: 'folded', itemId: 'f1' })).toEqual({ projectId: 'folded', part: 'title' });
  });

  it('is no jump for a card that is gone, archived, or never named', () => {
    for (const bad of [{ cardId: 'nope' }, { cardId: 'old' }, { itemId: 'i-today' }, null, 'launch', ['launch']]) expect(askJump(board, bad)).toBeNull();
  });
});

describe('boardField (§20.7)', () => {
  const facts = (over: Partial<FieldFacts> = {}): FieldFacts => ({ tag: 'TEXTAREA', type: '', readOnly: false, disabled: false, voiceField: null, ariaLabel: null, placeholder: null, card: null, ...over });

  it('names each kind, on its card when it’s on one', () => {
    expect(FIELD_KINDS).toContain('text');
    expect(boardField(facts({ voiceField: 'item', card: 'Pricing launch' }))).toEqual({ kind: 'item', label: 'Item on Pricing launch' });
    expect(boardField(facts({ voiceField: 'title', card: 'Pricing launch' }))).toEqual({ kind: 'title', label: 'Card title on Pricing launch' });
    expect(boardField(facts({ tag: 'input', type: 'text', voiceField: 'status', card: ' ' }))).toEqual({ kind: 'status', label: 'Status' });
    expect(boardField(facts({ tag: 'input', type: 'text', voiceField: 'search', card: 'Ignored' }))).toEqual({ kind: 'search', label: 'Search' });
    expect(boardField(facts({ tag: 'input', type: 'text', voiceField: 'quickadd' }))).toEqual({ kind: 'quickadd', label: 'Quick add' });
    expect(boardField(facts({ voiceField: 'draft', card: 'x'.repeat(80) }))!.label).toHaveLength(60);
  });

  it('labels any other text field by its own label or placeholder', () => {
    expect(boardField(facts({ tag: 'input', type: 'search', ariaLabel: 'Search channels' }))).toEqual({ kind: 'text', label: 'Search channels' });
    expect(boardField(facts({ tag: 'input', type: 'text', placeholder: 'Repository name' }))).toEqual({ kind: 'text', label: 'Repository name' });
    expect(boardField(facts({ voiceField: 'bogus' }))).toEqual({ kind: 'text', label: 'Text field' });
    expect(boardField(facts({ ariaLabel: 'y'.repeat(50) }))!.label).toHaveLength(40);
  });

  it('never a password, a checkbox, a button, a read-only or disabled field, or one marked off', () => {
    for (const bad of [
      facts({ tag: 'input', type: 'password' }),
      facts({ tag: 'input', type: 'checkbox' }),
      facts({ tag: 'button' }),
      facts({ readOnly: true }),
      facts({ disabled: true }),
      facts({ voiceField: 'off' }),
    ]) {
      expect(boardField(bad)).toBeNull();
    }
  });
});

describe('dictationInsert', () => {
  it('spaces words in between other words, as one line', () => {
    expect(dictationInsert('', '', ' Book  the\nroom ', -1)).toBe('Book the room');
    expect(dictationInsert('Book', '', 'the room', -1)).toBe(' the room');
    expect(dictationInsert('Book ', 'room', 'the demo', -1)).toBe('the demo ');
    expect(dictationInsert('Book', '.', 'it', -1)).toBe(' it');
  });

  it('fits what the field can take, and nothing for no words', () => {
    expect(dictationInsert('', '', 'abcdef', 3)).toBe('abc');
    expect(dictationInsert('x', '', 'abc', 0)).toBe('');
    expect(dictationInsert('', '', '   ', -1)).toBe('');
  });
});
