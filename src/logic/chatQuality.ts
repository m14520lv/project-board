/**
 * §18.9 chat to-dos: the quality gate. A proposed to-do is only worth showing when it reads on its own: a verb, a
 * specific object, and enough words to know what to do without opening the message. "Try it out", "Take a look", and
 * "Follow up on your marked message" fail; "Try the emissive filter build" passes. The bridge runs the same gate
 * (project-board-bridge src/quality.js); this copy catches vague to-dos from an older bridge. Change both together.
 */

/** The verb plus at least two specific words. */
export const MIN_MEANINGFUL_WORDS = 3;

/** Time words: when, never what. */
const TIME = new Set(
  (
    'now today tonight tomorrow tmrw later soon asap eod eow week weekend morning afternoon evening monday tuesday ' +
    'wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun'
  ).split(' '),
);

/** Articles, prepositions, particles, conjunctions, and time words: never the "what" of a to-do. */
const FILLER = new Set([
  ...(
    'a an the to of for in on at by with from and or but nor so into onto about over after before until up out off back ' +
    'down around through via per as than then just also again too very really quickly next first some any all more please'
  ).split(' '),
  ...TIME,
]);

/** Words that stand in for the object without naming it. */
const PRONOUNS = new Set('it its this that these those them they there here he him she her you we us me i one ones'.split(' '));

/** Nouns too generic to say what the to-do is about. */
const VAGUE = new Set(
  'thing things stuff something anything everything someone somebody anyone message messages thread request ask question task item look bit'.split(' '),
);

/** Possessives that come before the object: "my", "your", "our", "their", "his". */
const POSSESSIVES = new Set('my your our their his'.split(' '));

/** A to-do starts with its verb, never with "I", "will", or "maybe". */
const NOT_A_VERB = new Set([...FILLER, ...PRONOUNS, ...POSSESSIVES, "i'll", "i'm", "we'll", 'will', 'maybe', 'perhaps', 'might', 'should', 'can', 'could', 'would', 'shall', 'gonna', "let's"]);

/** Small talk and acknowledgements. Text made only of these phrases is a pleasantry. */
const PLEASANT =
  "(?:thanks?(?: you)?(?: so much)?|thx|ty|ok(?:ay)?|k|sure|sounds good|lol|haha|nice|great|cool|awesome|np|no problem|will do|on it|got it|noted|ack|\\+1|yes|yep|yeah|no|nope|lgtm|congrats|you're welcome|welcome|hi|hey|hello|team|all|everyone)";
const PLEASANTRY = new RegExp(`^${PLEASANT}(?:\\s+${PLEASANT})*$`);

/** Already finished: "Sent the deck", "Done", "Already shipped". */
const DONE = /^(?:done|sent|shipped|fixed|finished|merged|completed|submitted|already)\b/;

/** An old bridge's neutral fallback. It never said what to do. */
const FALLBACK = /^follow up on (?:your|the|a) marked (?:direct )?message\b/;

export type TodoReason = 'empty' | 'question' | 'pleasantry' | 'done' | 'fallback' | 'not_imperative' | 'pronoun_object' | 'no_object' | 'too_short';
export type TodoCheck = { ok: true } | { ok: false; reason: TodoReason };

/** Lowercased words: letters, digits, and inner apostrophes; channel names and "'s" dropped. */
export function todoWords(text: string): string[] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/#[\p{L}\p{N}_-]+/gu, ' ')
    .split(/[^\p{L}\p{N}'+]+/u)
    .map((w) => w.replace(/^'+|'+$/g, '').replace(/'s$/, ''))
    .filter(Boolean);
}

const specific = (w: string) => !FILLER.has(w) && !PRONOUNS.has(w) && !VAGUE.has(w) && !POSSESSIVES.has(w) && (w.length > 1 || /\d/.test(w));

/** Whether a proposed to-do is specific enough to show, with the reason when it isn't. */
export function checkTodo(text: unknown): TodoCheck {
  const line = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  if (!line) return { ok: false, reason: 'empty' };
  if (/\?\s*$/.test(line)) return { ok: false, reason: 'question' };
  const lower = line.toLowerCase().replace(/[\u2018\u2019]/g, "'");
  const phrases = lower
    .split(/[,!.;:…]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (phrases.length > 0 && phrases.every((p) => PLEASANTRY.test(p))) return { ok: false, reason: 'pleasantry' };
  if (DONE.test(lower)) return { ok: false, reason: 'done' };
  if (FALLBACK.test(lower)) return { ok: false, reason: 'fallback' };
  const [verb, ...rest] = todoWords(line);
  if (verb === undefined) return { ok: false, reason: 'empty' };
  if (NOT_A_VERB.has(verb) || /^\d/.test(verb)) return { ok: false, reason: 'not_imperative' };
  // The object: the first word after the verb that isn't filler. A demonstrative followed by a specific word is a
  // determiner ("this week's notes"), not a stand-in.
  const at = rest.findIndex((w) => !FILLER.has(w) && !POSSESSIVES.has(w));
  const object = rest[at];
  if (object !== undefined && PRONOUNS.has(object)) {
    const next = rest[at + 1];
    const determiner = ['this', 'that', 'these', 'those'].includes(object) && next !== undefined && (specific(next) || TIME.has(next));
    if (!determiner) return { ok: false, reason: 'pronoun_object' };
  }
  const objects = rest.filter(specific);
  if (objects.length === 0) return { ok: false, reason: 'no_object' };
  if (1 + objects.length < MIN_MEANINGFUL_WORDS) return { ok: false, reason: 'too_short' };
  return { ok: true };
}

export const isActionable = (text: unknown) => checkTodo(text).ok;
