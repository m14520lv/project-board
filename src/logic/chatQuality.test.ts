import { describe, expect, it } from 'vitest';
import { MIN_MEANINGFUL_WORDS, checkTodo, isActionable, todoWords } from './chatQuality';

// Made-up model outputs, the same cases as the bridge's quality tests. None come from real messages.

describe('checkTodo', () => {
  it('passes specific, self-contained to-dos', () => {
    for (const text of [
      'Try the emissive filter build on the art branch',
      'Send Priya the pricing deck',
      'Review the launch checklist',
      "Review Marco's onboarding checklist draft",
      'Investigate the wrong VAT rate on EU store invoices',
      'Look into the export crash on Safari',
      "Review this week's launch notes",
      'Review this Friday launch notes',
      'Book the team offsite venue',
      'Fix PR 1432 build failure',
      'Draft Q3 hiring plan for Dana',
      'Préparer la démo pour Léa',
    ]) {
      expect(checkTodo(text), text).toEqual({ ok: true });
      expect(isActionable(text)).toBe(true);
    }
  });

  it('rejects vague, pronoun-only, and too-short to-dos with a reason', () => {
    const cases = {
      'Try it out': 'pronoun_object',
      'Send it to Alex Kim': 'pronoun_object',
      'Look into it': 'pronoun_object',
      'Check that out later': 'pronoun_object',
      'Share them with the team': 'pronoun_object',
      'Review this': 'pronoun_object',
      'Review this PR': 'too_short',
      'Send the deck': 'too_short',
      'Update the FAQ': 'too_short',
      'Take a look': 'no_object',
      'Follow up': 'no_object',
      'Follow up on the thread tomorrow': 'no_object',
      'Do something about everything': 'no_object',
      'Follow up on your marked message in #pricing-team': 'fallback',
      'Follow up on your marked direct message': 'fallback',
      "I'll send the deck to Priya": 'not_imperative',
      'Will review the launch checklist': 'not_imperative',
      'Maybe look at the error logs': 'not_imperative',
      'The launch checklist needs review': 'not_imperative',
      '3 slides for the review': 'not_imperative',
      'Can you send the pricing deck?': 'question',
      'Sounds good, thanks!': 'pleasantry',
      'ok, will do': 'pleasantry',
      lol: 'pleasantry',
      'Thanks team!!': 'pleasantry',
      'Sent the deck to Priya': 'done',
      'Already shipped the export fix': 'done',
      '': 'empty',
      '   ': 'empty',
      '!!!': 'empty',
    };
    for (const [text, reason] of Object.entries(cases)) expect(checkTodo(text), text).toEqual({ ok: false, reason });
    expect(checkTodo(null)).toEqual({ ok: false, reason: 'empty' });
    expect(checkTodo(42)).toEqual({ ok: false, reason: 'empty' });
    expect(isActionable('Try it out')).toBe(false);
  });

  it('needs the verb plus two specific words', () => {
    expect(MIN_MEANINGFUL_WORDS).toBe(3);
    expect(checkTodo('Send the pricing deck').ok).toBe(true);
    expect(checkTodo('Send the deck today asap').ok, 'time words and filler never count').toBe(false);
    expect(checkTodo('Rerun build 7').ok, 'a lone digit counts').toBe(true);
    expect(checkTodo('Rerun x y'), 'a lone letter does not').toEqual({ ok: false, reason: 'no_object' });
  });
});

describe('todoWords', () => {
  it('lowercases, drops channel names and possessive s, and folds curly apostrophes', () => {
    expect(todoWords('Review Marco’s draft in #launch-team, then ping @Dana')).toEqual(['review', 'marco', 'draft', 'in', 'then', 'ping', 'dana']);
    expect(todoWords("I'll fix it")).toEqual(["i'll", 'fix', 'it']);
  });
});
