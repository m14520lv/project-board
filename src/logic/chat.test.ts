import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeEvent, makeItem, makeProject, MON_FRI } from '../test/factories';
import {
  CHAT_API_VERSION,
  CHAT_LOOKBACK_DAYS,
  chatExpires,
  chatItemText,
  chatKey,
  chatSince,
  channelLabel,
  MAX_CHAT_COMMITMENTS,
  readChat,
  safePermalink,
  type ChatCommitment,
} from './chat';
import { planContext } from './plan';
import type { BoardData, CalendarEvent, Project } from './schema';
import { addChatItem, cardSuggestion, chatTarget, dayWord, dismissSuggestion, railSuggestions, setKindOff, suggestions, type Suggestion } from './suggest';

// Wed Dec 2 2026, 9:30 Pacific. Next workday Thu Dec 3. All messages, links, and names are made up.
const NOW = d(2026, 12, 2);
const ctx = planContext(NOW, MON_FRI);
const DAY = 86_400_000;
const LINK = 'https://chat.example.com/archives/C0000/p1000';

const raw = (over: Record<string, unknown> = {}) => ({
  id: 'm-1',
  text: 'Send the pricing deck to the team',
  permalink: LINK,
  sentAt: d(2026, 12, 1, 16).toISOString(),
  source: 'sent',
  ...over,
});
const envelope = (commitments: unknown[], over: Record<string, unknown> = {}) => ({
  version: CHAT_API_VERSION,
  commitments,
  fetchedAt: NOW.toISOString(),
  ...over,
});
const read = (list: unknown[]) => readChat(envelope(list), NOW)!.commitments;
const one = (over: Record<string, unknown> = {}): ChatCommitment => read([raw(over)])[0]!;

describe('readChat (§18.9)', () => {
  it('reads a valid answer and normalizes its time', () => {
    const r = readChat(envelope([raw({ sourceSnippet: '  I’ll send   the deck\nbefore the review ' })], { fetchedAt: '2026-12-02T09:30:00-08:00' }), NOW);
    expect(r).toEqual({
      fetchedAt: NOW.toISOString(),
      commitments: [{ ...raw(), sourceSnippet: 'I’ll send the deck before the review' }],
    });
  });

  it('rejects a wrong envelope or version without throwing', () => {
    for (const bad of [null, 'x', [], {}, envelope([], { version: 2 }), envelope([], { fetchedAt: 'soon' }), { version: 1, commitments: 'x', fetchedAt: NOW.toISOString() }]) {
      expect(readChat(bad, NOW)).toBeNull();
    }
  });

  it('drops invalid entries: non-https links, empty text, bad dates, unknown kinds, out-of-range confidence', () => {
    const bad = [
      raw({ permalink: 'http://chat.example.com/x' }),
      raw({ permalink: 'javascript:alert(1)' }),
      raw({ text: '   ' }),
      raw({ text: 'x'.repeat(201) }),
      raw({ id: 'x'.repeat(101) }),
      raw({ sentAt: 'yesterday' }),
      raw({ due: '2026-12-32' }),
      raw({ source: 'guessed' }),
      raw({ source: undefined }),
      raw({ sentAt: undefined }),
      raw({ confidence: 1.5 }),
      raw({ eventId: '' }),
      raw({ eventTitle: '  ' }),
      raw({ eventStart: 'at noon' }),
      raw({ channelName: 'x'.repeat(81) }),
      'nope',
    ];
    expect(read(bad)).toEqual([]);
  });

  it('keeps optional fields optional or null', () => {
    const nulls = { due: null, eventId: null, eventTitle: null, eventStart: null, channelName: null, sourceSnippet: null, confidence: null };
    expect(one(nulls)).toMatchObject(nulls);
    expect(one({ due: '2027-01-15' }).due).toBe('2027-01-15');
    expect(one({ eventId: 'e1', eventTitle: ' Pricing\nreview ', eventStart: NOW.toISOString(), channelName: 'launch-team' })).toMatchObject({
      eventId: 'e1',
      eventTitle: 'Pricing review',
      eventStart: NOW.toISOString(),
      channelName: 'launch-team',
    });
  });

  it('de-duplicates by id (first wins), and drops old, future, and unsure ones; reacted ones need no confidence', () => {
    const list = read([
      raw(),
      raw({ text: 'Again' }),
      raw({ id: 'old', sentAt: new Date(NOW.getTime() - (CHAT_LOOKBACK_DAYS * DAY + 60_000)).toISOString() }),
      raw({ id: 'future', sentAt: new Date(NOW.getTime() + DAY + 60_000).toISOString() }),
      raw({ id: 'unsure', confidence: 0.59 }),
      raw({ id: 'sure', confidence: 0.6, sentAt: d(2026, 12, 2, 7).toISOString() }),
      raw({ id: 'reacted', source: 'reacted', confidence: 0, sentAt: d(2026, 12, 2, 8).toISOString() }),
    ]);
    expect(list.map((c) => [c.id, c.text])).toEqual([
      ['reacted', 'Send the pricing deck to the team'],
      ['sure', 'Send the pricing deck to the team'],
      ['m-1', 'Send the pricing deck to the team'],
    ]);
  });

  it('sorts newest first, ties by id, and keeps the newest ones only', () => {
    const at = d(2026, 12, 1).toISOString();
    expect(read([raw({ id: 'b', sentAt: at }), raw({ id: 'a', sentAt: at })]).map((c) => c.id)).toEqual(['a', 'b']);
    expect(read([raw({ id: 'a', sentAt: at }), raw({ id: 'b', sentAt: at })]).map((c) => c.id)).toEqual(['a', 'b']);
    const many = Array.from({ length: MAX_CHAT_COMMITMENTS + 5 }, (_, i) => raw({ id: `m${i}`, sentAt: new Date(NOW.getTime() - i * 60_000).toISOString() }));
    const kept = read(many);
    expect(kept).toHaveLength(MAX_CHAT_COMMITMENTS);
    expect(kept[0]!.id).toBe('m0');
  });
});

