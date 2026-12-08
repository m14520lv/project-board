import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeEvent, makeProject } from '../test/factories';
import {
  applyEvents,
  cleanKeywords,
  clockRange,
  keywordsFromTitle,
  setKeywords,
  dayLoad,
  formatMinutes,
  formatUpNext,
  formatWhen,
  freeSlots,
  matchedMeetings,
  matchProject,
  matchScore,
  meetings,
  meetingsOn,
  matchKey,
  nextMeetingFor,
  nextMeetings,
  readBridgeEvents,
  upNext,
  words,
} from './calendar';
import type { BoardData, CalendarEvent } from './schema';

// Wed Dec 2 2026, 9:30 Pacific. Next workday Thu Dec 3.
const NOW = d(2026, 12, 2);
const ev = (h: number, m: number, minutes: number, over: Partial<CalendarEvent> = {}, day = 2) => makeEvent(d(2026, 12, day, h, m), minutes, over);
const withEvents = (board: BoardData, events: CalendarEvent[]): BoardData => ({ ...board, calendar: { events, fetchedAt: NOW.toISOString() } });

describe('readBridgeEvents (§18.2)', () => {
  it('keeps valid, unique events in start order and drops the rest', () => {
    const a = ev(11, 0, 30, { id: 'a' });
    const b = ev(10, 0, 30, { id: 'b' });
    const c = ev(10, 0, 30, { id: 'c' });
    const backwards = { ...ev(12, 0, 30, { id: 'x' }), end: ev(11, 0, 0).start };
    const out = readBridgeEvents([a, c, b, { ...a }, { id: 'bad' }, backwards, null]);
    expect(out.map((e) => e.id)).toEqual(['b', 'c', 'a']);
  });

  it('treats anything but an array as no events, and caps the list', () => {
    expect(readBridgeEvents({ events: [] })).toEqual([]);
    const many = Array.from({ length: 510 }, (_, i) => ev(10, 0, 30, { id: `e${i}` }));
    expect(readBridgeEvents(many)).toHaveLength(500);
  });
});

describe('applyEvents', () => {
  const board = makeBoard();
  const events = [ev(10, 0, 30)];

  it('writes a snapshot the first time and when events change', () => {
    const once = applyEvents(board, events, 'T1');
    expect(once.calendar).toEqual({ events, fetchedAt: 'T1' });
    const changed = applyEvents(once, [ev(11, 0, 30)], 'T2');
    expect(changed.calendar?.fetchedAt).toBe('T2');
  });

  it('leaves the board alone when nothing changed, so idle refreshes cause no sync', () => {
    const once = applyEvents(board, events, 'T1');
    expect(applyEvents(once, [...events], 'T2')).toBe(once);
  });
});

describe('meetings', () => {
  it('skips all-day and declined events, and is empty without a calendar', () => {
    expect(meetings(makeBoard())).toEqual([]);
    const keep = ev(10, 0, 30, { id: 'k', response: null });
    const board = withEvents(makeBoard(), [keep, ev(10, 0, 30, { id: 'a', allDay: true }), ev(10, 0, 30, { id: 'n', response: 'declined' })]);
    expect(meetings(board)).toEqual([keep]);
  });

  it('meetingsOn picks one local day', () => {
    const today = ev(17, 0, 30, { id: 't' });
    expect(meetingsOn([today, ev(10, 0, 30, { id: 'm' }, 3)], '2026-12-02')).toEqual([today]);
  });
});

describe('upNext', () => {
  it('shows the meeting that is on', () => {
    const on = ev(9, 0, 60);
    expect(upNext([on], NOW)).toEqual({ event: on, state: 'now', minutes: 0 });
    expect(formatUpNext(upNext([on], NOW)!)).toBe('Meeting now, until 10:00 AM');
  });

  it('counts down to the next one today, soon within 15 minutes', () => {
    expect(upNext([ev(9, 40, 30)], NOW)).toMatchObject({ state: 'soon', minutes: 10 });
    const later = upNext([ev(9, 0, 15), ev(9, 55, 30, { title: 'Pricing review' })], NOW)!;
    expect(later).toMatchObject({ state: 'later', minutes: 25 });
    expect(formatUpNext(later)).toBe('Pricing review in 25 min');
    expect(formatUpNext(upNext([ev(14, 0, 30, { title: '' })], NOW)!)).toBe('Busy at 2:00 PM');
  });

  it('is empty when nothing else is on today', () => {
    expect(upNext([ev(10, 0, 30, {}, 3)], NOW)).toBeNull();
  });
});

