import { useCallback, useEffect, useMemo, useState } from 'react';
import { Board } from './components/Board';
import { EmptyBoard } from './components/EmptyBoard';
import { Header } from './components/Header';
import { MobileTabs, type MobileView } from './components/MobileTabs';
import { Toaster } from './components/Toaster';
import { TodayRail } from './components/TodayRail';
import { MOBILE_QUERY, useMediaQuery } from './hooks/useMediaQuery';
import { useNow } from './hooks/useNow';
import { useGlobalShortcuts } from './hooks/useShortcuts';
import { createProject, liveProjects } from './logic/ops';
import { startBoard, useBoard } from './store/board';
import styles from './App.module.css';

export function App() {
  const now = useNow();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const [view, setView] = useState<MobileView>('board');
  const mode = useBoard((s) => s.mode);
  const board = useBoard((s) => s.board);
  const theme = board?.settings.theme ?? 'auto';
  const projects = useMemo(() => (board ? liveProjects(board) : []), [board]);

  useEffect(() => {
    void startBoard(window.location.search);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'auto') delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [theme]);

  const newProject = useCallback(() => {
    const { commit, setDraftProject } = useBoard.getState();
    const id = crypto.randomUUID();
    if (!commit((b, t) => createProject(b, id, t))) return;
    setDraftProject(id);
    setView('board');
    window.scrollTo({ top: 0 });
  }, []);

  useGlobalShortcuts(newProject);

  return (
    <div className={styles.app}>
      <Header onNewProject={newProject} />
      <div className={styles.layout}>
        <main id="board" className={styles.board} aria-label="Board" hidden={isMobile && view !== 'board'}>
          {mode !== 'loading' &&
            board &&
            (projects.length > 0 ? (
              <Board projects={projects} settings={board.settings} now={now} />
            ) : (
              <EmptyBoard onNewProject={newProject} />
            ))}
        </main>
        <TodayRail id="today-rail" now={now} touch={isMobile} hidden={isMobile && view !== 'today'} />
      </div>
      <MobileTabs view={view} onChange={setView} />
      <Toaster />
    </div>
  );
}
