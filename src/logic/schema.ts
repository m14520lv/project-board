import { z } from 'zod';

/**
 * SPEC §3 data model, with StatusEntry.updatedAt/deletedAt and Settings.updatedAt (D-06) and no deviceName (D-07).
 * v2 adds linked tracker items (§17, D-108).
 */
export const CURRENT_SCHEMA_VERSION = 2;

const ISODate = z.iso.date();
const ISOTime = z.iso.datetime({ offset: true });

export const PASTEL_KEYS = ['clay', 'peach', 'butter', 'sage', 'mint', 'sky', 'lavender', 'rose', 'stone'] as const;
export const PastelKeySchema = z.enum(PASTEL_KEYS);

export const StatusEntrySchema = z.object({
  id: z.string().min(1),
  text: z.string(),
  createdAt: ISOTime,
  updatedAt: ISOTime,
  archivedAt: ISOTime.optional(),
  deletedAt: ISOTime.optional(),
  /** Absent means 'local'. Imported entries come from the linked tracker item (§17.3). */
  source: z.enum(['local', 'tracker']).optional(),
  /** The tracker's update id, for imported entries. */
  externalId: z.string().min(1).optional(),
  externalVersion: z.number().int().positive().optional(),
  /** Set once a local entry was posted to the linked item, with the id the tracker gave it. */
  sentAt: ISOTime.optional(),
  sentExternalId: z.string().min(1).optional(),
});

export const TRACKER_TONES = ['on_track', 'at_risk', 'off_track', 'unknown'] as const;

/** Only https links are ever rendered as an href. */
const HttpsUrl = z.url({ protocol: /^https$/ });

export const TrackerCacheSchema = z.object({
  name: z.string(),
  status: z.enum(TRACKER_TONES),
  statusLabel: z.string(),
  dri: z.string().nullable(),
  shipDate: ISODate.nullable(),
  latestUpdate: z.object({ id: z.string().min(1), text: z.string(), createdAt: ISOTime }).nullable(),
  fetchedAt: ISOTime,
});

export const TrackerLinkSchema = z.object({
  id: z.number().int().positive(),
  orgId: z.number().int().positive(),
  url: HttpsUrl,
  cached: TrackerCacheSchema,
});

export const ItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['check', 'bullet', 'text']),
  text: z.string(),
  indent: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  order: z.number().finite(),
  done: z.boolean(),
  doneAt: ISOTime.nullable(),
  due: ISODate.nullable(),
  plannedFor: ISODate.nullable(),
  autoPlanDismissed: z.boolean(),
  priority: z.number().int().positive().nullable(),
  createdAt: ISOTime,
  updatedAt: ISOTime,
  deletedAt: ISOTime.optional(),
});

export const ProjectSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  color: PastelKeySchema.nullable(),
  order: z.number().finite(),
  collapsed: z.boolean(),
  archivedAt: ISOTime.nullable(),
  lastTouchedAt: ISOTime,
  status: z.object({
    current: StatusEntrySchema.nullable(),
    history: z.array(StatusEntrySchema),
  }),
  items: z.array(ItemSchema),
  /** The linked tracker item. It merges on its own clock, so a background refresh never beats a title edit (D-109). */
  tracker: TrackerLinkSchema.nullable(),
  trackerUpdatedAt: ISOTime,
  createdAt: ISOTime,
  updatedAt: ISOTime,
  deletedAt: ISOTime.optional(),
});

/** The bridge names itself at pairing, so the app stays generic (D-108). */
export const TrackerSettingsSchema = z.object({
  name: z.string().min(1).max(40),
  label: z.string().min(1).max(8),
  autoPost: z.boolean(),
});

export const DEFAULT_TRACKER_SETTINGS = { name: 'Tracker', label: 'Tracker', autoPost: false } as const;

const Thresholds = z.object({ warn: z.number().int().positive(), alert: z.number().int().positive() });

