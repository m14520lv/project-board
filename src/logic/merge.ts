import { settleRepeats } from './repeat';
import { flattenStatus, normalizeStatus } from './status';
import type { BoardData, Item, Note, Project, StatusEntry } from './schema';
import { replaceBoard } from './transfer';

/** §2.2 sync merge, hierarchical per D-08: projects, items, and status entries each merge by id and `updatedAt`. */

interface Entity {
  id: string;
  updatedAt: string;
  deletedAt?: string | undefined;
}

/**
 * The newer `updatedAt` wins. A tombstone stamps `updatedAt = deletedAt`, so it beats any older copy and nothing deleted
 * comes back from a device that hadn't seen the delete. On a tie, the tombstone wins; otherwise `a` (this device) does.
 */
export function pick<T extends Entity>(a: T, b: T): T {
  const byTime = a.updatedAt.localeCompare(b.updatedAt);
  if (byTime !== 0) return byTime > 0 ? a : b;
  if (!a.deletedAt && b.deletedAt) return b;
  return a;
}

function mergeById<T extends Entity>(a: readonly T[], b: readonly T[], merge: (x: T, y: T) => T = pick): T[] {
  const out = new Map<string, T>();
  for (const x of a) out.set(x.id, x);
  for (const y of b) {
    const x = out.get(y.id);
    out.set(y.id, x ? merge(x, y) : y);
  }
  return [...out.values()];
}

const later = (a: string, b: string) => (a.localeCompare(b) >= 0 ? a : b);

function mergeProject(a: Project, b: Project): Project {
  const fields = pick(a, b);
  const items = settleRepeats(a.items, b.items, mergeById<Item>(a.items, b.items));
  const status = normalizeStatus(mergeById<StatusEntry>(flattenStatus(a.status), flattenStatus(b.status)));
  const link = a.trackerUpdatedAt.localeCompare(b.trackerUpdatedAt) >= 0 ? a : b;
  return {
    ...fields,
    lastTouchedAt: later(a.lastTouchedAt, b.lastTouchedAt),
    tracker: link.tracker,
    trackerUpdatedAt: link.trackerUpdatedAt,
    items,
    status,
    notes: mergeById<Note>(a.notes, b.notes),
  };
}

/** The calendar is a cache of one read: the newer read wins whole (§18.2). */
function newerSnapshot(a: BoardData['calendar'], b: BoardData['calendar']): BoardData['calendar'] {
  if (!a || !b) return a ?? b;
  return a.fetchedAt.localeCompare(b.fetchedAt) >= 0 ? a : b;
}

export function mergeBoards(local: BoardData, remote: BoardData): BoardData {
  return {
    schemaVersion: local.schemaVersion,
    projects: mergeById(local.projects, remote.projects, mergeProject),
    settings: local.settings.updatedAt.localeCompare(remote.settings.updatedAt) >= 0 ? local.settings : remote.settings,
    calendar: newerSnapshot(local.calendar, remote.calendar),
  };
}

export const TOMBSTONE_TTL_DAYS = 30;

/** Drops tombstones older than 30 days (§2.2). A device offline longer than that may bring such an entity back. */
export function purgeTombstones(board: BoardData, now: Date, days = TOMBSTONE_TTL_DAYS): BoardData {
  const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString();
  const fresh = (e: Entity) => !e.deletedAt || e.deletedAt.localeCompare(cutoff) > 0;
  let changed = false;
  const projects: Project[] = [];
  for (const p of board.projects) {
    if (!fresh(p)) {
      changed = true;
      continue;
    }
    const items = p.items.filter(fresh);
    const history = p.status.history.filter(fresh);
    const notes = p.notes.filter(fresh);
    if (items.length === p.items.length && history.length === p.status.history.length && notes.length === p.notes.length) {
      projects.push(p);
      continue;
    }
    changed = true;
    projects.push({ ...p, items, notes, status: { ...p.status, history } });
  }
  return changed ? { ...board, projects } : board;
}

/** Key order doesn't matter to us, only content; entities are compared after a stable sort by id. */
function canonical(board: BoardData): string {
  const byId = <T extends { id: string }>(xs: readonly T[]) => [...xs].sort((x, y) => x.id.localeCompare(y.id));
  return JSON.stringify({
    ...board,
    projects: byId(board.projects).map((p) => ({ ...p, items: byId(p.items), notes: byId(p.notes) })),
  });
}

export function sameBoard(a: BoardData, b: BoardData): boolean {
  return a === b || canonical(a) === canonical(b);
}

export interface BoardCounts {
  projects: number;
  items: number;
}

/** What a side of the connect choice holds, ignoring tombstones. Archived projects count; they're real data. */
export function boardCounts(board: BoardData): BoardCounts {
  const projects = board.projects.filter((p) => !p.deletedAt);
  return { projects: projects.length, items: projects.reduce((n, p) => n + p.items.filter((i) => !i.deletedAt).length, 0) };
}

export const hasContent = (board: BoardData) => boardCounts(board).projects > 0;

export type ConnectChoice = 'merge' | 'local' | 'remote';

/**
 * Turning sync on when both this device and GitHub already have boards (§2.2, user request): the user picks.
 * - merge: both boards, merged by id as usual.
 * - local: this device's board replaces GitHub's, stamped now so it wins everywhere (D-09).
 * - remote: GitHub's board replaces this device's as-is.
 */
export function resolveConnect(local: BoardData, remote: BoardData, choice: ConnectChoice, now: string): BoardData {
  if (choice === 'merge') return mergeBoards(local, remote);
  if (choice === 'local') return replaceBoard(remote, local, now);
  return remote;
}
