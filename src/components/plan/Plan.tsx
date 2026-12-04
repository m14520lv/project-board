import { AnimatePresence, motion } from 'motion/react';
import { forwardRef, type MouseEvent } from 'react';
import type { Plan } from '../../logic/plan';
import { dur, easeOut } from '../../styles/motion';
import styles from './Plan.module.css';

export const HI_PRIORITY = 3;

export type ShownPlan = Exclude<Plan, 'none'>;

export { styles as planStyles };

interface PillProps {
  plan: ShownPlan;
  label: string;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
  hidden?: boolean;
}

/** A plan pill (§6). Clicking it removes the plan; a due-driven one stays dismissed until the due date changes. */
export const PlanPill = forwardRef<HTMLButtonElement, PillProps>(function PlanPill({ plan, label, onClick, hidden }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={-1}
      className={styles.pill}
      data-plan={plan}
      aria-hidden={hidden || undefined}
      aria-label={`${label}. Remove plan`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {label}
    </button>
  );
});

interface BadgeProps {
  rank: number | null;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
  /** Shows the empty "#" (§7) when there is no number. */
  ghost?: boolean;
  tabIndex?: number;
  label?: string;
  /** A read-only badge (the rail), not a button. */
  readOnly?: boolean;
}

/** A priority badge (§7). Numbers crossfade over 150 ms as they change. */
export function PriorityBadge({ rank, onClick, ghost, tabIndex = -1, label, readOnly }: BadgeProps) {
  if (rank === null && !ghost) return null;
  const Tag = readOnly ? 'span' : 'button';
  return (
    <Tag
      {...(!readOnly && { type: 'button' as const, tabIndex, onClick, onMouseDown: (e: MouseEvent) => e.preventDefault() })}
      className={styles.badge}
      data-hi={rank !== null && rank <= HI_PRIORITY ? '' : undefined}
      data-ghost={rank === null ? '' : undefined}
      {...(readOnly ? { role: 'img' } : {})}
      aria-label={label ?? (rank === null ? 'Set priority' : `Priority ${rank}`)}
    >
      <AnimatePresence initial={false}>
        <motion.span
          key={rank ?? '#'}
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: dur.badge, ease: easeOut }}
        >
          {rank ?? '#'}
        </motion.span>
      </AnimatePresence>
    </Tag>
  );
}