describe('formatWhen', () => {
  it('says today, tomorrow, or the weekday', () => {
    expect(formatWhen(ev(14, 0, 0).start, NOW)).toBe('Today 2:00 PM');
    expect(formatWhen(ev(10, 0, 0, {}, 3).start, NOW)).toBe('Tomorrow 10:00 AM');
    expect(formatWhen(ev(10, 0, 0, {}, 7).start, NOW)).toBe('Mon 10:00 AM');
  });
});

describe('matching meetings to projects (D-120)', () => {
  it('words drops common meeting words and short words, and keeps versions', () => {
    expect(words('Mobile 2.4 go/no-go: weekly sync…')).toEqual(['mobile', '2.4']);
    expect(words('Café ÜX x9 .net.')).toEqual(['cafe', 'x9', 'net']);
    expect(words('Pricing pricing')).toEqual(['pricing']);
  });

  it('scores title words once and keywords twice', () => {
    const p = makeProject({ title: 'Spring launch pricing', keywords: ['pricing'] });
    expect(matchScore(p, { title: 'Pricing review' })).toBe(2);
    expect(matchScore(p, { title: 'Spring launch pricing' })).toBe(4);
    expect(matchScore(p, { title: 'Team standup' })).toBe(0);
  });

  it('picks the one clear winner, or nobody', () => {
    const mobile = makeProject({ id: 'm', title: 'Mobile app 2.4' });
    const vendor = makeProject({ id: 'v', title: 'Vendor contract renewal' });
    const other = makeProject({ id: 'o', title: 'Vendor contract audit' });
    expect(matchProject([mobile, vendor], ev(10, 0, 30, { title: 'Mobile 2.4 go/no-go' }))?.id).toBe('m');
    expect(matchProject([mobile, vendor], ev(10, 0, 30, { title: 'Mobile hiring' }))).toBeNull();
    expect(matchProject([vendor, other], ev(10, 0, 30, { title: 'Vendor contract call' }))).toBeNull();
    expect(matchProject([mobile, vendor], ev(10, 0, 30, { title: 'Lunch' }))).toBeNull();
  });

  it('lists meetings through the next workday with their projects', () => {
    const p = makeProject({ id: 'p', title: 'Pricing page', keywords: ['pricing'] });
    const done = ev(8, 0, 30, { id: 'done', title: 'Pricing sync' });
    const soon = ev(11, 0, 30, { id: 'soon', title: 'Pricing review' });
    const tomorrow = ev(10, 0, 30, { id: 'tmrw', title: 'Standup' }, 3);
    const far = ev(10, 0, 30, { id: 'far', title: 'Pricing' }, 7);
    const board = withEvents(makeBoard([p]), [done, soon, tomorrow, far]);
    expect(matchedMeetings(board, NOW).map((m) => [m.event.id, m.project?.id ?? null])).toEqual([
      ['soon', 'p'],
      ['tmrw', null],
    ]);
    expect(nextMeetingFor(board, 'p', NOW)?.id).toBe('soon');
    expect(nextMeetingFor(board, 'nope', NOW)).toBeNull();
    expect([...nextMeetings(board, NOW).keys()]).toEqual(['p']);
    expect(matchKey(board)).toBe(matchKey({ ...board, calendar: null }));
    expect(matchKey(board)).not.toBe(matchKey({ ...board, projects: board.projects.map((p) => ({ ...p, keywords: ['x'] })) }));
  });

  it('ignores archived projects', () => {
    const p = makeProject({ id: 'p', title: 'Pricing', keywords: ['pricing'], archivedAt: NOW.toISOString() });
    expect(matchedMeetings(withEvents(makeBoard([p]), [ev(11, 0, 30, { title: 'Pricing' })]), NOW)[0]!.project).toBeNull();
  });
});