describe('chat helpers', () => {
  it('asks from the start of the lookback window', () => {
    expect(chatSince(NOW)).toBe(new Date(NOW.getTime() - 14 * DAY).toISOString());
  });

  it('keys fit the dismissal limit, and dismissals outlive the window', () => {
    expect(chatKey('x'.repeat(100)).length).toBeLessThanOrEqual(120);
    const c = one();
    expect(Date.parse(chatExpires(c))).toBe(Date.parse(c.sentAt) + 15 * DAY);
  });

  it('keeps the link as plain text in the item', () => {
    expect(chatItemText('Send it', LINK)).toBe(`Send it · ${LINK}`);
  });

  it('labels channels, and nothing for direct messages', () => {
    expect(channelLabel('launch-team')).toBe('#launch-team');
    expect(channelLabel('#launch-team')).toBe('#launch-team');
    expect(channelLabel(null)).toBeNull();
    expect(channelLabel(undefined)).toBeNull();
  });

  it('renders only https links', () => {
    expect(safePermalink(LINK)).toBe(LINK);
    expect(safePermalink('http://chat.example.com/x')).toBeNull();
    expect(safePermalink('javascript:alert(1)')).toBeNull();
    expect(safePermalink('not a url')).toBeNull();
  });
});

const launch = (over: Partial<Project> = {}) => makeProject({ id: 'p', title: 'Spring launch', keywords: ['pricing'], ...over });
const hiring = () => makeProject({ id: 'h', title: 'Hiring budget', order: 1 });
const board = (projects: Project[], events: CalendarEvent[] | null = null, chat = true): BoardData => {
  const b = makeBoard(projects);
  return { ...b, settings: { ...b.settings, chat }, calendar: events && { events, fetchedAt: NOW.toISOString() } };
};
const review = makeEvent(d(2026, 12, 2, 11, 0), 45, { id: 'e1', title: 'Pricing review' });
const meetingRef = { eventId: 'e1', eventTitle: 'Old name', eventStart: review.start };

