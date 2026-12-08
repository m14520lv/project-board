import { AnimatePresence, motion } from 'motion/react';
import { forwardRef, type MouseEvent } from 'react';
import type { Plan } from '../../logic/plan';
import { dur, easeOut } from '../../styles/motion';
import { Tooltip } from '../Tooltip';
import styles from './Plan.module.css';

export const HI_PRIORITY = 3;

export type ShownPlan = Exclude<Plan, 'none'>;

export { styles as planStyles };

interface PillProps {
  plan: ShownPlan;
  label: string;
  /** Extra words for the tooltip and the accessible name, e.g. "2 days overdue" on Address. */
  detail?: string | null;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
  hidden?: boolean;
}

/** A plan pill (§6). The plan comes from the item's date, so clicking it opens the date picker (D-129). */
export const PlanPill = forwardRef<HTMLButtonElement, PillProps>(function PlanPill({ plan, label, detail = null, onClick, hidden }, ref) {
  return (
    <Tooltip content={hidden ? null : detail}>
      <button
        ref={ref}
        type="button"
        tabIndex={-1}
        className={styles.pill}
        data-plan={plan}
        aria-hidden={hidden || undefined}
        aria-label={`${detail ? `${label}, ${detail}` : label}. Change date`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
      >
        {label}
      </button>
    </Tooltip>
  );
});

interface BadgeProps {
  rank: number | null;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
  tabIndex?: number;
  label?: string;
  /** A read-only badge (the rail), not a button. */
  readOnly?: boolean;
}

/** A priority badge (§7). Numbers crossfade over 150 ms as they change. */
export function PriorityBadge({ rank, onClick, tabIndex = -1, label, readOnly }: BadgeProps) {
  if (rank === null) return null;
  const Tag = readOnly ? 'span' : 'button';
  return (
    <Tag
      {...(!readOnly && { type: 'button' as const, tabIndex, onClick, onMouseDown: (e: MouseEvent) => e.preventDefault() })}
      className={styles.badge}
      data-hi={rank !== null && rank <= HI_PRIORITY ? '' : undefined}
      {...(readOnly ? { role: 'img' } : {})}
      aria-label={label ?? `Priority ${rank}`}
    >
      <AnimatePresence initial={false}>
        <motion.span
          key={rank}
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: dur.badge, ease: easeOut }}
        >
          {rank}
        </motion.span>
      </AnimatePresence>
    </Tag>
  );
}
