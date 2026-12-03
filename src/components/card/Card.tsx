import { AlertTriangle, Clock } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { CSSProperties } from 'react';
import { formatLastEdited, formatShortDate, formatTimestamp } from '../../logic/format';
import { projectSummary, sortItems } from '../../logic/items';
import type { Item, Project, Settings } from '../../logic/schema';
import { projectStale, statusOverdue, type Warning } from '../../logic/stale';
import { dur, easeOut, springPop } from '../../styles/motion';
import { Tooltip } from '../Tooltip';
import { CardMenu } from './CardMenu';
import { CardTitle } from './CardTitle';
import styles from './Card.module.css';

interface CardProps {
  project: Project;
  settings: Settings;
  now: Date;
}

/** A project card (§5). M1 renders the status line and items read-only (D-53); M2 and M3 make them editable. */
export function Card({ project, settings, now }: CardProps) {
  const stale = projectStale(project, now, settings);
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

      <StatusLine project={project} settings={settings} now={now} />

      {project.collapsed ? (
        <p className={styles.summary}>{projectSummary(project)}</p>
      ) : (
        <ItemsPreview items={project.items} settings={settings} now={now} />
      )}
    </article>
  );
}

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

function StatusLine({ project, settings, now }: CardProps) {
  const current = project.status.current;
  const overdue = statusOverdue(project, now, settings);
  return (
    <div className={styles.statusRow}>
      <span className={styles.statusLabel}>Status</span>
      {current && (
        <time className={`${styles.statusDate} tabular`} dateTime={current.createdAt}>
          {formatShortDate(current.createdAt, now)}
        </time>
      )}
      {overdue && (
        <Tooltip content={overdue.tooltip}>
          <span className={styles.overdue} data-level={overdue.level}>
            <AlertTriangle size={11} strokeWidth={2.25} aria-hidden="true" />
            {overdue.label}
          </span>
        </Tooltip>
      )}
      {current ? (
        <Tooltip content={current.text}>
          <span className={styles.statusText}>{current.text}</span>
        </Tooltip>
      ) : (
        <span className={styles.statusEmpty}>No status yet</span>
      )}
    </div>
  );
}

function ItemsPreview({ items, settings, now }: { items: Item[]; settings: Settings; now: Date }) {
  const { open, done, archived } = sortItems(items, now, settings.archiveDoneAfterDays);
  if (open.length + done.length + archived.length === 0) return <p className={styles.noItems}>No items yet</p>;
  return (
    <>
      <ul className={styles.items}>
        {[...open, ...done].map((item) => (
          <li key={item.id} className={styles.item} data-kind={item.kind} data-done={item.done ? '' : undefined} style={{ '--indent': item.indent } as CSSProperties}>
            <Marker item={item} />
            <span className={styles.itemText}>
              {item.done && <span className="sr-only">Done: </span>}
              {item.text}
            </span>
          </li>
        ))}
      </ul>
      {archived.length > 0 && (
        <p className={`${styles.archived} tabular`}>
          Archived · {archived.length}
        </p>
      )}
    </>
  );
}

function Marker({ item }: { item: Item }) {
  if (item.kind === 'text') return null;
  if (item.kind === 'bullet') return <span className={styles.bullet} aria-hidden="true" />;
  return (
    <span className={styles.check} aria-hidden="true">
      {item.done && (
        <svg viewBox="0 0 18 18" width="18" height="18">
          <path d="M5.5 9.2l2.3 2.3 4.7-4.9" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}
