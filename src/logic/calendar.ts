import { format } from 'date-fns';
import { toISODate } from './format';
import { liveProjects } from './ops';
import { CalendarEventSchema, type BoardData, type CalendarEvent, type CalendarSnapshot, type Project } from './schema';
import { fold } from './search';
import { nextWorkday, toLocalDay } from './workdays';

/**
 * §18.2 meetings: reading the bridge's events, matching them to projects, and the day's shape. Pure; times are local.
 */

/** The working day the load and free time are measured in (D-120). */
export const DAY_START_HOUR = 9;
export const DAY_END_HOUR = 18;
/** How long an open Do today or Address item is assumed to take, for the day's load (D-120). */
export const ITEM_MINUTES = 30;

const MAX_EVENTS = 500;

/** Untrusted bridge payload → events: invalid ones are dropped, ids are unique, sorted by start. */
export function readBridgeEvents(raw: unknown): CalendarEvent[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CalendarEvent[] = [];
  for (const r of raw) {
    const parsed = CalendarEventSchema.safeParse(r);
    if (!parsed.success || seen.has(parsed.data.id) || parsed.data.end < parsed.data.start) continue;
    seen.add(parsed.data.id);
    out.push(parsed.data);
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id)).slice(0, MAX_EVENTS);
}

/** The snapshot is only rewritten when the events change, so idle refreshes don't create sync traffic. */
export function applyEvents(board: BoardData, events: readonly CalendarEvent[], now: string): BoardData {
  const prev = board.calendar;
  if (prev && JSON.stringify(prev.events) === JSON.stringify(events)) return board;
  const calendar: CalendarSnapshot = { events: [...events], fetchedAt: now };
  return { ...board, calendar };
}

const ms = (t: string) => new Date(t).getTime();

/** Meetings that take time: timed, not declined. */
export function meetings(board: BoardData): CalendarEvent[] {
  return (board.calendar?.events ?? []).filter((e) => !e.allDay && e.response !== 'declined');
}

const sameDay = (t: string, day: string) => toISODate(new Date(t)) === day;

export function meetingsOn(events: readonly CalendarEvent[], day: string): CalendarEvent[] {
  return events.filter((e) => sameDay(e.start, day));
}

export type UpNextState = 'now' | 'soon' | 'later';

export interface UpNext {
  event: CalendarEvent;
  state: UpNextState;
  /** Minutes until it starts (0 while it's on). */
  minutes: number;
}

/** The meeting that's on, or the next one today. Soon means within 15 minutes. */
export function upNext(events: readonly CalendarEvent[], now: Date): UpNext | null {
  const t = now.getTime();
  const today = toISODate(now);
  const on = events.find((e) => ms(e.start) <= t && ms(e.end) > t);
  if (on) return { event: on, state: 'now', minutes: 0 };
  const next = events.find((e) => ms(e.start) > t && sameDay(e.start, today));
  if (!next) return null;
  const minutes = Math.ceil((ms(next.start) - t) / 60_000);
  return { event: next, state: minutes <= 15 ? 'soon' : 'later', minutes };
}

export const clock = (t: string) => format(new Date(t), 'h:mm a');

/** "Pricing review in 25 min", "Pricing review now, until 11:45 AM", "Pricing review at 2:00 PM". */
export function formatUpNext(u: UpNext): string {
  const title = u.event.title || 'Busy';
  if (u.state === 'now') return `${title} now, until ${clock(u.event.end)}`;
  if (u.minutes < 60) return `${title} in ${u.minutes} min`;
  return `${title} at ${clock(u.event.start)}`;
}

/** "Today 2:00 PM", "Tomorrow 10:00 AM", "Mon 10:00 AM". */
export function formatWhen(t: string, now: Date): string {
  const d = new Date(t);
  const today = toISODate(now);
  const tomorrow = toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12));
  const day = toISODate(d);
  const label = day === today ? 'Today' : day === tomorrow ? 'Tomorrow' : format(d, 'EEE');
  return `${label} ${clock(t)}`;
}

/** Words too common in meeting titles to tell projects apart. */
const STOPWORDS = new Set(
  (
    'a an and the of for to with in on at by or vs via my our your team sync meeting meet call chat review weekly daily ' +
    'standup stand up update updates check checkin 1on1 1:1 quick catch catchup discussion discuss session new next ' +
    'kickoff planning plan prep notes follow followup re fw fwd hold busy block focus time lunch internal all hands'
  ).split(' '),
);

/** Folded, de-punctuated words that can identify a project. Keeps version-like tokens such as "2.4". */
export function words(text: string): string[] {
  const out = new Set<string>();
  for (const raw of fold(text).split(/[^\p{L}\p{N}.]+/u)) {
    const w = raw.replace(/^\.+|\.+$/g, '');
    if (w.length < 2 || STOPWORDS.has(w) || (w.length < 3 && !/\d/.test(w))) continue;
    out.add(w);
  }
  return [...out];
}

/** A keyword counts double: the user chose it. A match needs a score of 2 (D-120). */
export function matchScore(project: Pick<Project, 'title' | 'keywords'>, event: Pick<CalendarEvent, 'title'>): number {
  const ev = new Set(words(event.title));
  const kw = new Set(project.keywords.flatMap(words));
  let score = 0;
  for (const w of kw) if (ev.has(w)) score += 2;
  for (const w of words(project.title)) if (ev.has(w) && !kw.has(w)) score += 1;
  return score;
}

export const MATCH_MIN = 2;

