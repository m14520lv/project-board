import { Plus } from 'lucide-react';
import styles from './EmptyBoard.module.css';

interface EmptyBoardProps {
  onNewProject?: (() => void) | undefined;
}

export function EmptyBoard({ onNewProject }: EmptyBoardProps) {
  return (
    <div className={styles.empty} data-tour="cards">
      <CardsIllustration />
      <h2 className={styles.title}>No projects yet</h2>
      <p className={styles.text}>
        Start one with New project, or press <kbd className={styles.kbd}>N</kbd>.
      </p>
      <button type="button" className={styles.button} onClick={onNewProject}>
        <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
        New project
      </button>
    </div>
  );
}

function CardsIllustration() {
  return (
    <svg className={styles.illustration} width="72" height="56" viewBox="0 0 72 56" fill="none" aria-hidden="true">
      <rect x="14" y="4" width="44" height="34" rx="7" opacity="0.5" />
      <rect x="6" y="14" width="44" height="38" rx="7" />
      <path d="M14 26h20M14 33h26M14 40h14" strokeLinecap="round" />
      <circle cx="58" cy="44" r="8" />
      <path d="M58 40v8M54 44h8" strokeLinecap="round" />
    </svg>
  );
}
