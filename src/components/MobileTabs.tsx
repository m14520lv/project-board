import { motion } from 'motion/react';
import { memo, useRef, type KeyboardEvent } from 'react';
import { springLayout } from '../styles/motion';
import styles from './MobileTabs.module.css';

export type MobileView = 'board' | 'today';

const TABS: { id: MobileView; label: string; panel: string }[] = [
  { id: 'board', label: 'Board', panel: 'board' },
  { id: 'today', label: 'Today', panel: 'today-rail' },
];

interface MobileTabsProps {
  view: MobileView;
  onChange: (view: MobileView) => void;
}

/** Bottom glass segmented control below 900 px (§10). */
export const MobileTabs = memo(MobileTabsView);

function MobileTabsView({ view, onChange }: MobileTabsProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = view === 'board' ? 1 : 0;
    const tab = TABS[next];
    if (!tab) return;
    onChange(tab.id);
    refs.current[next]?.focus();
  };

  return (
    <nav className={styles.nav} aria-label="View">
      <div className={styles.control} role="tablist" aria-label="View" onKeyDown={onKeyDown}>
        {TABS.map((tab, i) => {
          const selected = tab.id === view;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={tab.panel}
              tabIndex={selected ? 0 : -1}
              className={styles.tab}
              onClick={() => onChange(tab.id)}
            >
              {selected && (
                <motion.span layoutId="mobile-tab-indicator" className={styles.indicator} transition={springLayout} />
              )}
              <span className={styles.label}>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
