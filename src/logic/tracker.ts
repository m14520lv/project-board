import type { BoardData, Project, StatusEntry, TrackerCache, TrackerLink, TrackerTone } from './schema';
import { TRACKER_TONES } from './schema';
import { flattenStatus, normalizeStatus } from './status';
import { toISODate } from './format';
import { toLocalDay, workdaysUntil, type WorkCalendar } from './workdays';

/** §17: linked tracker items. Pure functions only; the bridge client and engine live in src/tracker. */

/** An item as the bridge returns it. */
export interface BridgeItem {
  id: number;
  orgId: number;
  url: string;
  name: string;
  status: TrackerTone;
  statusLabel: string;
  dri: string | null;
  shipDate: string | null;
  latestUpdateId: string | null;
}

/** One update (a TLDR, in Work Tracker terms) as the bridge returns it, newest first. */
export interface BridgeUpdate {
  id: string;
  text: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isPositiveInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

/** Validates one bridge item. The bridge is local and trusted to be ours, but its output is still treated as input. */
export function readBridgeItem(raw: unknown): BridgeItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isPositiveInt(r.id) || !isPositiveInt(r.orgId) || typeof r.name !== 'string') return null;
  if (typeof r.url !== 'string' || !/^https:\/\//.test(r.url)) return null;
  const status = TRACKER_TONES.includes(r.status as TrackerTone) ? (r.status as TrackerTone) : 'unknown';
  return {
    id: r.id,
    orgId: r.orgId,
    url: r.url,
    name: r.name,
    status,
    statusLabel: typeof r.statusLabel === 'string' ? r.statusLabel : '',
    dri: typeof r.dri === 'string' && r.dri ? r.dri : null,
    shipDate: typeof r.shipDate === 'string' && ISO_DATE.test(r.shipDate) ? r.shipDate : null,
    latestUpdateId: typeof r.latestUpdateId === 'string' && r.latestUpdateId ? r.latestUpdateId : null,
  };
}

export function readBridgeUpdate(raw: unknown): BridgeUpdate | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id || typeof r.text !== 'string' || !r.text.trim() || !isTime(r.createdAt)) return null;
  const createdAt = new Date(r.createdAt).toISOString();
  return {
    id: r.id,
    text: r.text,
    createdAt,
    updatedAt: isTime(r.updatedAt) ? new Date(r.updatedAt).toISOString() : createdAt,
    version: isPositiveInt(r.version) ? r.version : 1,
  };
}

