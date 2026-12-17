import { Download, X } from 'lucide-react';
import { dismissNudge, downloadFromNudge } from '../../voice/mac';
import { useNotice } from '../useNotice';
import styles from './Voice.module.css';

/**
 * §20 the one-time offer, after voice was used without the accurate model: one quiet gray line under the header. It's
 * last in the notice budget (§9.1), so it waits for anything that's wrong; Download or × ends it for good.
 */
export function VoiceNudge() {
  if (useNotice() !== 'voice-model') return null;
  return (
    <div className={styles.nudge} role="status" data-voice-nudge="">
      <span>Want more accurate voice text? The accurate model runs on your Mac.</span>
      <button type="button" className={styles.nudgeButton} onClick={() => void downloadFromNudge()}>
        <Download size={12} strokeWidth={2} aria-hidden="true" />
        Download (about 3 GB)
      </button>
      <button type="button" className={styles.nudgeClose} aria-label="Don’t offer the accurate model again" onClick={dismissNudge}>
        <X size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}
