import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeItem, makeProject } from '../test/factories';
import { chatItemText, readChat, type ChatCommitment } from './chat';
import { CHAT_CARD_MIN, confidentCard, doneMatch, guessCard, rankCards, stem, type CardRank } from './chatMatch';
import type { Project } from './schema';

// Wed Dec 2 2026. Every message, link, and name is made up.
const NOW = d(2026, 12, 2);
const LINK = 'https://chat.example.com/archives/C0000/p2000';

const one = (over: Record<string, unknown> = {}): ChatCommitment =>
  readChat({ version: 2, fetchedAt: NOW.toISOString(), commitments: [{ id: 'm-1', text: 'Send the deck to Lee', permalink: LINK, sentAt: d(2026, 12, 1).toISOString(), source: 'sent', ...over }] }, NOW)!
    .commitments[0]!;

const calculator = (items: string[] = ['Ship the discount rules']) =>
  makeProject({ id: 'calc', title: 'Pricing calculator', keywords: ['quotes'], items: items.map((text, i) => makeItem({ id: `c${i}`, text })) });
const rollout = () => makeProject({ id: 'roll', title: 'Rollout checklist', order: 1, items: [makeItem({ id: 'r0', text: 'Draft the beta notes' })] });
const ids = (list: CardRank[]) => list.map((r) => [r.project.id, r.score]);

describe('stem', () => {
  it('folds plurals and -ing/-ed, leaving short words and -ss alone', () => {
    expect(['models', 'rolling', 'shipped', 'class', 'bus', 'sing', 'red'].map(stem)).toEqual(['model', 'roll', 'shipp', 'class', 'bus', 'sing', 'red']);
  });
});

describe('rankCards', () => {
  const projects: Project[] = [calculator(), rollout()];

  it('scores shared words by the lower of their two weights, best first', () => {
    // "calculator" in the text (2) meets the title (3): 2. "beta" meets an item word (1): 1.
    expect(ids(rankCards(projects, one({ text: 'Try the calculator beta' })))).toEqual([
      ['calc', 2],
      ['roll', 1],
    ]);
    // Topics weigh most; a keyword counts like the title.
    expect(ids(rankCards(projects, one({ text: 'Answer Sam and Lee', topics: ['quotes', 'discount'] })))).toEqual([['calc', 4]]);
  });

  it('reads the context and the channel too, but not the channel’s filler words', () => {
    expect(ids(rankCards(projects, one({ text: 'Answer Sam and Lee', context: 'A thread about the rollout' })))).toEqual([['roll', 1]]);
    expect(ids(rankCards(projects, one({ text: 'Answer Sam and Lee', channelName: 'rollout-team' })))).toEqual([['roll', 2]]);
    expect(rankCards(projects, one({ text: 'Answer Sam and Lee', channelName: 'team-eng' }))).toEqual([]);
  });

  it('ignores deleted items and the links in item text', () => {
    const gone = makeProject({ id: 'g', title: 'Other', items: [makeItem({ text: 'beta', deletedAt: NOW.toISOString() }), makeItem({ text: 'https://beta.example.com/x' })] });
    expect(rankCards([gone], one({ text: 'Try the beta build' }))).toEqual([]);
  });
});

describe('confidentCard and guessCard', () => {
  const p = (id: string) => makeProject({ id });
  const r = (...scores: number[]) => scores.map((score, i) => ({ project: p(`p${i}`), score }));

  it('puts it on a card only for a clear winner', () => {
    expect(confidentCard(r(CHAT_CARD_MIN))?.id).toBe('p0');
    expect(confidentCard(r(CHAT_CARD_MIN, CHAT_CARD_MIN - 1))).toBeNull();
    expect(confidentCard(r(CHAT_CARD_MIN + 2, CHAT_CARD_MIN))?.id).toBe('p0');
    expect(confidentCard(r(CHAT_CARD_MIN - 1))).toBeNull();
    expect(confidentCard([])).toBeNull();
  });

  it('guesses the top card from a score of 2 unless another ties it', () => {
    expect(guessCard(r(2))?.id).toBe('p0');
    expect(guessCard(r(3, 2))?.id).toBe('p0');
    expect(guessCard(r(2, 2))).toBeNull();
    expect(guessCard(r(1))).toBeNull();
  });
});

describe('doneMatch', () => {
  it('finds the item that holds the message link first', () => {
    const b = makeBoard([calculator(['Send the deck to the team', chatItemText('Send it', LINK)])]);
    expect(doneMatch(b, one())?.item.id).toBe('c1');
  });

  it('says nothing when the item with the link is checked off already, and skips deleted ones', () => {
    const checked = makeProject({ id: 'x', items: [makeItem({ text: chatItemText('Send it', LINK), done: true, doneAt: NOW.toISOString() }), makeItem({ id: 'same', text: 'Send the deck' })] });
    expect(doneMatch(makeBoard([checked]), one())).toBeNull();
    const deleted = makeProject({ id: 'x', items: [makeItem({ text: chatItemText('Send it', LINK), deletedAt: NOW.toISOString() }), makeItem({ id: 'same', text: 'Send the deck' })] });
    expect(doneMatch(makeBoard([deleted]), one())?.item.id).toBe('same');
  });

  it('else matches an open checkbox with clearly the same words, if only one does', () => {
    const b = (texts: string[]) => makeBoard([calculator(texts)]);
    const c = one({ text: 'Send the pricing deck to Sam' });
    expect(doneMatch(b(['Send pricing deck', 'Fix the footer']), c)?.item.id).toBe('c0');
    // One shared word, or too little alike, isn't enough.
    expect(doneMatch(b(['Send the footer']), c)).toBeNull();
    expect(doneMatch(b(['Send the pricing page, the deck notes, the FAQ, and the roadmap to legal']), c)).toBeNull();
    // Two equally good matches: neither.
    expect(doneMatch(b(['Send pricing deck', 'Send the pricing deck']), c)).toBeNull();
    // The better of two wins.
    expect(doneMatch(b(['Send pricing deck notes', 'Send pricing deck Sam']), c)?.item.id).toBe('c1');
    expect(doneMatch(b(['Send pricing deck Sam', 'Send pricing deck notes']), c)?.item.id).toBe('c0');
  });

  it('only offers open checkboxes', () => {
    const c = one({ text: 'Send the pricing deck' });
    const p = makeProject({ id: 'x', items: [makeItem({ kind: 'bullet', text: 'Send the pricing deck' }), makeItem({ text: 'Send the pricing deck', done: true, doneAt: NOW.toISOString() })] });
    expect(doneMatch(makeBoard([p]), c)).toBeNull();
  });
});
