import { CalendarDays, Sun, Sunrise, Trash2 } from 'lucide-react';
import { Popover } from './Popover';
import menu from './card/CardMenu.module.css';
import styles from './PriorityMenu.module.css';

const NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const alt = (key: string) => `⌥${key}`;

function Numbers({ rank, onPick }: { rank: number | null; onPick: (n: number | null) => void }) {
  return (
    <>
      <div className={styles.numbers}>
        {NUMBERS.map((n) => (
          <button
            key={n}
            type="button"
            role="menuitemradio"
            aria-checked={rank === n}
            className={styles.number}
            aria-label={`Priority ${n}`}
            onClick={() => onPick(n)}
          >
            {n}
          </button>
        ))}
      </div>
      {rank !== null && (
        <button type="button" role="menuitem" className={menu.item} onClick={() => onPick(null)}>
          Clear priority
          <span className={styles.hint}>{alt('0')}</span>
        </button>
      )}
    </>
  );
}

interface PriorityMenuProps {
  anchor: HTMLElement | null;
  open: boolean;
  rank: number | null;
  onPick: (n: number | null) => void;
  onClose: () => void;
}

/** §7 badge picker: 1–9 plus Clear. A taken number inserts the item there and shifts the others. */
export function PriorityMenu({ anchor, open, rank, onPick, onClose }: PriorityMenuProps) {
  return (
    <Popover anchor={anchor} open={open} onClose={onClose} label="Priority" role="menu">
      <div className={menu.section}>
        <span className={menu.sectionLabel}>Priority</span>
        <Numbers rank={rank} onPick={onPick} />
      </div>
    </Popover>
  );
}

export type RowAction = 'today' | 'tomorrow' | 'due' | 'delete';

interface RowMenuProps {
  anchor: HTMLElement | null;
  point: { x: number; y: number } | null;
  open: boolean;
  plan: 'today' | 'tomorrow' | 'other';
  rank: number | null;
  onAction: (action: RowAction) => void;
  onPriority: (n: number | null) => void;
  onClose: () => void;
}

/** §5.4: right-clicking a row opens a menu with every action, including the priority and delete. */
export function RowMenu({ anchor, point, open, plan, rank, onAction, onPriority, onClose }: RowMenuProps) {
  return (
    <Popover anchor={anchor} point={point} open={open} onClose={onClose} label="Item actions" role="menu">
      <button type="button" role="menuitemcheckbox" aria-checked={plan === 'today'} className={menu.item} onClick={() => onAction('today')}>
        <Sun size={14} strokeWidth={1.75} aria-hidden="true" />
        Do today
        <span className={styles.hint}>{alt('T')}</span>
      </button>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={plan === 'tomorrow'}
        className={menu.item}
        onClick={() => onAction('tomorrow')}
      >
        <Sunrise size={14} strokeWidth={1.75} aria-hidden="true" />
        Do tomorrow
        <span className={styles.hint}>{alt('M')}</span>
      </button>
      <button type="button" role="menuitem" className={menu.item} onClick={() => onAction('due')}>
        <CalendarDays size={14} strokeWidth={1.75} aria-hidden="true" />
        Due date…
        <span className={styles.hint}>{alt('D')}</span>
      </button>
      <div className={menu.separator} role="separator" />
      <div className={menu.section}>
        <span className={menu.sectionLabel}>Priority</span>
        <Numbers rank={rank} onPick={onPriority} />
      </div>
      <div className={menu.separator} role="separator" />
      <button type="button" role="menuitem" className={menu.item} onClick={() => onAction('delete')}>
        <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
        Delete
      </button>
    </Popover>
  );
}
