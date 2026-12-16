import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeItem, makeProject, makeStatus, MON_FRI } from '../test/factories';
import { MAX_STATUS_CHARS } from './ai';
import { readChat, type ChatCommitment } from './chat';
import { planContext } from './plan';
import type { Project } from './schema';
import {
  draftBasis,
  draftChatIds,
  draftSince,
  doneSince,
  lastUpdate,
  MAX_DRAFT_CHAT,
  MAX_DRAFT_DONE,
  MAX_DRAFT_ITEM_CHARS,
  MAX_DRAFT_NEXT,
  nextUp,
  readDraftLength,
  readStatusDraft,
  statusDraftRequest,
} from './statusDraft';

// Wed Dec 2 2026, 9:30 local. Every card, message, and link is made up.
const NOW = d(2026, 12, 2);
const ctx = planContext(NOW, MON_FRI);
const iso = (day: number, h = 10) => d(2026, 11, day, h).toISOString();
const LINK = 'https://chat.example.com/archives/C0000/p1000';

const link: Project['tracker'] = { id: 2062, orgId: 7, url: 'https://tracker.example.com/items/2062', cached: { name: 'Checkout', status: 'on_track', statusLabel: 'On Track', dri: null, shipDate: null, latestUpdate: null, fetchedAt: iso(20) } };

const commitment = (over: Record<string, unknown> = {}): ChatCommitment =>
  readChat(
    {
      version: 2,
      fetchedAt: NOW.toISOString(),
      commitments: [{ id: 'c-1', text: 'Send the checkout copy to Lee', permalink: LINK, sentAt: iso(30), source: 'sent', status: 'resolved', resolvedAt: d(2026, 12, 1).toISOString(), ...over }],
    },
    NOW,
  )!.commitments[0]!;

describe('lastUpdate and draftSince', () => {
  it('is the newest posted or imported update; local, deleted, and removed ones don’t count', () => {
    const p = makeProject({
      tracker: link,
      status: {
        current: makeStatus({ id: 'mine', text: 'Unsent', createdAt: iso(30) }),
        history: [
          makeStatus({ id: 'sent', text: 'Posted', createdAt: iso(23), sentAt: iso(24) }),
          makeStatus({ id: 'imp', text: 'Imported', createdAt: iso(20), source: 'tracker' }),
          makeStatus({ id: 'gone', text: 'Gone', createdAt: iso(28), source: 'tracker', externalDeletedAt: iso(29) }),
          makeStatus({ id: 'tomb', text: 'Tomb', createdAt: iso(27), sentAt: iso(27), deletedAt: iso(28) }),
        ],
      },
    });
    expect(lastUpdate(p)).toEqual({ at: iso(24), text: 'Posted' });
    expect(draftSince(p, NOW)).toBe(iso(24));
  });

  it('an import newer than my last post wins; with neither, it looks back 14 days', () => {
    const p = makeProject({
      status: { current: makeStatus({ id: 'imp', text: 'From the tracker', createdAt: iso(26), source: 'tracker' }), history: [makeStatus({ id: 'sent', text: 'Mine', createdAt: iso(20), sentAt: iso(21) })] },
    });
    expect(lastUpdate(p)?.text).toBe('From the tracker');
    expect(lastUpdate(makeProject())).toBeNull();
    expect(draftSince(makeProject(), NOW)).toBe(d(2026, 11, 18).toISOString());
  });
});

describe('doneSince', () => {
  it('takes checkboxes ticked after the update, archived ones too, newest first, without links', () => {
    const p = makeProject({
      items: [
        makeItem({ id: 'a', text: 'Ship the payment form', done: true, doneAt: iso(25) }),
        makeItem({ id: 'b', text: `Send the copy · ${LINK}`, done: true, doneAt: iso(30) }),
        makeItem({ id: 'old', text: 'Before the update', done: true, doneAt: iso(20) }),
        makeItem({ id: 'open', text: 'Still open' }),
        makeItem({ id: 'del', text: 'Deleted', done: true, doneAt: iso(26), deletedAt: iso(27) }),
        makeItem({ id: 'bul', kind: 'bullet', text: 'A note', done: false }),
        makeItem({ id: 'only', text: LINK, done: true, doneAt: iso(26) }),
      ],
    });
    expect(doneSince(p, iso(24))).toEqual([
      { text: 'Send the copy', date: '2026-11-30' },
      { text: 'Ship the payment form', date: '2026-11-25' },
    ]);
  });

  it('clips long items and keeps at most MAX_DRAFT_DONE', () => {
    const items = Array.from({ length: MAX_DRAFT_DONE + 3 }, (_, i) => makeItem({ id: `i${i}`, text: 'x'.repeat(400), done: true, doneAt: iso(25) }));
    const out = doneSince(makeProject({ items }), iso(24));
    expect(out).toHaveLength(MAX_DRAFT_DONE);
    expect(out[0]!.text).toHaveLength(MAX_DRAFT_ITEM_CHARS);
    expect(out[0]!.text.endsWith('…')).toBe(true);
  });
});

