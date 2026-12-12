import { AlertTriangle } from 'lucide-react';
import { bridgeOffersBackup, useBackup } from '../backup/engine';
import { useNow } from '../hooks/useNow';
import { backupNotice, hasRealContent } from '../logic/backup';
import { openSettings } from '../store/actions';
import { useBoard } from '../store/board';
import { useSync } from '../sync/engine';
import { useTracker } from '../tracker/engine';
import { Tooltip } from './Tooltip';
import styles from './BackupNotice.module.css';

/** §2.5 the header notice's words while sync is off on a real board, or null (D-167). */
export function useBackupNotice(): { label: string; tooltip: string } | null {
  const now = useNow();
  const demo = useBoard((s) => s.mode !== 'local');
  const content = useBoard((s) => !!s.board && hasRealContent(s.board));
  const syncOn = useSync((s) => s.tokenHint !== null);
  const snoozedUntil = useBackup((b) => b.snoozedUntil);
  const bridge = useTracker((t) => bridgeOffersBackup(t));
  const fileKept = useBackup((b) => (bridge && b.bridge === 'saved') || b.file === 'saved');
  return backupNotice({ demo, syncOn, content, snoozedUntil, nowMs: now.getTime(), fileKept });
}

export const useNoticeShown = () => useBackupNotice() !== null;

/**
 * A quiet line in the header beside the sync dot: a warning icon and "Not backed up" at the meta size, no fill, so it
 * never competes with the plan pills. It opens Settings → Sync. Under 600 px the header has no room for words, so
 * `BackupBadge` marks the Settings button instead.
 */
export function BackupNotice() {
  const notice = useBackupNotice();
  if (!notice) return null;
  return (
    <Tooltip content={notice.tooltip}>
      <button type="button" className={styles.notice} onClick={() => openSettings('sync')} data-backup-notice="">
        <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
        <span>{notice.label}</span>
      </button>
    </Tooltip>
  );
}

/** The phone-sized notice: a small amber dot on the Settings button. Its words are in the button's tooltip. */
export function BackupBadge({ shown }: { shown: boolean }) {
  return shown ? <span className={styles.badge} aria-hidden="true" data-backup-badge="" /> : null;
}