/** Bridge updates, validated and newest first. */
export function readBridgeUpdates(raw: unknown): BridgeUpdate[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(readBridgeUpdate)
    .filter((u): u is BridgeUpdate => u !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** "Work Tracker #2062" style. */
export function trackerRef(label: string, id: number): string {
  return `${label} #${id}`;
}

export function cacheFrom(item: BridgeItem, latest: BridgeUpdate | null, now: string): TrackerCache {
  return {
    name: item.name,
    status: item.status,
    statusLabel: item.statusLabel,
    dri: item.dri,
    shipDate: item.shipDate,
    latestUpdate: latest ? { id: latest.id, text: latest.text, createdAt: latest.createdAt } : null,
    fetchedAt: now,
  };
}

/** Same content, ignoring when it was fetched: refreshes that change nothing must not write (or sync) anything. */
export function sameCache(a: TrackerCache, b: TrackerCache): boolean {
  return JSON.stringify({ ...a, fetchedAt: '' }) === JSON.stringify({ ...b, fetchedAt: '' });
}

function mapProject(board: BoardData, id: string, fn: (p: Project) => Project): BoardData {
  let changed = false;
  const projects = board.projects.map((p) => {
    if (p.id !== id || p.deletedAt) return p;
    const next = fn(p);
    if (next !== p) changed = true;
    return next;
  });
  return changed ? { ...board, projects } : board;
}

/** Linking isn't a content edit (§5.2): it moves the link clock, not lastTouchedAt or updatedAt. */
export function linkProject(board: BoardData, projectId: string, item: BridgeItem, latest: BridgeUpdate | null, now: string): BoardData {
  return mapProject(board, projectId, (p) => {
    if (p.tracker?.id === item.id) return p;
    const tracker: TrackerLink = { id: item.id, orgId: item.orgId, url: item.url, cached: cacheFrom(item, latest, now) };
    return { ...p, tracker, trackerUpdatedAt: now };
  });
}

/** Imported history stays: it happened, and the user can delete entries one by one. */
export function unlinkProject(board: BoardData, projectId: string, now: string): BoardData {
  return mapProject(board, projectId, (p) => (p.tracker ? { ...p, tracker: null, trackerUpdatedAt: now } : p));
}

/** Imported entries get an id from the update id, so two devices importing the same update make the same entity. */
export const importedEntryId = (updateId: string) => `trk-${updateId}`;

/**
 * Merges updates into a project's status entries. Every field of an imported entry derives from the update, so all
 * devices produce identical entities and sync has nothing to reconcile. Rules (§17.3):
 * - an update this app posted (some entry's sentExternalId) is never imported again;
 * - an existing import follows edits (new version or text), and stays deleted once the user deleted it;
 * - only the newest import can be current; older ones are archived, so clearing a status never resurfaces them.
 * Imports never touch local entries and never count as a touch. Returns the same array when nothing changed.
 */
export function importUpdates(entries: readonly StatusEntry[], updates: readonly BridgeUpdate[]): StatusEntry[] {
  const sent = new Set(entries.flatMap((e) => (e.sentExternalId ? [e.sentExternalId] : [])));
  const fresh = updates.filter((u) => !sent.has(u.id));
  if (fresh.length === 0) return entries as StatusEntry[];
  const newest = fresh.reduce((a, b) => (b.createdAt.localeCompare(a.createdAt) > 0 ? b : a));

  const byId = new Map(entries.map((e) => [e.id, e]));
  let changed = false;
  for (const u of fresh) {
    const id = importedEntryId(u.id);
    const existing = byId.get(id);
    const archivedAt = u === newest ? undefined : newest.createdAt;
    if (!existing) {
      const entry: StatusEntry = {
        id,
        text: u.text,
        createdAt: u.createdAt,
        updatedAt: archivedAt && archivedAt > u.updatedAt ? archivedAt : u.updatedAt,
        source: 'tracker',
        externalId: u.id,
        externalVersion: u.version,
        ...(archivedAt ? { archivedAt } : {}),
      };
      byId.set(id, entry);
      changed = true;
      continue;
    }
    if (existing.deletedAt) continue;
    const edited = existing.externalVersion !== u.version || existing.text !== u.text;
    const archive = archivedAt !== undefined && !existing.archivedAt;
    if (!edited && !archive) continue;
    const stamps = [existing.updatedAt, u.updatedAt, archivedAt ?? ''].sort();
    byId.set(id, {
      ...existing,
      text: u.text,
      externalVersion: u.version,
      updatedAt: stamps[stamps.length - 1] as string,
      ...(archive ? { archivedAt } : {}),
    });
    changed = true;
  }
  return changed ? [...byId.values()] : (entries as StatusEntry[]);
}

/**
 * Applies one refresh of a linked item: updates the cache only when its content changed, and imports updates. Ignores
 * results for a link that changed while the request was in flight.
 */
export function applyRefresh(
  board: BoardData,
  projectId: string,
  item: BridgeItem,
  updates: readonly BridgeUpdate[],
  now: string,
): BoardData {
  return mapProject(board, projectId, (p) => {
    if (!p.tracker || p.tracker.id !== item.id) return p;
    let next = p;
    const cached = cacheFrom(item, updates[0] ?? null, now);
    if (!sameCache(p.tracker.cached, cached) || p.tracker.url !== item.url || p.tracker.orgId !== item.orgId) {
      next = { ...next, tracker: { ...p.tracker, orgId: item.orgId, url: item.url, cached }, trackerUpdatedAt: now };
    }
    const entries = flattenStatus(p.status);
    const imported = importUpdates(entries, updates);
    if (imported !== entries) next = { ...next, status: normalizeStatus(imported) };
    return next;
  });
}

/** A local, live entry on a linked project that hasn't been posted yet. */
export function canSend(project: Project, entry: StatusEntry): boolean {
  return Boolean(project.tracker) && entry.source !== 'tracker' && !entry.sentAt && !entry.deletedAt;
}

const sameText = (a: string, b: string) => a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');

/** When this card last posted an update to its linked item (from any device), or null. */
export function lastPostedAt(project: Project): string | null {
  let last: string | null = null;
  for (const e of flattenStatus(project.status)) if (e.sentAt && !e.deletedAt && (!last || e.sentAt > last)) last = e.sentAt;
  return last;
}

/**
 * When the linked item already has this exact text (ignoring spacing), so the confirm can say so before a repeat post:
 * another entry of mine that was posted, an imported update, or the item's latest update. The newest time, or null.
 */
export function alreadyPosted(project: Project, entry: StatusEntry): string | null {
  const latest = project.tracker?.cached.latestUpdate;
  let at = latest && sameText(latest.text, entry.text) ? latest.createdAt : null;
  for (const e of flattenStatus(project.status)) {
    if (e.id === entry.id || e.deletedAt || !sameText(e.text, entry.text)) continue;
    const when = e.sentAt ?? (e.source === 'tracker' ? e.createdAt : null);
    if (when && (!at || when > at)) at = when;
  }
  return at;
}

/** 32-bit FNV-1a, as 8 hex digits. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * The idempotency key for posting an entry. Retrying the same entry and text replays the first post instead of posting
 * twice, from any device; a quick-fixed text is a different post.
 */
export function postKey(entry: StatusEntry): string {
  return `pb-${entry.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60)}-${fnv(entry.text)}`;
}

/**
 * Marks an entry as posted. If the posted update was already imported (a refresh won the race), that import is removed
 * with a tombstone so no device shows it twice.
 */
export function markSent(board: BoardData, projectId: string, entryId: string, update: BridgeUpdate, now: string): BoardData {
  return mapProject(board, projectId, (p) => {
    const entries = flattenStatus(p.status);
    const target = entries.find((e) => e.id === entryId);
    if (!target || target.sentAt) return p;
    const next = entries.map((e) => {
      if (e === target) return { ...e, sentAt: now, sentExternalId: update.id, updatedAt: now };
      if (e.externalId === update.id && e.source === 'tracker' && !e.deletedAt) return { ...e, deletedAt: now, updatedAt: now };
      return e;
    });
    return { ...p, status: normalizeStatus(next) };
  });
}

/** Linked projects to refresh: live ones only, archived cards stay quiet. */
export function linkedProjects(board: BoardData): Project[] {
  return board.projects.filter((p) => p.tracker && !p.deletedAt && !p.archivedAt);
}

export type ShipTone = 'past' | 'soon' | 'normal';

/** Ship date tone (§17.2): red once past, amber within 5 workdays, otherwise plain. */
export function shipTone(shipDate: string | null, now: Date, cal: WorkCalendar, soonDays = 5): ShipTone | null {
  if (!shipDate) return null;
  const today = toISODate(toLocalDay(now));
  if (shipDate < today) return 'past';
  return workdaysUntil(shipDate, now, cal) <= soonDays ? 'soon' : 'normal';
}

/** "Synced just now", "Synced 3m ago", "Synced 2h ago", "Synced Dec 3". */
export function formatSynced(at: number | string | null, now: Date): string {
  if (at === null) return 'Not synced yet';
  const t = typeof at === 'number' ? at : Date.parse(at);
  const ms = Math.max(0, now.getTime() - t);
  if (ms < 60_000) return 'Synced just now';
  if (ms < 3_600_000) return `Synced ${Math.floor(ms / 60_000)}m ago`;
  if (ms < 86_400_000) return `Synced ${Math.floor(ms / 3_600_000)}h ago`;
  return `Synced ${new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

/** Exponential backoff for refresh errors: 1, 2, 4, … minutes, capped at 30. */
export function backoffMs(failures: number): number {
  if (failures <= 0) return 0;
  return Math.min(30, 2 ** (failures - 1)) * 60_000;
}
