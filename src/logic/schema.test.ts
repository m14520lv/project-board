import { describe, expect, it } from 'vitest';
import { makeBoard, makeItem, makeProject, makeStatus, T0 } from '../test/factories';
import { CURRENT_SCHEMA_VERSION, defaultSettings, emptyBoard, migrate, migrateV1, migrateV2, migrateV3, migrateV4, migrateV5, parseBoard } from './schema';

describe('parseBoard', () => {
  it('treats nullish and {} as not initialized (D-41)', () => {
    expect(parseBoard(null)).toEqual({ kind: 'empty' });
    expect(parseBoard(undefined)).toEqual({ kind: 'empty' });
    expect(parseBoard({})).toEqual({ kind: 'empty' });
  });

  it('accepts a valid board, round-tripped through JSON', () => {
    const board = makeBoard([
      makeProject({
        color: 'sage',
        status: { current: makeStatus(), history: [makeStatus({ id: 's0', archivedAt: T0 })] },
        items: [makeItem(), makeItem({ id: 'i2', kind: 'bullet', indent: 2, due: '2026-12-04', priority: 1 })],
      }),
    ]);
    const result = parseBoard(JSON.parse(JSON.stringify(board)));
    expect(result).toEqual({ kind: 'ok', data: board });
  });

  it('fills settings defaults', () => {
    expect(defaultSettings(T0)).toEqual({
      workdays: [1, 2, 3, 4, 5],
      holidays: [],
      theme: 'auto',
      showColorBars: true,
      staleDays: { warn: 1, alert: 2 },
      statusDays: { warn: 5, alert: 10 },
      archiveDoneAfterDays: 7,
      tracker: { name: 'Tracker', label: 'Tracker', autoPost: false },
      suggestions: { enabled: true, off: [], mutedUntil: null, dismissed: {} },
      calendar: true,
      ai: true,
      chat: false,
      setupDone: false,
      updatedAt: T0,
    });
    expect(emptyBoard(T0)).toMatchObject({ schemaVersion: CURRENT_SCHEMA_VERSION, projects: [], calendar: null });
  });

  it('rejects non-objects without throwing', () => {
    for (const raw of ['x', 3, true, []]) expect(parseBoard(raw)).toMatchObject({ kind: 'error', message: 'Data is not an object.' });
  });

  it('rejects missing, invalid and future schema versions', () => {
    expect(parseBoard({ projects: [] })).toMatchObject({ kind: 'error', message: 'Missing or invalid schemaVersion.' });
    expect(parseBoard({ schemaVersion: 0 })).toMatchObject({ kind: 'error' });
    expect(parseBoard({ schemaVersion: 1.5 })).toMatchObject({ kind: 'error' });
    expect(parseBoard({ schemaVersion: '1' })).toMatchObject({ kind: 'error' });
    expect(parseBoard({ schemaVersion: 99 })).toMatchObject({ kind: 'error', message: expect.stringContaining('v99') });
  });

  it('reports where malformed data fails', () => {
    const bad = makeBoard([makeProject({ color: 'neon' as never })]);
    const r = parseBoard(JSON.parse(JSON.stringify(bad)));
    expect(r.kind).toBe('error');
    expect(r.kind === 'error' && r.message).toContain('color');

    const noProjects = parseBoard({ schemaVersion: 1, settings: defaultSettings(T0) });
    expect(noProjects.kind === 'error' && noProjects.message).toContain('projects');

    const badItem = makeBoard([makeProject({ items: [makeItem({ indent: 3 as never })] })]);
    expect(parseBoard(JSON.parse(JSON.stringify(badItem))).kind).toBe('error');
  });

  it('strips unknown keys', () => {
    const r = parseBoard({ ...makeBoard(), extra: 1 });
    expect(r.kind === 'ok' && 'extra' in r.data).toBe(false);
  });
});

