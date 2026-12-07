import { AlertTriangle, CloudOff, KeyRound, RefreshCw } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { defaultDeviceName, errorMessage, needsUser, syncIndicator } from '../../logic/sync';
import type { BoardCounts } from '../../logic/merge';
import { connect, forgetToken, resolveChoice, setDeviceName, syncNow, useSync } from '../../sync/engine';
import { useNow } from '../../hooks/useNow';
import { useBoard } from '../../store/board';
import styles from '../SettingsPanel.module.css';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const counts = (c: BoardCounts) => `${plural(c.projects, 'project')}, ${plural(c.items, 'item')}`;

/** Settings → Sync (§2.1 step 4, §2.3). The token field is write-only: after saving, only `••••abcd` is shown. */
export function SyncSettings() {
  const demo = useBoard((b) => b.mode === 'demo');
  const s = useSync();
  const now = useNow();
  const id = useId();
  const [owner, setOwner] = useState(s.owner);
  const [repo, setRepo] = useState(s.repo || 'project-board-data');
  const [token, setToken] = useState('');
  const [editing, setEditing] = useState(!s.tokenHint);
  const [device, setDevice] = useState(s.deviceName);
  const tokenInput = useRef<HTMLInputElement>(null);

  useEffect(() => setDevice(s.deviceName), [s.deviceName]);
  useEffect(() => {
    if (s.error === 'auth' || s.error === 'forbidden') setEditing(true);
  }, [s.error]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const t = token.trim();
    if (!owner.trim() || !repo.trim() || (!t && !s.tokenHint)) return;
    connect(owner, repo, t || null);
    setToken('');
    setEditing(false);
  };

  const indicator = syncIndicator(
    { enabled: s.enabled, phase: s.phase, pending: s.pending, online: s.online, error: s.error, lastSyncedAt: s.lastSyncedAt, choosing: !!s.choice },
    now,
  );
  const blocking = s.error && needsUser(s.error);

  return (
    <section className={styles.section} aria-labelledby="settings-sync" data-settings-section="sync">
      <h3 id="settings-sync" className={styles.heading}>
        Sync
      </h3>
      <p className={styles.hint}>
        Keep this board in a private GitHub repo and use it on every device. Sync is off until you save a token here.
      </p>
      {demo && <p className={styles.hint}>This is the demo board. It never syncs; open the app without ?demo=1 to set up sync.</p>}

      {s.enabled && (
        <p className={styles.syncLine} data-state={indicator.state} aria-live="polite">
          {indicator.state === 'error' ? (
            <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
          ) : !s.online ? (
            <CloudOff size={13} strokeWidth={2} aria-hidden="true" />
          ) : (
            <span className={styles.syncDot} aria-hidden="true" />
          )}
          {s.choice ? 'Choose how to combine the two boards below.' : indicator.label}
        </p>
      )}

      {blocking && (
        <p className={styles.error} role="alert">
          {errorMessage(s.error!)}
        </p>
      )}

      {s.choice && <ConnectChoice local={s.choice.local} remote={s.choice.remote} />}

      <form className={styles.form} onSubmit={save} aria-label="GitHub sync" inert={demo}>
        <div className={styles.fieldRow}>
          <label className={styles.field}>
            <span className={styles.label}>Owner</span>
            <input
              className={styles.input}
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              placeholder="your-github-name"
              required
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Repository</span>
            <input
              className={styles.input}
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              required
            />
          </label>
        </div>

        {editing ? (
          <label className={styles.field}>
            <span className={styles.label}>Token</span>
            <input
              ref={tokenInput}
              className={styles.input}
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              placeholder="github_pat_…"
              aria-describedby={`${id}-token-hint`}
              required={!s.tokenHint}
            />
            <span id={`${id}-token-hint`} className={styles.fieldHint}>
              Fine-grained, this repo only, Contents: Read and write. It stays on this device.
            </span>
          </label>
        ) : (
          <div className={styles.field}>
            <span className={styles.label}>Token</span>
            <div className={styles.tokenRow}>
              <span className={`${styles.tokenHint} tabular`}>
                <KeyRound size={13} strokeWidth={1.75} aria-hidden="true" />
                {s.tokenHint}
              </span>
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => {
                  setEditing(true);
                  requestAnimationFrame(() => tokenInput.current?.focus());
                }}
              >
                Replace
              </button>
            </div>
          </div>
        )}

        <div className={styles.buttons}>
          <button type="submit" className={styles.primary}>
            {s.enabled ? 'Save' : 'Turn on sync'}
          </button>
          {s.enabled && (
            <button type="button" className={styles.button} onClick={syncNow} disabled={s.phase === 'syncing' || !!s.choice}>
              <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
              Sync now
            </button>
          )}
          {s.tokenHint && (
            <button
              type="button"
              className={styles.cancel}
              onClick={() => {
                forgetToken();
                setEditing(true);
              }}
            >
              Forget token
            </button>
          )}
        </div>
      </form>

      <label className={styles.field} inert={demo}>
        <span className={styles.label}>This device</span>
        <input
          className={styles.input}
          value={device}
          onChange={(e) => setDevice(e.target.value)}
          onBlur={() => setDeviceName(device)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          autoComplete="off"
          placeholder={defaultDeviceName(navigator.userAgent)}
          aria-describedby={`${id}-device-hint`}
        />
        <span id={`${id}-device-hint`} className={styles.fieldHint}>
          Shown in History, so you can tell which device made a change.
        </span>
      </label>
    </section>
  );
}

function ConnectChoice({ local, remote }: { local: BoardCounts; remote: BoardCounts }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className={styles.confirm} role="group" aria-labelledby="connect-title" aria-describedby="connect-text">
      <p id="connect-title" className={styles.confirmTitle}>
        This device and GitHub both have a board
      </p>
      <p id="connect-text" className={styles.confirmText}>
        This device: {counts(local)}. GitHub: {counts(remote)}. Nothing has been written yet. Pick how to combine them.
      </p>
      <div className={styles.choices}>
        <button ref={first} type="button" className={styles.choice} onClick={() => resolveChoice('merge')}>
          <span className={styles.choiceTitle}>Merge both</span>
          <span className={styles.choiceText}>Keep everything from both. Where the same thing changed, the newer edit wins.</span>
        </button>
        <button type="button" className={styles.choice} onClick={() => resolveChoice('local')}>
          <span className={styles.choiceTitle}>Keep this device</span>
          <span className={styles.choiceText}>Replace GitHub’s board with this one ({counts(local)}).</span>
        </button>
        <button type="button" className={styles.choice} onClick={() => resolveChoice('remote')}>
          <span className={styles.choiceTitle}>Keep GitHub</span>
          <span className={styles.choiceText}>Replace this device’s board with GitHub’s ({counts(remote)}).</span>
        </button>
      </div>
      <div className={styles.confirmActions}>
        <button type="button" className={styles.cancel} onClick={() => resolveChoice(null)}>
          Cancel and turn sync off
        </button>
      </div>
    </div>
  );
}
