import { words } from './calendar';
import { withoutLinks, type ChatCommitment } from './chat';
import { liveProjects } from './ops';
import type { BoardData, Item, Project } from './schema';

/**
 * §18.9 which card a chat to-do belongs on, and which item a done one is about. Pure word matching on the board the app
 * already has, so card titles never leave the device for this (D-164).
 */

/** A rail suggestion offers "Add to {card}" from this score; a card shows it outright from CHAT_CARD_MIN with a lead. */
export const CHAT_GUESS_MIN = 2;
export const CHAT_CARD_MIN = 5;
export const CHAT_CARD_LEAD = 2;
/** How alike an item's words and a done to-do's must be (Dice), with at least two shared words. */
export const DONE_MATCH_MIN = 0.6;

/** Channel-name filler that says nothing about the project ("launch-team", "pricing-eng"). */
const CHANNEL_FILLER = new Set(['team', 'eng', 'dev', 'proj', 'project', 'help', 'general', 'internal', 'ext', 'discuss', 'random', 'all', 'core', 'leads', 'feedback', 'questions']);

/** "models" and "model", "rolling" and "roll" meet. Light on purpose: a wrong merge costs more than a miss. */
export function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

const stems = (text: string) => words(withoutLinks(text)).map(stem);

function weigh(into: Map<string, number>, list: readonly string[], weight: number) {
  for (const w of list) into.set(w, Math.max(into.get(w) ?? 0, weight));
}

/** What the ranking reads from a to-do. A voice note or to-do (§20) has only its text. */
export type RankInput = Pick<ChatCommitment, 'text'> & Partial<Pick<ChatCommitment, 'context' | 'channelName' | 'topics'>>;

/** The to-do's words, weighted: topics name the thing, the text says it, the context and channel hint at it. */
function commitmentWords(c: RankInput): Map<string, number> {
  const bag = new Map<string, number>();
  weigh(bag, stems(c.context ?? ''), 1);
  weigh(bag, stems((c.channelName ?? '').replace(/[-_]+/g, ' ')).filter((w) => !CHANNEL_FILLER.has(w)), 2);
  weigh(bag, stems(c.text), 2);
  weigh(bag, (c.topics ?? []).flatMap(stems), 3);
  return bag;
}

/** A card's words: its title and keywords count most, its open items' words a little. */
function cardWords(p: Project): Map<string, number> {
  const bag = new Map<string, number>();
  weigh(bag, p.items.filter((i) => !i.deletedAt).flatMap((i) => stems(i.text)), 1);
  weigh(bag, [p.title, ...p.keywords].flatMap(stems), 3);
  return bag;
}

export interface CardRank {
  project: Project;
  score: number;
}

/** Cards that share words with the to-do, best first; ties keep board order. Each shared word scores its lower weight. */
export function rankCards(projects: readonly Project[], c: RankInput): CardRank[] {
  const bag = commitmentWords(c);
  const out: CardRank[] = [];
  for (const project of projects) {
    const card = cardWords(project);
    let score = 0;
    for (const [w, weight] of bag) score += Math.min(weight, card.get(w) ?? 0);
    if (score > 0) out.push({ project, score });
  }
  return out.sort((a, b) => b.score - a.score);
}

export const leads = (ranked: readonly CardRank[], min: number, lead: number) =>
  ranked[0] && ranked[0].score >= min && ranked[0].score - (ranked[1]?.score ?? 0) >= lead ? ranked[0].project : null;

/** The card to show the suggestion on without asking: a clear winner only. */
export const confidentCard = (ranked: readonly CardRank[]) => leads(ranked, CHAT_CARD_MIN, CHAT_CARD_LEAD);

/** The card "Add to {card}" offers first: the top one, unless another ties it. */
export const guessCard = (ranked: readonly CardRank[]) => leads(ranked, CHAT_GUESS_MIN, 1);

export interface DoneMatch {
  project: Project;
  item: Item;
}

const open = (i: Item) => !i.deletedAt && i.kind === 'check' && !i.done;

/** Dice similarity of two word lists. Callers skip fewer than two shared words, so the sizes are never both 0. */
function alike(a: readonly string[], b: readonly string[]): { shared: number; score: number } {
  const bs = new Set(b);
  const shared = new Set(a.filter((w) => bs.has(w))).size;
  return { shared, score: (2 * shared) / (new Set(a).size + bs.size) };
}

/**
 * The open item a resolved to-do is about: the one that holds its message link (Add put it there), else the one whose
 * words are clearly the same, if exactly one is. An item that holds the link but is already checked means nothing to do.
 */
export function doneMatch(board: BoardData, c: ChatCommitment): DoneMatch | null {
  const projects = liveProjects(board);
  for (const project of projects) {
    const item = project.items.find((i) => !i.deletedAt && i.text.includes(c.permalink));
    if (item) return open(item) ? { project, item } : null;
  }
  const want = stems(c.text);
  let best: (DoneMatch & { score: number }) | null = null;
  let tie = false;
  for (const project of projects) {
    for (const item of project.items) {
      if (!open(item)) continue;
      const { shared, score } = alike(want, stems(item.text));
      if (shared < 2 || score < DONE_MATCH_MIN) continue;
      if (!best || score > best.score) {
        best = { project, item, score };
        tie = false;
      } else if (score === best.score) tie = true;
    }
  }
  return best && !tie ? { project: best.project, item: best.item } : null;
}
