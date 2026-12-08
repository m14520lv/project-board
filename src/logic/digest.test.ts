import { describe, expect, it } from 'vitest';
import { d, makeBoard, makeEvent, makeItem, makeProject, MON_FRI } from '../test/factories';
import { digestRequest, digestText, weeklyDigest } from './digest';
import { planContext } from './plan';
import type { BoardData } from './schema';

// Fri Dec 4 2026, 3 pm. The week started Mon Nov 30.
const NOW = d(2026, 12, 4, 15, 0);
const ctx = planContext(NOW, MON_FRI);
const done = (id: string, text: string, day: number, h = 9) => makeItem({ id, text, done: true, doneAt: d(2026, 12, day, h).toISOString() });

const board: BoardData = {
  ...makeBoard([
    makeProject({
      id: 'a',
      title: 'Spring launch',
      createdAt: '2026-11-01T17:00:00.000Z',
      items: [
        done('2', 'Second', 3),
        done('1', 'First', 1),
        makeItem({ id: 'old', text: 'Last week', done: true, doneAt: d(2026, 11, 27).toISOString() }),
        makeItem({ id: 'late', plannedFor: '2026-12-03' }),
        makeItem({ id: 'gone', done: true, doneAt: NOW.toISOString(), deletedAt: NOW.toISOString() }),
        makeItem({ id: 'future', done: true, doneAt: d(2026, 12, 4, 16).toISOString() }),
      ],
    }),
    makeProject({ id: 'b', title: '', createdAt: NOW.toISOString(), items: [done('3', '', 2)] }),
    makeProject({ id: 'c', title: 'Quiet', createdAt: NOW.toISOString() }),
    makeProject({ id: 'd', title: '', createdAt: '2026-11-01T17:00:00.000Z' }),
  ]),
  calendar: {
    events: [
      makeEvent(d(2026, 12, 1, 10), 60),
      makeEvent(d(2026, 12, 3, 10), 30, { id: 'e2' }),
      makeEvent(d(2026, 12, 4, 16), 30, { id: 'later' }),
      makeEvent(d(2026, 11, 27, 10), 30, { id: 'lastweek' }),
    ],
    fetchedAt: NOW.toISOString(),
  },
};

describe('weeklyDigest (§18.8)', () => {
  it('collects the week’s done items by project, oldest first', () => {
    expect(weeklyDigest(board, ctx)).toEqual({
      weekOf: '2026-11-30',
      projects: [
        { id: 'a', title: 'Spring launch', done: ['First', 'Second'] },
        { id: 'b', title: 'Untitled', done: ['Untitled item'] },
      ],
      total: 3,
      carried: 1,
      meetingMinutes: 90,
      statusesDue: ['Spring launch', 'Untitled'],
    });
  });

  it('asks the model for a short recap of the done items only', () => {
    const r = digestRequest(weeklyDigest(board, ctx));
    expect(JSON.parse(r.user)).toEqual({ projects: [{ title: 'Spring launch', done: ['First', 'Second'] }, { title: 'Untitled', done: ['Untitled item'] }] });
    expect(r.system).toContain('{"summary":string}');
  });

  it('reads as plain text for copying', () => {
    const dg = weeklyDigest(board, ctx);
    expect(digestText(dg, 'A good week.')).toBe(
      [
        'Week of 2026-11-30: 3 done',
        '',
        'A good week.',
        '',
        'Spring launch',
        '- First',
        '- Second',
        '',
        'Untitled',
        '- Untitled item',
        '',
        '1 overdue item carries into next week.',
        'Status due: Spring launch, Untitled.',
      ].join('\n'),
    );
    expect(digestText({ ...dg, projects: [], total: 0, carried: 2, statusesDue: [] }, null)).toBe('Week of 2026-11-30: 0 done\n\n2 overdue items carry into next week.');
    expect(digestText({ ...dg, projects: [], total: 0, carried: 0, statusesDue: [] }, null)).toBe('Week of 2026-11-30: 0 done');
  });
});
