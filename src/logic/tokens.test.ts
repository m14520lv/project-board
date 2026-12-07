import { casual } from 'chrono-node';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { d, MON_FRI } from '../test/factories';
import { planContext } from './plan';
import { combineEffects, endOfWorkWeek, findTokens, isOpenEnded, nextMonday, parseDate, setDateParser, stripTokens } from './tokens';

beforeEach(() => setDateParser(casual));
afterEach(() => setDateParser(null));

// Wed Dec 2 2026.
const ctx = planContext(d(2026, 12, 2), MON_FRI);
const fri = planContext(d(2026, 12, 4), MON_FRI);
const texts = (s: string, c = ctx) => findTokens(s, c).map((t) => t.text);

describe('parseDate (D-15)', () => {
  it('parses only the fixed phrases until chrono-node has loaded', () => {
    setDateParser(null);
    expect(parseDate('fri', ctx)).toBeNull();
    expect(parseDate('eow', ctx)).toBe('2026-12-04');
    expect(parseDate('next week', ctx)).toBe('2026-12-07');
  });

  it('parses forward dates with chrono', () => {
    expect(parseDate('fri', ctx)).toBe('2026-12-04');
    expect(parseDate('dec 12', ctx)).toBe('2026-12-12');
    expect(parseDate('in 3 days', ctx)).toBe('2026-12-05');
    expect(parseDate('today', ctx)).toBe('2026-12-02');
    expect(parseDate('Tomorrow', ctx)).toBe('2026-12-03');
    expect(parseDate('nov 30', ctx)).toBe('2027-11-30');
  });

  it('maps "next week" to next Monday and "eow" to the last workday of the week', () => {
    expect(parseDate('next  week', ctx)).toBe('2026-12-07');
    expect(nextMonday(planContext(d(2026, 12, 7), MON_FRI))).toBe('2026-12-14');
    expect(nextMonday(planContext(d(2026, 12, 6), MON_FRI))).toBe('2026-12-07');
    expect(parseDate('eow', ctx)).toBe('2026-12-04');
    expect(endOfWorkWeek(fri)).toBe('2026-12-11');
    expect(endOfWorkWeek(planContext(d(2026, 12, 6), MON_FRI))).toBe('2026-12-11');
    expect(endOfWorkWeek(planContext(d(2026, 12, 2), { workdays: MON_FRI.workdays, holidays: ['2026-12-04'] }))).toBe('2026-12-03');
    expect(endOfWorkWeek(planContext(d(2026, 12, 2), { workdays: [], holidays: [] }))).toBe('2026-12-09');
  });

  it('rejects nonsense, partial matches, and past dates', () => {
    expect(parseDate('bob', ctx)).toBeNull();
    expect(parseDate('fri lunch', ctx)).toBeNull();
    expect(parseDate('yesterday', ctx)).toBeNull();
    expect(parseDate('', ctx)).toBeNull();
  });
});

describe('findTokens (§5.4)', () => {
  it('finds plan and priority tokens at word starts', () => {
    const tokens = findTokens('Ship !today and !tm then !3 !T', ctx);
    expect(tokens.map((t) => [t.text, t.start, t.end])).toEqual([
      ['!today', 5, 11],
      ['!tm', 16, 19],
      ['!3', 25, 27],
      ['!T', 28, 30],
    ]);
    expect(tokens.map((t) => t.effects)).toEqual([{ plan: 'today' }, { plan: 'tomorrow' }, { plan: 'today', priority: 3 }, { plan: 'today' }]);
    expect(findTokens('!tomorrow', ctx)[0]!.effects).toEqual({ plan: 'tomorrow' });
  });

  it('ignores partial and embedded bangs', () => {
    expect(texts('!to wow! !0 !10 a!t')).toEqual([]);
  });

  it('finds the longest date phrase, without trailing punctuation', () => {
    expect(texts('Pay @in 3 days please')).toEqual(['@in 3 days']);
    expect(texts('Pay @dec 12, then rest')).toEqual(['@dec 12']);
    expect(texts('Call @fri lunch')).toEqual(['@fri']);
    expect(findTokens('Review @next week', ctx)[0]!.effects).toEqual({ due: '2026-12-07' });
  });

  it('never triggers inside emails, URLs, or unknown words', () => {
    expect(texts('Mail bob@fri.example and https://x.com/@fri and @bob @')).toEqual([]);
  });

  it('skips tokens the user kept as plain words', () => {
    expect(findTokens('Ship !today @fri', ctx, new Set(['!today'])).map((t) => t.text)).toEqual(['@fri']);
  });

  it('knows when a date phrase could still grow', () => {
    expect(isOpenEnded({ text: '@may' })).toBe(true);
    expect(isOpenEnded({ text: '@next september' })).toBe(true);
    expect(isOpenEnded({ text: '@may 12' })).toBe(false);
    expect(isOpenEnded({ text: '@fri' })).toBe(false);
  });
});

describe('combineEffects and stripTokens', () => {
  it('lets later tokens win per field', () => {
    expect(combineEffects(findTokens('!3 @fri !tm', ctx))).toEqual({ plan: 'tomorrow', due: '2026-12-04' });
    expect(combineEffects(findTokens('!tm !2', ctx))).toEqual({ plan: 'today', priority: 2 });
    expect(combineEffects([])).toEqual({});
  });

  it('removes tokens with one neighbouring space and keeps the caret on its character', () => {
    const s = 'Ship !today ';
    expect(stripTokens(s, findTokens(s, ctx), 12)).toEqual({ text: 'Ship ', caret: 5 });
    const t = '!t Ship @fri';
    expect(stripTokens(t, findTokens(t, ctx), 5)).toEqual({ text: 'Ship', caret: 2 });
    expect(stripTokens(t, findTokens(t, ctx), 1)).toEqual({ text: 'Ship', caret: 0 });
    expect(stripTokens('plain', [], 3)).toEqual({ text: 'plain', caret: 3 });
    expect(stripTokens('!today x', findTokens('!today x', ctx), 3)).toEqual({ text: 'x', caret: 0 });
    expect(stripTokens('!t', findTokens('!t', ctx), 2)).toEqual({ text: '', caret: 0 });
    expect(stripTokens('a\n!t', findTokens('a\n!t', ctx), 4)).toEqual({ text: 'a\n', caret: 2 });
  });
});
