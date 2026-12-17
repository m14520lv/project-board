import { orderBefore, orderBetween } from './order';
import type { BoardData, PastelKey, Project, Settings, StatusEntry } from './schema';
import { normalizeStatus } from './status';

/** Pure board operations. Each returns a new board and keeps untouched entities by reference (history.ts relies on it). */

export function liveProjects(board: BoardData): Project[] {
  return board.projects.filter((p) => !p.deletedAt && !p.archivedAt).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export function findProject(board: BoardData, id: string): Project | undefined {
  return board.projects.find((p) => p.id === id && !p.deletedAt);
}

export function mapProject(board: BoardData, id: string, fn: (p: Project) => Project): BoardData {
  let changed = false;
  const projects = board.projects.map((p) => {
    if (p.id !== id || p.deletedAt) return p;
    const next = fn(p);
    if (next !== p) changed = true;
    return next;
  });
  return changed ? { ...board, projects } : board;
}

/** New projects start at the beginning of the board (§9). */
export function createProject(board: BoardData, id: string, now: string, title = ''): BoardData {
  const project: Project = {
    id,
    title,
    color: null,
    order: orderBefore(liveProjects(board).map((p) => p.order)),
    collapsed: false,
    archivedAt: null,
    lastTouchedAt: now,
    status: { current: null, history: [] },
    items: [],
    tracker: null,
    trackerUpdatedAt: now,
    keywords: [],
    notes: [],
    createdAt: now,
    updatedAt: now,
  };
  return { ...board, projects: [...board.projects, project] };
}

/** Title edits are content edits, so they count as a touch (§5.2). */
export function renameProject(board: BoardData, id: string, title: string, now: string): BoardData {
  return mapProject(board, id, (p) => (p.title === title ? p : { ...p, title, updatedAt: now, lastTouchedAt: now }));
}

/** Color is not a content edit, so lastTouchedAt stays (§5.2). */
export function setProjectColor(board: BoardData, id: string, color: PastelKey | null, now: string): BoardData {
  return mapProject(board, id, (p) => (p.color === color ? p : { ...p, color, updatedAt: now }));
}

/** Collapsing is a view change, not a content edit, so lastTouchedAt stays (§5.2, §5.6). */
export function setCollapsed(board: BoardData, id: string, collapsed: boolean, now: string): BoardData {
  return mapProject(board, id, (p) => (p.collapsed === collapsed ? p : { ...p, collapsed, updatedAt: now }));
}

/** Status text is one line: inner whitespace collapses and the ends are trimmed. */
export const cleanStatusText = (text: string) => text.trim().replace(/\s+/g, ' ');

/**
 * Writes a new status, archiving the current one into history (§5.3). This is the weekly update, so it resets the overdue
 * clock. It counts as a touch, but the project's own updatedAt stays (D-08). Empty text changes nothing.
 */
export function addStatus(board: BoardData, id: string, entryId: string, text: string, now: string): BoardData {
  const value = cleanStatusText(text);
  if (!value) return board;
  return mapProject(board, id, (p) => {
    const entry: StatusEntry = { id: entryId, text: value, createdAt: now, updatedAt: now };
    const archived = p.status.current ? [{ ...p.status.current, archivedAt: now, updatedAt: now }] : [];
    return { ...p, lastTouchedAt: now, status: normalizeStatus([entry, ...archived, ...p.status.history]) };
  });
}

/** Quick fix in place (D-17): edits the current entry's text and counts as a touch, but keeps its date. */
export function editStatus(board: BoardData, id: string, text: string, now: string): BoardData {
  const value = cleanStatusText(text);
  return mapProject(board, id, (p) => {
    const current = p.status.current;
    if (!current || !value || current.text === value) return p;
    return { ...p, lastTouchedAt: now, status: { ...p.status, current: { ...current, text: value, updatedAt: now } } };
  });
}

/** Deletion is a tombstone, so another device can never bring it back (§2.2). */
export function deleteProject(board: BoardData, id: string, now: string): BoardData {
  return mapProject(board, id, (p) => ({ ...p, deletedAt: now, updatedAt: now }));
}

/** Archived projects, most recently archived first (§9 drawer). */
export function archivedProjects(board: BoardData): Project[] {
  return board.projects
    .filter((p) => !p.deletedAt && p.archivedAt)
    .sort((a, b) => (b.archivedAt as string).localeCompare(a.archivedAt as string) || a.id.localeCompare(b.id));
}

/** Archiving is a project field, not a content edit (§5.2), so lastTouchedAt stays. */
export function archiveProject(board: BoardData, id: string, now: string): BoardData {
  return mapProject(board, id, (p) => (p.archivedAt ? p : { ...p, archivedAt: now, updatedAt: now }));
}

/** A restored project goes back to the place it had on the board. */
export function restoreProject(board: BoardData, id: string, now: string): BoardData {
  return mapProject(board, id, (p) => (p.archivedAt ? { ...p, archivedAt: null, updatedAt: now } : p));
}

/**
 * Moves a live project to `index` in board order (§9). Only its own `order` changes, to a value between its new
 * neighbours (D-26), so another device's reorder of other cards merges cleanly.
 */
export function moveProject(board: BoardData, id: string, index: number, now: string): BoardData {
  const live = liveProjects(board);
  const from = live.findIndex((p) => p.id === id);
  if (from === -1) return board;
  const rest = live.filter((p) => p.id !== id);
  const to = Math.max(0, Math.min(index, rest.length));
  if (to === from) return board;
  const order = orderBetween(rest[to - 1]?.order ?? null, rest[to]?.order ?? null);
  return mapProject(board, id, (p) => ({ ...p, order, updatedAt: now }));
}

/** Theme is a synced setting, so it merges with the rest of the settings object (D-06). */
export function setTheme(board: BoardData, theme: Settings['theme'], now: string): BoardData {
  if (board.settings.theme === theme) return board;
  return { ...board, settings: { ...board.settings, theme, updatedAt: now } };
}
