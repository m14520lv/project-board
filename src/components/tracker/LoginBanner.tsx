import { AlertTriangle, Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { useTracker } from '../../tracker/engine';
import { useNotice } from '../useNotice';
import styles from './Tracker.module.css';

const COPIED_MS = 1500;

/**
 * §17.5: when the bridge's CLI needs a sign-in it can't do on its own, say so once, with the command to copy. It waits
 * while "Not backed up" holds the notice slot (§9.1); Settings and the sync dot's tooltip say it meanwhile.
 */
export function LoginBanner() {
  const shown = useNotice() === 'bridge-login';
  const info = useTracker((s) => s.info);
  const [copied, setCopied] = useState(false);
  if (!shown || !info?.loginCommand) return null;

  const copy = () => {
    void navigator.clipboard?.writeText(info.loginCommand).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), COPIED_MS);
    });
  };

  return (
    <div className={styles.banner} role="status">
      <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
      <span>
        {info.loginHint}: run <code>{info.loginCommand}</code>
      </span>
      <button type="button" className={styles.bannerButton} onClick={copy}>
        {copied ? <Check size={12} strokeWidth={2} aria-hidden="true" /> : <Copy size={12} strokeWidth={2} aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}
