import { AlertTriangle, ChevronDown, Clock, GripHorizontal } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { memo, useContext, useEffect, useRef, type CSSProperties } from 'react';
import { usePlanContext } from '../../hooks/usePlan';
import { revealAndFlash } from '../../lib/reveal';
import { formatLastEdited, formatTimestamp } from '../../logic/format';
import { projectSummary } from '../../logic/items';
import { setCollapsed } from '../../logic/ops';
import type { Project, Settings } from '../../logic/schema';
import { projectStale, type Warning } from '../../logic/stale';
import { useBoard } from '../../store/board';
import { useUi } from '../../store/ui';
import { dur, easeOut, springPop } from '../../styles/motion';
import { CardDragContext } from '../cardDrag';
import { Tooltip } from '../Tooltip';
import { CardMeeting, CardSuggestion } from '../assist/CardAssist';
import { CardMenu } from './CardMenu';
import { CardNotes } from './CardNotes';
import { CardTitle } from './CardTitle';
import { TrackerPill } from '../tracker/TrackerPill';
import { ItemsEditor } from './ItemsEditor';
import { StatusRow } from './StatusRow';
import styles from './Card.module.css';

interface CardProps {
  project: Project;
  settings: Settings;
  now: Date;
}

let revealedSeq = 0;

/** A project card (§5). Memoized: typing in one card never re-renders the others. */
export const Card = memo(function Card({ project, settings, now }: CardProps) {
  const stale = projectStale(project, now, settings);
  const ctx = usePlanContext();

  // Jump-to an item in a collapsed card expands it first (§8). That's a view change, so it stays out of undo.
  // A jump to the card itself (⌘K on a title or status) reveals that row here; item rows are the editor's job.
  const article = useRef<HTMLElement>(null);
  const jump = useUi((s) => (s.jump?.projectId === project.id ? s.jump : null));
  useEffect(() => {
    if (!jump) return;
    if ('part' in jump) {
      if (jump.seq <= revealedSeq) return;
      revealedSeq = jump.seq;
      const row = article.current?.querySelector<HTMLElement>(`[data-jump="${jump.part}"]`);
      if (row) revealAndFlash(row);
      return;
    }
    if (!project.collapsed) return;
    const { commit, forgetStep } = useBoard.getState();
    const step = commit((b, t) => setCollapsed(b, project.id, false, t));
    if (step) forgetStep(step);
  }, [jump, project.collapsed, project.id]);
  // Only a toggle fades the body in; cards never fade on load.
  const shownCollapsed = useRef(project.collapsed);
  const fadeIn = shownCollapsed.current !== project.collapsed ? { opacity: 0 } : false;
  useEffect(() => {
    shownCollapsed.current = project.collapsed;
  }, [project.collapsed]);
  const bar = settings.showColorBars && project.color ? ({ '--bar': `var(--pastel-${project.color})` } as CSSProperties) : undefined;

  return (
    <article ref={article} className={styles.card} style={bar} data-bar={bar ? '' : undefined} aria-label={project.title || 'Untitled'}>
      <Grip id={project.id} name={project.title || 'Untitled'} />
      <div className={styles.titleRow} data-jump="title">
        <CardTitle project={project} />
        <TrackerPill project={project} settings={settings} />
        <div className={styles.meta}>
          <span className={styles.metaText} data-meta-text="">
            <Tooltip content={`Edited ${formatTimestamp(project.lastTouchedAt)}`}>
              <time className={`${styles.edited} tabular`} dateTime={project.lastTouchedAt}>
                {formatLastEdited(project.lastTouchedAt, now)}
              </time>
            </Tooltip>
            <AnimatePresence initial={false}>{stale && <StalePill key="stale" warning={stale} />}</AnimatePresence>
          </span>
          <CardMenu project={project} />
        </div>
      </div>

      <StatusRow project={project} settings={settings} now={now} />
      <CardMeeting projectId={project.id} />

      {project.collapsed ? (
        <motion.button
          key="summary"
          type="button"
          className={styles.summary}
          aria-label={`Expand ${project.title || 'Untitled'}: ${projectSummary(project, ctx)}`}
          initial={fadeIn}
          animate={{ opacity: 1, transition: { duration: dur.fast, ease: easeOut } }}
          onClick={() => useBoard.getState().commit((b, t) => setCollapsed(b, project.id, false, t))}
        >
          {projectSummary(project, ctx)}
          <ChevronDown size={12} strokeWidth={1.75} aria-hidden="true" />
        </motion.button>
      ) : (
        <motion.div key="items" initial={fadeIn} animate={{ opacity: 1, transition: { duration: dur.fast, ease: easeOut } }}>
          <ItemsEditor project={project} settings={settings} now={now} />
          <CardSuggestion projectId={project.id} />
          <CardNotes project={project} now={now} />
        </motion.div>
      )}
    </article>
  );
});

/** §9: the ⋮⋮ grip at the top center of the card. Drag it, or focus it and use Space, arrows, Space. */
function Grip({ id, name }: { id: string; name: string }) {
  const drag = useContext(CardDragContext);
  if (!drag) return null;
  return (
    <button
      type="button"
      className={styles.grip}
      data-grip=""
      data-reveal
      aria-label={`Reorder ${name}`}
      aria-roledescription="draggable card"
      aria-describedby="card-grip-help"
      onPointerDown={(e) => drag.pointerDown(id, e)}
      onKeyDown={(e) => drag.keyDown(id, e)}
      onBlur={drag.cancel}
    >
      <GripHorizontal size={14} strokeWidth={2} aria-hidden="true" />
    </button>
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
