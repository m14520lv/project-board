import { emptyBoard, type BoardData, type CalendarEvent, type Item, type Project, type StatusEntry } from '../logic/schema';

export const T0 = '2026-12-02T17:30:00.000Z'; // Wed Dec 2 2026, 9:30 Pacific

export const MON_FRI = { workdays: [1, 2, 3, 4, 5], holidays: [] as string[] };

/** Local date at a given hour, for readable tests: d(2026, 12, 2) is Wed Dec 2. */
export function d(y: number, m: number, day: number, h = 9, min = 30): Date {
  return new Date(y, m - 1, day, h, min);
}

export function makeItem(over: Partial<Item> = {}): Item {
  return {
    id: 'i1',
    kind: 'check',
    text: 'Task',
    indent: 0,
    order: 0,
    done: false,
    doneAt: null,
    due: null,
    plannedFor: null,
    autoPlanDismissed: false,
    priority: null,
    repeat: null,
    createdAt: T0,
    updatedAt: T0,
    ...over,
  };
}

export function makeStatus(over: Partial<StatusEntry> = {}): StatusEntry {
  return { id: 's1', text: 'On track', createdAt: T0, updatedAt: T0, ...over };
}

export function makeProject(over: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    title: 'Project',
    color: null,
    order: 0,
    collapsed: false,
    archivedAt: null,
    lastTouchedAt: T0,
    status: { current: null, history: [] },
    items: [],
    tracker: null,
    trackerUpdatedAt: T0,
    keywords: [],
    notes: [],
    createdAt: T0,
    updatedAt: T0,
    ...over,
  };
}

/** A timed meeting from local Date objects. */
export function makeEvent(start: Date, minutes: number, over: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'e1',
    title: 'Meeting',
    start: start.toISOString(),
    end: new Date(start.getTime() + minutes * 60_000).toISOString(),
    allDay: false,
    attendees: 4,
    response: 'accepted',
    recurring: false,
    ...over,
  };
}

export function makeBoard(projects: Project[] = []): BoardData {
  return { ...emptyBoard(T0), projects };
}
