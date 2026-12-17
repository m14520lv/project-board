import { isArchivedDone } from './items';
import type { BoardData, Project } from './schema';
import { flattenStatus } from './status';

/** ⌘K search (§9): fuzzy matching over project titles, statuses, and items, grouped by project. */

export type Range = [start: number, end: number];

export interface Match {
  score: number;
  /** Matched character ranges in the original text, sorted and merged, for highlighting. */
  ranges: Range[];
}

/** Below this length a query word must appear as-is; a scattered two-letter match is noise. */
const MIN_FUZZY = 3;

const ASCII = /^[\x00-\x7f]*$/;

/** Lowercase and strip accents, one output character per input character so ranges map back. */
export function fold(text: string): string {
  // Every keystroke folds every item and status: plain ASCII, the usual case, skips the per-character normalize.
  if (ASCII.test(text)) return text.toLowerCase();
  let out = '';
  for (const ch of text) {
    const base = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    out += base.length === 1 ? base : ch.length === 1 ? ch.toLowerCase() : ch;
  }
  return out;
}

const isWordStart = (s: string, i: number) => i === 0 || !/[\p{L}\p{N}]/u.test(s[i - 1]!);

function mergeRanges(ranges: Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out: Range[] = [];
  for (const r of sorted) {
    const last = out.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

function matchWord(word: string, hay: string): Match | null {
  // Whole-word substring: prefer an occurrence at a word start.
  let first = -1;
  for (let i = hay.indexOf(word); i !== -1; i = hay.indexOf(word, i + 1)) {
    if (first === -1) first = i;
    if (isWordStart(hay, i)) return { score: 150 + (i === 0 ? 20 : 0) - i * 0.1, ranges: [[i, i + word.length]] };
  }
  if (first !== -1) return { score: 100 - first * 0.1, ranges: [[first, first + word.length]] };
  if (word.length < MIN_FUZZY) return null;

  // Subsequence, scored by how tight it is. A letter that starts a word ("fpg" for "Finalize pricing page") is no gap.
  const ranges: Range[] = [];
  let at = 0;
  let gaps = 0;
  for (const ch of word) {
    const i = hay.indexOf(ch, at);
    if (i === -1) return null;
    if (ranges.length > 0 && !isWordStart(hay, i)) gaps += i - at;
    const last = ranges.at(-1);
    if (last && last[1] === i) last[1] = i + 1;
    else ranges.push([i, i + 1]);
    at = i + 1;
  }
  if (gaps > word.length * 3) return null;
  return { score: 40 - gaps - ranges.length * 2 + (isWordStart(hay, ranges[0]![0]) ? 10 : 0), ranges };
}

/** Every word of the query must match. Null when the query is blank or anything fails to match. */
export function fuzzyMatch(query: string, text: string): Match | null {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const hay = fold(text);
  let score = 0;
  const ranges: Range[] = [];
  for (const w of words) {
    const m = matchWord(w, hay);
    if (!m) return null;
    score += m.score;
    ranges.push(...m.ranges);
  }
  return { score, ranges: mergeRanges(ranges) };
}

/** Where `needle` first occurs in `hay`, at the start of a word if `wordStart`. */
function findAt(hay: string, needle: string, wordStart: boolean): Range | null {
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
    if (!wordStart || isWordStart(hay, i)) return [i, i + needle.length];
  }
  return null;
}

/**
 * §17.1 the words of a link search inside a result's name, for bold. The bridge matches word by word, so each query
 * word is looked for at the start of a name word, then by its stem ("filters" bolds "Filter" in "Filtering"), then
 * anywhere. A word found nowhere is just not bold: which results match is the bridge's call, not this one's.
 */
export function nameRanges(query: string, name: string): Range[] {
  const hay = fold(name);
  const ranges: Range[] = [];
  for (const w of fold(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean)) {
    const stem = w.length > 4 ? w.replace(/(?:ing|ed|es|(?<!s)s)$/, '') : w;
    const found = findAt(hay, w, true) ?? findAt(hay, stem, true) ?? findAt(hay, w, false);
    if (found) ranges.push(found);
  }
  return mergeRanges(ranges);
}

/** Splits text into plain and matched parts for rendering as text (never HTML). */
export function highlightParts(text: string, ranges: readonly Range[]): { text: string; hit: boolean }[] {
  const out: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const [s, e] of ranges) {
    if (s > at) out.push({ text: text.slice(at, s), hit: false });
    out.push({ text: text.slice(s, e), hit: true });
    at = e;
  }
  if (at < text.length) out.push({ text: text.slice(at), hit: false });
  return out;
}

