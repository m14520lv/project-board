import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeEvent, makeItem, makeProject, makeStatus, MON_FRI } from '../test/factories';
import { planContext } from './plan';
import type { BoardData, CalendarEvent, Project } from './schema';
import {
  cardSuggestions,
  MAX_CARD_SUGGESTIONS,
  dismissSuggestion,
  isMuted,
  muteUntil,
  railSuggestions,
  setKindOff,
  setMuted,
  setSuggestionsEnabled,
  suggestions,
  weekStart,
  type Suggestion,
} from './suggest';

const cardSuggestion = (list: readonly Suggestion[], projectId: string) => cardSuggestions(list).get(projectId) ?? null;

// Wed Dec 2 2026, 9:30 Pacific. Next workday Thu Dec 3.
const NOW = d(2026, 12, 2);
const ctx = planContext(NOW, MON_FRI);
const AI = { ai: true };
const NO_AI = { ai: false };
const ev = (h: number, m: number, minutes: number, over: Partial<CalendarEvent> = {}, day = 2) => makeEvent(d(2026, 12, day, h, m), minutes, over);
const board = (projects: Project[], events: CalendarEvent[] | null = []): BoardData => ({
  ...makeBoard(projects),
  calendar: events === null ? null : { events, fetchedAt: NOW.toISOString() },
});
const pricing = (over: Partial<Project> = {}) => makeProject({ id: 'p', title: 'Spring launch', keywords: ['pricing'], ...over });
const kinds = (list: Suggestion[]) => list.map((s) => s.kind);

describe('isMuted (§18.4)', () => {
  const s = makeBoard().settings.suggestions;
  it('is muted when off, or until the mute runs out', () => {
    expect(isMuted(s, NOW)).toBe(false);
    expect(isMuted({ ...s, enabled: false }, NOW)).toBe(true);
    expect(isMuted({ ...s, mutedUntil: d(2026, 12, 2, 10).toISOString() }, NOW)).toBe(true);
    expect(isMuted({ ...s, mutedUntil: d(2026, 12, 2, 9).toISOString() }, NOW)).toBe(false);
  });
});

describe('prep', () => {
  it('offers prep on the matched card for the next meeting, as a Do today item', () => {
    const e = ev(11, 0, 45, { id: 'e', title: 'Pricing review' });
    const [s, ...rest] = suggestions(board([pricing()], [e, ev(15, 0, 30, { id: 'e2', title: 'Pricing sync' })]), ctx, AI);
    expect(rest).toEqual([]);
    expect(s).toEqual({
      key: 'prep:e:2026-12-02',
      kind: 'prep',
      projectId: 'p',
      text: 'Prep for Pricing review',
      detail: 'Today 11:00 AM',
      action: { type: 'add', projectId: 'p', text: 'Prep for Pricing review', plan: 'today' },
      expires: new Date(new Date(e.end).getTime() + 86_400_000).toISOString(),
    });
  });

  it('plans prep for a morning meeting today and an afternoon one tomorrow', () => {
    const a = makeProject({ id: 'a', title: 'Alpha', keywords: ['alpha'] });
    const b = makeProject({ id: 'b', title: 'Beta', keywords: ['beta'] });
    const list = suggestions(board([a, b], [ev(10, 0, 30, { title: 'Alpha demo' }, 3), ev(14, 0, 30, { id: 'e2', title: 'Beta demo' }, 3)]), ctx, AI);
    expect(list.map((s) => s.action)).toEqual([
      { type: 'add', projectId: 'a', text: 'Prep for Alpha demo', plan: 'today' },
      { type: 'add', projectId: 'b', text: 'Prep for Beta demo', plan: 'tomorrow' },
    ]);
  });

  it('skips one-person events, meetings about to start, unmatched ones, and ones the card already mentions', () => {
    expect(suggestions(board([pricing()], [ev(11, 0, 30, { title: 'Pricing', attendees: 1 })]), ctx, AI)).toEqual([]);
    expect(suggestions(board([pricing()], [ev(9, 40, 30, { title: 'Pricing' })]), ctx, AI)).toEqual([]);
    expect(kinds(suggestions(board([pricing()], [ev(11, 0, 30, { title: 'Hiring' })]), ctx, AI))).toEqual(['match']);
    const noted = pricing({ items: [makeItem({ text: 'Prep for pricing review deck' })] });
    expect(suggestions(board([noted], [ev(11, 0, 30, { title: 'Pricing review' })]), ctx, AI)).toEqual([]);
    const deleted = pricing({ items: [makeItem({ text: 'Pricing review', deletedAt: NOW.toISOString() })] });
    expect(kinds(suggestions(board([deleted], [ev(11, 0, 30, { title: 'Pricing review' })]), ctx, AI))).toEqual(['prep']);
  });
});

