import { Mic, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formatShortDate, formatTimestamp } from '../../logic/format';
import { addNote, deleteNote, liveNotes } from '../../logic/notes';
import { MAX_NOTE_LENGTH, type Project } from '../../logic/schema';
import { useBoard } from '../../store/board';
import { useToasts } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { Tooltip } from '../Tooltip';
import styles from './CardNotes.module.css';

/** A few notes stay in view; the rest fold behind a quiet count, like the archive. */
const SHOWN = 3;
let openedSeq = 0;

/**
 * §5.8 a card's notes, under its items: gray meta text, newest first, a mic beside the ones said by voice. Nothing
 * renders until there is a note or the ⋯ menu asked for one, so a card without notes looks exactly as before.
 */
export function CardNotes({ project, now }: { project: Project; now: Date }) {
  const notes = liveNotes(project);
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  // Return, Escape, and the blur that follows when the field unmounts must settle the note once.
  const settled = useRef(false);
  const ask = useUi((s) => (s.addNote?.projectId === project.id ? s.addNote : null));

  useEffect(() => {
    if (!ask || ask.seq <= openedSeq) return;
    openedSeq = ask.seq;
    settled.current = false;
    setAdding(true);
  }, [ask]);
  useEffect(() => {
    if (adding) field.current?.focus();
  }, [adding]);

  if (!notes.length && !adding) return null;
  const shown = all ? notes : notes.slice(0, SHOWN);
  const hidden = notes.length - shown.length;
  const name = project.title || 'Untitled';

  const save = () => {
    if (settled.current) return;
    settled.current = true;
    const text = field.current?.value ?? '';
    setAdding(false);
    useBoard.getState().commit((b, t) => addNote(b, project.id, crypto.randomUUID(), text, 'manual', t));
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      save();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      settled.current = true;
      setAdding(false);
    }
  };

  const remove = (id: string) => {
    const { commit, revert } = useBoard.getState();
    const step = commit((b, t) => deleteNote(b, project.id, id, t));
    if (step) useToasts.getState().show('Note removed', { label: 'Undo', run: () => revert(step) });
  };

  return (
    <section className={styles.notes} aria-label={`Notes for ${name}`} data-jump="notes">
      <h3 className={styles.label}>Notes</h3>
      {adding && (
        <input
          ref={field}
          className={styles.field}
          data-voice-field="note"
          aria-label={`New note for ${name}`}
          placeholder="Add a note, then press Return"
          maxLength={MAX_NOTE_LENGTH}
          enterKeyHint="done"
          onKeyDown={onKey}
          onBlur={save}
        />
      )}
      {shown.length > 0 && (
        <ul className={styles.list}>
          {shown.map((n) => (
            <li key={n.id} className={styles.note}>
              <span className={styles.icon} aria-hidden="true">
                {n.source === 'voice' && <Mic size={11} strokeWidth={2} />}
              </span>
              <p className={styles.text}>
                {n.source === 'voice' && <span className="sr-only">Said by voice: </span>}
                {n.text}
              </p>
              <Tooltip content={formatTimestamp(n.createdAt)}>
                <time className={`${styles.when} tabular`} dateTime={n.createdAt}>
                  {formatShortDate(n.createdAt, now)}
                </time>
              </Tooltip>
              <Tooltip content="Remove note">
                <button type="button" className={styles.remove} aria-label={`Remove note: ${n.text.slice(0, 60)}`} data-reveal onClick={() => remove(n.id)}>
                  <X size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              </Tooltip>
            </li>
          ))}
        </ul>
      )}
      {(hidden > 0 || all) && notes.length > SHOWN && (
        <button type="button" className={styles.more} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `${hidden} more ${hidden === 1 ? 'note' : 'notes'}`}
        </button>
      )}
    </section>
  );
}