describe('migrate', () => {
  it('runs each step in order and stamps the version', () => {
    const steps = {
      1: (x: Record<string, unknown>) => ({ ...x, a: 1 }),
      2: (x: Record<string, unknown>) => ({ ...x, b: (x.a as number) + 1 }),
    };
    expect(migrate({ schemaVersion: 1 }, 1, 3, steps)).toEqual({ ok: true, data: { schemaVersion: 3, a: 1, b: 2 } });
  });

  it('is a no-op at the current version', () => {
    expect(migrate({ schemaVersion: 1 }, 1, 1)).toEqual({ ok: true, data: { schemaVersion: 1 } });
  });

  it('fails when a step is missing', () => {
    expect(migrate({ schemaVersion: 1 }, 1, 2, {})).toEqual({ ok: false, message: 'No migration from schema v1.' });
  });

  it('surfaces a missing migration step from parseBoard', () => {
    expect(parseBoard({ schemaVersion: 1 }, 2, {})).toEqual({ kind: 'error', message: 'No migration from schema v1.' });
  });
});

describe('retired auto-post (D-143)', () => {
  it('reads every board as auto-post off, and still writes the field for older apps', () => {
    const on = { ...emptyBoard(T0), settings: { ...defaultSettings(T0), tracker: { name: 'WT', label: 'WT', autoPost: true } } };
    const r = parseBoard(JSON.parse(JSON.stringify(on)));
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.settings.tracker).toEqual({ name: 'WT', label: 'WT', autoPost: false });
    const { autoPost: _a, ...without } = on.settings.tracker;
    const r2 = parseBoard(JSON.parse(JSON.stringify({ ...on, settings: { ...on.settings, tracker: without } })));
    expect(r2.kind === 'ok' && r2.data.settings.tracker.autoPost).toBe(false);
  });
});

describe('v1 → v2 (D-108)', () => {
  const v1Project = () => {
    const { tracker: _t, trackerUpdatedAt: _u, keywords: _k, ...rest } = makeProject({ createdAt: '2026-11-01T00:00:00.000Z' });
    return rest;
  };

  it('adds an empty link on a clock that starts at creation, and v1 status entries stay local', () => {
    const v1 = { schemaVersion: 1, projects: [{ ...v1Project(), status: { current: makeStatus(), history: [] } }], settings: { updatedAt: T0 } };
    const r = parseBoard(JSON.parse(JSON.stringify(v1)));
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(r.data.projects[0]).toMatchObject({ tracker: null, trackerUpdatedAt: '2026-11-01T00:00:00.000Z', keywords: [] });
    expect(r.data.projects[0]!.status.current!.source).toBeUndefined();
    expect(r.data.settings.tracker).toEqual({ name: 'Tracker', label: 'Tracker', autoPost: false });
  });

  it('keeps fields that are already there and tolerates odd shapes', () => {
    expect(migrateV1({ projects: [{ tracker: 'x', trackerUpdatedAt: 'y' }, 3] })).toEqual({ projects: [{ tracker: 'x', trackerUpdatedAt: 'y' }, 3] });
    expect(migrateV1({ projects: 'nope' })).toEqual({ projects: 'nope' });
  });
});

