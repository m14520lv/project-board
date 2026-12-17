import * as z from 'zod/mini';

/**
 * SPEC §3 data model, with StatusEntry.updatedAt/deletedAt and Settings.updatedAt (D-06) and no deviceName (D-07).
 * v2 adds linked tracker items (§17, D-108). v3 adds meeting keywords, the calendar snapshot, and assist settings (§18).
 * v4 folds `plannedFor` into `due`, so an item has one date (D-128). v5 adds `Item.repeat`, recurring items (§5.7).
 * v6 adds `Project.notes`, a card's notes (§5.8).
 */
export const CURRENT_SCHEMA_VERSION = 6;

const ISODate = z.iso.date();
const ISOTime = z.iso.datetime({ offset: true });
const NonEmpty = z.string().check(z.minLength(1));
const PositiveInt = z.int().check(z.positive());

export const PASTEL_KEYS = ['clay', 'peach', 'butter', 'sage', 'mint', 'sky', 'lavender', 'rose', 'stone'] as const;
export const PastelKeySchema = z.enum(PASTEL_KEYS);

export const StatusEntrySchema = z.object({
  id: NonEmpty,
  text: z.string(),
  createdAt: ISOTime,
  updatedAt: ISOTime,
  archivedAt: z.optional(ISOTime),
  deletedAt: z.optional(ISOTime),
  /** Absent means 'local'. Imported entries come from the linked tracker item (§17.3). */
  source: z.optional(z.enum(['local', 'tracker'])),
  /** The tracker's update id, for imported entries. */
  externalId: z.optional(NonEmpty),
  externalVersion: z.optional(PositiveInt),
  /** Set once a local entry was posted to the linked item, with the id the tracker gave it. */
  sentAt: z.optional(ISOTime),
  sentExternalId: z.optional(NonEmpty),
  /** The linked item an imported or sent entry belongs to, so a later link never reads its updates as deleted (D-150). */
  externalItemId: z.optional(PositiveInt),
  /** Set while the linked item no longer has this imported or sent update; cleared if it comes back (D-150). */
  externalDeletedAt: z.optional(ISOTime),
});

export const TRACKER_TONES = ['on_track', 'at_risk', 'off_track', 'unknown'] as const;

/** Only https links are ever rendered as an href. */
const HttpsUrl = z.url({ protocol: /^https$/ });

export const TrackerCacheSchema = z.object({
  name: z.string(),
  status: z.enum(TRACKER_TONES),
  statusLabel: z.string(),
  dri: z.nullable(z.string()),
  shipDate: z.nullable(ISODate),
  latestUpdate: z.nullable(z.object({ id: NonEmpty, text: z.string(), createdAt: ISOTime })),
  fetchedAt: ISOTime,
});

export const TrackerLinkSchema = z.object({
  id: PositiveInt,
  orgId: PositiveInt,
  url: HttpsUrl,
  cached: TrackerCacheSchema,
});

const Weekday = z.int().check(z.minimum(0), z.maximum(6));

/**
 * How a check item repeats (§5.7): every workday (the board's own, holidays skipped), weekly on chosen weekdays
 * (0 = Sunday), every 2 weeks from its date, or monthly on a day of the month (the last day in shorter months).
 */
export const RepeatSchema = z.union([
  z.object({ every: z.literal('workday') }),
  z.object({ every: z.literal('week'), days: z.array(Weekday).check(z.minLength(1), z.maxLength(7)) }),
  z.object({ every: z.literal('2weeks') }),
  z.object({ every: z.literal('month'), day: z.int().check(z.minimum(1), z.maximum(31)) }),
]);

export const ItemSchema = z.object({
  id: NonEmpty,
  kind: z.enum(['check', 'bullet', 'text']),
  text: z.string(),
  indent: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  order: z.number(),
  done: z.boolean(),
  doneAt: z.nullable(ISOTime),
  /** The item's one date: the day it gets done. The plan derives from it (§6, D-128). */
  due: z.nullable(ISODate),
  /** Retired in v4: always null, kept so older data and merges still parse (D-128). */
  plannedFor: z.nullable(ISODate),
  /** Retired in v4: always false (D-128). */
  autoPlanDismissed: z.boolean(),
  priority: z.nullable(PositiveInt),
  /** Check items only, always with a date. Checking it off adds the next occurrence as its own item (§5.7). */
  repeat: z._default(z.nullable(RepeatSchema), null),
  createdAt: ISOTime,
  updatedAt: ISOTime,
  deletedAt: z.optional(ISOTime),
});

