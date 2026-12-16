import { AlertTriangle, Check, Copy, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { blockText, isWorking, resultText, workingText } from '../../logic/bridgeUpdate';
import { useTracker } from '../../tracker/engine';
import { updateBridge, useBridgeUpdate } from '../../tracker/update';
import trackerStyles from '../tracker/Tracker.module.css';
import panel from '../SettingsPanel.module.css';
import reach from './BridgeReach.module.css';
import styles from './BridgeUpdate.module.css';

const COPIED_MS = 1500;

export function UpdateCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(command).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), COPIED_MS);
    });
  };
  return (
    <div className={reach.command}>
      <code className={reach.code}>{command}</code>
      <button type="button" className={panel.linkButton} onClick={copy}>
        {copied ? <Check size={13} strokeWidth={2} aria-hidden="true" /> : <Copy size={13} strokeWidth={1.75} aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/**
 * §17.7 Settings → the bridge: "Bridge update available · Update now" when the paired bridge says a newer version is
 * ready, its progress while it updates and restarts, then how it ended. Nothing at all while it's up to date.
 */
export function BridgeUpdateLine() {
  const build = useTracker((s) => s.info?.build ?? null);
  const run = useBridgeUpdate((s) => s.run);
  if (!build) return null;
  const command = build.updateCommand;

  if (isWorking(run)) {
    return (
      <div className={styles.update} data-update="working">
        <p className={styles.line} role="status">
          <RefreshCw size={13} strokeWidth={1.75} className={trackerStyles.spin} aria-hidden="true" />
          {workingText(run)}
        </p>
      </div>
    );
  }
  const result = resultText(run, command);
  if (result) {
    return (
      <div className={styles.update} data-update={run.phase}>
        <p className={`${styles.line} ${result.warn ? styles.warn : ''}`} role="status">
          {result.warn ? <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" /> : <Check size={13} strokeWidth={2} aria-hidden="true" />}
          {result.text}
        </p>
        {result.command && <UpdateCommand command={result.command} />}
      </div>
    );
  }

  const offer = build.update;
  if (!offer?.available) return null;
  if (offer.blocked || !build.updater) {
    return (
      <div className={styles.update} data-update="manual">
        <p className={styles.line}>
          Bridge update available. {offer.blocked ? `${blockText(offer.blocked)} Once that’s fixed, run:` : 'Run this in its folder:'}
        </p>
        <UpdateCommand command={command} />
      </div>
    );
  }
  return (
    <div className={styles.update} data-update="available">
      <p className={styles.line}>
        Bridge update available
        <span aria-hidden="true">·</span>
        <button type="button" className={panel.linkButton} onClick={() => void updateBridge()}>
          Update now
        </button>
      </p>
    </div>
  );
}
