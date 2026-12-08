import { Plus, Search, Settings, Sparkles } from 'lucide-react';
import { memo } from 'react';
import { useScrolled } from '../hooks/useScrolled';
import { isMac, modKey } from '../lib/platform';
import { openCapture } from '../store/actions';
import { useBoard } from '../store/board';
import { LiveSyncDot } from './SyncDot';
import { Tooltip } from './Tooltip';
import styles from './Header.module.css';

const GLASS_AFTER_PX = 8;

interface HeaderProps {
  onNewProject?: () => void;
  onOpenSearch?: () => void;
  onOpenSettings?: (section?: 'sync' | 'tracker') => void;
}

export const Header = memo(HeaderView);

function HeaderView({ onNewProject, onOpenSearch, onOpenSettings }: HeaderProps) {
  const scrolled = useScrolled(GLASS_AFTER_PX);
  const searchKey = modKey('K');
  const ai = useBoard((s) => s.board?.settings.ai ?? false);

  return (
    <header className={styles.header} data-scrolled={scrolled ? '' : undefined}>
      <h1 className={styles.wordmark}>Projects</h1>

      <div className={styles.center}>
        <button
          type="button"
          className={styles.search}
          onClick={onOpenSearch}
          aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
          data-search-trigger=""
        >
          <Search size={14} strokeWidth={1.75} aria-hidden="true" className={styles.searchIcon} />
          <span className={styles.searchLabel}>Search</span>
          <kbd className={styles.kbd} aria-hidden="true">
            {searchKey}
          </kbd>
        </button>
      </div>

      <div className={styles.actions}>
        <Tooltip content="New project · N">
          <button
            type="button"
            className={styles.newProject}
            onClick={onNewProject}
            aria-keyshortcuts="N"
            aria-label="New project"
          >
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.newProjectLabel}>New project</span>
          </button>
        </Tooltip>
        {ai && (
          <Tooltip content="Capture with AI · C">
            <button type="button" className={styles.iconButton} onClick={() => openCapture()} aria-keyshortcuts="C" aria-label="Capture with AI" data-capture-trigger="">
              <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </Tooltip>
        )}
        <LiveSyncDot onOpenSettings={onOpenSettings} />
        <Tooltip content="Settings">
          <button type="button" className={styles.iconButton} onClick={() => onOpenSettings?.()} aria-label="Settings" data-settings-trigger="">
            <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </Tooltip>
      </div>
    </header>
  );
}
