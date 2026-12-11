import { useNow } from '../hooks/useNow';
import { reachReason, type BridgeReach } from '../logic/reach';
import { syncIndicator } from '../logic/sync';
import { useBoard } from '../store/board';
import { useSync } from '../sync/engine';
import { useTracker, type Connection } from '../tracker/engine';
import { Tooltip } from './Tooltip';
import styles from './SyncDot.module.css';

export type SyncState = 'local' | 'synced' | 'syncing' | 'pending' | 'error';

/** A tracker problem worth surfacing in the header (§17.5), or null. */
export function trackerIssue(c: Connection, name: string, reach: BridgeReach | null = null): { state: SyncState; text: string } | null {
  if (c === 'needs_login') return { state: 'error', text: `${name}: sign-in needed` };
  // Red, like the Settings line: the bridge is disconnected for now (D-152).
  if (c === 'offline') return { state: 'error', text: `${name}: ${reachReason(reach)}` };
  if (c === 'needs_network') return { state: 'error', text: `${name}: not reachable from this network` };
  if (c === 'slow') return { state: 'error', text: `${name}: slow to answer` };
  if (c === 'error') return { state: 'error', text: `${name}: last sync failed` };
  return null;
}

/**
 * The header dot, driven by the sync engine and the tracker bridge. A sync error wins; otherwise a tracker problem shows
 * and its words join the tooltip. Clicking opens Settings where the message is.
 */
export function LiveSyncDot({ onOpenSettings }: { onOpenSettings?: ((section?: 'sync' | 'tracker') => void) | undefined }) {
  const now = useNow();
  const s = useSync();
  const connection = useTracker((t) => t.connection);
  const reach = useTracker((t) => t.reach);
  const name = useBoard((b) => b.board?.settings.tracker.name ?? 'Tracker');
  const sync = syncIndicator(
    { enabled: s.enabled, phase: s.phase, pending: s.pending, online: s.online, error: s.error, lastSyncedAt: s.lastSyncedAt, choosing: !!s.choice },
    now,
  );
  const issue = trackerIssue(connection, name, reach);
  if (issue && sync.state !== 'error') {
    const state = issue.state === 'error' || sync.state !== 'syncing' ? issue.state : sync.state;
    return <SyncDot state={state} label={`${sync.label} · ${issue.text}`} onOpenSettings={() => onOpenSettings?.('tracker')} />;
  }
  return <SyncDot state={sync.state} label={sync.label} onOpenSettings={() => onOpenSettings?.('sync')} />;
}

interface SyncDotProps {
  state?: SyncState;
  label?: string;
  onOpenSettings?: (() => void) | undefined;
}

const DEFAULT_LABEL: Record<SyncState, string> = {
  local: 'Saved on this device · Sync is off',
  synced: 'Synced',
  syncing: 'Syncing…',
  pending: 'Changes waiting',
  error: 'Sync error · open Settings',
};

/** 8 px sync indicator (§2.2). The tooltip carries the words, so state never relies on color alone. */
export function SyncDot({ state = 'local', label, onOpenSettings }: SyncDotProps) {
  const text = label ?? DEFAULT_LABEL[state];
  return (
    <Tooltip content={text}>
      <button
        type="button"
        className={styles.button}
        data-state={state}
        data-tour="sync"
        onClick={onOpenSettings}
        aria-label={`Sync status: ${text}`}
      >
        <span className={styles.dot} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}