export type SearchHit =
  | { kind: 'project'; projectId: string; text: string; match: Match }
  | { kind: 'status'; projectId: string; entryId: string; text: string; current: boolean; match: Match }
  | { kind: 'item'; projectId: string; itemId: string; text: string; done: boolean; archived: boolean; match: Match };

export interface SearchGroup {
  project: Project;
  /** The project itself is archived, so its results open the archived drawer. */
  archived: boolean;
  hits: SearchHit[];
  best: number;
}

/** Small nudges so, among equal matches, a title beats a status and open items beat done ones. */
const KIND_BONUS = { project: 6, status: 0, item: 3 } as const;

export function searchBoard(board: BoardData, query: string, now: Date, limit = 40): SearchGroup[] {
  if (!query.trim()) return [];
  const days = board.settings.archiveDoneAfterDays;
  const groups: SearchGroup[] = [];
  for (const p of board.projects) {
    if (p.deletedAt) continue;
    const hits: SearchHit[] = [];
    const title = fuzzyMatch(query, p.title);
    if (title) hits.push({ kind: 'project', projectId: p.id, text: p.title, match: title });
    for (const e of flattenStatus(p.status)) {
      const m = e.deletedAt ? null : fuzzyMatch(query, e.text);
      if (m) hits.push({ kind: 'status', projectId: p.id, entryId: e.id, text: e.text, current: e.id === p.status.current?.id, match: m });
    }
    for (const it of p.items) {
      const m = it.deletedAt ? null : fuzzyMatch(query, it.text);
      if (!m) continue;
      const archived = isArchivedDone(it, now, days);
      const bonus = it.done ? (archived ? -4 : -2) : KIND_BONUS.item;
      hits.push({ kind: 'item', projectId: p.id, itemId: it.id, text: it.text, done: it.done, archived, match: { ...m, score: m.score + bonus } });
    }
    if (hits.length === 0) continue;
    for (const h of hits) if (h.kind !== 'item') h.match = { ...h.match, score: h.match.score + KIND_BONUS[h.kind] };
    hits.sort((a, b) => b.match.score - a.match.score);
    groups.push({ project: p, archived: p.archivedAt !== null, hits, best: hits[0]!.match.score - (p.archivedAt ? 5 : 0) });
  }
  groups.sort((a, b) => b.best - a.best || a.project.order - b.project.order);

  let left = limit;
  const out: SearchGroup[] = [];
  for (const g of groups) {
    if (left <= 0) break;
    const hits = g.hits.slice(0, left);
    left -= hits.length;
    out.push({ ...g, hits });
  }
  return out;
}

export interface Command {
  id: string;
  label: string;
  /** Extra words that should find it, e.g. "dark" for Toggle theme. */
  keywords?: string;
}

/** With no query every command shows in its own order; otherwise the ones that match, best first. */
export function rankCommands<C extends Command>(commands: readonly C[], query: string): { command: C; match: Match | null }[] {
  if (!query.trim()) return commands.map((command) => ({ command, match: null }));
  return commands
    .map((command) => {
      const onLabel = fuzzyMatch(query, command.label);
      const onKeywords = command.keywords ? fuzzyMatch(query, `${command.label} ${command.keywords}`) : null;
      const match = onLabel ?? (onKeywords && { score: onKeywords.score - 10, ranges: [] });
      return { command, match };
    })
    .filter((r): r is { command: C; match: Match } => r.match !== null)
    .sort((a, b) => b.match.score - a.match.score);
}
