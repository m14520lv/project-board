import { describe, expect, it } from 'vitest';
import { DROP_REASONS, checkTodo, isActionable, todoVerdict, todoWords, type TodoReason, type TodoVerdict } from './chatQuality';

// Made-up model outputs, the same cases as the bridge's quality tests (project-board-bridge test/quality.test.js).
// None come from real messages.

describe('checkTodo', () => {
  it('passes a verb and one specific word', () => {
    for (const text of [
      'Call Sam',
      'Review the PR',
      'Update docs',
      'Ping Dana',
      'Send the deck',
      'Update the FAQ',
      'Review this PR',
      'Follow up with Marco',
      'Try the emissive filter build on the art branch',
      'Send Priya the pricing deck',
      "Review Marco's onboarding checklist draft",
      'Investigate the wrong VAT rate on EU store invoices',
      'Look into the export crash on Safari',
      "Review this week's launch notes",
      'Fix PR 1432 build failure',
      'Préparer la démo pour Léa',
    ]) {
      expect(checkTodo(text), text).toEqual({ ok: true });
      expect(isActionable(text)).toBe(true);
      expect(todoVerdict(text), text).toBe('ok');
    }
  });

  it('gives every failing to-do a reason and a route: drop, done, or unclear', () => {
    const cases: [string, TodoReason, TodoVerdict][] = [
      ['Try it out', 'pronoun_object', 'unclear'],
      ['Send it to Alex Kim', 'pronoun_object', 'unclear'],
      ['Look into it', 'pronoun_object', 'unclear'],
      ['Check that out later', 'pronoun_object', 'unclear'],
      ['Share them with the team', 'pronoun_object', 'unclear'],
      ['Take a look', 'no_object', 'unclear'],
      ['Follow up', 'no_object', 'unclear'],
      ['Follow up on the thread tomorrow', 'no_object', 'unclear'],
      ['Do something about everything', 'no_object', 'unclear'],
      ['Send the stuff today asap', 'no_object', 'unclear'],
      ['Follow up on your marked message in #pricing-team', 'fallback', 'unclear'],
      ['Follow up on your marked direct message', 'fallback', 'unclear'],
      ["I'll send the deck to Priya", 'not_imperative', 'unclear'],
      ['Will review the launch checklist', 'not_imperative', 'unclear'],
      ['Maybe look at the error logs', 'not_imperative', 'unclear'],
      ['The launch checklist needs review', 'not_imperative', 'unclear'],
      ['Still working on the export fix', 'not_imperative', 'unclear'],
      ["Haven't tried the build yet", 'not_imperative', 'unclear'],
      ['3 slides for the review', 'not_imperative', 'unclear'],
      ['Can you send the pricing deck?', 'question', 'drop'],
      ['Sounds good, thanks!', 'pleasantry', 'drop'],
      ['ok, will do', 'pleasantry', 'drop'],
      ['thanks', 'pleasantry', 'drop'],
      ['lol', 'pleasantry', 'drop'],
      ['Thanks team!!', 'pleasantry', 'drop'],
      ['', 'empty', 'drop'],
      ['   ', 'empty', 'drop'],
      ['!!!', 'empty', 'drop'],
      ['👍', 'empty', 'drop'],
      ['Sent the deck to Priya', 'done', 'done'],
      ['Already shipped the export fix', 'done', 'done'],
      ['Done', 'done', 'done'],
      ['Pushed the hotfix to staging', 'done', 'done'],
      ['Deployed the pricing service', 'done', 'done'],
      ['Reviewed the onboarding draft', 'done', 'done'],
      ['Tried the segmentation model', 'done', 'done'],
      ['Took care of the invoices', 'done', 'done'],
      ['Wrapped up the export audit', 'done', 'done'],
      ['All set with the venue', 'done', 'done'],
      ['Followed up with Lee about VAT', 'done', 'done'],
      ['Went ahead and merged the branch', 'done', 'done'],
      ["It's in the release branch now", 'done', 'done'],
      ['That’s fixed on staging', 'done', 'done'],
    ];
    for (const [text, reason, verdict] of cases) {
      expect(checkTodo(text), text).toEqual({ ok: false, reason });
      expect(todoVerdict(text), text).toBe(verdict);
    }
    expect(checkTodo(null)).toEqual({ ok: false, reason: 'empty' });
    expect(checkTodo(42)).toEqual({ ok: false, reason: 'empty' });
    expect(todoVerdict(undefined)).toBe('drop');
    expect(isActionable('Try it out')).toBe(false);
    expect([...DROP_REASONS].sort()).toEqual(['empty', 'pleasantry', 'question']);
  });

  it('passes verbs that look like done words as imperatives', () => {
    for (const text of ['Review the export audit', 'Resolve the merge conflict', 'Close the pricing ticket', 'Test the Safari build', 'Try the new calculator', 'Sort the backlog by impact']) {
      expect(todoVerdict(text), text).toBe('ok');
    }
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
