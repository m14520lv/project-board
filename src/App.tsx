import { useState } from 'react';
import { EmptyBoard } from './components/EmptyBoard';
import { Header } from './components/Header';
import { MobileTabs, type MobileView } from './components/MobileTabs';
import { TodayRail } from './components/TodayRail';
import { MOBILE_QUERY, useMediaQuery } from './hooks/useMediaQuery';
import { useNow } from './hooks/useNow';
import styles from './App.module.css';

export function App() {
  const now = useNow();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const [view, setView] = useState<MobileView>('board');

  return (
    <div className={styles.app}>
      <Header />
      <div className={styles.layout}>
        <main id="board" className={styles.board} aria-label="Board" hidden={isMobile && view !== 'board'}>
          <EmptyBoard />
        </main>
        <TodayRail id="today-rail" now={now} touch={isMobile} hidden={isMobile && view !== 'today'} />
      </div>
      <MobileTabs view={view} onChange={setView} />
    </div>
  );
}
