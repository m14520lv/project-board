import { FolderPlus, LogOut, Plus, Search, Settings, Sparkles } from 'lucide-react';
import { memo } from 'react';
import { useScrolled } from '../hooks/useScrolled';
import { isMac, modKey } from '../lib/platform';
import { leaveDemo, openCapture, openQuickAdd } from '../store/actions';
import { useBoard } from '../store/board';
import { BackupBadge, BackupNotice, useBackupNotice } from './BackupNotice';
import { LiveSyncDot } from './SyncDot';
import { Tooltip } from './Tooltip';
import { MicButton } from './voice/MicButton';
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
  const demo = useBoard((s) => s.mode === 'demo');
  const notice = useBackupNotice();

  return (
    <header className={styles.header} data-scrolled={scrolled ? '' : undefined}>
      <div className={styles.brand} data-demo={demo ? '' : undefined}>
        <h1 className={styles.wordmark}>Projects</h1>
        {demo && (
          <div className={styles.demo} role="group" aria-label="Demo board" data-demo-badge="">
            <span className={styles.demoLabel} aria-hidden="true">
              Demo<span className={styles.demoWord}> board</span>
            </span>
            <Tooltip content="Back to your own board">
              <button type="button" className={styles.leave} onClick={leaveDemo}>
                <LogOut size={13} strokeWidth={1.75} aria-hidden="true" />
                Leave demo
              </button>
            </Tooltip>
          </div>
        )}
      </div>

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
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" className={styles.wideOnly} />
            <FolderPlus size={16} strokeWidth={1.75} aria-hidden="true" className={styles.narrowOnly} />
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
        <MicButton />
        <BackupNotice />
        <LiveSyncDot onOpenSettings={onOpenSettings} />
        <Tooltip content={notice ? `Settings · ${notice.label}` : 'Settings'}>
          <button type="button" className={styles.iconButton} onClick={() => onOpenSettings?.()} aria-label="Settings" data-settings-trigger="">
            <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
            <BackupBadge shown={notice !== null} />
          </button>
        </Tooltip>
        {/* §10.1: on phones and narrow windows, the quick way to add an item, where Reminders keeps its +. */}
        <Tooltip content="New item">
          <button type="button" className={styles.quickAdd} onClick={openQuickAdd} aria-label="New item" data-quick-add-trigger="">
            <span className={styles.quickAddDisc} aria-hidden="true">
              <Plus size={18} strokeWidth={2} />
            </span>
          </button>
        </Tooltip>
      </div>
    </header>
  );
}