describe('nextUp', () => {
  it('lists open checkboxes: dated soonest first, then numbered, then card order', () => {
    const p = makeProject({
      items: [
        makeItem({ id: 'a', text: 'Unplanned', order: 0 }),
        makeItem({ id: 'b', text: 'Due Friday', due: '2026-12-04', order: 1 }),
        makeItem({ id: 'c', text: 'Due today', due: '2026-12-02', order: 2 }),
        makeItem({ id: 'e', text: 'Also unplanned', order: 3 }),
        makeItem({ id: 'f', text: 'Numbered', priority: 1, order: 4 }),
        makeItem({ id: 'g', text: 'Done', done: true, doneAt: iso(30) }),
        makeItem({ id: 'h', text: LINK, order: 5 }),
      ],
    });
    expect(nextUp(p)).toEqual([
      { text: 'Due today', date: '2026-12-02' },
      { text: 'Due Friday', date: '2026-12-04' },
      { text: 'Numbered', date: null },
      { text: 'Unplanned', date: null },
      { text: 'Also unplanned', date: null },
    ]);
  });

  it('keeps at most MAX_DRAFT_NEXT', () => {
    const items = Array.from({ length: MAX_DRAFT_NEXT + 2 }, (_, i) => makeItem({ id: `i${i}`, text: `Task ${i}`, order: i }));
    expect(nextUp(makeProject({ items }))).toHaveLength(MAX_DRAFT_NEXT);
  });
});

describe('draftChatIds', () => {
  const checkout = (over: Partial<Project> = {}) => makeProject({ id: 'co', title: 'Checkout copy', items: [makeItem({ id: 'x', text: 'Write the checkout copy' })], ...over });
  const other = makeProject({ id: 'ot', title: 'Mobile app', order: 1, items: [makeItem({ id: 'y', text: 'Fix the crash on cold start' })] });

  it('takes resolved to-dos after the update whose link is on this card', () => {
    const card = checkout({ items: [makeItem({ id: 'x', text: `Unrelated words · ${LINK}`, done: true, doneAt: iso(30) })] });
    const board = makeBoard([card, other]);
    expect(draftChatIds(board, card, [commitment({ text: 'Answer Ana about the refund policy', topics: [] })], ctx, iso(24))).toEqual(['c-1']);
  });

  it('takes the one a done message matched to an open item here, or that points at this card', () => {
    const card = checkout();
    const board = makeBoard([card, other]);
    const done = commitment({ id: 'c-done', text: 'Write the checkout copy', permalink: 'https://chat.example.com/archives/C0000/p2000' });
    const pointed = commitment({ id: 'c-topic', text: 'Answer Ana on the wording', topics: ['Checkout copy'], permalink: 'https://chat.example.com/archives/C0000/p3000' });
    expect(draftChatIds(board, card, [done, pointed], ctx, iso(24))).toEqual(['c-done', 'c-topic']);
    expect(draftChatIds(board, other, [done, pointed], ctx, iso(24))).toEqual([]);
  });

  it('skips open ones and ones resolved before the update (by resolvedAt, else sentAt), and caps the list', () => {
    const card = checkout();
    const board = makeBoard([card]);
    const base = { topics: ['Checkout copy'] };
    expect(draftChatIds(board, card, [commitment({ ...base, status: 'open' })], ctx, iso(24))).toEqual([]);
    expect(draftChatIds(board, card, [commitment({ ...base, resolvedAt: iso(23) })], ctx, iso(24))).toEqual([]);
    expect(draftChatIds(board, card, [commitment({ ...base, resolvedAt: null, sentAt: iso(23) })], ctx, iso(24))).toEqual([]);
    expect(draftChatIds(board, card, [commitment({ ...base, resolvedAt: null, sentAt: iso(25) })], ctx, iso(24))).toEqual(['c-1']);
    const many = Array.from({ length: MAX_DRAFT_CHAT + 2 }, (_, i) => commitment({ ...base, id: `c-${i}` }));
    expect(draftChatIds(board, card, many, ctx, iso(24))).toHaveLength(MAX_DRAFT_CHAT);
  });
});