/** The one project an event is about, or null when none scores enough or two tie. */
export function matchProject(projects: readonly Project[], event: Pick<CalendarEvent, 'title'>): Project | null {
  let best: Project | null = null;
  let bestScore = 0;
  let tie = false;
  for (const p of projects) {
    const s = matchScore(p, event);
    if (s > bestScore) {
      best = p;
      bestScore = s;
      tie = false;
    } else if (s === bestScore && s > 0) tie = true;
  }
  return bestScore >= MATCH_MIN && !tie ? best : null;
}

export interface MatchedMeeting {
  event: CalendarEvent;
  project: Project | null;
}

/** Upcoming or ongoing meetings through the next workday, each with its project. */
export function matchedMeetings(board: BoardData, now: Date): MatchedMeeting[] {
  const projects = liveProjects(board);
  const last = nextWorkday(now, board.settings);
  const t = now.getTime();
  return meetings(board)
    .filter((e) => ms(e.end) > t && toISODate(new Date(e.start)) <= last)
    .map((event) => ({ event, project: matchProject(projects, event) }));
}

/** The next meeting for a card, through the next workday. */
export function nextMeetingFor(board: BoardData, projectId: string, now: Date): CalendarEvent | null {
  return nextMeetings(board, now).get(projectId) ?? null;
}

/** Every card's next meeting at once, for rendering a whole board. */
export function nextMeetings(board: BoardData, now: Date): Map<string, CalendarEvent> {
  const out = new Map<string, CalendarEvent>();
  for (const m of matchedMeetings(board, now)) if (m.project && !out.has(m.project.id)) out.set(m.project.id, m.event);
  return out;
}

/** Everything matching reads besides the clock. Two boards with the same key match the same way. */
export function matchKey(board: BoardData): string {
  const { workdays, holidays } = board.settings;
  return JSON.stringify([workdays, holidays, liveProjects(board).map((p) => [p.id, p.title, p.keywords])]);
}

export interface Slot {
  start: number;
  end: number;
}

const at = (day: string, hour: number) => {
  const d = toLocalDay(day);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
};

/** Free time left today inside the working day, between meetings. */
const SNAP_MS = 5 * 60_000;

export function freeSlots(events: readonly CalendarEvent[], now: Date, minMinutes = 15): Slot[] {
  const day = toISODate(now);
  const end = at(day, DAY_END_HOUR);
  // From the current five-minute mark: at 9:31 the 9:30–10:00 gap still holds a half-hour item.
  let cursor = Math.max(now.getTime() - (now.getTime() % SNAP_MS), at(day, DAY_START_HOUR));
  const out: Slot[] = [];
  const busy = meetingsOn(events, day)
    .map((e) => ({ start: ms(e.start), end: ms(e.end) }))
    .sort((a, b) => a.start - b.start);
  for (const b of busy) {
    if (b.start > cursor) out.push({ start: cursor, end: Math.min(b.start, end) });
    cursor = Math.max(cursor, b.end);
    if (cursor >= end) break;
  }
  if (cursor < end) out.push({ start: cursor, end });
  return out.filter((s) => s.end - s.start >= minMinutes * 60_000);
}

export interface DayLoad {
  meetingMinutes: number;
  freeMinutes: number;
  items: number;
  /** Item minutes beyond the free time; > 0 means the day doesn't fit. */
  overBy: number;
}

/** What's left of today: meeting time, free time, and the open Today and Address items against it. */
export function dayLoad(events: readonly CalendarEvent[], openTodayItems: number, now: Date): DayLoad {
  const t = now.getTime();
  const day = toISODate(now);
  const stop = at(day, DAY_END_HOUR);
  const meetingMinutes = meetingsOn(events, day).reduce((n, e) => {
    const s = Math.max(ms(e.start), t);
    const f = Math.min(ms(e.end), stop);
    return n + Math.max(0, Math.round((f - s) / 60_000));
  }, 0);
  const freeMinutes = freeSlots(events, now, 0).reduce((n, s) => n + Math.round((s.end - s.start) / 60_000), 0);
  return { meetingMinutes, freeMinutes, items: openTodayItems, overBy: Math.max(0, openTodayItems * ITEM_MINUTES - freeMinutes) };
}

/** "2 h 15 min", "45 min", "3 h". */
export function formatMinutes(m: number): string {
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

export const MAX_KEYWORDS = 12;

/** Cleaned, unique keywords, at most MAX_KEYWORDS. */
export function cleanKeywords(list: readonly string[]): string[] {
  const out: string[] = [];
  for (const k of list) {
    const c = k.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (c && !out.some((o) => fold(o) === fold(c))) out.push(c);
  }
  return out.slice(0, MAX_KEYWORDS);
}

export function setKeywords(board: BoardData, projectId: string, keywords: readonly string[], now: string): BoardData {
  const next = cleanKeywords(keywords);
  let changed = false;
  const projects = board.projects.map((p) => {
    if (p.id !== projectId || p.deletedAt || JSON.stringify(p.keywords) === JSON.stringify(next)) return p;
    changed = true;
    return { ...p, keywords: next, updatedAt: now };
  });
  return changed ? { ...board, projects } : board;
}

/** "This meeting is for that project": up to two of its title's words the project doesn't already match on. */
export function keywordsFromTitle(project: Pick<Project, 'title' | 'keywords'>, title: string): string[] {
  const known = new Set([...words(project.title), ...project.keywords.flatMap(words)]);
  return words(title)
    .filter((w) => !known.has(w))
    .slice(0, 2);
}

/** "9:30–10:00 AM", or "11:30 AM–12:15 PM" across noon. */
export function clockRange(start: string, end: string): string {
  const a = clock(start);
  const b = clock(end);
  const [time, half] = a.split(' ');
  return b.endsWith(` ${half}`) ? `${time}–${b}` : `${a}–${b}`;
}
