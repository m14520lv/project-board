import { addDays, startOfDay, subMinutes } from 'date-fns';
import { toISODate } from '../logic/format';
import {
  CURRENT_SCHEMA_VERSION,
  defaultSettings,
  type BoardData,
  type CalendarEvent,
  type Item,
  type PastelKey,
  type Project,
  type StatusEntry,
} from '../logic/schema';
import { nextWorkday, toLocalDay, workdayNAgo } from '../logic/workdays';

/**
 * Fake demo board (D-42), built relative to `now` so it always shows the hard cases:
 * varied lengths, stale 1d and 3d, an overdue status, a collapsed card, a wrapping title, and truncating status text.
 * M4–M5 add ADDRESS items (one numbered), numbered plus unnumbered Today items, a Tomorrow item, and soon and later dates
 * that show as chips in the pill slot (D-128, D-129).
 */
export function demoBoard(now: Date): BoardData {
  // §17: the demo shows one linked card with cached data only; it never talks to a bridge. All of it is made up.
  const settings = { ...defaultSettings(now.toISOString()), tracker: { name: 'Work tracker', label: 'WT', autoPost: false as const } };
  const today = toISODate(now);
  const tomorrow = nextWorkday(now, settings);

  /** Earlier today, but never before midnight, so "fresh" projects stay fresh at any hour. */
  const minutesAgo = (m: number) => {
    const t = subMinutes(now, m);
    const floor = startOfDay(now);
    return (t < floor ? floor : t).toISOString();
  };
  const workdaysAgo = (n: number, hour = 16) => {
    const day = workdayNAgo(n, now, settings);
    day.setHours(hour, 0, 0, 0);
    return day.toISOString();
  };
  const daysAgo = (n: number) => addDays(now, -n).toISOString();
  const lastWorkday = toISODate(workdayNAgo(1, now, settings));

  let seq = 0;
  const item = (text: string, over: Partial<Item> = {}): Item => {
    seq += 1;
    return {
      id: `demo-i${seq}`,
      kind: 'check',
      text,
      indent: 0,
      order: seq,
      done: false,
      doneAt: null,
      due: null,
      plannedFor: null,
      autoPlanDismissed: false,
      priority: null,
      repeat: null,
      createdAt: daysAgo(14),
      updatedAt: daysAgo(14),
      ...over,
    };
  };
  const done = (text: string, doneAt: string, over: Partial<Item> = {}) => item(text, { done: true, doneAt, updatedAt: doneAt, ...over });
  const status = (id: string, text: string, createdAt: string, archivedAt?: string): StatusEntry => ({
    id,
    text,
    createdAt,
    updatedAt: archivedAt ?? createdAt,
    ...(archivedAt ? { archivedAt } : {}),
  });

  let order = 0;
  const project = (
    id: string,
    title: string,
    color: PastelKey | null,
    lastTouchedAt: string,
    items: Item[],
    current: StatusEntry | null,
    history: StatusEntry[] = [],
    over: Partial<Project> = {},
  ): Project => ({
    id,
    title,
    color,
    order: order++,
    collapsed: false,
    archivedAt: null,
    lastTouchedAt,
    status: { current, history },
    items,
    tracker: null,
    trackerUpdatedAt: daysAgo(30),
    keywords: [],
    notes: [],
    createdAt: daysAgo(30),
    updatedAt: lastTouchedAt,
    ...over,
  });

  const projects: Project[] = [
    project(
      'demo-launch',
      'Spring launch',
      'clay',
      minutesAgo(12),
      [
        item('Finalize pricing page copy', { due: today, priority: 1 }),
        item('Review the onboarding emails with Sam', { due: today, priority: 2 }),
        item('Send the beta invite list to support', { due: tomorrow }),
        item('Draft the launch-day checklist', { due: toISODate(addDays(now, 9)) }),
        item('Press kit', { kind: 'bullet' }),
        item('Screenshots for the app store listing', { kind: 'bullet', indent: 1 }),
        done('Lock the launch date', minutesAgo(90)),
        done('Pick the hero illustration', daysAgo(2)),
        done('Kickoff with marketing', daysAgo(12)),
        done('Write the positioning doc', daysAgo(15)),
      ],
      status('demo-s1', 'On track for the 14th. Pricing copy is the last open question.', workdaysAgo(2)),
      [status('demo-s0', 'Scoping with marketing, launch date still moving.', workdaysAgo(8), workdaysAgo(2))],
      { keywords: ['pricing'] },
    ),
    project(
      'demo-site',
      'Website refresh: new pricing, onboarding flow, and the long-awaited docs search',
      'sky',
      workdaysAgo(1),
      [
        item('Audit every page that links to the old pricing table'),
        item('Prototype docs search with the new index'),
        done('Collect feedback from the last usability round', workdaysAgo(1, 11)),
      ],
      status(
        'demo-s2',
        'Design is signed off; engineering estimate comes back Friday and might push the docs search into next sprint.',
        workdaysAgo(3),
      ),
    ),
    project(
      'demo-vendor',
      'Vendor contract renewal',
      'butter',
      minutesAgo(140),
      [
        item('Chase legal for the redlines', { due: today }),
        item('Compare the two renewal quotes', { due: today }),
        item('Book a call with the account manager', { due: tomorrow }),
      ],
      status('demo-s3', 'Waiting on legal review before we can sign.', workdaysAgo(6)),
    ),
    project(
      'demo-hiring',
      'Hiring: design systems lead',
      'lavender',
      workdaysAgo(3),
      [
        item('Write the take-home brief'),
        item('Schedule panel interviews for the two finalists', { due: nextWorkday(toLocalDay(tomorrow), settings) }),
        item('Ask Priya to join the portfolio review', { kind: 'bullet' }),
      ],
      status('demo-s4', 'Two finalists. Panel interviews next week.', workdaysAgo(3)),
    ),
    project(
      'demo-offsite',
      'Team offsite',
      'mint',
      minutesAgo(200),
      [
        item('Confirm the venue deposit'),
        item('Collect dietary needs'),
        item('Plan the Thursday workshop'),
        item('Book the bus from the station'),
        done('Pick the dates', daysAgo(3)),
      ],
      status('demo-s5', 'Venue held for March 9–11.', workdaysAgo(1)),
      [],
      { collapsed: true },
    ),
    project(
      'demo-expenses',
      'Expense report',
      null,
      minutesAgo(30),
      [item('Upload the conference receipts', { createdAt: minutesAgo(30), updatedAt: minutesAgo(30) })],
      null,
      [],
      { createdAt: minutesAgo(35) },
    ),
    project(
      'demo-mobile',
      'Mobile app 2.4',
      'sage',
      minutesAgo(320),
      [
        item('Send the 2.4 build to the beta testers', { due: lastWorkday, priority: 3 }),
        item('Fix the crash on cold start (Android 15)', { due: today }),
        item('Answer the App Store review notes', { due: toISODate(workdayNAgo(2, now, settings)) }),
        item('Offline mode', { kind: 'bullet' }),
        item('Queue edits while offline', { indent: 1 }),
        item('Retry with backoff when the connection returns', { indent: 1 }),
        item('Release notes', { kind: 'text' }),
        done('Ship the 2.3.1 hotfix', daysAgo(1)),
        done('Update the crash reporter SDK', daysAgo(4)),
      ],
      { ...status('demo-s6', 'Beta is out to 200 testers. One crash left before we submit.', workdaysAgo(1)), sentAt: workdaysAgo(1), sentExternalId: 'demo-u2' },
      [
        {
          ...status('trk-demo-u1', 'This week:\n- Crash triage with QA\n- Beta build signed\n\nNext week:\n- Submit 2.4', workdaysAgo(4), workdaysAgo(1)),
          source: 'tracker',
          externalId: 'demo-u1',
          externalVersion: 1,
          externalItemId: 2062,
        },
        {
          ...status('demo-s5', 'Beta slips a week: the signing cert expired.', workdaysAgo(6), workdaysAgo(4)),
          sentAt: workdaysAgo(6),
          sentExternalId: 'demo-u0',
          externalItemId: 2062,
          externalDeletedAt: workdaysAgo(5),
        },
      ],
      {
        tracker: {
          id: 2062,
          orgId: 1,
          url: 'https://tracker.example.com/items/2062',
          cached: {
            name: 'Mobile app 2.4 release',
            status: 'at_risk',
            statusLabel: 'At Risk',
            dri: 'Alex Rivera',
            shipDate: toISODate(addDays(now, 4)),
            latestUpdate: { id: 'demo-u2', text: 'Beta is out to 200 testers. One crash left before we submit.', createdAt: workdaysAgo(1) },
            fetchedAt: minutesAgo(30),
          },
        },
      },
    ),
    project(
      'demo-reading',
      'Reading list',
      'stone',
      minutesAgo(410),
      [
        item('Shape Up, chapters 4–6', { kind: 'bullet' }),
        item('The Design of Everyday Things, revisit the chapter on feedback', { kind: 'bullet' }),
        item('Notes go in the shared doc, one paragraph per chapter.', { kind: 'text' }),
      ],
      status('demo-s7', 'Halfway through. No rush.', workdaysAgo(2)),
    ),
  ];

  // §18.2: a made-up day of meetings, so the demo shows Up next, matched meetings, and the day's load.
  const at = (dayOffset: number, hour: number, minute = 0) => {
    const d = addDays(startOfDay(now), dayOffset);
    d.setHours(hour, minute, 0, 0);
    return d.toISOString();
  };
  const meeting = (id: string, title: string, start: string, end: string, over: Partial<CalendarEvent> = {}): CalendarEvent => ({
    id,
    title,
    start,
    end,
    allDay: false,
    attendees: 4,
    response: 'accepted',
    recurring: false,
    ...over,
  });
  const nextDay = (() => {
    const d = new Date(`${tomorrow}T00:00:00`);
    return Math.round((d.getTime() - startOfDay(now).getTime()) / 86_400_000);
  })();
  const calendar = {
    fetchedAt: minutesAgo(5),
    events: [
      meeting('demo-e1', 'Team standup', at(0, 9), at(0, 9, 15), { recurring: true, attendees: 8 }),
      meeting('demo-e2', 'Pricing review', at(0, 11), at(0, 11, 45)),
      meeting('demo-e3', 'Vendor renewal call', at(0, 14), at(0, 14, 45), { attendees: 3 }),
      meeting('demo-e4', '1:1 with Sam', at(0, 16), at(0, 16, 30), { attendees: 2, recurring: true }),
      meeting('demo-e5', 'Mobile 2.4 go/no-go', at(nextDay, 10), at(nextDay, 10, 30), { attendees: 9 }),
      meeting('demo-e6', 'Design systems lead: panel', at(nextDay, 13), at(nextDay, 14), { attendees: 5 }),
    ],
  };

  return { schemaVersion: CURRENT_SCHEMA_VERSION, projects, settings, calendar };
}
