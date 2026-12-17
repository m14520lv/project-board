import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeItem, makeProject, MON_FRI, T0 } from '../test/factories';
import { planContext } from './plan';
import { INBOX_ID } from './quickAdd';
import {
  applyVoiceNote,
  applyVoiceTodo,
  formatQuota,
  MAX_VOICE_ACTIONS,
  parseSpokenCommand,
  readAction,
  readIntent,
  voiceCard,
  voiceCards,
  wordCount,
  type NoteAction,
  type TodoAction,
} from './voice';

const ctx = planContext(d(2026, 12, 2), MON_FRI);
const T1 = '2026-12-02T18:00:00.000Z';
const ids = { item: 'v1', project: 'inbox-2', note: 'n1' };

const checkout = makeProject({ id: 'checkout', title: 'Checkout redesign', order: 0, items: [makeItem({ id: 'c1', text: 'Payment form' })] });
const pricing = makeProject({ id: 'pricing', title: 'Pricing page', keywords: ['calculator'], order: 1 });
const board = makeBoard([checkout, pricing]);

describe('reading /voice/intent (§20)', () => {
  const slack = { type: 'slack_message', to: { kind: 'user', ids: ['U1'], labels: ['Sam'] }, text: 'Running  late\n' };

  it('reads each kind, keyed by type or kind, and collapses spaces', () => {
    const out = readIntent({
      actions: [
        slack,
        { kind: 'todo', cardId: 'checkout', text: 'Ship it', due: '2026-12-04', repeat: { every: 'workday' } },
        { type: 'note', text: 'Copy approved' },
        { type: 'status_draft', cardId: 'pricing' },
      ],
    });
    expect(out).toEqual([
      { type: 'slack_message', to: { kind: 'user', ids: ['U1'], labels: ['Sam'] }, text: 'Running late' },
      { type: 'todo', cardId: 'checkout', text: 'Ship it', due: '2026-12-04', repeat: { every: 'workday' } },
      { type: 'note', cardId: null, text: 'Copy approved' },
      { type: 'status_draft', cardId: 'pricing' },
    ]);
  });

  it('drops what does not parse, one by one, and caps the list', () => {
    const bad = [
      null,
      7,
      [],
      { type: 'launch_rocket' },
      { type: 'todo', cardId: null, text: '   ' },
      { type: 'todo', cardId: null, text: 'x', due: 'friday' },
      { type: 'todo', cardId: null, text: 'x', repeat: { every: 'yearly' } },
      { type: 'note', cardId: 5, text: 'x' },
      { type: 'status_draft' },
      { ...slack, to: { kind: 'user', ids: [], labels: [] } },
      { ...slack, to: { kind: 'room', ids: ['C1'], labels: [] } },
    ];
    expect(readIntent({ actions: [...bad, { type: 'note', cardId: null, text: 'kept' }] })).toEqual([{ type: 'note', cardId: null, text: 'kept' }]);
    expect(readIntent({ actions: Array.from({ length: 15 }, () => ({ type: 'note', cardId: null, text: 'n' })) })).toHaveLength(MAX_VOICE_ACTIONS);
    expect(readIntent(null)).toEqual([]);
    expect(readIntent({ actions: 'nope' })).toEqual([]);
    expect(readAction('todo')).toBeNull();
  });
});

describe('which card (D-164 ranking)', () => {
  it('lists live cards by id and title, untitled ones named', () => {
    const b = makeBoard([checkout, makeProject({ id: 'blank', title: ' ', order: 2 }), makeProject({ id: 'old', archivedAt: T0 })]);
    expect(voiceCards(b)).toEqual([
      { id: 'checkout', title: 'Checkout redesign' },
      { id: 'blank', title: 'Untitled' },
    ]);
  });

  it('takes the card the bridge named while it is live', () => {
    expect(voiceCard(board, 'pricing', 'anything')?.id).toBe('pricing');
  });

  it('else a clear winner by words, else none', () => {
    expect(voiceCard(board, 'gone', 'The checkout copy is approved')?.id).toBe('checkout');
    expect(voiceCard(board, null, 'calculator rounding bug')?.id).toBe('pricing');
    expect(voiceCard(board, null, 'Buy milk')).toBeNull();
    // A word both cards share is no clear winner.
    const tie = makeBoard([makeProject({ id: 'a', title: 'Launch plan' }), makeProject({ id: 'b', title: 'Launch party', order: 1 })]);
    expect(voiceCard(tie, null, 'launch is moving')).toBeNull();
  });
});

