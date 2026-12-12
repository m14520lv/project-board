import type { Project, StatusEntry } from './schema';

type Status = Project['status'];

export function flattenStatus(status: Status): StatusEntry[] {
  return status.current ? [status.current, ...status.history] : [...status.history];
}

const newestFirst = (a: StatusEntry, b: StatusEntry) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);

/** `current` is the newest entry that is neither archived nor deleted; everything else is history, newest first (D-08). */
export function normalizeStatus(entries: readonly StatusEntry[]): Status {
  const sorted = [...entries].sort(newestFirst);
  const current = sorted.find((e) => !e.archivedAt && !e.deletedAt) ?? null;
  return { current, history: sorted.filter((e) => e !== current) };
}

/** History entries the user can see (tombstones stay in data for sync but are hidden). */
export function visibleHistory(status: Status): StatusEntry[] {
  return status.history.filter((e) => !e.deletedAt);
}

export interface HistoryRow {
  entry: StatusEntry;
  current: boolean;
}

/**
 * The history popover's list (D-159): the current status first, marked current, then past updates newest first. A
 * blank current has nothing to read, so it's left out.
 */
export function historyRows(status: Status): HistoryRow[] {
  const past = visibleHistory(status).map((entry) => ({ entry, current: false }));
  const cur = status.current;
  return cur && !cur.deletedAt && cur.text.trim() ? [{ entry: cur, current: true }, ...past] : past;
}