describe('followup', () => {
  const ended = ev(8, 0, 60, { id: 'f', title: 'Pricing review', attendees: 3 });

  it('offers to turn notes into items right after a matched meeting', () => {
    const [s] = suggestions(board([pricing()], [ended]), ctx, AI);
    expect(s).toMatchObject({
      key: 'followup:f:2026-12-02',
      kind: 'followup',
      projectId: 'p',
      text: 'Turn Pricing review notes into items',
      detail: 'Ended 9:00 AM',
      action: { type: 'notes', projectId: 'p', eventTitle: 'Pricing review' },
    });
  });

  it('falls back to a plain follow-up item without AI', () => {
    const [s] = suggestions(board([pricing()], [ended]), ctx, NO_AI);
    expect(s).toMatchObject({ text: 'Follow-ups from Pricing review', action: { type: 'add', projectId: 'p', text: 'Follow-ups from Pricing review', plan: 'today' } });
  });

  it('skips old, ongoing, solo, unmatched, and already-noted meetings', () => {
    const none = (e: CalendarEvent, p = pricing()) => expect(suggestions(board([p], [e]), ctx, NO_AI)).toEqual([]);
    none(makeEvent(d(2026, 12, 2, 5, 0), 30, { title: 'Pricing' }));
    none(ev(9, 0, 60, { title: 'Pricing', attendees: 1 }));
    none(ev(8, 0, 60, { title: 'Pricing', attendees: 1 }));
    none(ev(8, 0, 60, { title: 'Hiring' }));
    none(ended, pricing({ items: [makeItem({ text: 'Follow-ups from Pricing review' })] }));
  });
});

describe('status', () => {
  const old = '2026-11-02T17:00:00.000Z';
  const doneItem = makeItem({ id: 'x', done: true, doneAt: '2026-11-30T17:00:00.000Z' });

  it('offers a draft when the status is due and something got done since', () => {
    const p = makeProject({ id: 'p', createdAt: old, items: [doneItem, makeItem({ id: 'o' })] });
    expect(suggestions(board([p], null), ctx, AI)).toEqual([
      expect.objectContaining({ key: 'status:p:none', kind: 'status', projectId: 'p', detail: '1 done since the last status', action: { type: 'status', projectId: 'p' } }),
    ]);
    const withStatus = { ...p, status: { current: makeStatus({ id: 's9', createdAt: old }), history: [] } };
    expect(suggestions(board([withStatus], null), ctx, AI)[0]!.key).toBe('status:p:s9');
  });

  it('needs AI, a due status, and done work', () => {
    const p = makeProject({ id: 'p', createdAt: old, items: [doneItem] });
    expect(suggestions(board([p], null), ctx, NO_AI)).toEqual([]);
    expect(suggestions(board([{ ...p, createdAt: NOW.toISOString() }], null), ctx, AI)).toEqual([]);
    expect(suggestions(board([{ ...p, items: [] }], null), ctx, AI)).toEqual([]);
  });
});

describe('overload', () => {
  const today = (n: number, over = {}) => Array.from({ length: n }, (_, i) => makeItem({ id: `t${i}`, order: i, due: '2026-12-02', ...over }));
  const busy = [ev(10, 0, 420, { title: 'Offsite' })];

  it('offers to move the last unnumbered items when the day does not fit', () => {
    const [s] = suggestions(board([makeProject({ items: today(6) })], busy), ctx, AI).filter((x) => x.kind === 'overload');
    expect(s).toMatchObject({
      key: 'overload:2026-12-02',
      projectId: null,
      text: 'Full day: 7 h of meetings, 6 items left',
      detail: 'Move 3 unnumbered items to tomorrow',
      action: { type: 'move', refs: ['t3', 't4', 't5'].map((itemId) => ({ projectId: 'p1', itemId })) },
    });
    const [one] = suggestions(board([makeProject({ items: today(4) })], busy), ctx, AI).filter((x) => x.kind === 'overload');
    expect(one!.detail).toBe('Move 1 unnumbered item to tomorrow');
  });

  it('stays quiet when the day fits, after hours, or when nothing can move', () => {
    const none = (b: BoardData, c = ctx) => expect(suggestions(b, c, AI).filter((x) => x.kind === 'overload')).toEqual([]);
    none(board([makeProject({ items: today(3) })], busy));
    none(board([makeProject({ items: today(6) })], busy), planContext(d(2026, 12, 2, 18, 30), MON_FRI));
    none(board([makeProject({ items: today(6, { due: '2026-12-01' }) })], busy));
  });
});

