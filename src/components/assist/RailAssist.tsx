import { CalendarClock, ChevronRight, Hourglass, X } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { dismiss, runSuggestion, useRailSuggestions } from '../../assist/useAssist';
import { usePlanContext } from '../../hooks/usePlan';
import { dayLoad, formatMinutes, formatUpNext, upNext } from '../../logic/calendar';
import type { CalendarEvent } from '../../logic/schema';
import { useBoard } from '../../store/board';
import { useUi } from '../../store/ui';
import rail from '../TodayRail.module.css';
import { ACTION_LABEL, SuggestionMenu } from './CardAssist';
import styles from './Assist.module.css';

const NONE: CalendarEvent[] = [];

const useEvents = () => useBoard((s) => (s.board?.settings.calendar ? (s.board.calendar?.events ?? NONE) : NONE));

/** §18.2 under the rail's date: the next meeting, how full the day is, and Plan my day. Nothing when there's no calendar. */
export const RailDay = memo(function RailDay({ openToday }: { openToday: number }) {
  const ctx = usePlanContext();
  const all = useEvents();
  const events = useMemo(() => all.filter((e) => !e.allDay && e.response !== 'declined'), [all]);
  const next = useMemo(() => upNext(events, ctx.now), [events, ctx]);
  const load = useMemo(() => dayLoad(events, openToday, ctx.now), [events, openToday, ctx]);
  const meetingsToday = load.meetingMinutes > 0;
  if (!next && !meetingsToday && openToday < 2) return null;

  const plan = () => useUi.getState().openSheet({ kind: 'plan' });
  return (
    <div className={styles.day} data-rail-day="">
      {next && (
        <p className={styles.dayLine} data-state={next.state}>
          <CalendarClock size={12} strokeWidth={1.75} aria-hidden="true" />
          <span className={`${styles.dayText} tabular`}>
            <span className="sr-only">Up next: </span>
            {formatUpNext(next)}
          </span>
        </p>
      )}
      <p className={styles.dayLine} data-wrap="">
        <Hourglass size={12} strokeWidth={1.75} aria-hidden="true" />
        <span className={`${styles.dayText} tabular`}>
          {load.overBy > 0 ? (
            <>
              <strong className={styles.full}>Full day</strong> · {formatMinutes(load.freeMinutes)} free for {openToday} items
            </>
          ) : meetingsToday ? (
            `${formatMinutes(load.meetingMinutes)} meetings · ${formatMinutes(load.freeMinutes)} free`
          ) : (
            `${formatMinutes(load.freeMinutes)} free`
          )}
          {openToday > 0 && (
            <>
              {' · '}
              <button type="button" className={styles.link} onClick={plan}>
                Plan my day
              </button>
            </>
          )}
        </span>
      </p>
    </div>
  );
});

/** §18.4 "Suggestions · N" at the end of the rail: the board-wide ones, folded away until asked for. */
export const RailSuggestions = memo(function RailSuggestions() {
  const ctx = usePlanContext();
  const list = useRailSuggestions();
  const [open, setOpen] = useState(false);
  if (list.length === 0) return null;
  return (
    <div className={rail.done} data-rail-suggestions="">
      <button type="button" className={`${rail.doneToggle} tabular`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <ChevronRight size={12} strokeWidth={2} aria-hidden="true" />
        Suggestions · {list.length}
      </button>
      {open && (
        <ul className={styles.railList} aria-label="Suggestions">
          {list.map((s) => (
            <li key={s.key} className={styles.railItem}>
              <span>{s.text}</span>
              {s.detail && <span className={`${styles.railDetail} tabular`}>{s.detail}</span>}
              <span className={styles.railActions}>
                <button type="button" className={styles.quiet} onClick={() => runSuggestion(s, ctx)}>
                  {ACTION_LABEL[s.action.type]}
                </button>
                <button type="button" className={styles.icon} aria-label={`Dismiss: ${s.text}`} onClick={() => dismiss(s)}>
                  <X size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <SuggestionMenu s={s} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
