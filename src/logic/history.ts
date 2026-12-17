import type { BoardData, Item, Note, Project, Settings, StatusEntry } from './schema';
import { flattenStatus, normalizeStatus } from './status';

/**
 * Undo/redo as per-entity before/after snapshots (D-25). Undo re-applies the "before" snapshot of only the entities a
 * command touched, stamped with a fresh updatedAt, so it never clobbers changes that arrived from another device.
 */
export type ProjectCore = Omit<Project, 'items' | 'status' | 'notes'>;

export type Change =
  | { type: 'project'; id: string; before: ProjectCore | null; after: ProjectCore | null }
  | { type: 'item'; projectId: string; id: string; before: Item | null; after: Item | null }
  | { type: 'status'; projectId: string; id: string; before: StatusEntry | null; after: StatusEntry | null }
  | { type: 'note'; projectId: string; id: string; before: Note | null; after: Note | null }
  | { type: 'settings'; before: Settings; after: Settings };

export function projectCore(p: Project): ProjectCore {
  const { items: _items, status: _status, notes: _notes, ...core } = p;
  return core;
}

const CORE_KEYS: readonly (keyof ProjectCore)[] = [
  'title',
  'color',
  'order',
  'collapsed',
  'archivedAt',
  'lastTouchedAt',
  'tracker',
  'trackerUpdatedAt',
  'keywords',
  'createdAt',
  'updatedAt',
  'deletedAt',
];

function coreChanged(a: Project, b: Project): boolean {
  return CORE_KEYS.some((k) => a[k] !== b[k]);
}

function diffById<T extends { id: string }>(prev: readonly T[], next: readonly T[]): { before: T | null; after: T | null; id: string }[] {
  const before = new Map(prev.map((e) => [e.id, e]));
  const out: { before: T | null; after: T | null; id: string }[] = [];
  for (const e of next) {
    const b = before.get(e.id);
    if (b !== e) out.push({ id: e.id, before: b ?? null, after: e });
    before.delete(e.id);
  }
  for (const [id, b] of before) out.push({ id, before: b, after: null });
  return out;
}

/** Entity-level changes between two boards. Relies on immutable updates: untouched entities keep their reference. */
export function diffBoards(prev: BoardData, next: BoardData): Change[] {
  const changes: Change[] = [];
  if (prev.settings !== next.settings) changes.push({ type: 'settings', before: prev.settings, after: next.settings });

  const prevProjects = new Map(prev.projects.map((p) => [p.id, p]));
  for (const p of next.projects) {
    const old = prevProjects.get(p.id);
    prevProjects.delete(p.id);
    if (old === p) continue;
    if (!old || coreChanged(old, p)) changes.push({ type: 'project', id: p.id, before: old ? projectCore(old) : null, after: projectCore(p) });
    if (!old || old.items !== p.items) {
      for (const d of diffById(old?.items ?? [], p.items)) changes.push({ type: 'item', projectId: p.id, ...d });
    }
    if (!old || old.status !== p.status) {
      for (const d of diffById(old ? flattenStatus(old.status) : [], flattenStatus(p.status))) {
        changes.push({ type: 'status', projectId: p.id, ...d });
      }
    }
    if (!old || old.notes !== p.notes) {
      for (const d of diffById(old?.notes ?? [], p.notes)) changes.push({ type: 'note', projectId: p.id, ...d });
    }
  }
  for (const [id, old] of prevProjects) changes.push({ type: 'project', id, before: projectCore(old), after: null });
  return changes;
}

const changeKey = (c: Change) => (c.type === 'settings' ? 'settings' : c.type === 'project' ? `p:${c.id}` : `${c.type}:${c.projectId}:${c.id}`);

/**
 * One step that equals applying `older` and then `newer` (D-68): each entity keeps its earliest `before` and its latest
 * `after`. Used to group typing into word- or pause-sized undo steps.
 */
export function mergeSteps(older: readonly Change[], newer: readonly Change[]): Change[] {
  const merged = new Map<string, Change>();
  for (const c of older) merged.set(changeKey(c), c);
  for (const c of newer) {
    const key = changeKey(c);
    const prev = merged.get(key);
    merged.set(key, prev ? ({ ...c, before: prev.before } as Change) : c);
  }
  return [...merged.values()];
}

/** A snapshot to restore, or a tombstone when the entity didn't exist on that side. Always stamped with `now`. */
function restore<T extends { updatedAt: string; deletedAt?: string | undefined }>(snapshot: T | null, current: T | undefined, now: string): T | undefined {
  if (snapshot) return { ...snapshot, updatedAt: now };
  return current ? { ...current, deletedAt: now, updatedAt: now } : undefined;
}

function upsert<T extends { id: string }>(list: readonly T[], id: string, value: T | undefined): T[] {
  if (!value) return [...list];
  const i = list.findIndex((e) => e.id === id);
  if (i === -1) return [...list, value];
  const copy = [...list];
  copy[i] = value;
  return copy;
}

/** Applies a command's changes in the given direction: 'undo' restores `before`, 'redo' restores `after`. */
export function applyChanges(board: BoardData, changes: readonly Change[], direction: 'undo' | 'redo', now: string): BoardData {
  const pick = <T>(c: { before: T; after: T }) => (direction === 'undo' ? c.before : c.after);
  let projects = [...board.projects];
  let settings = board.settings;

  const updateProject = (id: string, fn: (p: Project) => Project) => {
    const i = projects.findIndex((p) => p.id === id);
    const p = projects[i];
    if (p) projects[i] = fn(p);
  };

  for (const c of changes) {
    if (c.type === 'settings') {
      // Dismissals and mutes are written in the background (§18.4): keep them unless this step changed them.
      const keep = c.before.suggestions === c.after.suggestions ? { suggestions: settings.suggestions } : {};
      settings = { ...pick(c), ...keep, updatedAt: now };
    } else if (c.type === 'project') {
      const current = projects.find((p) => p.id === c.id);
      const snapshot = pick(c);
      const core = restore(snapshot, current ? projectCore(current) : undefined, now);
      if (!core) continue;
      // The link refreshes in the background, outside undo: restore it only if this step changed it (D-109).
      const linkTouched = c.before?.tracker !== c.after?.tracker;
      const link = current && !linkTouched ? { tracker: current.tracker, trackerUpdatedAt: current.trackerUpdatedAt } : { trackerUpdatedAt: now };
      if (current) updateProject(c.id, (p) => ({ ...core, ...link, items: p.items, status: p.status, notes: p.notes }));
      else projects = [...projects, { ...core, items: [], status: { current: null, history: [] }, notes: [] }];
    } else if (c.type === 'item') {
      updateProject(c.projectId, (p) => {
        const value = restore(pick(c), p.items.find((i) => i.id === c.id), now);
        return { ...p, items: upsert(p.items, c.id, value) };
      });
    } else if (c.type === 'note') {
      updateProject(c.projectId, (p) => {
        const value = restore(pick(c), p.notes.find((n) => n.id === c.id), now);
        return { ...p, notes: upsert(p.notes, c.id, value) };
      });
    } else {
      updateProject(c.projectId, (p) => {
        const entries = flattenStatus(p.status);
        const value = restore(pick(c), entries.find((e) => e.id === c.id), now);
        return { ...p, status: normalizeStatus(upsert(entries, c.id, value)) };
      });
    }
  }
  return { ...board, projects, settings };
}
