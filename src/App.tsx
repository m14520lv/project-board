import { useEffect, useMemo } from 'react';
import { Board } from './components/Board';
import { EmptyBoard, FeatureOffer } from './components/EmptyBoard';
import { Header } from './components/Header';
import { MobileTabs } from './components/MobileTabs';
import { ArchivedDrawer } from './components/ArchivedDrawer';
import { Toaster } from './components/Toaster';
import { TodayRail } from './components/TodayRail';
import { MOBILE_QUERY, useMediaQuery } from './hooks/useMediaQuery';
import { useNow } from './hooks/useNow';
import { PlanCtx } from './hooks/usePlan';
import { useGlobalShortcuts } from './hooks/useShortcuts';
import { AssistSheets, CommandPalette, Deferred, loadDateParser, preloadDeferred, SettingsPanel, Tour } from './lazy';
import { QuickAdd } from './components/QuickAdd';
import { liveProjects } from './logic/ops';
import { takeAddParam } from './logic/quickAdd';
import { newProject, openQuickAdd, openSettings } from './store/actions';
import { planContext } from './logic/plan';
import { startBoard, useBoard } from './store/board';
import { startSync } from './sync/engine';
import { VoiceNudge } from './components/voice/VoiceNudge';
import { BridgeTooOldBanner } from './components/tracker/BridgeTooOldBanner';
import { LoginBanner } from './components/tracker/LoginBanner';
import { startTracker } from './tracker/engine';
import { startBackup } from './backup/engine';
import { useUi } from './store/ui';
import { startVoice } from './voice/mac';
import styles from './App.module.css';

const openPalette = () => useUi.getState().setPaletteOpen(true);
const openSettingsPanel = (section?: 'sync' | 'tracker') => openSettings(section ?? null);

const DEFAULT_WORKDAYS = [1, 2, 3, 4, 5];
const NO_HOLIDAYS: string[] = [];

export function App() {
  const now = useNow();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const mode = useBoard((s) => s.mode);
  const settingsOpen = useUi((s) => s.settingsOpen);
  const paletteOpen = useUi((s) => s.paletteOpen);
  const sheetOpen = useUi((s) => s.sheet !== null);
  const setupOpen = useUi((s) => s.setupOpen);
  const settings = useBoard((s) => s.board?.settings);
  const hasProjects = useBoard((s) => !!s.board && liveProjects(s.board).length > 0);
  const theme = settings?.theme ?? 'auto';
  const workdays = settings?.workdays ?? DEFAULT_WORKDAYS;
  const holidays = settings?.holidays ?? NO_HOLIDAYS;
  const ctx = useMemo(() => planContext(now, { workdays, holidays }), [now, workdays, holidays]);

  useEffect(() => {
    void startBoard(window.location.search);
    void loadDateParser();
  }, []);

  useEffect(() => {
    if (mode !== 'loading') preloadDeferred();
  }, [mode]);

  // §20: the Mac app's voice reaches the board once it's loaded; nothing loads for it anywhere else.
  useEffect(() => {
    if (mode !== 'loading') startVoice();
  }, [mode]);

  // §10.1: the home-screen shortcut "New item" opens with `?add=1`; the address goes back to plain.
  useEffect(() => {
    if (mode === 'loading') return;
    const plain = takeAddParam(window.location.href);
    if (plain === null) return;
    window.history.replaceState(window.history.state, '', plain);
    openQuickAdd();
  }, [mode]);

  // D-47: the engine reads the token itself; with no token saved it makes no requests at all.
  useEffect(() => {
    if (mode === 'local') void startSync();
  }, [mode]);

  // §17.5: with no bridge paired on this device the tracker engine makes no requests; linked cards show cached data.
  useEffect(() => {
    if (mode === 'local') startTracker();
  }, [mode]);

  // §2.5: the backup file and the browser's storage promise. Never in the demo.
  useEffect(() => {
    if (mode === 'local') startBackup();
  }, [mode]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'auto') delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [theme]);

  useGlobalShortcuts();

  return (
    <PlanCtx.Provider value={ctx}>
      <div className={styles.app}>
        <Header onNewProject={newProject} onOpenSearch={openPalette} onOpenSettings={openSettingsPanel} />
        <LoginBanner />
        <BridgeTooOldBanner />
        <VoiceNudge />
        <div className={styles.layout}>
          <main id="board" className={styles.board} aria-label="Board" hidden={isMobile && view !== 'board'}>
            {mode === 'local' && hasProjects && <FeatureOffer />}
            {mode !== 'loading' &&
              settings &&
              (hasProjects ? <Board settings={settings} now={now} /> : <EmptyBoard onNewProject={newProject} />)}
            {mode !== 'loading' && <ArchivedDrawer now={now} />}
          </main>
          <TodayRail id="today-rail" touch={isMobile} hidden={isMobile && view !== 'today'} />
        </div>
        <MobileTabs view={view} onChange={setView} />
        <Deferred when={settingsOpen}>
          <SettingsPanel />
        </Deferred>
        <Deferred when={paletteOpen}>
          <CommandPalette />
        </Deferred>
        <Deferred when={sheetOpen}>
          <AssistSheets />
        </Deferred>
        <Deferred when={setupOpen}>
          <Tour />
        </Deferred>
        {mode !== 'loading' && <QuickAdd />}
        <Toaster />
      </div>
    </PlanCtx.Provider>
  );
}
