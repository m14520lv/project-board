import { CalendarClock, ChevronRight, Folder, Hourglass, X } from 'lucide-react';
import { memo, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { addChat, dismiss, runSuggestion, useRailSuggestions } from '../../assist/useAssist';
import { usePlanContext } from '../../hooks/usePlan';
import { dayLoad, formatMinutes, formatUpNext, upNext } from '../../logic/calendar';
import { linkText } from '../../logic/links';
import { liveProjects } from '../../logic/ops';
import type { CalendarEvent, Project } from '../../logic/schema';
import type { Suggestion } from '../../logic/suggest';
import { useBoard } from '../../store/board';
import { useUi } from '../../store/ui';
import { LinkText } from '../links/LinkText';
import { Popover } from '../Popover';
import rail from '../TodayRail.module.css';
import menu from '../card/CardMenu.module.css';
import { ACTION_LABEL, MessageLink, SuggestionMenu } from './CardAssist';
import styles from './Assist.module.css';

const NONE: CalendarEvent[] = [];
const NO_PROJECTS: Project[] = [];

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
            <span className={styles.dayAction}>
              <button type="button" className={styles.link} onClick={plan}>
                Plan my day
              </button>
            </span>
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
              <span className={styles.railText}>
                <LinkText text={s.text} />
              </span>
              {s.detail && <span className={`${styles.railDetail} tabular`}>{s.detail}</span>}
              <MessageLink action={s.action} />
              {s.note && <span className={styles.railDetail}>{s.note}</span>}
              <span className={styles.railActions}>
                {s.action.type === 'chat' ? (
                  <>
                    <AddToGuess s={s} />
                    <AddToMenu s={s} />
                  </>
                ) : (
                  <button type="button" className={styles.quiet} onClick={() => runSuggestion(s, ctx)}>
                    {ACTION_LABEL[s.action.type]}
                  </button>
                )}
                <button type="button" className={styles.icon} aria-label={`Dismiss: ${linkText(s.text)}`} onClick={() => dismiss(s)}>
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

/** §18.9 the likeliest card for a chat to-do no card matched for sure, one click away (D-164). */
function AddToGuess({ s }: { s: Suggestion }) {
  const ctx = usePlanContext();
  const guessId = s.action.type === 'chat' ? s.action.guessId : null;
  const title = useBoard((st) => (guessId && st.board ? (liveProjects(st.board).find((p) => p.id === guessId)?.title ?? null) : null));
  if (!guessId || title === null) return null;
  return (
    <button type="button" className={styles.quiet} onClick={() => addChat(s, guessId, ctx)}>
      Add to {title || 'Untitled'}
    </button>
  );
}

/** §18.9 a chat to-do no card matched: Add asks which card it goes on. */
function AddToMenu({ s }: { s: Suggestion }) {
  const ctx = usePlanContext();
  const guessId = s.action.type === 'chat' ? s.action.guessId : null;
  const projects = useBoard(useShallow((st) => (st.board ? liveProjects(st.board).filter((p) => p.id !== guessId) : NO_PROJECTS)));
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (guessId && projects.length === 0) return null;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={styles.quiet}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={projects.length === 0}
        onClick={() => setOpen((o) => !o)}
      >
        Add to…
      </button>
      <Popover anchor={trigger.current} open={open} onClose={() => setOpen(false)} label="Add to which card" role="menu" align="start">
        {projects.map((p) => (
          <button
            key={p.id}
            type="button"
            role="menuitem"
            className={menu.item}
            onClick={() => {
              setOpen(false);
              addChat(s, p.id, ctx);
            }}
          >
            <Folder size={14} strokeWidth={1.75} aria-hidden="true" />
            {p.title || 'Untitled'}
          </button>
        ))}
      </Popover>
    </>
  );
}
