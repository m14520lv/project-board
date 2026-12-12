import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import type { BridgeReach } from '../../logic/reach';
import { bridgeInstallCommand } from '../../logic/setup';
import { BRIDGE_HTTPS_ORIGIN } from '../../tracker/bridge';
import panel from '../SettingsPanel.module.css';
import styles from './BridgeReach.module.css';

const COPIED_MS = 1500;

function InstallCommand() {
  const [copied, setCopied] = useState(false);
  const command = bridgeInstallCommand(window.location.origin);
  const copy = () => {
    void navigator.clipboard?.writeText(command).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), COPIED_MS);
    });
  };
  return (
    <div className={styles.command}>
      <code className={styles.code}>{command}</code>
      <button type="button" className={panel.linkButton} onClick={copy}>
        {copied ? <Check size={13} strokeWidth={2} aria-hidden="true" /> : <Copy size={13} strokeWidth={1.75} aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/**
 * §17.5 what to do when this browser can't use the bridge (D-148). Shared by first-run setup and Settings, so the steps
 * read the same in both.
 */
export function BridgeReachHelp({ reach }: { reach: Exclude<BridgeReach, 'found'> }) {
  if (reach === 'blocked') {
    return (
      <p className={panel.hint} data-reach={reach}>
        Your browser blocked this page from reaching apps on this device. Click the site settings icon at the left of the address bar, set
        “Local network access” to Allow, then reload this page.
      </p>
    );
  }
  if (reach === 'asking') {
    return (
      <p className={panel.hint} data-reach={reach}>
        Your browser is asking whether this page may reach apps on this device. Click Allow in its prompt by the address bar. This checks
        again on its own.
      </p>
    );
  }
  if (reach === 'needs_trust') {
    return (
      <div className={styles.help} data-reach={reach}>
        <p className={panel.hint}>
          Safari reaches the bridge only over HTTPS. Run this once in the bridge’s folder, and approve the macOS password prompt that
          trusts its certificate. Then check again.
        </p>
        <InstallCommand />
        <p className={panel.hint}>
          Still stuck? Open{' '}
          <a className={styles.link} href={`${BRIDGE_HTTPS_ORIGIN}/health`} target="_blank" rel="noopener noreferrer">
            the bridge’s HTTPS check
          </a>
          : a certificate warning means it isn’t trusted yet, and “can’t connect” means the bridge isn’t running.
        </p>
      </div>
    );
  }
  return (
    <div className={styles.help} data-reach={reach}>
      <p className={panel.hint}>
        To set it up, double-click the installer from whoever shared the bridge with you. It opens a setup page that walks you through
        each step and brings you back here.
      </p>
      <p className={panel.hint}>Already have the bridge? Run this once in its folder so it answers this page, then check again:</p>
      <InstallCommand />
    </div>
  );
}