export const SettingsSchema = z.object({
  workdays: z.array(z.number().int().min(0).max(6)).min(1).default([1, 2, 3, 4, 5]),
  holidays: z.array(ISODate).default([]),
  theme: z.enum(['auto', 'light', 'dark']).default('auto'),
  showColorBars: z.boolean().default(true),
  staleDays: Thresholds.default({ warn: 1, alert: 2 }),
  statusDays: Thresholds.default({ warn: 5, alert: 10 }),
  archiveDoneAfterDays: z.number().int().positive().default(7),
  tracker: TrackerSettingsSchema.default(DEFAULT_TRACKER_SETTINGS),
  updatedAt: ISOTime,
});

export const BoardDataSchema = z.object({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  projects: z.array(ProjectSchema),
  settings: SettingsSchema,
});

export type PastelKey = z.infer<typeof PastelKeySchema>;
export type StatusEntry = z.infer<typeof StatusEntrySchema>;
export type Item = z.infer<typeof ItemSchema>;
export type ItemKind = Item['kind'];
export type Project = z.infer<typeof ProjectSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type TrackerLink = z.infer<typeof TrackerLinkSchema>;
export type TrackerCache = z.infer<typeof TrackerCacheSchema>;
export type TrackerTone = TrackerCache['status'];
export type TrackerSettings = z.infer<typeof TrackerSettingsSchema>;
export type BoardData = z.infer<typeof BoardDataSchema>;

export function defaultSettings(now: string): Settings {
  return SettingsSchema.parse({ updatedAt: now });
}

export function emptyBoard(now: string): BoardData {
  return { schemaVersion: CURRENT_SCHEMA_VERSION, projects: [], settings: defaultSettings(now) };
}

export type ParseResult =
  | { kind: 'ok'; data: BoardData }
  | { kind: 'empty' }
  | { kind: 'error'; message: string };

/** Migrations from version N to N+1, keyed by N. Version 1 is the first schema. */
type Migration = (data: Record<string, unknown>) => Record<string, unknown>;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** v1 → v2: every project starts unlinked, on a link clock that starts at its creation (D-108). */
export const migrateV1: Migration = (data) => ({
  ...data,
  projects: Array.isArray(data.projects)
    ? data.projects.map((p: unknown) => (isRecord(p) ? { tracker: null, trackerUpdatedAt: p.createdAt, ...p } : p))
    : data.projects,
});

const MIGRATIONS: Record<number, Migration> = { 1: migrateV1 };

/** Runs migrations from `from` up to `to`, one version at a time. */
export function migrate(
  data: Record<string, unknown>,
  from: number,
  to: number,
  migrations: Record<number, Migration> = MIGRATIONS,
): { ok: true; data: Record<string, unknown> } | { ok: false; message: string } {
  let out = data;
  for (let v = from; v < to; v++) {
    const step = migrations[v];
    if (!step) return { ok: false, message: `No migration from schema v${v}.` };
    out = { ...step(out), schemaVersion: v + 1 };
  }
  return { ok: true, data: out };
}

/** Validates (and migrates) untrusted data. Never throws; `{}` or nullish means "not initialized yet" (D-41). */
export function parseBoard(
  raw: unknown,
  currentVersion: number = CURRENT_SCHEMA_VERSION,
  migrations: Record<number, Migration> = MIGRATIONS,
): ParseResult {
  if (raw === null || raw === undefined) return { kind: 'empty' };
  if (!isRecord(raw)) return { kind: 'error', message: 'Data is not an object.' };
  if (Object.keys(raw).length === 0) return { kind: 'empty' };

  const version = raw.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { kind: 'error', message: 'Missing or invalid schemaVersion.' };
  }
  if (version > currentVersion) {
    return { kind: 'error', message: `Data uses schema v${version}; this app supports up to v${currentVersion}.` };
  }

  const migrated = migrate(raw, version, currentVersion, migrations);
  if (!migrated.ok) return { kind: 'error', message: migrated.message };

  const result = BoardDataSchema.safeParse(migrated.data);
  if (!result.success) return { kind: 'error', message: `Invalid data:\n${z.prettifyError(result.error)}` };
  return { kind: 'ok', data: result.data };
}