describe('applying a to-do', () => {
  const todo = (over: Partial<TodoAction> = {}): TodoAction => ({ type: 'todo', cardId: 'checkout', text: 'Email Sam', ...over });

  it('adds a check item at the end of the named card', () => {
    const r = applyVoiceTodo(board, todo(), ctx, T1, ids);
    expect(r).toMatchObject({ projectId: 'checkout', where: 'Checkout redesign' });
    const items = r.board.projects[0]!.items;
    expect(items.at(-1)).toMatchObject({ id: 'v1', kind: 'check', text: 'Email Sam', due: null, repeat: null });
  });

  it('sets the date, never before today', () => {
    const later = applyVoiceTodo(board, todo({ due: '2026-12-04' }), ctx, T1, ids);
    expect(later.board.projects[0]!.items.at(-1)!.due).toBe('2026-12-04');
    const past = applyVoiceTodo(board, todo({ due: '2026-11-20' }), ctx, T1, ids);
    expect(past.board.projects[0]!.items.at(-1)!.due).toBe('2026-12-02');
  });

  it('repeats from its date, or from today without one (§5.7)', () => {
    const weekly = applyVoiceTodo(board, todo({ due: '2026-12-03', repeat: { every: 'week', days: [1] } }), ctx, T1, ids);
    expect(weekly.board.projects[0]!.items.at(-1)).toMatchObject({ due: '2026-12-07', repeat: { every: 'week', days: [1] } });
    const daily = applyVoiceTodo(board, todo({ repeat: { every: 'workday' } }), ctx, T1, ids);
    expect(daily.board.projects[0]!.items.at(-1)).toMatchObject({ due: '2026-12-02', repeat: { every: 'workday' } });
  });

  it('goes to the Inbox when nothing matches, making it with its fixed id', () => {
    const r = applyVoiceTodo(board, todo({ cardId: null, text: 'Buy milk' }), ctx, T1, ids);
    expect(r).toMatchObject({ projectId: INBOX_ID, where: 'Inbox' });
    expect(r.board.projects.find((p) => p.id === INBOX_ID)!.items[0]!.text).toBe('Buy milk');
  });

  it('uses an existing Inbox, and a new id when the fixed one is taken by a deleted card', () => {
    const withInbox = makeBoard([checkout, makeProject({ id: 'mine', title: 'Inbox', order: 1 })]);
    expect(applyVoiceTodo(withInbox, todo({ cardId: null, text: 'Buy milk' }), ctx, T1, ids).projectId).toBe('mine');
    const deleted = makeBoard([checkout, makeProject({ id: INBOX_ID, title: 'Inbox', deletedAt: T0 })]);
    expect(applyVoiceTodo(deleted, todo({ cardId: null, text: 'Buy milk' }), ctx, T1, ids).projectId).toBe('inbox-2');
  });
});

describe('applying a note', () => {
  const note = (over: Partial<NoteAction> = {}): NoteAction => ({ type: 'note', cardId: null, text: 'The checkout copy is approved', ...over });

  it('adds a voice note to the matched card', () => {
    const r = applyVoiceNote(board, note(), T1, ids);
    expect(r).toMatchObject({ projectId: 'checkout', where: 'Checkout redesign' });
    expect(r.board.projects[0]!.notes).toEqual([{ id: 'n1', text: 'The checkout copy is approved', source: 'voice', createdAt: T1, updatedAt: T1 }]);
  });

  it('falls back to the Inbox, and names an untitled card', () => {
    expect(applyVoiceNote(board, note({ text: 'Buy milk' }), T1, ids).projectId).toBe(INBOX_ID);
    const untitled = makeBoard([makeProject({ id: 'u', title: '' })]);
    expect(applyVoiceNote(untitled, note({ cardId: 'u' }), T1, ids).where).toBe('Untitled');
  });
});

describe('spoken commands', () => {
  it.each([
    ['send it', { kind: 'send' }],
    ['Send.', { kind: 'send' }],
    ['OK, send it now please', { kind: 'send' }],
    ['cancel', { kind: 'cancel' }],
    ['Discard that!', { kind: 'cancel' }],
    ['yes, discard it', { kind: 'cancel' }],
    ['change to Sam Sample', { kind: 'change_to', name: 'Sam Sample' }],
    ['Change it to @design-team.', { kind: 'change_to', name: 'design-team' }],
    ['make it See you at 3', { kind: 'make_it', text: 'See you at 3' }],
    ['Make it say running late', { kind: 'make_it', text: 'running late' }],
  ])('%s', (said, want) => {
    expect(parseSpokenCommand(said)).toEqual(want);
  });

  it('anything else is not a command', () => {
    for (const said of ['', 'send the deck to Sam', 'cancel the meeting', 'change', 'make it']) expect(parseSpokenCommand(said)).toBeNull();
  });
});

describe('counting and quota', () => {
  it('counts words, not marks', () => {
    expect(wordCount('')).toBe(0);
    expect(wordCount('  Send the deck — today…  ')).toBe(4);
    expect(wordCount('Q4 2027 plan')).toBe(3);
  });

  it('says words left out of the limit, never below zero', () => {
    expect(formatQuota(87_700, 500_000)).toBe('412,300 of 500,000 words left');
    expect(formatQuota(600_000, 500_000)).toBe('0 of 500,000 words left');
  });
});