describe('v2 → v3 (§18)', () => {
  it('adds empty meeting keywords, assist defaults, and no calendar snapshot', () => {
    const { keywords: _k, ...v2Project } = makeProject();
    const r = parseBoard(JSON.parse(JSON.stringify({ schemaVersion: 2, projects: [v2Project], settings: { updatedAt: T0 } })));
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(r.data.projects[0]!.keywords).toEqual([]);
    expect(r.data.calendar).toBeNull();
    expect(r.data.settings).toMatchObject({ calendar: true, ai: true, suggestions: { enabled: true, off: [] } });
  });

  it('leaves chat to-dos off for boards saved before them, and drops suggestion kinds it doesn’t know (D-141)', () => {
    const settings = { updatedAt: T0, suggestions: { enabled: true, off: ['chat', 'from-a-newer-app', 'prep'], mutedUntil: null, dismissed: {} } };
    const r = parseBoard(JSON.parse(JSON.stringify({ ...emptyBoard(T0), settings })));
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.settings.chat).toBe(false);
    expect(r.data.settings.suggestions.off).toEqual(['chat', 'prep']);
  });

  it('keeps keywords that are already there and tolerates odd shapes', () => {
    expect(migrateV2({ projects: [{ keywords: ['x'] }, 3] })).toEqual({ projects: [{ keywords: ['x'] }, 3] });
    expect(migrateV2({ projects: 'nope' })).toEqual({ projects: 'nope' });
  });

  it('round-trips a calendar snapshot and rejects a bad event', () => {
    const event = { id: 'e1', title: 'Sync', start: T0, end: T0, allDay: false, attendees: 3, response: 'accepted', recurring: true };
    const board = { ...makeBoard([]), calendar: { events: [event], fetchedAt: T0 } };
    expect(parseBoard(JSON.parse(JSON.stringify(board)))).toMatchObject({ kind: 'ok', data: { calendar: { events: [event] } } });
    const bad = { ...board, calendar: { events: [{ ...event, attendees: -1 }], fetchedAt: T0 } };
    expect(parseBoard(bad).kind).toBe('error');
  });
});

describe('v3 → v4 (D-128)', () => {
  const v3 = (items: object[]) => ({ ...makeBoard([makeProject({ items: [] })]), schemaVersion: 3, projects: [{ ...makeProject(), items }] });

  it('folds plannedFor into due (the do-day wins) and keeps dismissed items dated', () => {
    const items = [
      makeItem({ id: 'p', plannedFor: '2026-12-03', due: '2026-12-10' }),
      makeItem({ id: 'o', plannedFor: '2026-12-03' }),
      makeItem({ id: 'd', due: '2026-12-02', autoPlanDismissed: true }),
      makeItem({ id: 'n' }),
    ];
    const r = parseBoard(JSON.parse(JSON.stringify(v3(items))));
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(r.data.projects[0]!.items.map((i) => [i.id, i.due, i.plannedFor, i.autoPlanDismissed])).toEqual([
      ['p', '2026-12-03', null, false],
      ['o', '2026-12-03', null, false],
      ['d', '2026-12-02', null, false],
      ['n', null, null, false],
    ]);
  });

  it('tolerates odd shapes', () => {
    expect(migrateV3({ projects: 'nope' })).toEqual({ projects: 'nope' });
    expect(migrateV3({ projects: [3, { items: 'x' }, { items: [7] }] })).toEqual({ projects: [3, { items: 'x' }, { items: [7] }] });
  });
});

describe('v4 → v5: recurring items (§5.7)', () => {
  const { repeat: _r, ...plain } = makeItem({ id: 'a' });
  const v4 = (items: object[]) => ({ ...makeBoard(), schemaVersion: 4, projects: [{ ...makeProject(), items }] });

  it('starts every item without a repeat', () => {
    const r = parseBoard(JSON.parse(JSON.stringify(v4([plain]))));
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(r.data.projects[0]!.items[0]!.repeat).toBeNull();
  });

  it('reads each rule and rejects malformed ones', () => {
    const rules = [{ every: 'workday' }, { every: 'week', days: [1, 4] }, { every: '2weeks' }, { every: 'month', day: 31 }];
    const board = { ...makeBoard([makeProject({ items: [] })]), projects: [{ ...makeProject(), items: rules.map((repeat, n) => ({ ...plain, id: `r${n}`, repeat })) }] };
    const ok = parseBoard(JSON.parse(JSON.stringify(board)));
    expect(ok.kind === 'ok' && ok.data.projects[0]!.items.map((i) => i.repeat)).toEqual(rules);
    for (const bad of [{ every: 'week', days: [] }, { every: 'week', days: [7] }, { every: 'month', day: 0 }, { every: 'yearly' }]) {
      const b = { ...board, projects: [{ ...makeProject(), items: [{ ...plain, repeat: bad }] }] };
      expect(parseBoard(JSON.parse(JSON.stringify(b))).kind).toBe('error');
    }
  });

  it('an app before v5 would refuse this board rather than drop the rules', () => {
    expect(parseBoard({ ...makeBoard(), schemaVersion: 5 }, 4)).toMatchObject({ kind: 'error', message: expect.stringContaining('v5') });
  });

  it('tolerates odd shapes', () => {
    expect(migrateV4({ projects: 'nope' })).toEqual({ projects: 'nope' });
    expect(migrateV4({ projects: [3, { items: 'x' }, { items: [7, { repeat: { every: 'workday' } }] }] })).toEqual({
      projects: [3, { items: 'x' }, { items: [7, { repeat: { every: 'workday' } }] }],
    });
  });
});