describe('free time and the day’s load', () => {
  const t = (h: number, m = 0) => d(2026, 12, 2, h, m).getTime();

  it('finds the gaps between meetings from now to the end of the working day', () => {
    const events = [ev(9, 0, 60), ev(11, 0, 30), ev(11, 15, 30), ev(12, 0, 10), ev(17, 30, 60)];
    expect(freeSlots(events, NOW)).toEqual([
      { start: t(10), end: t(11) },
      { start: t(11, 45), end: t(12) },
      { start: t(12, 10), end: t(17, 30) },
    ]);
  });

  it('starts at the beginning of the working day when it is early, and drops tiny gaps', () => {
    expect(freeSlots([ev(9, 10, 50)], d(2026, 12, 2, 7, 0))).toEqual([{ start: t(10), end: t(18) }]);
    expect(freeSlots([ev(9, 10, 50)], d(2026, 12, 2, 7, 0), 5)).toEqual([
      { start: t(9), end: t(9, 10) },
      { start: t(10), end: t(18) },
    ]);
    expect(freeSlots([], d(2026, 12, 2, 19, 0))).toEqual([]);
    expect(freeSlots([ev(10, 0, 60)], new Date(d(2026, 12, 2, 9, 30).getTime() + 90_000))[0]).toEqual({ start: d(2026, 12, 2, 9, 30).getTime(), end: t(10) });
  });

  it('weighs open items against what is left of the day', () => {
    const events = [ev(9, 0, 60), ev(16, 0, 180), ev(19, 0, 30)];
    const load = dayLoad(events, 14, NOW);
    expect(load).toEqual({ meetingMinutes: 150, freeMinutes: 360, items: 14, overBy: 60 });
    expect(dayLoad([], 2, NOW).overBy).toBe(0);
  });

  it('formats minutes as hours and minutes', () => {
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(180)).toBe('3 h');
    expect(formatMinutes(135)).toBe('2 h 15 min');
  });
});

describe('meeting keywords', () => {
  const p = makeProject({ id: 'p', title: 'Spring launch', keywords: ['pricing'] });

  it('cleans, dedupes, and caps keywords', () => {
    expect(cleanKeywords(['  Pricing ', 'pricing', 'PRICÍNG', '', 'q4   plan', 'x'.repeat(50)])).toEqual(['Pricing', 'q4 plan', 'x'.repeat(40)]);
    expect(cleanKeywords(Array.from({ length: 20 }, (_, i) => `k${i}`))).toHaveLength(12);
  });

  it('sets keywords on one live project, and leaves the board alone when nothing changes', () => {
    const board = makeBoard([p, makeProject({ id: 'gone', deletedAt: 'T' })]);
    const next = setKeywords(board, 'p', ['pricing', 'qbr'], 'T1');
    expect(next.projects[0]).toMatchObject({ keywords: ['pricing', 'qbr'], updatedAt: 'T1' });
    expect(setKeywords(board, 'p', ['pricing'], 'T1')).toBe(board);
    expect(setKeywords(board, 'gone', ['x'], 'T1')).toBe(board);
  });

  it('picks up to two new title words for a match', () => {
    expect(keywordsFromTitle(p, 'Quarterly business review: pricing')).toEqual(['quarterly', 'business']);
    expect(keywordsFromTitle(p, 'Spring pricing sync')).toEqual([]);
  });
});

describe('clockRange', () => {
  it('names AM or PM once when both ends share it', () => {
    expect(clockRange(d(2026, 12, 2, 9, 30).toISOString(), d(2026, 12, 2, 10, 0).toISOString())).toBe('9:30–10:00 AM');
    expect(clockRange(d(2026, 12, 2, 11, 30).toISOString(), d(2026, 12, 2, 12, 15).toISOString())).toBe('11:30 AM–12:15 PM');
  });
});
