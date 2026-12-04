import { useCallback, useEffect, useMemo } from 'react';
import { Board } from './components/Board';
import { EmptyBoard } from './components/EmptyBoard';
import { Header } from './components/Header';
import { MobileTabs } from './components/MobileTabs';
import { SettingsPanel } from './components/SettingsPanel';
import { Toaster } from './components/Toaster';
import { TodayRail } from './components/TodayRail';
import { MOBILE_QUERY, useMediaQuery } from './hooks/useMediaQuery';
import { useNow } from './hooks/useNow';
import { PlanCtx } from './hooks/usePlan';
import { useGlobalShortcuts } from './hooks/useShortcuts';
import { createProject, liveProjects } from './logic/ops';
import { planContext } from './logic/plan';
import { startBoard, useBoard } from './store/board';
import { useUi } from './store/ui';
import styles from './App.module.css';

const DEFAULT_WORKDAYS = [1, 2, 3, 4, 5];
const NO_HOLIDAYS: string[] = [];

export function App() {
  const now = useNow();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const openSettings = useCallback(() => useUi.getState().setSettingsOpen(true), []);
  const mode = useBoard((s) => s.mode);
  const settings = useBoard((s) => s.board?.settings);
  const hasProjects = useBoard((s) => !!s.board && liveProjects(s.board).length > 0);
  const theme = settings?.theme ?? 'auto';
  const workdays = settings?.workdays ?? DEFAULT_WORKDAYS;
  const holidays = settings?.holidays ?? NO_HOLIDAYS;
  const ctx = useMemo(() => planContext(now, { workdays, holidays }), [now, workdays, holidays]);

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
    useUi.getState().setView('board');
    window.scrollTo({ top: 0 });
  }, []);

  useGlobalShortcuts(newProject);

  return (
    <PlanCtx.Provider value={ctx}>
      <div className={styles.app}>
        <Header onNewProject={newProject} onOpenSettings={openSettings} />
        <div className={styles.layout}>
          <main id="board" className={styles.board} aria-label="Board" hidden={isMobile && view !== 'board'}>
            {mode !== 'loading' &&
              settings &&
              (hasProjects ? (
                <Board settings={settings} now={now} />
              ) : (
                <EmptyBoard onNewProject={newProject} />
              ))}
          </main>
          <TodayRail id="today-rail" touch={isMobile} hidden={isMobile && view !== 'today'} />
        </div>
        <MobileTabs view={view} onChange={setView} />
        <SettingsPanel />
        <Toaster />
      </div>
    </PlanCtx.Provider>
  );
}
