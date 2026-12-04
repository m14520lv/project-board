import { AlertTriangle, Clock } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { memo, useEffect, type CSSProperties } from 'react';
import { usePlanContext } from '../../hooks/usePlan';
import { formatLastEdited, formatTimestamp } from '../../logic/format';
import { projectSummary } from '../../logic/items';
import { setCollapsed } from '../../logic/ops';
import type { Project, Settings } from '../../logic/schema';
import { projectStale, type Warning } from '../../logic/stale';
import { useBoard } from '../../store/board';
import { useUi } from '../../store/ui';
import { dur, easeOut, springPop } from '../../styles/motion';
import { Tooltip } from '../Tooltip';
import { CardMenu } from './CardMenu';
import { CardTitle } from './CardTitle';
import { ItemsEditor } from './ItemsEditor';
import { StatusRow } from './StatusRow';
import styles from './Card.module.css';

interface CardProps {
  project: Project;
  settings: Settings;
  now: Date;
}

/** A project card (§5). Memoized: typing in one card never re-renders the others. */
export const Card = memo(function Card({ project, settings, now }: CardProps) {
  const stale = projectStale(project, now, settings);
  const ctx = usePlanContext();

  // Jump-to into a collapsed card expands it first (§8). That's a view change, so it stays out of undo.
  const jumpHere = useUi((s) => s.jump?.projectId === project.id && s.jump.seq);
  useEffect(() => {
    if (!jumpHere || !project.collapsed) return;
    const { commit, forgetStep } = useBoard.getState();
    const step = commit((b, t) => setCollapsed(b, project.id, false, t));
    if (step) forgetStep(step);
  }, [jumpHere, project.collapsed, project.id]);
  const bar = settings.showColorBars && project.color ? ({ '--bar': `var(--pastel-${project.color})` } as CSSProperties) : undefined;

  return (
    <article className={styles.card} style={bar} data-bar={bar ? '' : undefined} aria-label={project.title || 'Untitled'}>
      <div className={styles.titleRow}>
        <CardTitle project={project} />
        <div className={styles.meta}>
          <Tooltip content={`Edited ${formatTimestamp(project.lastTouchedAt)}`}>
            <time className={`${styles.edited} tabular`} dateTime={project.lastTouchedAt}>
              {formatLastEdited(project.lastTouchedAt, now)}
            </time>
          </Tooltip>
          <AnimatePresence initial={false}>{stale && <StalePill key="stale" warning={stale} />}</AnimatePresence>
          <CardMenu project={project} />
        </div>
      </div>

      <StatusRow project={project} settings={settings} now={now} />

      {project.collapsed ? (
        <p className={styles.summary}>{projectSummary(project, ctx)}</p>
      ) : (
        <ItemsEditor project={project} settings={settings} now={now} />
      )}
    </article>
  );
});

function StalePill({ warning }: { warning: Warning }) {
  const Icon = warning.level === 'alert' ? AlertTriangle : Clock;
  return (
    <Tooltip content={warning.tooltip}>
      <motion.span
        className={styles.pill}
        data-level={warning.level}
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1, transition: springPop }}
        exit={{ opacity: 0, scale: 0.9, transition: { duration: dur.pillOut, ease: easeOut } }}
      >
        <Icon size={11} strokeWidth={2.25} aria-hidden="true" />
        <span className="tabular" aria-hidden="true">
          {warning.label}
        </span>
        <span className="sr-only">{warning.tooltip}</span>
      </motion.span>
    </Tooltip>
  );
}