export const NOTE_SOURCES = ['voice', 'manual'] as const;
export const MAX_NOTE_LENGTH = 2000;

/** A note on a card (§5.8): plain text, said by voice or typed. Merges by id like items. */
export const NoteSchema = z.object({
  id: NonEmpty,
  text: z.string().check(z.maxLength(MAX_NOTE_LENGTH)),
  /** A source this client doesn't know (from a newer one) reads as typed. */
  source: z.catch(z.enum(NOTE_SOURCES), 'manual'),
  createdAt: ISOTime,
  updatedAt: ISOTime,
  deletedAt: z.optional(ISOTime),
});

export const ProjectSchema = z.object({
  id: NonEmpty,
  title: z.string(),
  color: z.nullable(PastelKeySchema),
  order: z.number(),
  collapsed: z.boolean(),
  archivedAt: z.nullable(ISOTime),
  lastTouchedAt: ISOTime,
  status: z.object({
    current: z.nullable(StatusEntrySchema),
    history: z.array(StatusEntrySchema),
  }),
  items: z.array(ItemSchema),
  /** The linked tracker item. It merges on its own clock, so a background refresh never beats a title edit (D-109). */
  tracker: z.nullable(TrackerLinkSchema),
  trackerUpdatedAt: ISOTime,
  /** Extra words that match calendar events to this project, beyond its title (§18.2). */
  keywords: z.array(z.string().check(z.minLength(1), z.maxLength(40))).check(z.maxLength(12)),
  notes: z._default(z.array(NoteSchema), []),
  createdAt: ISOTime,
  updatedAt: ISOTime,
  deletedAt: z.optional(ISOTime),
});

/** The bridge names itself at pairing, so the app stays generic (D-108). */
export const TrackerSettingsSchema = z.object({
  name: z.string().check(z.minLength(1), z.maxLength(40)),
  label: z.string().check(z.minLength(1), z.maxLength(8)),
  /** Retired (D-143): posting always asks first. Read as false from any board, and still written, so older apps parse it. */
  autoPost: z.catch(z.literal(false), false),
});

export const DEFAULT_TRACKER_SETTINGS = { name: 'Tracker', label: 'Tracker', autoPost: false } as const;

export const SUGGESTION_KINDS = ['prep', 'followup', 'chat', 'overload', 'status', 'digest', 'match'] as const;
export const SuggestionKindSchema = z.enum(SUGGESTION_KINDS);
const isSuggestionKind = (k: string): k is SuggestionKind => (SUGGESTION_KINDS as readonly string[]).includes(k);

/** §18.4: on by default, quiet, and mutable per kind or for a while. Dismissals expire, so the map stays small. */
export const SuggestionSettingsSchema = z.object({
  enabled: z.boolean(),
  /** Kinds this client doesn't know (from a newer one) are dropped rather than failing the board (D-141). */
  off: z.pipe(
    z.array(z.string()),
    z.transform((list: string[]) => list.filter(isSuggestionKind)),
  ),
  mutedUntil: z.nullable(ISOTime),
  dismissed: z.record(z.string().check(z.minLength(1), z.maxLength(120)), ISOTime),
});

export const defaultSuggestionSettings = (): SuggestionSettings => ({ enabled: true, off: [], mutedUntil: null, dismissed: {} });

/** One calendar event as the bridge hands it over: no attendee names, links, descriptions, or locations (D-119). */
export const CalendarEventSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(200)),
  title: z.string().check(z.maxLength(200)),
  start: ISOTime,
  end: ISOTime,
  allDay: z.boolean(),
  attendees: z.int().check(z.minimum(0)),
  response: z.nullable(z.enum(['accepted', 'tentative', 'declined', 'needsAction'])),
  recurring: z.boolean(),
});

export const CalendarSnapshotSchema = z.object({
  events: z.array(CalendarEventSchema).check(z.maxLength(500)),
  fetchedAt: ISOTime,
});

const Thresholds = z.object({ warn: PositiveInt, alert: PositiveInt });

