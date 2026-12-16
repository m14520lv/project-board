import { pickNotice, type NoticeKind } from '../logic/notices';
import { useTracker } from '../tracker/engine';
import { useBackupNotice } from './BackupNotice';

/** §9.1 which proactive notice holds the one slot right now, if any. */
export function useNotice(): NoticeKind | null {
  const backup = useBackupNotice() !== null;
  const login = useTracker((s) => s.connection === 'needs_login' && !!s.info?.loginCommand);
  return pickNotice({ backup, 'bridge-login': login });
}
