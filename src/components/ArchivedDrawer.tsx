import { ArchiveRestore, ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlanContext } from '../hooks/usePlan';
import { revealAndFlash } from '../lib/reveal';
import { formatShortDate } from '../logic/format';
import { projectSummary } from '../logic/items';
import { archivedProjects, restoreProject } from '../logic/ops';
import type { Project } from '../logic/schema';
import { useBoard } from '../store/board';
import { useToasts } from '../store/toasts';
import { useUi } from '../store/ui';
import { dur, easeOut } from '../styles/motion';
import styles from './ArchivedDrawer.module.css';

let flashedSeq = 0;

/** §9: a muted "Archived projects · N" drawer at the end of the board, with compact read-only cards and Restore. */
export function ArchivedDrawer({ now }: { now: Date }) {
  const ids = useBoard(useShallow((s) => (s.board ? archivedProjects(s.board).map((p) => p.id) : [])));
  const open = useUi((s) => s.archivedOpen);
  const grid = useRef<HTMLDivElement>(null);

  // ⌘K on anything inside an archived project lands on its compact card here.
  const jump = useUi((s) => s.jump);
  useEffect(() => {
    if (!open || !jump || jump.seq <= flashedSeq || !ids.includes(jump.projectId)) return;
    const card = grid.current?.querySelector<HTMLElement>(`[data-archived-id="${CSS.escape(jump.projectId)}"]`);
    if (!card) return;
    flashedSeq = jump.seq;
    const part = 'part' in jump ? jump.part : 'title';
    revealAndFlash(card.querySelector<HTMLElement>(`[data-jump="${part}"]`) ?? card);
  }, [jump, open, ids]);

  if (ids.length === 0) return null;

  return (
    <section id="archived-projects" className={styles.drawer} aria-label="Archived projects">
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls="archived-projects-grid"
        onClick={() => useUi.getState().setArchivedOpen(!open)}
      >
        <ChevronRight size={13} strokeWidth={2} aria-hidden="true" className={styles.chevron} data-open={open ? '' : undefined} />
        Archived projects · <span className="tabular">{ids.length}</span>
      </button>
      {open && (
        <div ref={grid} id="archived-projects-grid" className={styles.grid}>
          <AnimatePresence initial={false}>
            {ids.map((id) => (
              <ArchivedCard key={id} id={id} now={now} />
            ))}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}

function ArchivedCard({ id, now }: { id: string; now: Date }) {
  const found = useBoard((s) => s.board?.projects.find((p) => p.id === id));
  const last = useRef<Project | undefined>(found);
  if (found) last.current = found;
  const project = last.current;
  const ctx = usePlanContext();
  if (!project) return null;
  const name = project.title || 'Untitled project';

  const restore = () => {
    const { commit, revert } = useBoard.getState();
    const step = commit((b, now) => restoreProject(b, id, now));
    if (step) useToasts.getState().show(`Restored “${name}”`, { label: 'Undo', run: () => revert(step) });
  };

  return (
    <motion.article
      className={styles.card}
      data-archived-id={id}
      aria-label={name}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: dur.base, ease: easeOut } }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: dur.cardOut, ease: easeOut } }}
    >
      <div className={styles.head} data-jump="title">
        <h3 className={styles.title}>{name}</h3>
        <button type="button" className={styles.restore} onClick={restore} aria-label={`Restore ${name}`}>
          <ArchiveRestore size={13} strokeWidth={1.75} aria-hidden="true" />
          Restore
        </button>
      </div>
      {project.status.current?.text && (
        <p className={styles.status} data-jump="status">
          {project.status.current.text}
        </p>
      )}
      <p className={styles.meta}>
        {projectSummary(project, ctx)}
        {project.archivedAt && <> · Archived {formatShortDate(project.archivedAt, now)}</>}
      </p>
    </motion.article>
  );
}
