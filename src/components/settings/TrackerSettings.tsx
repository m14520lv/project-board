import { Category } from './Category';
import { ExternalLink, LogOut, Plug, RefreshCw, Unplug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNow } from '../../hooks/useNow';
import { deviceUnavailableText } from '../../lib/platform';
import { networkNeed } from '../../logic/network';
import { reachLabel, type BridgeReach } from '../../logic/reach';
import { formatSynced } from '../../logic/tracker';
import { leaveDemo } from '../../store/actions';
import { useBoard } from '../../store/board';
import { cancelPairing, connectBridge, disconnectBridge, networkHint, probeBridge, syncTracker, useTracker, type Connection } from '../../tracker/engine';
import trackerStyles from '../tracker/Tracker.module.css';
import { isStandaloneWindow } from '../../tracker/bridge';
import { BridgeReachHelp } from './BridgeReachHelp';
import { BridgeRequirement } from './BridgeRequirement';
import { BridgeUpdateLine } from './BridgeUpdateLine';
import styles from '../SettingsPanel.module.css';

/** Everything that runs through the bridge: one requirements line speaks for all of them (§9.1). */
const BRIDGE_FEATURES = ['tracker', 'ai', 'calendar', 'chat'] as const;

/** What stands between this browser and the bridge, when something does (D-148). */
export const unreachableAs = (reach: BridgeReach | null): Exclude<BridgeReach, 'found'> | null => (reach === null || reach === 'found' ? null : reach);

export function connectionLabel(c: Connection, name: string, reach: BridgeReach | null = null): string {
  const missing = unreachableAs(reach);
  switch (c) {
    case 'connected':
      return 'Connected';
    case 'checking':
      return 'Connecting…';
    case 'offline':
      return missing && missing !== 'absent' ? reachLabel(missing) : 'Not running on this Mac';
    case 'needs_login':
      return `Needs ${name} sign-in`;
    case 'needs_network':
      return `Can’t reach ${name} from this network`;
    case 'slow':
      return `${name} is slow to answer. Retrying soon.`;
    case 'error':
      return `${name} returned an error. Retrying soon.`;
    default:
      return missing ? reachLabel(missing) : 'Disconnected';
  }
}

/** While a sync is failing, the time reads as the last good one ("last synced 3m ago"), not as the current state. */
export const lastSynced = (c: Connection, synced: string): string =>
  c === 'connected' || c === 'checking' ? synced : `last ${synced.charAt(0).toLowerCase()}${synced.slice(1)}`;

/** The status dot (D-152): green when connected, amber while something is on its way, red for every other state. */
export function lineState(c: Connection, waiting: boolean, reach: BridgeReach | null): 'synced' | 'pending' | 'error' {
  if (c === 'connected') return 'synced';
  return waiting || c === 'checking' || reach === 'asking' ? 'pending' : 'error';
}

/**
 * Settings → linked tracker (§17.5). The section takes the bridge's name as soon as the bridge answers, paired or not;
 * until one ever has, it reads "Tracker". The connection is per device; links and imports sync with the board.
 */
export function TrackerSettings({embedded = false}: {embedded?:boolean} = {}) {
  const now = useNow();
  const demo = useBoard((s) => s.mode === 'demo');
  const tracker = useBoard((s) => s.board?.settings.tracker);
  const t = useTracker();
  const [note, setNote] = useState<string | null>(null);
  const name = t.info?.name ?? tracker?.name ?? 'Tracker';
  const paired = t.connection !== 'unpaired';
  // D-166: a device that can't run the bridge gets the requirements line in place of the bridge's line, steps, and buttons.
  const unavailable = !paired && deviceUnavailableText() !== null;

  useEffect(() => {
    if (!paired) void probeBridge();
  }, [paired]);
  const missing = unreachableAs(t.reach);
  // Paired on a Mac, the Mac part is settled; the line stays only while the company network still matters (D-163).
  const network = t.connection === 'needs_network' ? null : networkNeed(t.info, BRIDGE_FEATURES, 'maybe');
  const waiting = t.pairingUrl !== null || (t.probing && !paired);
  const showHelp = missing !== null && !t.pairingUrl && (t.connection === 'unpaired' || t.connection === 'offline');

  const connect = async () => {
    setNote(null);
    const r = await connectBridge();
    if (r === 'cancelled') setNote('Not connected.');
    if (r === 'expired') setNote('Not connected: the Allow page timed out. Click Connect to try again.');
  };

  return (
    <Category id="tracker" title={name} summary={demo ? 'Demo · Off' : unavailable ? 'Requires a Mac' : waiting ? 'Checking…' : connectionLabel(t.connection, name, t.reach)} embedded={embedded}>
      <p className={styles.hint}>
        Link cards to {name} items. Linked cards show the item’s status and import its updates. Other devices show the last synced
        data.
      </p>
      {unavailable && !demo && <BridgeRequirement />}
      {demo && (
        <>
          <p className={styles.hint}>This is the demo board. It never connects. Leave the demo to connect your own board.</p>
          <button type="button" className={styles.linkButton} onClick={leaveDemo}>
            <LogOut size={13} strokeWidth={1.75} aria-hidden="true" />
            Leave demo
          </button>
        </>
      )}

      {/* The demo never connects: a red "Disconnected" and a Connect that can't work would read as a fault. */}
      {!unavailable && !demo && (
        <div>
          <p className={styles.syncLine} data-state={lineState(t.connection, waiting, t.reach)} aria-live="polite">
            <span className={styles.syncDot} aria-hidden="true" />
            <span>
              Bridge: <span className={styles.syncWord}>{t.pairingUrl ? 'Waiting for Allow…' : waiting ? 'Checking…' : connectionLabel(t.connection, name, t.reach)}</span>
              {paired && t.lastSyncAt !== null && ` · ${lastSynced(t.connection, formatSynced(t.lastSyncAt, now))}`}
            </span>
          </p>

          {showHelp && missing && <BridgeReachHelp reach={missing} />}

          {t.connection === 'needs_login' && t.info?.loginCommand && (
            <p className={styles.hint}>
              Run <code>{t.info.loginCommand}</code> in Terminal, then Sync now.
            </p>
          )}

          {t.connection === 'needs_network' && <p className={styles.hint}>The bridge is running. {networkHint(t.info)}, then Sync now.</p>}

          {/* D-166 the Mac and the company network in one line, beside the buttons it's about (§9.1). Off the network, the
              state line's own hint says it instead. */}
          {(!paired || network) && <BridgeRequirement network={network} />}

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
                <a className={t.pairingBlocked ? styles.primary : styles.button} href={t.pairingUrl} target="_blank" rel="noopener noreferrer">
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
          {paired && <BridgeUpdateLine />}
          {t.pairingUrl && (
            <p className={styles.hint}>
              {isStandaloneWindow()
                ? 'The Allow page opens in your browser. Click Allow there, then come back to this window. This connects on its own.'
                : t.pairingBlocked
                  ? 'Your browser blocked the Allow window. Open the Allow page, click Allow, and come back. This connects on its own.'
                  : 'Click Allow on the bridge’s page, in a popup or a new tab. This connects on its own; then you can close that page.'}
            </p>
          )}
          {note && (
            <p className={styles.hint} role="status">
              {note}
            </p>
          )}

        </div>
      )}
    </Category>
  );
}
