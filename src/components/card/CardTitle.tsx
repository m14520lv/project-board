import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { sameFields } from '../../lib/memo';
import { renameProject } from '../../logic/ops';
import type { Project } from '../../logic/schema';
import { useBoard } from '../../store/board';
import styles from './Card.module.css';

const singleLine = (s: string) => s.replace(/\s*\n\s*/g, ' ');

/** In-place title editing (§5.2, D-27): a heading button that becomes an auto-growing textarea. */
export const CardTitle = memo(CardTitleView, (a, b) => sameFields(a.project, b.project, ['id', 'title']));

function CardTitleView({ project }: { project: Project }) {
  const isDraft = useBoard((s) => s.draftProjectId === project.id);
  const [editing, setEditing] = useState(isDraft);
  const [draft, setDraft] = useState(project.title);
  const area = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  /** Set once an edit ends, so the blur fired by the textarea unmounting can't commit a second time. */
  const closed = useRef(false);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    // Snap to whole lines: scrollHeight rounds 19.5px lines up, which would nudge the card by half a pixel.
    const line = parseFloat(getComputedStyle(el).lineHeight);
    el.style.height = 'auto';
    el.style.height = `${Math.max(1, Math.round(el.scrollHeight / line)) * line}px`;
  }, [draft, editing]);

  useLayoutEffect(() => {
    if (editing) {
      const el = area.current;
      el?.focus({ preventScroll: !isDraft });
      el?.setSelectionRange(el.value.length, el.value.length);
    } else if (refocus.current) {
      refocus.current = false;
      button.current?.focus();
    }
  }, [editing, isDraft]);

  const start = () => {
    closed.current = false;
    setDraft(project.title);
    setEditing(true);
  };

  const finish = (keepFocus: boolean) => {
    if (closed.current) return;
    closed.current = true;
    const title = draft.trim().replace(/\s+/g, ' ');
    const { commit, setDraftProject } = useBoard.getState();
    commit((b, now) => renameProject(b, project.id, title, now));
    if (isDraft) setDraftProject(null);
    refocus.current = keepFocus;
    setEditing(false);
  };

  const cancel = () => {
    if (closed.current) return;
    closed.current = true;
    const { discardDraftProject, setDraftProject } = useBoard.getState();
    if (isDraft && project.title === '' && draft.trim() === '') {
      discardDraftProject(project.id);
      return;
    }
    if (isDraft) setDraftProject(null);
    setDraft(project.title);
    refocus.current = true;
    setEditing(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      finish(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  };

  if (editing) {
    return (
      <textarea
        ref={area}
        className={styles.titleInput}
        data-voice-field="title"
        value={draft}
        rows={1}
        placeholder="Untitled"
        aria-label="Project title"
        spellCheck
        onChange={(e) => setDraft(singleLine(e.target.value))}
        onKeyDown={onKeyDown}
        onBlur={() => finish(false)}
      />
    );
  }

  return (
    <h2 className={styles.title}>
      <button ref={button} type="button" className={styles.titleButton} onClick={start}>
        <span className={project.title ? styles.titleText : `${styles.titleText} ${styles.untitled}`}>{project.title || 'Untitled'}</span>
      </button>
    </h2>
  );
}
