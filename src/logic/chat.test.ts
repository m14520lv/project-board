import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeEvent, makeItem, makeProject, MON_FRI } from '../test/factories';
import {
  CHAT_API_VERSION,
  CHAT_LOOKBACK_DAYS,
  chatDoneKey,
  chatDoneLabel,
  chatExpires,
  chatItemText,
  chatKey,
  chatSince,
  chatSourceLabel,
  channelLabel,
  MAX_CHAT_COMMITMENTS,
  readChat,
  safePermalink,
  withoutLinks,
  type ChatCommitment,
} from './chat';
import { planContext } from './plan';
import type { BoardData, CalendarEvent, Project } from './schema';
import { addChatItem, cardSuggestions, chatTarget, dayWord, dismissSuggestion, markChatDone, railSuggestions, setKindOff, suggestions, UNCLEAR_QUOTE_MAX, unclearNote, type Suggestion } from './suggest';

const cardSuggestion = (list: readonly Suggestion[], projectId: string) => cardSuggestions(list).get(projectId) ?? null;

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
      serviceName: null,
      commitments: [{ ...raw(), status: 'open', sourceSnippet: 'I’ll send the deck before the review', vague: false }],
    });
  });

  it('rejects a wrong envelope or version without throwing', () => {
    for (const bad of [null, 'x', [], {}, envelope([], { version: 3 }), envelope([], { fetchedAt: 'soon' }), { version: 1, commitments: 'x', fetchedAt: NOW.toISOString() }]) {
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

  it('reads v2: status, the done message, context, topics, threads, and the service name', () => {
    const r = readChat(
      envelope(
        [
          raw({ status: 'resolved', resolvedPermalink: `${LINK}9`, resolvedAt: NOW.toISOString(), context: ' Pricing  thread ', topics: ['pricing', ' deck '], inThread: true }),
          raw({ id: 'm-2', status: 'open', resolvedPermalink: 'http://chat.example.com/x', resolvedAt: 'soon', context: 'x'.repeat(281), topics: Array(6).fill('a'), inThread: 'yes' }),
          raw({ id: 'm-3', status: 'maybe' }),
        ],
        { version: 2, serviceName: ' Chatter ' },
      ),
      NOW,
    )!;
    expect(r.serviceName).toBe('Chatter');
    expect(r.commitments.map((c) => c.id)).toEqual(['m-2', 'm-1']);
    expect(r.commitments[1]).toMatchObject({ status: 'resolved', resolvedPermalink: `${LINK}9`, resolvedAt: NOW.toISOString(), context: 'Pricing thread', topics: ['pricing', 'deck'], inThread: true });
    // A bad decorative field is dropped on its own; a bad status drops the entry.
    expect(r.commitments[0]).toMatchObject({ status: 'open', resolvedPermalink: null, resolvedAt: null, context: null, topics: null, inThread: null });
    expect(readChat(envelope([], { version: 2, serviceName: 'x'.repeat(41) }), NOW)!.serviceName).toBeNull();
    expect(readChat(envelope([], { version: 2 }), NOW)!.serviceName).toBeNull();
    expect(readChat(envelope([], { version: 1, serviceName: 'Chatter' }), NOW)!.serviceName).toBeNull();
  });

  it('drops vague to-dos an older bridge might still send, and reads who asked', () => {
    const r = readChat(envelope([raw({ id: 'a', text: 'Try it out' }), raw({ id: 'b', text: 'Follow up on your marked message' }), raw({ id: 'c', askedBy: 'Sam' }), raw({ id: 'd', askedBy: 'x'.repeat(41) })]), NOW)!;
    expect(r.commitments.map((c) => [c.id, c.askedBy])).toEqual([
      ['c', 'Sam'],
      ['d', null],
    ]);
  });

  it('keeps a vague one only open, with its quote, and as a commitment, whatever its confidence', () => {
    const vague = { vague: true, text: 'Try it out', sourceSnippet: 'will try it out', confidence: 0.4 };
    const list = read([
      raw({ id: 'kept', ...vague }),
      raw({ id: 'named', ...vague, text: 'Try the new pricing calculator', sentAt: d(2026, 12, 1, 15).toISOString() }),
      raw({ id: 'marked', ...vague, source: 'reacted', confidence: null, text: 'Follow up on this message', sentAt: d(2026, 12, 1, 14).toISOString() }),
      raw({ id: 'no-quote', ...vague, sourceSnippet: null }),
      raw({ id: 'empty-quote', ...vague, sourceSnippet: '   ' }),
      raw({ id: 'resolved', ...vague, status: 'resolved' }),
      raw({ id: 'thanks', ...vague, text: 'Thanks so much' }),
      raw({ id: 'question', ...vague, text: 'Can you try it?' }),
      raw({ id: 'done', ...vague, text: 'Tried it, works' }),
      raw({ id: 'not-flagged', ...vague, vague: 'yes' }),
    ]);
    expect(list.map((c) => [c.id, c.vague])).toEqual([
      ['kept', true],
      ['named', true],
      ['marked', true],
    ]);
    expect(one({ confidence: 0.9 }).vague).toBe(false);
  });

  it('caps open and resolved ones separately, so resolved ones never crowd out open ones', () => {
    const many = Array.from({ length: MAX_CHAT_COMMITMENTS + 2 }, (_, i) => raw({ id: `r${i}`, status: 'resolved', sentAt: new Date(NOW.getTime() - i * 60_000).toISOString() }));
    const list = read([...many, raw({ id: 'open', sentAt: d(2026, 11, 30).toISOString() })]);
    expect(list).toHaveLength(MAX_CHAT_COMMITMENTS + 1);
    expect(list[0]!.id).toBe('open');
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

  it('keeps the link as plain text in the item, and reads the words back without it', () => {
    expect(chatItemText('Send it', LINK)).toBe(`Send it · ${LINK}`);
    expect(withoutLinks(chatItemText('Send  it', LINK))).toBe('Send it');
    expect(withoutLinks(`See ${LINK} first`)).toBe('See first');
    expect(chatDoneKey('m-1')).toBe('chatdone:m-1');
    expect(chatDoneKey('x'.repeat(100)).length).toBeLessThanOrEqual(120);
  });

  it('names the source by the bridge’s service name, else “chat”', () => {
    expect(chatSourceLabel('Chatter', { channelName: 'launch-team', inThread: true })).toBe('From Chatter thread in #launch-team');
    expect(chatSourceLabel('Chatter', { channelName: 'launch-team', inThread: false })).toBe('From Chatter message in #launch-team');
    expect(chatSourceLabel('Chatter', { channelName: null, inThread: true })).toBe('From Chatter thread');
    expect(chatSourceLabel(null, { channelName: null })).toBe('From chat message');
    expect(chatDoneLabel('Chatter')).toBe('You said so in Chatter');
    expect(chatDoneLabel(null)).toBe('You said so in chat');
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
      guess: null,
      due: '2026-12-02',
      meeting: { title: 'Pricing review', start: review.start },
    });
  });

  it('uses the bridge’s copy of the meeting when the calendar doesn’t have it', () => {
    const tomorrow = d(2026, 12, 3, 14).toISOString();
    const t = chatTarget(board([launch()]), one({ eventId: 'gone', eventTitle: 'Pricing sync', eventStart: tomorrow }), ctx);
    expect(t).toEqual({ project: launch(), guess: null, due: '2026-12-03', meeting: { title: 'Pricing sync', start: tomorrow } });
    const untitled = { ...review, title: '  ' };
    expect(chatTarget(board([launch()], [untitled]), one(meetingRef), ctx).meeting!.title).toBe('Old name');
    // A title alone still picks the card; the date then comes from `due`.
    expect(chatTarget(board([launch()]), one({ eventTitle: 'Pricing sync', due: '2026-12-04' }), ctx)).toEqual({
      project: launch(),
      guess: null,
      due: '2026-12-04',
      meeting: { title: 'Pricing sync', start: null },
    });
    expect(chatTarget(board([launch()]), one({ eventId: 'gone' }), ctx).meeting).toBeNull();
    expect(chatTarget(board([launch()], null), one({ eventId: 'e1' }), ctx).meeting).toBeNull();
  });

  it('falls back to the commitment’s own words, then to no card', () => {
    const noMatch = { eventId: 'e9', eventTitle: 'Quarterly offsite', eventStart: review.start };
    expect(chatTarget(board([launch(), hiring()]), one({ text: 'Share the hiring budget draft', ...noMatch }), ctx).project?.id).toBe('h');
    expect(chatTarget(board([launch(), hiring()]), one({ text: 'Water the office plants' }), ctx)).toEqual({ project: null, guess: null, due: null, meeting: null });
    // Topics count as the to-do's words for D-120's matching.
    expect(chatTarget(board([launch(), hiring()]), one({ text: 'Answer Sam and Lee', topics: ['hiring budget'] }), ctx).project?.id).toBe('h');
  });

  it('with no sure card, offers the ranking’s top one as the guess, or a clear winner outright', () => {
    const calc = makeProject({ id: 'c', title: 'Calculator', order: 2, items: [makeItem({ text: 'Ship the discount rules' })] });
    // One title word: a guess for the rail, not enough to put it on the card.
    const guess = chatTarget(board([launch(), hiring(), calc]), one({ text: 'Try the calculator beta' }), ctx);
    expect(guess).toMatchObject({ project: null, guess: { id: 'c' } });
    // Topics and item words together make a clear winner.
    const sure = chatTarget(board([launch(), hiring(), calc]), one({ text: 'Try the calculator beta', topics: ['calculator', 'discount rules'] }), ctx);
    expect(sure).toMatchObject({ project: { id: 'c' }, guess: null });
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
      text: 'Send the pricing deck to the team',
      detail: 'before Pricing review, Today\u00a011:00\u00a0AM',
      action: {
        type: 'chat',
        projectId: 'p',
        text: 'Send the pricing deck to the team',
        due: '2026-12-02',
        permalink: LINK,
        source: 'From chat message in #launch-team',
        context: '“I’ll send the deck before the review”',
        guessId: null,
      },
      expires: chatExpires(c),
    });
  });

  it('names the service and the thread, and prefers the bridge’s context to the quote', () => {
    const c = one({ ...meetingRef, channelName: 'launch-team', inThread: true, context: 'Pricing thread with Sam', sourceSnippet: 'quote' });
    const [s] = suggestions(board([launch()], [review]), ctx, { ai: false, chat: [c], chatService: 'Chatter' }).filter((x) => x.kind === 'chat');
    expect(s!.action).toMatchObject({ source: 'From Chatter thread in #launch-team', context: 'Pricing thread with Sam' });
  });

  it('shows the due day, or nothing, and puts unmatched ones in the rail', () => {
    const list = [
      one({ id: 'a', text: 'Update the pricing FAQ', due: '2026-12-03' }),
      one({ id: 'b', text: 'Water the office plants' }),
      one({ id: 'c', text: 'Write the meeting agenda', eventTitle: 'Pricing sync', due: '2026-12-04' }),
      one({ id: 'd', text: 'Draft the meeting agenda', eventTitle: 'Pricing sync' }),
    ];
    const [dated, plain, titled, bare] = suggestions(board([launch()]), ctx, opts(list));
    expect(dated).toMatchObject({ projectId: 'p', detail: 'Due\u00a0tomorrow', action: { context: null, source: 'From chat message' } });
    expect(plain).toMatchObject({ projectId: null, detail: '', action: { projectId: null, due: null } });
    expect(titled).toMatchObject({ projectId: 'p', detail: 'before Pricing sync, due\u00a0Fri' });
    expect(bare).toMatchObject({ projectId: 'p', detail: 'before Pricing sync' });
    const later = suggestions(board([launch()]), ctx, opts([one({ id: 'e', text: 'Send the pricing recap', due: '2026-12-18' }), one({ id: 'f', text: 'Share the pricing notes', due: '2026-12-02' })]));
    expect(later.map((x) => x.detail)).toEqual(['Due\u00a0Dec\u00a018', 'Due\u00a0today']);
    expect(railSuggestions([dated!, plain!])).toEqual([plain]);
  });

  it('marks an unclear one with my own words, clipped, on a line of its own; Add still takes the to-do, never the quote', () => {
    const c = one({ vague: true, text: 'Try it out', sourceSnippet: 'will try it out', confidence: 0.4, due: '2026-12-03' });
    const [s] = suggestions(board([launch()]), ctx, opts([c]));
    expect(s).toMatchObject({ text: 'Try it out', detail: 'Due\u00a0tomorrow', note: 'Unclear · “will try it out”', action: { text: 'Try it out', context: '“will try it out”' } });
    const long = 'sure, I can take a look at that later today once the other thing is done and the build is green again';
    const [l] = suggestions(board([launch()]), ctx, opts([one({ vague: true, text: 'Take a look', sourceSnippet: long, confidence: 0.4 })]));
    expect(l!.note).toBe(`Unclear · “${long.slice(0, UNCLEAR_QUOTE_MAX - 1).replace(/\s+\S*$/, '')}…”`);
    expect(l!.note!.length).toBeLessThan(UNCLEAR_QUOTE_MAX + 14);
    expect(unclearNote('ok then')).toBe('Unclear · “ok then”');
    expect('note' in one(), 'a clear one has no note').toBe(false);
    expect('note' in suggestions(board([launch()]), ctx, opts([one()]))[0]!).toBe(false);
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

describe('resolved chat to-dos', () => {
  const opts = (list: ChatCommitment[]) => ({ ai: false, chat: list, chatService: 'Chatter' });
  const DONE = `${LINK}9`;
  const resolved = (over: Record<string, unknown> = {}) => one({ status: 'resolved', resolvedPermalink: DONE, resolvedAt: NOW.toISOString(), ...over });
  const chats = (b: BoardData, list: ChatCommitment[]) => suggestions(b, ctx, opts(list)).filter((x) => x.kind === 'chat');

  it('a resolved one is never offered to add', () => {
    expect(chats(board([launch(), hiring()]), [resolved()])).toEqual([]);
  });

  it('asks to check off the item that holds its link, quietly, with the message that says so', () => {
    const added = makeItem({ id: 'i1', text: chatItemText('Send the pricing deck to the team', LINK) });
    const b = board([launch({ items: [added] })]);
    const [s, ...rest] = chats(b, [resolved()]);
    expect(rest).toEqual([]);
    expect(s).toEqual({
      key: 'chatdone:m-1',
      kind: 'chat',
      projectId: 'p',
      text: 'Looks done — Send the pricing deck to the team',
      detail: '',
      action: { type: 'chatDone', projectId: 'p', itemId: 'i1', itemText: 'Send the pricing deck to the team', permalink: DONE, source: 'You said so in Chatter' },
      expires: chatExpires(resolved()),
    });
    // Without the done message's link, the words stay.
    expect(chats(b, [resolved({ resolvedPermalink: null })])[0]!.action).toMatchObject({ permalink: null });
    // A long item is shortened at a word; an item that is only the link falls back to the to-do's words.
    const long = board([launch({ items: [makeItem({ id: 'i1', text: chatItemText('word '.repeat(30), LINK) })] })]);
    const text = chats(long, [resolved()])[0]!.text;
    expect(text.length).toBeLessThanOrEqual('Looks done — '.length + 80);
    expect(text.endsWith('…')).toBe(true);
    const bare = board([launch({ items: [makeItem({ id: 'i1', text: LINK })] })]);
    expect(chats(bare, [resolved()])[0]!.text).toBe('Looks done — Send the pricing deck to the team');
  });

  it('goes before a new to-do on the same card, since it says what’s already true', () => {
    const b = board([launch({ items: [makeItem({ id: 'i1', text: chatItemText('Send it', LINK) })] })]);
    const fresh = one({ id: 'a', text: 'Update the pricing FAQ for support', permalink: `${LINK}7` });
    const list = suggestions(b, ctx, opts([fresh, resolved()]));
    expect(cardSuggestion(list, 'p')?.key).toBe('chatdone:m-1');
  });

  it('says nothing when that item is already checked off, deleted, or dismissed', () => {
    const doneItem = makeItem({ id: 'i1', text: chatItemText('Send it', LINK), done: true, doneAt: NOW.toISOString() });
    expect(chats(board([launch({ items: [doneItem, makeItem({ id: 'i2', text: 'Send the pricing deck to the team' })] })]), [resolved()])).toEqual([]);
    const b = board([launch({ items: [makeItem({ id: 'i1', text: chatItemText('Send it', LINK) })] })]);
    const [s] = chats(b, [resolved()]);
    expect(chats(dismissSuggestion(b, s!, NOW), [resolved()])).toEqual([]);
  });

  it('Mark done checks the item off and records the answer in one step', () => {
    const b = board([launch({ items: [makeItem({ id: 'i1', text: chatItemText('Send it', LINK) })] })]);
    const [s] = chats(b, [resolved()]);
    const a = s!.action as Extract<Suggestion['action'], { type: 'chatDone' }>;
    const next = markChatDone(b, s!, a, NOW.toISOString());
    expect(next.projects[0]!.items[0]).toMatchObject({ done: true, doneAt: NOW.toISOString() });
    expect(next.settings.suggestions.dismissed).toEqual({ 'chatdone:m-1': chatExpires(resolved()) });
    expect(chats(next, [resolved()])).toEqual([]);
    expect(markChatDone(b, s!, { ...a, projectId: 'missing' }, NOW.toISOString())).toBe(b);
  });
});