describe('chatTarget', () => {
  it('goes to the card the meeting matches, dated that day, with the synced title', () => {
    expect(chatTarget(board([launch(), hiring()], [review]), one(meetingRef), ctx)).toEqual({
      project: launch(),
      due: '2026-12-02',
      meeting: { title: 'Pricing review', start: review.start },
    });
  });

  it('uses the bridge’s copy of the meeting when the calendar doesn’t have it', () => {
    const tomorrow = d(2026, 12, 3, 14).toISOString();
    const t = chatTarget(board([launch()]), one({ eventId: 'gone', eventTitle: 'Pricing sync', eventStart: tomorrow }), ctx);
    expect(t).toEqual({ project: launch(), due: '2026-12-03', meeting: { title: 'Pricing sync', start: tomorrow } });
    const untitled = { ...review, title: '  ' };
    expect(chatTarget(board([launch()], [untitled]), one(meetingRef), ctx).meeting!.title).toBe('Old name');
    // A title alone still picks the card; the date then comes from `due`.
    expect(chatTarget(board([launch()]), one({ eventTitle: 'Pricing sync', due: '2026-12-04' }), ctx)).toEqual({
      project: launch(),
      due: '2026-12-04',
      meeting: { title: 'Pricing sync', start: null },
    });
    expect(chatTarget(board([launch()]), one({ eventId: 'gone' }), ctx).meeting).toBeNull();
    expect(chatTarget(board([launch()], null), one({ eventId: 'e1' }), ctx).meeting).toBeNull();
  });

  it('falls back to the commitment’s own words, then to no card', () => {
    const noMatch = { eventId: 'e9', eventTitle: 'Quarterly offsite', eventStart: review.start };
    expect(chatTarget(board([launch(), hiring()]), one({ text: 'Share the hiring budget draft', ...noMatch }), ctx).project?.id).toBe('h');
    expect(chatTarget(board([launch(), hiring()]), one({ text: 'Water the plants' }), ctx)).toEqual({ project: null, due: null, meeting: null });
  });

  it('uses the due date without a meeting, never before today', () => {
    expect(chatTarget(board([launch()]), one({ due: '2026-12-04' }), ctx).due).toBe('2026-12-04');
    expect(chatTarget(board([launch()]), one({ due: '2026-11-30' }), ctx).due).toBe('2026-12-02');
    expect(chatTarget(board([launch()]), one({ due: '2027-01-15' }), ctx).due).toBe('2027-01-15');
    const past = { eventId: 'x', eventTitle: 'Pricing sync', eventStart: d(2026, 12, 1, 15).toISOString() };
    expect(chatTarget(board([launch()]), one(past), ctx).due).toBe('2026-12-02');
  });
});

describe('dayWord', () => {
  it('reads Today, Tomorrow (or the next workday), then a short day', () => {
    expect(dayWord('2026-12-02', ctx)).toBe('Today');
    expect(dayWord('2026-12-03', ctx)).toBe('Tomorrow');
    expect(dayWord('2026-12-07', planContext(d(2026, 12, 4), MON_FRI))).toBe('Mon');
    expect(dayWord('2026-12-04', ctx)).toBe('Fri');
    expect(dayWord('2026-12-18', ctx)).toBe('Dec 18');
  });
});

