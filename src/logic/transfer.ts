import { flattenStatus } from './status';
import { parseBoard, type BoardData, type Project, type StatusEntry } from './schema';

/** Export and Import JSON (§2.2 Settings, pulled into M5). */

export function exportJSON(board: BoardData): string {
  return `${JSON.stringify(board, null, 2)}\n`;
}

export interface ImportSummary {
  projects: number;
  archived: number;
  items: number;
  open: number;
}

export type ImportResult = { kind: 'ok'; data: BoardData; summary: ImportSummary } | { kind: 'error'; message: string };

/** Parses and validates a file before anything is replaced. Never throws. */
export function readImport(text: string): ImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: 'error', message: 'That file isn’t JSON.' };
  }
  const parsed = parseBoard(raw);
  if (parsed.kind === 'empty') return { kind: 'error', message: 'That file has no board in it.' };
  if (parsed.kind === 'error') return { kind: 'error', message: parsed.message };
  const projects = parsed.data.projects.filter((p) => !p.deletedAt);
  const items = projects.flatMap((p) => p.items.filter((i) => !i.deletedAt));
  return {
    kind: 'ok',
    data: parsed.data,
    summary: {
      projects: projects.filter((p) => !p.archivedAt).length,
      archived: projects.filter((p) => p.archivedAt).length,
      items: items.length,
      open: items.filter((i) => i.kind === 'check' && !i.done).length,
    },
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function describeImport(s: ImportSummary): string {
  const archived = s.archived > 0 ? ` (plus ${s.archived} archived)` : '';
  return `${plural(s.projects, 'project')}${archived} and ${plural(s.items, 'item')}, ${s.open} open.`;
}

const tombstone = <T extends { deletedAt?: string | undefined; updatedAt: string }>(e: T, now: string): T =>
  e.deletedAt ? e : { ...e, deletedAt: now, updatedAt: now };

function replaceProject(incoming: Project, current: Project | undefined, now: string): Project {
  const items = incoming.items.map((i) => ({ ...i, updatedAt: now }));
  const kept = new Set(items.map((i) => i.id));
  const goneItems = (current?.items ?? []).filter((i) => !kept.has(i.id)).map((i) => tombstone(i, now));

  const restamp = (e: StatusEntry): StatusEntry => ({ ...e, updatedAt: now });
  const status = {
    current: incoming.status.current && restamp(incoming.status.current),
    history: incoming.status.history.map(restamp),
  };
  const keptStatus = new Set(flattenStatus(incoming.status).map((e) => e.id));
  const goneStatus = (current ? flattenStatus(current.status) : []).filter((e) => !keptStatus.has(e.id)).map((e) => tombstone(e, now));

  const notes = incoming.notes.map((n) => ({ ...n, updatedAt: now }));
  const keptNotes = new Set(notes.map((n) => n.id));
  const goneNotes = (current?.notes ?? []).filter((n) => !keptNotes.has(n.id)).map((n) => tombstone(n, now));

  return {
    ...incoming,
    updatedAt: now,
    items: [...items, ...goneItems],
    notes: [...notes, ...goneNotes],
    status: { ...status, history: [...status.history, ...goneStatus] },
  };
}

/**
 * Import replaces the board (D-09): every imported entity is stamped `updatedAt = now`, and whatever exists now but is
 * missing from the file becomes a tombstone, so the import wins on every device after sync.
 */
export function replaceBoard(current: BoardData, incoming: BoardData, now: string): BoardData {
  const before = new Map(current.projects.map((p) => [p.id, p]));
  const projects = incoming.projects.map((p) => replaceProject(p, before.get(p.id), now));
  const kept = new Set(projects.map((p) => p.id));
  const gone = current.projects.filter((p) => !kept.has(p.id)).map((p) => tombstone(p, now));
  return { ...incoming, projects: [...projects, ...gone], settings: { ...incoming.settings, updatedAt: now } };
}
