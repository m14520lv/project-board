import { Archive, CalendarDays, Check, ChevronsDownUp, ChevronsUpDown, Copy, MoreHorizontal, NotebookPen, Square, SquareCheck, Trash2, Type } from 'lucide-react';
import { memo, useRef, useState, type CSSProperties } from 'react';
import { sameFields } from '../../lib/memo';
import type { ExportFormat } from '../../logic/exportText';
import { copyExport } from '../../store/actions';
import { getCopyDone, setCopyDone } from '../../store/prefs';
import { archiveProject, deleteProject, setCollapsed, setProjectColor } from '../../logic/ops';
import { PASTEL_KEYS, type PastelKey, type Project } from '../../logic/schema';
import { useBoard } from '../../store/board';
import { useToasts } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { Popover } from '../Popover';
import { Tooltip } from '../Tooltip';
import styles from './CardMenu.module.css';

const label = (k: PastelKey) => k[0]!.toUpperCase() + k.slice(1);

/** The card's ⋯ menu (§5.1): Color, Collapse, Archive project, Delete. Re-renders only for the fields it shows. */
export const CardMenu = memo(CardMenuView, (a, b) => sameFields(a.project, b.project, ['id', 'title', 'color', 'collapsed']));

function CardMenuView({ project }: { project: Project }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [withDone, setWithDone] = useState(getCopyDone);
  const name = project.title || 'Untitled';

  const close = () => {
    setOpen(false);
    setConfirming(false);
  };

  const pick = (color: PastelKey | null) => {
    useBoard.getState().commit((b, now) => setProjectColor(b, project.id, color, now));
  };

  const toggleCollapsed = () => {
    close();
    useBoard.getState().commit((b, now) => setCollapsed(b, project.id, !project.collapsed, now));
  };

  const keywords = () => {
    close();
    useUi.getState().openSheet({ kind: 'match', eventTitle: null, projectId: project.id });
  };

  const note = () => {
    close();
    if (project.collapsed) {
      const { commit, forgetStep } = useBoard.getState();
      const step = commit((b, now) => setCollapsed(b, project.id, false, now));
      if (step) forgetStep(step);
    }
    useUi.getState().requestAddNote(project.id);
  };

  const copy = (format: ExportFormat) => {
    close();
    copyExport({ kind: 'project', id: project.id }, format);
  };

  const toggleDone = () => {
    setCopyDone(!withDone);
    setWithDone(!withDone);
  };

  const archive = () => {
    close();
    const { commit, revert } = useBoard.getState();
    const step = commit((b, now) => archiveProject(b, project.id, now));
    if (step) useToasts.getState().show(`Archived “${name}”`, { label: 'Undo', run: () => revert(step) });
  };

  const remove = () => {
    close();
    const { commit, revert } = useBoard.getState();
    const step = commit((b, now) => deleteProject(b, project.id, now));
    if (step) useToasts.getState().show(`Deleted “${name}”`, { label: 'Undo', run: () => revert(step) });
  };

  return (
    <>
      <Tooltip content="More">
        <button
          ref={trigger}
          type="button"
          className={styles.trigger}
          aria-label={`More for ${name}`}
          aria-haspopup="menu"
          aria-expanded={open}
          data-open={open ? '' : undefined}
          data-reveal
          onClick={() => (open ? close() : setOpen(true))}
        >
          <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </Tooltip>

      <Popover anchor={trigger.current} open={open && !confirming} onClose={close} label={`${name} options`} role="menu" align="end">
        <div className={styles.section} role="group" aria-labelledby={`color-${project.id}`}>
          <span id={`color-${project.id}`} className={styles.sectionLabel}>
            Color
          </span>
          <div className={styles.swatches}>
            {PASTEL_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                role="menuitemradio"
                aria-checked={project.color === k}
                aria-label={label(k)}
                className={styles.swatch}
                style={{ '--swatch': `var(--pastel-${k})` } as CSSProperties}
                onClick={() => pick(k)}
              >
                {project.color === k && <Check size={12} strokeWidth={2.5} aria-hidden="true" />}
              </button>
            ))}
            <button
              type="button"
              role="menuitemradio"
              aria-checked={project.color === null}
              aria-label="No color"
              className={`${styles.swatch} ${styles.none}`}
              onClick={() => pick(null)}
            >
              {project.color === null && <Check size={12} strokeWidth={2.5} aria-hidden="true" />}
            </button>
          </div>
        </div>
        <div className={styles.separator} role="separator" />
        <button type="button" role="menuitem" className={styles.item} onClick={toggleCollapsed}>
          {project.collapsed ? (
            <ChevronsUpDown size={14} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <ChevronsDownUp size={14} strokeWidth={1.75} aria-hidden="true" />
          )}
          {project.collapsed ? 'Expand' : 'Collapse'}
        </button>
        <button type="button" role="menuitem" className={styles.item} onClick={keywords}>
          <CalendarDays size={14} strokeWidth={1.75} aria-hidden="true" />
          Meeting keywords…
        </button>
        <button type="button" role="menuitem" className={styles.item} onClick={note}>
          <NotebookPen size={14} strokeWidth={1.75} aria-hidden="true" />
          Add note
        </button>
        <div className={styles.separator} role="separator" />
        <button type="button" role="menuitem" className={styles.item} onClick={() => copy('markdown')}>
          <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
          Copy as Markdown
        </button>
        <button type="button" role="menuitem" className={styles.item} onClick={() => copy('text')}>
          <Type size={14} strokeWidth={1.75} aria-hidden="true" />
          Copy as text
        </button>
        <button type="button" role="menuitemcheckbox" aria-checked={withDone} className={styles.item} onClick={toggleDone}>
          <span className={styles.tick} aria-hidden="true">
            {withDone ? <SquareCheck size={14} strokeWidth={1.75} /> : <Square size={14} strokeWidth={1.75} />}
          </span>
          Include done items
        </button>
        <div className={styles.separator} role="separator" />
        <button type="button" role="menuitem" className={styles.item} onClick={archive}>
          <Archive size={14} strokeWidth={1.75} aria-hidden="true" />
          Archive project
        </button>
        <div className={styles.separator} role="separator" />
        <button type="button" role="menuitem" className={styles.item} onClick={() => setConfirming(true)}>
          <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
          Delete project…
        </button>
      </Popover>

      <Popover anchor={trigger.current} open={open && confirming} onClose={close} label="Delete project" role="dialog" align="end">
        <div className={styles.confirm}>
          <p className={styles.confirmTitle}>Delete “{name}”?</p>
          <p className={styles.confirmText}>You can undo this right after.</p>
          <div className={styles.confirmActions}>
            <button type="button" className={styles.cancel} onClick={close}>
              Cancel
            </button>
            <button type="button" className={styles.danger} onClick={remove} data-autofocus>
              Delete
            </button>
          </div>
        </div>
      </Popover>
    </>
  );
}