describe('chat suggestions', () => {
  const opts = (list: ChatCommitment[]) => ({ ai: false, chat: list });

  it('turns a commitment into a quiet card suggestion with the meeting and the link', () => {
    const c = one({ ...meetingRef, sourceSnippet: 'I’ll send the deck before the review', channelName: 'launch-team' });
    const [s, ...rest] = suggestions(board([launch()], [review]), ctx, opts([c])).filter((x) => x.kind === 'chat');
    expect(rest).toEqual([]);
    expect(s).toEqual({
      key: 'chat:m-1',
      kind: 'chat',
      projectId: 'p',
      text: 'From chat: Send the pricing deck to the team',
      detail: 'before Pricing review, Today\u00a011:00\u00a0AM',
      action: { type: 'chat', projectId: 'p', text: 'Send the pricing deck to the team', due: '2026-12-02', permalink: LINK, snippet: 'I’ll send the deck before the review', channel: '#launch-team' },
      expires: chatExpires(c),
    });
  });

  it('shows the due day, or nothing, and puts unmatched ones in the rail', () => {
    const list = [
      one({ id: 'a', text: 'Pricing FAQ', due: '2026-12-03' }),
      one({ id: 'b', text: 'Water the plants' }),
      one({ id: 'c', text: 'Agenda', eventTitle: 'Pricing sync', due: '2026-12-04' }),
      one({ id: 'd', text: 'Agenda draft', eventTitle: 'Pricing sync' }),
    ];
    const [dated, plain, titled, bare] = suggestions(board([launch()]), ctx, opts(list));
    expect(dated).toMatchObject({ projectId: 'p', detail: 'Due tomorrow', action: { snippet: null, channel: null } });
    expect(plain).toMatchObject({ projectId: null, detail: '', action: { projectId: null, due: null } });
    expect(titled).toMatchObject({ projectId: 'p', detail: 'before Pricing sync, due Fri' });
    expect(bare).toMatchObject({ projectId: 'p', detail: 'before Pricing sync' });
    const later = suggestions(board([launch()]), ctx, opts([one({ id: 'e', text: 'Pricing recap', due: '2026-12-18' }), one({ id: 'f', text: 'Pricing notes', due: '2026-12-02' })]));
    expect(later.map((x) => x.detail)).toEqual(['Due Dec\u00a018', 'Due today']);
    expect(railSuggestions([dated!, plain!])).toEqual([plain]);
  });

  it('needs the setting on, and reads nothing by default', () => {
    expect(suggestions(board([launch()], null, false), ctx, opts([one()]))).toEqual([]);
    expect(suggestions(board([launch()]), ctx, { ai: false })).toEqual([]);
  });

  it('skips commitments whose link is already in a live item', () => {
    const withItem = launch({ items: [makeItem({ text: chatItemText('Send it', LINK) })] });
    expect(suggestions(board([withItem]), ctx, opts([one()]))).toEqual([]);
    const deleted = launch({ items: [makeItem({ text: LINK, deletedAt: NOW.toISOString() })] });
    expect(suggestions(board([deleted]), ctx, opts([one()]))).toHaveLength(1);
  });

  it('stays gone once dismissed, and can be muted as a kind', () => {
    const b = board([launch()]);
    const [s] = suggestions(b, ctx, opts([one()]));
    expect(suggestions(dismissSuggestion(b, s!, NOW), ctx, opts([one()]))).toEqual([]);
    expect(suggestions(setKindOff(b, 'chat', true, NOW), ctx, opts([one()]))).toEqual([]);
  });

  it('beats prep on the same card, and loses to a follow-up', () => {
    const mk = (kind: Suggestion['kind']): Suggestion => ({ key: kind, kind, projectId: 'p', text: '', detail: '', action: { type: 'digest' }, expires: NOW.toISOString() });
    expect(cardSuggestion([mk('prep'), mk('chat')], 'p')?.kind).toBe('chat');
    expect(cardSuggestion([mk('chat'), mk('followup')], 'p')?.kind).toBe('followup');
  });
});

describe('addChatItem', () => {
  const b = board([launch(), hiring()], [review]);
  const c = one(meetingRef);
  const s = suggestions(b, ctx, { ai: false, chat: [c] }).find((x) => x.kind === 'chat');
  const action = s!.action as Extract<Suggestion['action'], { type: 'chat' }>;
  const now = NOW.toISOString();

  it('adds one dated checkbox row with the link as text, and remembers the answer', () => {
    const next = addChatItem(b, s!, action, 'p', 'new', ctx, now);
    const row = next.projects[0]!.items.find((i) => i.id === 'new');
    expect(row).toMatchObject({ kind: 'check', text: `Send the pricing deck to the team · ${LINK}`, due: '2026-12-02', done: false });
    expect(next.settings.suggestions.dismissed).toEqual({ 'chat:m-1': chatExpires(c) });
    expect(suggestions(next, ctx, { ai: false, chat: [c] }).map((x) => x.kind)).toEqual(['prep']);
  });

  it('adds an undated row to any chosen card', () => {
    const next = addChatItem(b, s!, { ...action, due: null }, 'h', 'new', ctx, now);
    expect(next.projects[1]!.items[0]).toMatchObject({ id: 'new', due: null });
  });

  it('does nothing for a card that is gone', () => {
    expect(addChatItem(b, s!, action, 'missing', 'new', ctx, now)).toBe(b);
  });
});