describe('digest', () => {
  const fri = planContext(d(2026, 12, 4, 15, 0), MON_FRI);
  const done = (id: string, at: string) => makeItem({ id, done: true, doneAt: at });

  it('offers the wrap-up on the week’s last workday afternoon', () => {
    const a = makeProject({ id: 'a', items: [done('1', '2026-12-01T17:00:00.000Z'), done('2', '2026-12-03T17:00:00.000Z'), done('old', '2026-11-27T17:00:00.000Z')] });
    const b = makeProject({ id: 'b', items: [done('3', '2026-12-04T17:00:00.000Z')] });
    expect(suggestions(board([a, b], null), fri, NO_AI)).toEqual([
      expect.objectContaining({ key: 'digest:2026-11-30', kind: 'digest', projectId: null, text: 'Your week: 3 done across 2 projects', action: { type: 'digest' } }),
    ]);
    expect(suggestions(board([b], null), fri, NO_AI)[0]!.text).toBe('Your week: 1 done across 1 project');
  });

  it('waits for the afternoon of the last workday, and needs something done', () => {
    const b = makeProject({ id: 'b', items: [done('3', '2026-12-01T17:00:00.000Z')] });
    expect(suggestions(board([b], null), planContext(d(2026, 12, 4, 11, 0), MON_FRI), NO_AI)).toEqual([]);
    expect(suggestions(board([b], null), planContext(d(2026, 12, 2, 15, 0), MON_FRI), NO_AI)).toEqual([]);
    expect(suggestions(board([makeProject()], null), fri, NO_AI)).toEqual([]);
  });

  it('weekStart is the Monday', () => {
    expect(weekStart('2026-12-06')).toBe('2026-11-30');
    expect(weekStart(d(2026, 12, 7))).toBe('2026-12-07');
  });
});

describe('match', () => {
  const big = ev(14, 0, 60, { id: 'm', title: 'Quarterly business review', attendees: 6 });

  it('asks which project a big one-off meeting is for', () => {
    expect(suggestions(board([makeProject()], [big]), ctx, AI)).toEqual([
      expect.objectContaining({ key: 'match:m', kind: 'match', projectId: null, text: 'Which project is Quarterly business review for?', detail: 'Today 2:00 PM', action: { type: 'match', eventTitle: 'Quarterly business review' } }),
    ]);
  });

  it('skips recurring, small, untitled, ongoing, and matched meetings, and boards with no projects', () => {
    const none = (e: CalendarEvent, projects = [makeProject()]) => expect(suggestions(board(projects, [e]), ctx, AI)).toEqual([]);
    none(big, []);
    none({ ...big, recurring: true });
    none({ ...big, attendees: 2 });
    none({ ...big, title: ' ' });
    none(ev(9, 0, 60, { title: 'Quarterly business review', attendees: 6 }));
    expect(kinds(suggestions(board([makeProject({ title: 'Quarterly business' })], [big]), ctx, AI))).toEqual(['prep']);
  });
});

describe('suggestions: switches, mutes, and dismissals', () => {
  const b = board([pricing()], [ev(11, 0, 30, { id: 'e', title: 'Pricing review' })]);

  it('is empty while muted', () => {
    expect(suggestions(setMuted(b, d(2026, 12, 2, 10).toISOString(), NOW), ctx, AI)).toEqual([]);
  });

  it('drops meeting suggestions when the calendar is off or never read', () => {
    expect(suggestions({ ...b, settings: { ...b.settings, calendar: false } }, ctx, AI)).toEqual([]);
    expect(suggestions({ ...b, calendar: null }, ctx, AI)).toEqual([]);
  });

  it('drops kinds that are off and keys dismissed until later', () => {
    expect(suggestions(setKindOff(b, 'prep', true, NOW), ctx, AI)).toEqual([]);
    const [s] = suggestions(b, ctx, AI);
    expect(suggestions(dismissSuggestion(b, s!, NOW), ctx, AI)).toEqual([]);
    const expiredBoard = { ...b, settings: { ...b.settings, suggestions: { ...b.settings.suggestions, dismissed: { [s!.key]: d(2026, 12, 2, 9).toISOString() } } } };
    expect(suggestions(expiredBoard, ctx, AI)).toHaveLength(1);
  });
});

