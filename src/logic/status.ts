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
