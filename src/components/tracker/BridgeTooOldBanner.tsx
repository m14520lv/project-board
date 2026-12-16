import { AlertTriangle, Check, Copy, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { contractGap, isWorking, tooOldText } from '../../logic/bridgeUpdate';
import { useTracker } from '../../tracker/engine';
import { updateBridge, useBridgeUpdate } from '../../tracker/update';
import { useNotice } from '../useNotice';
import styles from './Tracker.module.css';

const COPIED_MS = 1500;

/**
 * §17.7 the one bridge-update notice that earns the header (D-177): the paired bridge is too old for this app, so
 * something stops working. It says what, and offers Update now (or the command, for a bridge that can't update itself).
 * A plain "update available" stays in Settings. It waits while "Not backed up" holds the notice slot (§9.1).
 */
export function BridgeTooOldBanner() {
  const shown = useNotice() === 'bridge-too-old';
  const build = useTracker((s) => s.info?.build ?? null);
  const run = useBridgeUpdate((s) => s.run);
  const [copied, setCopied] = useState(false);
  const breaks = build ? contractGap(build.contract) : [];
  if (!shown || !build || breaks.length === 0) return null;

  const copy = () => {
    void navigator.clipboard?.writeText(build.updateCommand).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), COPIED_MS);
    });
  };
  const working = isWorking(run);

  return (
    <div className={styles.banner} role="status" data-banner="bridge-too-old">
      <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
      <span>
        {tooOldText(breaks)}{' '}
        {build.updater ? null : (
          <>
            Run <code>{build.updateCommand}</code> in its folder.
          </>
        )}
      </span>
      {build.updater ? (
        <button type="button" className={styles.bannerButton} disabled={working} onClick={() => void updateBridge()}>
          <RefreshCw size={12} strokeWidth={2} className={working ? styles.spin : undefined} aria-hidden="true" />
          {working ? 'Updating…' : 'Update now'}
        </button>
      ) : (
        <button type="button" className={styles.bannerButton} onClick={copy}>
          {copied ? <Check size={12} strokeWidth={2} aria-hidden="true" /> : <Copy size={12} strokeWidth={2} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      )}
    </div>
  );
}
