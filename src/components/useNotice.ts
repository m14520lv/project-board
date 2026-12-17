import { contractGap } from '../logic/bridgeUpdate';
import { pickNotice, type NoticeKind } from '../logic/notices';
import { useTracker } from '../tracker/engine';
import { useVoiceNudge } from '../voice/mac';
import { useBackupNotice } from './BackupNotice';

/** §9.1 which proactive notice holds the one slot right now, if any. */
export function useNotice(): NoticeKind | null {
  const backup = useBackupNotice() !== null;
  const tooOld = useTracker((s) => s.connection !== 'unpaired' && !!s.info && contractGap(s.info.build.contract).length > 0);
  const login = useTracker((s) => s.connection === 'needs_login' && !!s.info?.loginCommand);
  const voice = useVoiceNudge((s) => s.wanted);
  return pickNotice({ backup, 'bridge-too-old': tooOld, 'bridge-login': login, 'voice-model': voice });
}
