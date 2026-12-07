import { useNow } from '../hooks/useNow';
import { syncIndicator } from '../logic/sync';
import { useSync } from '../sync/engine';
import { Tooltip } from './Tooltip';
import styles from './SyncDot.module.css';

export type SyncState = 'local' | 'synced' | 'syncing' | 'pending' | 'error';

/** The header dot, driven by the sync engine. A red dot opens Settings at Sync, where the message is. */
export function LiveSyncDot({ onOpenSettings }: { onOpenSettings?: ((section?: 'sync') => void) | undefined }) {
  const now = useNow();
  const s = useSync();
  const { state, label } = syncIndicator(
    { enabled: s.enabled, phase: s.phase, pending: s.pending, online: s.online, error: s.error, lastSyncedAt: s.lastSyncedAt, choosing: !!s.choice },
    now,
  );
  return <SyncDot state={state} label={label} onOpenSettings={() => onOpenSettings?.('sync')} />;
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
        onClick={onOpenSettings}
        aria-label={`Sync status: ${text}`}
      >
        <span className={styles.dot} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}
