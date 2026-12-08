import { CalendarDays, Folder, X } from 'lucide-react';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlanContext } from '../../hooks/usePlan';
import { formatWhen, keywordsFromTitle, matchedMeetings, setKeywords } from '../../logic/calendar';
import { liveProjects } from '../../logic/ops';
import type { Project } from '../../logic/schema';
import { dismissSuggestion } from '../../logic/suggest';
import { useBoard } from '../../store/board';
import { useToasts } from '../../store/toasts';
import { Sheet } from './Sheet';
import styles from './Assist.module.css';

interface MatchSheetProps {
  eventTitle: string | null;
  projectId?: string;
  dismiss?: { key: string; expires: string };
  onClose: () => void;
}

const NO_PROJECTS: Project[] = [];

/**
 * §18.2 matching meetings to projects. From a suggestion: "Which project is this meeting for?", which adds words from
 * its title as keywords. From a card's menu: edit that card's keywords, with the meetings they match right now.
 */
export function MatchSheet({ eventTitle, projectId, dismiss, onClose }: MatchSheetProps) {
  const projects = useBoard(useShallow((s) => (s.board ? liveProjects(s.board) : NO_PROJECTS)));
  if (projectId) {
    const project = projects.find((p) => p.id === projectId);
    return project ? <KeywordEditor project={project} onClose={onClose} /> : null;
  }

  const choose = (p: Project) => {
    const added = keywordsFromTitle(p, eventTitle ?? '');
    const { commit, revert } = useBoard.getState();
    const step = commit((b, t) => setKeywords(b, p.id, [...p.keywords, ...added], t));
    onClose();
    const name = p.title || 'Untitled';
    if (step) useToasts.getState().show(`Meetings like this now match ${name}`, { label: 'Undo', run: () => revert(step) });
    else useToasts.getState().show(`That meeting already matches ${name}`);
  };

  const none = () => {
    if (dismiss) useBoard.getState().applyBackground((b) => dismissSuggestion(b, dismiss, new Date()));
    onClose();
  };

  return (
    <Sheet
      id="match"
      title={`Which project is ${eventTitle ?? 'this meeting'} for?`}
      onClose={onClose}
      footer={
        <button type="button" className={styles.cancel} onClick={none}>
          None of these
        </button>
      }
    >
      <p className={styles.hint}>Words from its title become keywords on that project, so its cards show the meeting and its prep.</p>
      <ul className={styles.choices} aria-label="Projects">
        {projects.map((p, i) => (
          <li key={p.id}>
            <button type="button" className={styles.choice} onClick={() => choose(p)} data-autofocus={i === 0 ? '' : undefined}>
              <Folder size={14} strokeWidth={1.75} aria-hidden="true" />
              {p.title || 'Untitled'}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

function KeywordEditor({ project, onClose }: { project: Project; onClose: () => void }) {
  const ctx = usePlanContext();
  const [draft, setDraft] = useState('');
  const board = useBoard((s) => s.board);
  const name = project.title || 'Untitled';
  const matches = useMemo(() => (board ? matchedMeetings(board, ctx.now).filter((m) => m.project?.id === project.id) : []), [board, ctx, project.id]);

  const write = (keywords: string[]) => useBoard.getState().commit((b, t) => setKeywords(b, project.id, keywords, t));
  const add = () => {
    const parts = draft.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) return;
    write([...project.keywords, ...parts]);
    setDraft('');
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && draft === '' && project.keywords.length > 0) {
      write(project.keywords.slice(0, -1));
    }
  };

  return (
    <Sheet
      id="keywords"
      title={`Meetings for ${name}`}
      onClose={onClose}
      footer={
        <button type="button" className={styles.primary} onClick={onClose}>
          Done
        </button>
      }
    >
      <p className={styles.hint}>Meetings match a card by the words in its title. Add other words that show up in its meeting titles, like a code name.</p>
      <div className={styles.chips} aria-label="Keywords" role="list">
        {project.keywords.map((k) => (
          <span key={k} className={styles.chip} role="listitem">
            {k}
            <button type="button" aria-label={`Remove ${k}`} onClick={() => write(project.keywords.filter((x) => x !== k))}>
              <X size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          </span>
        ))}
      </div>
      <input
        className={styles.keywordInput}
        value={draft}
        aria-label="Add a keyword"
        placeholder="Add a keyword, then Enter"
        maxLength={40}
        data-autofocus
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <p className={styles.subhead}>Matching now</p>
      {matches.length === 0 ? (
        <p className={styles.hint}>No meetings through the next workday match yet.</p>
      ) : (
        <ul className={styles.matches}>
          {matches.map((m) => (
            <li key={m.event.id}>
              <CalendarDays size={13} strokeWidth={1.75} aria-hidden="true" />
              {m.event.title} · {formatWhen(m.event.start, ctx.now)}
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
