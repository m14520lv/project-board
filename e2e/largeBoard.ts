import { boardOf, item, project } from './boards';
import type { BoardData, Item, StatusEntry } from '../src/logic/schema';

/** A heavy, fake board for performance checks: 30 cards × 40 items, long status histories, links, dates, priorities. */

const WORDS = 'review draft plan budget vendor launch design copy sync notes deck metrics hiring roadmap audit invoice demo QA'.split(' ');
const phrase = (n: number, len: number) => Array.from({ length: len }, (_, i) => WORDS[(n * 7 + i * 3) % WORDS.length]).join(' ');

const day = (base: Date, offset: number) => {
  const d = new Date(base);
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function largeBoard(now: Date, cards = 30, perCard = 40, history = 80): BoardData {
  const stamp = new Date(now.getTime() - 3 * 86_400_000).toISOString();
  let priority = 1;
  const projects = Array.from({ length: cards }, (_, c) => {
    const items: Item[] = Array.from({ length: perCard }, (_, i) => {
      const n = c * perCard + i;
      const text =
        i % 9 === 0
          ? `Read ${phrase(n, 3)} at https://example.com/docs/${n} before the call`
          : i % 5 === 0
            ? `${phrase(n, 10)} and follow up with the team on the ${phrase(n + 1, 4)}`
            : phrase(n, 4 + (n % 5));
      const done = i % 7 === 6;
      const due = !done && i % 11 === 1 ? day(now, (n % 3) - 1) : null;
      return item(`l${c}-${i}`, text, {
        kind: i % 13 === 12 ? 'bullet' : 'check',
        indent: i % 6 === 5 ? 1 : 0,
        done,
        doneAt: done ? new Date(now.getTime() - (n % 10) * 86_400_000).toISOString() : null,
        due,
        priority: due && priority <= 9 && i % 2 === 1 ? priority++ : null,
        createdAt: stamp,
        updatedAt: stamp,
      });
    });
    const entries: StatusEntry[] = Array.from({ length: history }, (_, h) => {
      const at = new Date(now.getTime() - (history - h + 1) * 86_400_000).toISOString();
      return { id: `s${c}-${h}`, text: `Week ${h}: ${phrase(c + h, 12)}. Next: ${phrase(c + h + 3, 8)}.`, createdAt: at, updatedAt: at, archivedAt: at };
    });
    const current: StatusEntry = { id: `s${c}-now`, text: `On track: ${phrase(c, 9)}`, createdAt: stamp, updatedAt: stamp };
    return project(`lp${c}`, `Project ${c + 1} ${WORDS[c % WORDS.length]}`, items, {
      color: (['clay', 'peach', 'butter', 'sage', 'mint', 'sky', 'lavender', 'rose', 'stone'] as const)[c % 9],
      status: { current, history: entries },
      lastTouchedAt: stamp,
      createdAt: stamp,
      updatedAt: stamp,
      trackerUpdatedAt: stamp,
    });
  });
  return boardOf(projects, { updatedAt: stamp, setupDone: true });
}