export const SettingsSchema = z.object({
  workdays: z._default(z.array(z.int().check(z.minimum(0), z.maximum(6))).check(z.minLength(1)), [1, 2, 3, 4, 5]),
  holidays: z._default(z.array(ISODate), []),
  theme: z._default(z.enum(['auto', 'light', 'dark']), 'auto'),
  showColorBars: z._default(z.boolean(), true),
  staleDays: z._default(Thresholds, { warn: 1, alert: 2 }),
  statusDays: z._default(Thresholds, { warn: 5, alert: 10 }),
  archiveDoneAfterDays: z._default(PositiveInt, 7),
  tracker: z._default(TrackerSettingsSchema, DEFAULT_TRACKER_SETTINGS),
  suggestions: z._default(SuggestionSettingsSchema, defaultSuggestionSettings),
  /** Read meetings through the bridge (§18.2). */
  calendar: z._default(z.boolean(), true),
  /** Offer AI actions through the bridge (§18.5). */
  ai: z._default(z.boolean(), true),
  /** Suggest to-dos from my own chat messages through the bridge (§18.9). Opt-in. */
  chat: z._default(z.boolean(), false),
  /** The first-run setup was finished or skipped (§19). Syncs, so a second device on the same data skips it. */
  setupDone: z._default(z.boolean(), false),
  updatedAt: ISOTime,
});

export const BoardDataSchema = z.object({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  projects: z.array(ProjectSchema),
  settings: SettingsSchema,
  /** The last calendar read, shared so other devices can show meetings too. The newest read wins a merge. */
  calendar: z._default(z.nullable(CalendarSnapshotSchema), null),
});

export type PastelKey = z.infer<typeof PastelKeySchema>;
export type StatusEntry = z.infer<typeof StatusEntrySchema>;
export type Item = z.infer<typeof ItemSchema>;
export type Note = z.infer<typeof NoteSchema>;
export type NoteSource = Note['source'];
export type ItemKind = Item['kind'];
export type Repeat = z.infer<typeof RepeatSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type TrackerLink = z.infer<typeof TrackerLinkSchema>;
export type TrackerCache = z.infer<typeof TrackerCacheSchema>;
export type TrackerTone = TrackerCache['status'];
export type TrackerSettings = z.infer<typeof TrackerSettingsSchema>;
export type BoardData = z.infer<typeof BoardDataSchema>;
export type SuggestionKind = z.infer<typeof SuggestionKindSchema>;
export type SuggestionSettings = z.infer<typeof SuggestionSettingsSchema>;
export type CalendarEvent = z.infer<typeof CalendarEventSchema>;
export type CalendarSnapshot = z.infer<typeof CalendarSnapshotSchema>;

export function defaultSettings(now: string): Settings {
  return SettingsSchema.parse({ updatedAt: now });
}

export function emptyBoard(now: string): BoardData {
  return { schemaVersion: CURRENT_SCHEMA_VERSION, projects: [], settings: defaultSettings(now), calendar: null };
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

/** v2 → v3: no project has meeting keywords yet. Settings and the calendar snapshot take their defaults. */
export const migrateV2: Migration = (data) => ({
  ...data,
  projects: Array.isArray(data.projects) ? data.projects.map((p: unknown) => (isRecord(p) ? { keywords: [], ...p } : p)) : data.projects,
});

/** v3 → v4: the do-day wins, so a set `plannedFor` becomes the date. Dismissed items keep their date and plan again (D-128). */
export const migrateV3: Migration = (data) => ({
  ...data,
  projects: Array.isArray(data.projects)
    ? data.projects.map((p: unknown) =>
        isRecord(p) && Array.isArray(p.items)
          ? {
              ...p,
              items: p.items.map((i: unknown) =>
                isRecord(i) ? { ...i, due: i.plannedFor ?? i.due, plannedFor: null, autoPlanDismissed: false } : i,
              ),
            }
          : p,
      )
    : data.projects,
});

/**
 * v4 → v5: no item repeats yet. The bump itself matters: an app before v5 would drop `repeat` when it saved, so it
 * refuses a v5 board instead (D-179).
 */
export const migrateV4: Migration = (data) => ({
  ...data,
  projects: Array.isArray(data.projects)
    ? data.projects.map((p: unknown) =>
        isRecord(p) && Array.isArray(p.items) ? { ...p, items: p.items.map((i: unknown) => (isRecord(i) ? { repeat: null, ...i } : i)) } : p,
      )
    : data.projects,
});

/** v5 → v6: no card has notes yet. Bumped for the same reason as v5: an older app would drop them when it saved. */
export const migrateV5: Migration = (data) => ({
  ...data,
  projects: Array.isArray(data.projects) ? data.projects.map((p: unknown) => (isRecord(p) ? { notes: [], ...p } : p)) : data.projects,
});

const MIGRATIONS: Record<number, Migration> = { 1: migrateV1, 2: migrateV2, 3: migrateV3, 4: migrateV4, 5: migrateV5 };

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