describe('v5 → v6: notes on cards (§5.8)', () => {
  const { notes: _n, ...plain } = makeProject({ id: 'p' });
  const v5 = (projects: object[]) => ({ ...makeBoard(), schemaVersion: 5, projects });
  const note = { id: 'n1', text: 'Copy is approved', source: 'voice', createdAt: T0, updatedAt: T0 };

  it('starts every card without notes', () => {
    const r = parseBoard(JSON.parse(JSON.stringify(v5([plain]))));
    expect(r.kind === 'ok' && r.data.schemaVersion).toBe(6);
    expect(r.kind === 'ok' && r.data.projects[0]!.notes).toEqual([]);
  });

  it('reads notes, takes an unknown source as typed, and rejects malformed ones', () => {
    const board = { ...makeBoard(), projects: [{ ...plain, notes: [note, { ...note, id: 'n2', source: 'telepathy' }] }] };
    const ok = parseBoard(JSON.parse(JSON.stringify(board)));
    expect(ok.kind === 'ok' && ok.data.projects[0]!.notes.map((n) => n.source)).toEqual(['voice', 'manual']);
    for (const bad of [{ ...note, id: '' }, { ...note, text: 'x'.repeat(2001) }, { ...note, createdAt: 'soon' }]) {
      expect(parseBoard(JSON.parse(JSON.stringify({ ...board, projects: [{ ...plain, notes: [bad] }] }))).kind).toBe('error');
    }
  });

  it('an app before v6 would refuse this board rather than drop the notes', () => {
    expect(parseBoard({ ...makeBoard(), schemaVersion: 6 }, 5)).toMatchObject({ kind: 'error', message: expect.stringContaining('v6') });
  });

  it('keeps notes that are already there and tolerates odd shapes', () => {
    expect(migrateV5({ projects: 'nope' })).toEqual({ projects: 'nope' });
    expect(migrateV5({ projects: [3, { notes: [note] }, {}] })).toEqual({ projects: [3, { notes: [note] }, { notes: [] }] });
  });
});

describe('tracker link', () => {
  const link = {
    id: 2062,
    orgId: 4242,
    url: 'https://tracker.example.com/items/2062',
    cached: { name: 'n', status: 'on_track', statusLabel: 'On Track', dri: null, shipDate: null, latestUpdate: null, fetchedAt: T0 },
  };

  it('round-trips a linked project with imported and sent entries', () => {
    const board = makeBoard([
      makeProject({
        tracker: link as never,
        status: {
          current: makeStatus({ id: 'trk-u1', source: 'tracker', externalId: 'u1', externalVersion: 2 }),
          history: [makeStatus({ id: 's0', archivedAt: T0, sentAt: T0, sentExternalId: 'u0' })],
        },
      }),
    ]);
    expect(parseBoard(JSON.parse(JSON.stringify(board)))).toEqual({ kind: 'ok', data: board });
  });

  it('accepts only https links, so nothing else is ever rendered as an href', () => {
    for (const url of ['javascript:alert(1)', 'http://tracker.example.com/1', 'data:text/html,x', 'not a url']) {
      const board = makeBoard([makeProject({ tracker: { ...link, url } as never })]);
      expect(parseBoard(JSON.parse(JSON.stringify(board))).kind, url).toBe('error');
    }
  });
});
