import { AlertTriangle, CloudOff, ExternalLink, Plug, RefreshCw, Unplug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNow } from '../../hooks/useNow';
import { formatSynced } from '../../logic/tracker';
import { useBoard } from '../../store/board';
import { cancelPairing, connectBridge, disconnectBridge, probeBridge, syncTracker, useTracker, type Connection } from '../../tracker/engine';
import trackerStyles from '../tracker/Tracker.module.css';
import styles from '../SettingsPanel.module.css';

export function connectionLabel(c: Connection, name: string): string {
  switch (c) {
    case 'connected':
      return 'Connected';
    case 'checking':
      return 'Connecting…';
    case 'offline':
      return 'Not running on this Mac';
    case 'needs_login':
      return `Needs ${name} sign-in`;
    case 'error':
      return 'Not responding. Retrying with backoff.';
    default:
      return 'Not connected on this device';
  }
}

/**
 * Settings → linked tracker (§17.5). The section takes the bridge's name ("Work Tracker"); before any pairing it reads
 * "Tracker". The connection is per device; links, imports and the auto-post choice sync with the board.
 */
export function TrackerSettings() {
  const now = useNow();
  const demo = useBoard((s) => s.mode === 'demo');
  const tracker = useBoard((s) => s.board?.settings.tracker);
  const t = useTracker();
  const [note, setNote] = useState<string | null>(null);
  const name = t.info?.name ?? tracker?.name ?? 'Tracker';
  const paired = t.connection !== 'unpaired';

  useEffect(() => {
    if (!paired) void probeBridge();
  }, [paired]);

  const connect = async () => {
    setNote(null);
    const r = await connectBridge();
    if (r === 'not_running') setNote('The bridge isn’t running on this Mac. Install it once with npm run bridge:install (see the README), then try again.');
    if (r === 'cancelled') setNote('Not connected.');
    if (r === 'expired') setNote('Not connected: the Allow page timed out. Click Connect to try again.');
  };

  const setAutoPost = (autoPost: boolean) =>
    useBoard.getState().commit((b, at) => ({ ...b, settings: { ...b.settings, tracker: { ...b.settings.tracker, autoPost }, updatedAt: at } }));

  return (
    <section className={styles.section} aria-labelledby="settings-tracker" data-settings-section="tracker">
      <h3 id="settings-tracker" className={styles.heading}>
        {name}
      </h3>
      <p className={styles.hint}>
        Link cards to {name} items through a small bridge on your Mac. Linked cards show the item’s status and import its updates. Other
        devices show the last synced data.
      </p>
      {demo && <p className={styles.hint}>This is the demo board. It never connects; open the app without ?demo=1 to connect.</p>}

      <div inert={demo}>
        <p className={styles.syncLine} data-state={t.connection === 'connected' ? 'synced' : t.connection === 'checking' || !paired ? 'local' : 'error'} aria-live="polite">
          {t.connection === 'offline' ? (
            <CloudOff size={13} strokeWidth={2} aria-hidden="true" />
          ) : t.connection === 'needs_login' || t.connection === 'error' ? (
            <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
          ) : (
            <span className={styles.syncDot} aria-hidden="true" />
          )}
          Bridge: {t.pairingUrl ? 'Waiting for Allow…' : connectionLabel(t.connection, name)}
          {paired && t.lastSyncAt !== null && ` · ${formatSynced(t.lastSyncAt, now)}`}
        </p>

        {t.connection === 'needs_login' && t.info?.loginCommand && (
          <p className={styles.hint}>
            Run <code>{t.info.loginCommand}</code> in Terminal, then Sync now.
          </p>
        )}

        <div className={styles.buttons}>
          {paired ? (
            <>
              <button type="button" className={styles.button} disabled={t.syncing} onClick={() => void syncTracker()}>
                <RefreshCw size={14} strokeWidth={1.75} className={t.syncing ? trackerStyles.spin : undefined} aria-hidden="true" />
                Sync now
              </button>
              <button type="button" className={styles.button} onClick={() => void disconnectBridge()}>
                <Unplug size={14} strokeWidth={1.75} aria-hidden="true" />
                Disconnect
              </button>
            </>
          ) : t.pairingUrl ? (
            <>
              <a className={styles.button} href={t.pairingUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
                Open the Allow page
              </a>
              <button type="button" className={styles.button} onClick={cancelPairing}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className={styles.button} onClick={() => void connect()}>
              <Plug size={14} strokeWidth={1.75} aria-hidden="true" />
              Connect {name}
            </button>
          )}
        </div>
        {t.pairingUrl && (
          <p className={styles.hint}>Click Allow on the bridge’s page, in a popup or a new tab. This connects on its own; then you can close that page.</p>
        )}
        {note && (
          <p className={styles.hint} role="status">
            {note}
          </p>
        )}

        <label className={trackerStyles.toggle}>
          <input type="checkbox" checked={tracker?.autoPost ?? false} onChange={(e) => setAutoPost(e.target.checked)} />
          <span>
            Auto-post new statuses to linked {name} items
            <span className={trackerStyles.toggleHint}>A new status on a linked card posts after 10 seconds, with Undo.</span>
          </span>
        </label>
      </div>
    </section>
  );
}