describe('statusDraftRequest', () => {
  const card = makeProject({
    id: 'co',
    title: '  Checkout   copy ',
    tracker: link,
    status: { current: makeStatus({ id: 'sent', text: 'Form  is in review.', createdAt: iso(24), sentAt: iso(24) }), history: [] },
    items: [makeItem({ id: 'a', text: 'Ship the form', done: true, doneAt: iso(30) }), makeItem({ id: 'b', text: 'Accessibility pass', due: '2026-12-04' })],
  });

  it('sends the card’s words since the last update, and chat ids only when chat is on', () => {
    const board = makeBoard([card]);
    const chat = [commitment({ topics: ['Checkout copy'] })];
    expect(statusDraftRequest(board, card, ctx, 'short', chat)).toEqual({
      v: 1,
      title: 'Checkout copy',
      length: 'short',
      today: '2026-12-02',
      since: iso(24),
      lastUpdate: 'Form is in review.',
      done: [{ text: 'Ship the form', date: '2026-11-30' }],
      next: [{ text: 'Accessibility pass', date: '2026-12-04' }],
      chatIds: ['c-1'],
    });
    expect(statusDraftRequest(board, card, ctx, 'normal', null).chatIds).toEqual([]);
  });

  it('an untitled card with no update yet', () => {
    const bare = makeProject({ title: ' ' });
    const req = statusDraftRequest(makeBoard([bare]), bare, ctx, 'normal', []);
    expect(req.title).toBe('Untitled');
    expect(req.lastUpdate).toBeNull();
  });
});

describe('readStatusDraft', () => {
  it('reads one clean line and the chat count', () => {
    expect(readStatusDraft({ draft: '  Shipped the form.\n\nNext: accessibility pass by Fri. ', chat: 1 })).toEqual({ text: 'Shipped the form. Next: accessibility pass by Fri.', chat: 1 });
    expect(readStatusDraft({ draft: 'Done.' })).toEqual({ text: 'Done.', chat: 0 });
    expect(readStatusDraft({ draft: 'Done.', chat: -2 })).toEqual({ text: 'Done.', chat: 0 });
  });

  it('clips to the status limit, and rejects empty or malformed answers', () => {
    expect(readStatusDraft({ draft: 'a'.repeat(900) })!.text).toHaveLength(MAX_STATUS_CHARS);
    expect(readStatusDraft({ draft: '   ' })).toBeNull();
    expect(readStatusDraft({ status: 'x' })).toBeNull();
    expect(readStatusDraft(null)).toBeNull();
  });
});

describe('readDraftLength', () => {
  it('remembers short; anything else is normal', () => {
    expect(readDraftLength('short')).toBe('short');
    expect(readDraftLength('normal')).toBe('normal');
    expect(readDraftLength(null)).toBe('normal');
    expect(readDraftLength('long')).toBe('normal');
  });
});

describe('draftBasis', () => {
  const since = iso(24);
  const item = { text: 'x', date: null };
  it('says what the draft came from', () => {
    expect(draftBasis({ since, done: [item, item, item], next: [] }, 1, NOW)).toBe('From 3 items done and 1 done in chat since Nov 24');
    expect(draftBasis({ since, done: [item], next: [] }, 0, NOW)).toBe('From 1 item done since Nov 24');
    expect(draftBasis({ since, done: [], next: [] }, 2, NOW)).toBe('From 2 done in chat since Nov 24');
  });
  it('with nothing done, says so', () => {
    expect(draftBasis({ since, done: [], next: [item] }, 0, NOW)).toBe('Nothing checked off since Nov 24; from what’s next');
    expect(draftBasis({ since, done: [], next: [] }, 0, NOW)).toBe('Nothing checked off since Nov 24');
  });
});