describe('placement', () => {
  const mk = (kind: Suggestion['kind'], projectId: string | null, day = 3): Suggestion => ({
    key: `${kind}:${projectId}:${day}`,
    kind,
    projectId,
    text: '',
    detail: '',
    action: { type: 'digest' },
    expires: d(2026, 12, day, 12).toISOString(),
  });

  it('a card shows one: follow-up, then prep, then status', () => {
    const list = [mk('status', 'a'), mk('prep', 'a'), mk('followup', 'a'), mk('prep', 'b'), mk('digest', null)];
    expect(cardSuggestion(list, 'a')?.kind).toBe('followup');
    expect(cardSuggestion(list, 'b')?.kind).toBe('prep');
    expect(cardSuggestion([mk('status', 'a')], 'a')?.kind).toBe('status');
    expect(cardSuggestion(list, 'c')).toBeNull();
    expect(railSuggestions(list).map((s) => s.kind)).toEqual(['digest']);
    expect(cardSuggestion([mk('overload', 'a')], 'a')).toBeNull();
  });

  it(`only the ${MAX_CARD_SUGGESTIONS} most pressing cards show one, sooner first`, () => {
    const list = [mk('prep', 'a', 5), mk('prep', 'b', 3), mk('prep', 'c', 4), mk('prep', 'b', 6), mk('status', 'd', 2), mk('prep', 'e', 3)];
    expect([...cardSuggestions(list).keys()]).toEqual(['b', 'e']);
    expect(cardSuggestion(list, 'b')?.key).toBe('prep:b:3');
    expect(cardSuggestion(list, 'a')).toBeNull();
    expect([...cardSuggestions([mk('status', 'd', 2), mk('followup', 'a', 9)]).keys()]).toEqual(['a', 'd']);
    expect([...cardSuggestions([mk('prep', 'z', 3), mk('prep', 'y', 3)]).keys()]).toEqual(['y', 'z']);
    expect([...cardSuggestions([mk('prep', 'y', 3), mk('prep', 'z', 3)]).keys()]).toEqual(['y', 'z']);
  });
});

describe('settings writes', () => {
  const b = makeBoard();

  it('dismissing records the expiry, stamps settings, and prunes lapsed dismissals', () => {
    const old = { ...b, settings: { ...b.settings, suggestions: { ...b.settings.suggestions, dismissed: { gone: d(2026, 12, 1).toISOString() } } } };
    const next = dismissSuggestion(old, { key: 'k', expires: d(2026, 12, 3).toISOString() }, NOW);
    expect(next.settings.suggestions.dismissed).toEqual({ k: d(2026, 12, 3).toISOString() });
    expect(next.settings.updatedAt).toBe(NOW.toISOString());
  });

  it('mutes for an hour or for the rest of today', () => {
    expect(muteUntil('hour', NOW)).toBe(d(2026, 12, 2, 10, 30).toISOString());
    expect(muteUntil('today', NOW)).toBe(d(2026, 12, 2, 23, 59).toISOString());
    expect(setMuted(b, 'X', NOW).settings.suggestions.mutedUntil).toBe('X');
  });

  it('turning suggestions back on clears a mute; turning them off keeps it', () => {
    const muted = setMuted(b, 'X', NOW);
    expect(setSuggestionsEnabled(muted, false, NOW).settings.suggestions).toMatchObject({ enabled: false, mutedUntil: 'X' });
    expect(setSuggestionsEnabled(muted, true, NOW).settings.suggestions).toMatchObject({ enabled: true, mutedUntil: null });
  });

  it('turns kinds off and on without duplicates', () => {
    const off = setKindOff(setKindOff(b, 'prep', true, NOW), 'prep', true, NOW);
    expect(off.settings.suggestions.off).toEqual(['prep']);
    expect(setKindOff(off, 'prep', false, NOW).settings.suggestions.off).toEqual([]);
  });
});
