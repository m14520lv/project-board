import type { casual } from 'chrono-node';
import { addDays } from 'date-fns';
import { toISODate } from './format';
import type { PlanContext } from './plan';
import type { TokenEffects } from './schedule';
import { isWorkday, toLocalDay } from './workdays';

/** Inline tokens (§5.4, D-15): `!today`, `!t`, `!tomorrow`, `!tm`, `!1`–`!9`, and `@<date>`. */
export interface Token {
  start: number;
  end: number;
  /** The token as typed, e.g. "@dec 12". */
  text: string;
  effects: TokenEffects;
}

const BANG = /!(today|tomorrow|tm|t|[1-9])(?=\s|$)/iy;
/** A date phrase is at most this many words, e.g. "in 3 days". */
const MAX_DATE_WORDS = 3;
const TRAILING_PUNCTUATION = /[,.;:!?)]+$/;
const MONTHS = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*$/i;

/** D-15: the last workday of this week (Monday to Sunday), or of next week once that day has come. */
export function endOfWorkWeek(ctx: PlanContext): string {
  const today = toLocalDay(ctx.today);
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  for (const weekStart of [monday, addDays(monday, 7)]) {
    for (let i = 6; i >= 0; i--) {
      const d = addDays(weekStart, i);
      if (toISODate(d) > ctx.today && isWorkday(d, ctx.cal)) return toISODate(d);
    }
  }
  return toISODate(addDays(today, 7));
}

/** D-15: "next week" is the coming Monday. */
export function nextMonday(ctx: PlanContext): string {
  const today = toLocalDay(ctx.today);
  return toISODate(addDays(today, ((8 - today.getDay()) % 7) || 7));
}

export type DateParser = Pick<typeof casual, 'parse'>;

let chrono: DateParser | null = null;

/** chrono-node is its own chunk, loaded right after start (M9). Until it arrives, only "eow" and "next week" parse. */
export function setDateParser(parser: DateParser | null): void {
  chrono = parser;
}

/** A forward date for a phrase, or null. The whole phrase must be the date, so "fri lunch" doesn't parse as Friday. */
export function parseDate(phrase: string, ctx: PlanContext): string | null {
  const p = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
  if (p === 'eow') return endOfWorkWeek(ctx);
  if (p === 'next week') return nextMonday(ctx);
  if (!chrono) return null;
  const [hit] = chrono.parse(p, ctx.now, { forwardDate: true });
  if (!hit || hit.index !== 0 || hit.text.length !== p.length) return null;
  const iso = toISODate(hit.start.date());
  return iso < ctx.today ? null : iso;
}

/** True when the date phrase could still grow ("@may" may become "@may 12"), so a space shouldn't convert it yet. */
export const isOpenEnded = (token: Pick<Token, 'text'>) => MONTHS.test(token.text.split(' ').at(-1)!.replace(/^@/, ''));

const atWordStart = (text: string, i: number) => i === 0 || /\s/.test(text[i - 1]!);

function bangAt(text: string, i: number): Token | null {
  BANG.lastIndex = i;
  const m = BANG.exec(text);
  if (!m) return null;
  const word = m[1]!.toLowerCase();
  const end = i + m[0].length;
  const effects: TokenEffects =
    word === 'today' || word === 't'
      ? { plan: 'today' }
      : word === 'tomorrow' || word === 'tm'
        ? { plan: 'tomorrow' }
        : { plan: 'today', priority: Number(word) };
  return { start: i, end, text: text.slice(i, end), effects };
}

function dateAt(text: string, i: number, ctx: PlanContext): Token | null {
  const words = /^(?:[^\s@]+)(?: [^\s@]+)*/.exec(text.slice(i + 1))?.[0].split(' ') ?? [];
  for (let n = Math.min(MAX_DATE_WORDS, words.length); n > 0; n--) {
    const phrase = words.slice(0, n).join(' ').replace(TRAILING_PUNCTUATION, '');
    const due = phrase && parseDate(phrase, ctx);
    if (due) return { start: i, end: i + 1 + phrase.length, text: `@${phrase}`, effects: { due } };
  }
  return null;
}

/** Tokens in a row's text, left to right. `kept` holds tokens (lowercased) the user chose to keep as plain words. */
export function findTokens(text: string, ctx: PlanContext, kept: ReadonlySet<string> = new Set()): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ((c !== '!' && c !== '@') || !atWordStart(text, i)) continue;
    const token = c === '!' ? bangAt(text, i) : dateAt(text, i, ctx);
    if (!token || kept.has(token.text.toLowerCase())) continue;
    out.push(token);
    i = token.end - 1;
  }
  return out;
}

/** Later tokens win for the same field. */
export function combineEffects(tokens: readonly Token[]): TokenEffects {
  const out: TokenEffects = {};
  for (const t of tokens) {
    if (t.effects.plan) {
      out.plan = t.effects.plan;
      if (t.effects.priority) out.priority = t.effects.priority;
      else delete out.priority;
    }
    if (t.effects.due) out.due = t.effects.due;
  }
  return out;
}

/** Removes tokens and one space next to each, keeping the caret on the same character. */
export function stripTokens(text: string, tokens: readonly Token[], caret: number): { text: string; caret: number } {
  let out = '';
  let pos = 0;
  let at = caret;
  for (const t of tokens) {
    let start = t.start;
    let end = t.end;
    if (text[end] === ' ') end++;
    else if (start > 0 && text[start - 1] === ' ') start--;
    out += text.slice(pos, start);
    if (caret >= end) at -= end - start;
    else if (caret > start) at -= caret - start;
    pos = end;
  }
  out += text.slice(pos);
  return { text: out, caret: at };
}
