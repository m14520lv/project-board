import { addDays, addMonths, format, startOfMonth, startOfWeek } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { toISODate } from '../logic/format';
import type { PlanContext } from '../logic/plan';
import { nextMonday, parseDate } from '../logic/tokens';
import { isWorkday, toLocalDay } from '../logic/workdays';
import { Popover } from './Popover';
import styles from './DatePicker.module.css';

interface Props {
  /** The row: the picker opens below it, or above when there's no room, and never covers its text. */
  anchor: HTMLElement | null;
  open: boolean;
  value: string | null;
  ctx: PlanContext;
  onPick: (due: string | null) => void;
  onClose: () => void;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const ERROR_AFTER_MS = 400;
const long = (iso: string) => format(toLocalDay(iso), 'EEEE, MMMM d, yyyy');
const short = (iso: string) => format(toLocalDay(iso), 'EEE, MMM d');
const shift = (iso: string, days: number) => toISODate(addDays(toLocalDay(iso), days));
const shiftMonth = (iso: string, months: number) => toISODate(addMonths(toLocalDay(iso), months));

/** The due-date picker (§5.5): quick options, a natural-language field, and a keyboard-driven month calendar. */
export function DatePicker({ anchor, open, value, ctx, onPick, onClose }: Props) {
  return (
    <Popover anchor={anchor} open={open} onClose={onClose} label="Due date" className={styles.popover}>
      <PickerBody value={value} ctx={ctx} onPick={onPick} />
    </Popover>
  );
}

function PickerBody({ value, ctx, onPick }: Pick<Props, 'value' | 'ctx' | 'onPick'>) {
  const [text, setText] = useState('');
  const [active, setActive] = useState(value ?? ctx.today);
  // "Couldn't read that date" waits for a pause, so it doesn't flash while a valid date is still being typed.
  const [paused, setPaused] = useState(true);
  useEffect(() => {
    setPaused(false);
    const id = window.setTimeout(() => setPaused(true), ERROR_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [text]);
  const grid = useRef<HTMLDivElement>(null);
  const typed = text.trim();
  const parsed = useMemo(() => (typed ? parseDate(typed, ctx) : null), [typed, ctx]);

  useEffect(() => {
    if (parsed) setActive(parsed);
  }, [parsed]);

  // Arrow keys in the grid move focus with the active day.
  useEffect(() => {
    if (!grid.current?.contains(document.activeElement)) return;
    grid.current.querySelector<HTMLElement>(`[data-day="${active}"]`)?.focus();
  }, [active]);

  const quick = [
    { label: 'Today', iso: ctx.today },
    { label: 'Tomorrow', iso: ctx.next },
    { label: 'Next Monday', iso: nextMonday(ctx) },
    { label: 'In a week', iso: shift(ctx.today, 7) },
  ];

  const month = startOfMonth(toLocalDay(active));
  const first = startOfWeek(month);
  const days = Array.from({ length: 42 }, (_, i) => toISODate(addDays(first, i)));
  const weeks = Array.from({ length: days.length / 7 }, (_, w) => days.slice(w * 7, w * 7 + 7)).filter((week) =>
    week.some((iso) => toLocalDay(iso).getMonth() === month.getMonth()),
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const inInput = e.target instanceof HTMLInputElement;
    const inGrid = grid.current?.contains(e.target as Node) ?? false;
    if (!inInput && !inGrid) return;
    const move = (days: number) => {
      e.preventDefault();
      setActive((a) => shift(a, days));
    };
    if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      setActive((a) => shiftMonth(a, (e.key === 'PageUp' ? -1 : 1) * (e.shiftKey ? 12 : 1)));
    } else if (e.key === 'ArrowUp') move(-7);
    else if (e.key === 'ArrowDown') move(7);
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (inGrid || text === '')) move(e.key === 'ArrowLeft' ? -1 : 1);
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (inInput && typed) {
        if (parsed) onPick(parsed);
      } else onPick(active);
    }
  };

  const preview = typed ? (parsed ? short(parsed) : null) : short(active);
  const invalid = typed !== '' && !parsed && paused;

  return (
    <div className={styles.body} onKeyDown={onKeyDown}>
      <label className={styles.field}>
        <span className="sr-only">Type a date</span>
        <input
          data-autofocus
          className={styles.input}
          placeholder="Type a date…"
          value={text}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={invalid || undefined}
          aria-describedby="date-preview"
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <p id="date-preview" className={styles.preview} data-error={invalid ? '' : undefined} aria-live="polite">
        {preview ?? (invalid ? 'Couldn’t read that date' : '\u00a0')}
      </p>

      <div className={styles.quick} role="group" aria-label="Quick dates">
        {quick.map((q) => (
          <button key={q.label} type="button" className={styles.option} onClick={() => onPick(q.iso)}>
            <span>{q.label}</span>
            <span className={styles.hint}>{short(q.iso)}</span>
          </button>
        ))}
        {value && (
          <button type="button" className={styles.option} onClick={() => onPick(null)}>
            <span>Clear</span>
          </button>
        )}
      </div>

      <div className={styles.calendar}>
        <div className={styles.monthRow}>
          <span className={styles.month} aria-live="polite">
            {format(month, 'MMMM yyyy')}
          </span>
          <button type="button" tabIndex={-1} className={styles.nav} aria-label="Previous month" onClick={() => setActive((a) => shiftMonth(a, -1))}>
            <ChevronLeft size={14} strokeWidth={2} aria-hidden="true" />
          </button>
          <button type="button" tabIndex={-1} className={styles.nav} aria-label="Next month" onClick={() => setActive((a) => shiftMonth(a, 1))}>
            <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div ref={grid} role="grid" aria-label={format(month, 'MMMM yyyy')} className={styles.grid}>
          <div role="row" className={styles.week}>
            {WEEKDAYS.map((w) => (
              <span key={w} role="columnheader" className={styles.weekday}>
                {w}
              </span>
            ))}
          </div>
          {weeks.map((week) => (
            <div key={week[0]} role="row" className={styles.week}>
              {week.map((iso) => {
                const off = !isWorkday(iso, ctx.cal);
                if (toLocalDay(iso).getMonth() !== month.getMonth()) return <span key={iso} role="gridcell" className={styles.blank} />;
                return (
                  <button
                    key={iso}
                    type="button"
                    role="gridcell"
                    data-day={iso}
                    tabIndex={iso === active ? 0 : -1}
                    aria-selected={iso === value}
                    aria-label={`${long(iso)}${iso === ctx.today ? ', today' : ''}`}
                    className={styles.day}
                    data-off={off ? '' : undefined}
                    data-today={iso === ctx.today ? '' : undefined}
                    data-active={iso === active ? '' : undefined}
                    onClick={() => onPick(iso)}
                  >
                    {toLocalDay(iso).getDate()}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
