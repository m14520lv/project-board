import { ArrowRight, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type MouseEvent } from 'react';
import { isMacApp } from '../logic/dockApp';
import { bringBoardLead, needsSetup } from '../logic/setup';
import { startProject } from '../store/actions';
import { useBoard } from '../store/board';
import { setupDoneOnDevice, showFeatures } from '../store/setup';
import { useUi } from '../store/ui';
import { useSync } from '../sync/engine';
import { useTracker } from '../tracker/engine';
import styles from './EmptyBoard.module.css';

interface EmptyBoardProps {
  onNewProject?: (() => void) | undefined;
}

/** §19.1 a board nobody has set up yet: nothing done here or on another device, and no saved connection. */
function useFirstRun(): boolean {
  const mode = useBoard((s) => s.mode);
  const setupDone = useBoard((s) => s.board?.settings.setupDone ?? true);
  const syncConfigured = useSync((s) => s.tokenHint !== null);
  const bridgePaired = useTracker((s) => s.connection !== 'unpaired');
  return needsSetup({ mode, setupDone, deviceDone: setupDoneOnDevice(), hasProjects: false, syncConfigured, bridgePaired });
}

export function EmptyBoard({ onNewProject }: EmptyBoardProps) {
  const firstRun = useFirstRun();
  // Finishing the tour marks setup done; the welcome stays, so the field the tour left is still there to type in.
  const [welcome, setWelcome] = useState(firstRun);
  useEffect(() => {
    if (firstRun) setWelcome(true);
  }, [firstRun]);
  return welcome || firstRun ? <Welcome /> : <NoProjects onNewProject={onNewProject} />;
}

export function FeatureOffer() {
  const offered = useUi(s => s.offerFeatures);
  if (!offered) return null;
  return <p className={styles.offer}>
    <button type="button" className={styles.link} onClick={showFeatures}>Quick walkthrough · 4 steps</button>
    <button type="button" className={styles.link} onClick={() => useUi.setState({ offerFeatures: false })}>Skip</button>
  </p>;
}

function NoProjects({ onNewProject }: EmptyBoardProps) {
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

/**
 * §19.1 the first run: start typing right away. A project name and Enter make the card with the caret in its first item;
 * the tour and the demo wait one line below, and sync and connections come later (§9.1), never in the way.
 */
function Welcome() {
  const fresh = useFirstRun();
  const [name, setName] = useState('');
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // On a phone, focusing would throw the keyboard over the welcome before anyone asked for it.
    if (window.matchMedia('(pointer: fine)').matches) field.current?.focus({ preventScroll: true });
  }, []);

  const restoreFile = useRef<HTMLInputElement>(null);

  // Safari doesn't focus a clicked button, and Settings and the tour hand focus back to whatever had it.
  const keepFocus = (e: MouseEvent<HTMLButtonElement>) => e.currentTarget.focus();

  const onRestoreFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) useUi.getState().restoreFrom({ name: f.name, text: await f.text() });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) {
      if (fresh) useUi.setState({ offerFeatures: true });
      startProject(name);
    }
    else field.current?.focus();
  };

  return (
    <div className={styles.empty} data-tour="cards" data-welcome="">
      <CardsIllustration />
      <h2 className={styles.title}>Welcome to your board</h2>
      <p className={styles.text}>One card per project, with a checklist on each. Name your first project to start.</p>
      <form className={styles.start} onSubmit={submit}>
        <input
          ref={field}
          className={styles.field}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Spring launch"
          aria-label="Name your first project"
          autoComplete="off"
          enterKeyHint="go"
          spellCheck
        />
        <button type="submit" className={styles.go}>
          Start
          <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </form>
      <p className={styles.preview}>
        <button type="button" className={styles.link} onClick={(e) => { keepFocus(e); showFeatures(); }}>Quick walkthrough</button>
        <span> · 4 steps</span>
      </p>
      <p className={styles.more}>
        <button
          type="button"
          className={styles.link}
          onClick={(e) => {
            keepFocus(e);
            useUi.getState().setSetupOpen(true, false);
          }}
        >
          Take the tour
        </button>
        <span aria-hidden="true"> · </span>
        <a className={styles.link} href="./?demo=1">
          Try the demo
        </a>
      </p>
      <p className={styles.bring} data-bring-board="">
        {bringBoardLead(isMacApp(navigator.userAgent))}{' '}
        <span className={styles.nowrap}>
          <button
            type="button"
            className={styles.link}
            onClick={(e) => {
              keepFocus(e);
              useUi.getState().setSettingsOpen(true, 'sync', 'bring');
            }}
          >
            Bring your board
          </button>
          : sign in to sync.
        </span>
      </p>
      <p className={styles.restore}>
        <button
          type="button"
          className={styles.quiet}
          onClick={(e) => {
            keepFocus(e);
            restoreFile.current?.click();
          }}
        >
          Restore from a backup file…
        </button>
        <input ref={restoreFile} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void onRestoreFile(e)} />
      </p>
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
