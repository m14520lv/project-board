import { AlertTriangle, CloudOff, KeyRound, LogOut, RefreshCw, UserRound } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { defaultDeviceName, errorMessage, needsUser, settingsSyncLine, syncIndicator } from '../../logic/sync';
import { bringStart, repoPageUrl, type SyncStep } from '../../logic/syncSetup';
import type { BoardCounts } from '../../logic/merge';
import { forgetToken, resolveChoice, setDeviceName, syncNow, useSync } from '../../sync/engine';
import { useNow } from '../../hooks/useNow';
import { formatShortDate } from '../../logic/format';
import { leaveDemo } from '../../store/actions';
import { useBoard } from '../../store/board';
import { useUi } from '../../store/ui';
import styles from '../SettingsPanel.module.css';
import flow from './SyncSetup.module.css';
import { AUTHORIZATIONS_URL } from '../../logic/githubAuth';
import { beginSignIn, useSignInAvailable } from './GitHubSignIn';
import { SyncSetupFlow } from './SyncSetupFlow';
import { RecommendedTag, SyncWhy } from './SyncRecommended';
import backup from './Backup.module.css';
import { snoozeNotice, useBackup } from '../../backup/engine';
import { useNoticeShown } from '../BackupNotice';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const counts = (c: BoardCounts) => `${plural(c.projects, 'project')}, ${plural(c.items, 'item')}`;

/**
 * Settings → Sync (§2.1 step 4, §2.3): setup cards until a token is saved, then a short status card. `embedded` is the
 * tour's version: no heading, and a "Set up sync" button in place of the intro card, which the tour's own words replace.
 * The token is write-only: after saving, only `••••abcd` is shown.
 */
export function SyncSettings({ embedded = false, onActive }: { embedded?: boolean; onActive?: (active: boolean) => void } = {}) {
  const demo = useBoard((b) => b.mode === 'demo');
  const s = useSync();
  const now = useNow();
  const id = useId();
  const [device, setDevice] = useState(s.deviceName);
  const signIn = useSignInAvailable();
  // Bring your board (§19.1): opened from the welcome board for a board that's already in a repository.
  const [bring] = useState(() => !embedded && useUi.getState().settingsIntent === 'bring' && s.tokenHint === null);
  // null: the status card (or the intro when nothing is saved); a step: the cards, from there.
  const [flowAt, setFlowAt] = useState<SyncStep | 'github' | 'bring' | null>(() => (bring ? bringStart(signIn) : null));
  // Until the person moves past the first card, Bring your board follows the bridge's sign-in as it's found.
  const bringMoved = useRef(false);
  useEffect(() => {
    if (bring && !bringMoved.current) setFlowAt(bringStart(signIn));
  }, [bring, signIn]);
  const toSignIn = () => {
    beginSignIn();
    setFlowAt('github');
  };
  const [later, setLater] = useState(false);
  const snoozable = useNoticeShown() && !embedded;
  const snoozedUntil = useBackup((b) => b.snoozedUntil);

  useEffect(() => setDevice(s.deviceName), [s.deviceName]);
  // Turned off (or cancelled at the connect choice): back to the first card, not a stale "Sync is on".
  useEffect(() => {
    if (!s.tokenHint) {
      if (!bring || bringMoved.current) setFlowAt(null);
      setLater(false);
    }
  }, [s.tokenHint]);

  const configured = s.tokenHint !== null && !!s.owner && !!s.repo;
  const indicator = syncIndicator(
    { enabled: s.enabled, phase: s.phase, pending: s.pending, online: s.online, error: s.error, lastSyncedAt: s.lastSyncedAt, choosing: !!s.choice },
    now,
  );
  const blocking = s.error && needsUser(s.error) ? s.error : null;

  const statusLine = (
    <>
      <p className={styles.syncLine} data-state={indicator.state} aria-live="polite">
        {indicator.state === 'error' ? (
          <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
        ) : !s.online ? (
          <CloudOff size={13} strokeWidth={2} aria-hidden="true" />
        ) : (
          <span className={styles.syncDot} aria-hidden="true" />
        )}
        {s.choice ? 'Choose how to combine the two boards below.' : settingsSyncLine(indicator.label)}
      </p>
      <dl className={flow.details}>
        <div>
          <dt>Repository</dt>
          <dd>
            <a className={flow.repoLink} href={repoPageUrl({ owner: s.owner, repo: s.repo })} target="_blank" rel="noopener noreferrer">
              {s.owner}/{s.repo}
            </a>
          </dd>
        </div>
        {s.signedInAs ? (
          <div>
            <dt>GitHub</dt>
            <dd>
              <UserRound size={12} strokeWidth={1.75} aria-hidden="true" />
              Signed in as {s.signedInAs}
            </dd>
          </div>
        ) : (
          <div>
            <dt>Token</dt>
            <dd className="tabular">
              <KeyRound size={12} strokeWidth={1.75} aria-hidden="true" />
              {s.tokenHint}
            </dd>
          </div>
        )}
      </dl>
    </>
  );

  const section = useRef<HTMLElement>(null);
  const exit = (reason: 'later' | 'cancel' | 'done') => {
    bringMoved.current = true;
    setFlowAt(null);
    if (reason === 'later') setLater(true);
    // The cards' button goes away with them: keep focus here, on a pending connect choice first.
    requestAnimationFrame(() => {
      const root = section.current;
      if (!root || root.contains(document.activeElement)) return;
      (root.querySelector<HTMLElement>('[data-connect-first]') ?? root.querySelector<HTMLElement>('button:not([disabled])'))?.focus({ preventScroll: true });
    });
  };

  const showFlow = !demo && (flowAt !== null || (!configured && !later && !embedded));
  useEffect(() => onActive?.(showFlow), [showFlow, onActive]);

  return (
    <section
      ref={section}
      className={styles.section}
      aria-labelledby={embedded ? undefined : 'settings-sync'}
      aria-label={embedded ? 'Sync' : undefined}
      data-settings-section="sync"
    >
      {!embedded && (
        <h3 id="settings-sync" className={styles.heading}>
          Sync
        </h3>
      )}
      {demo && (
        <>
          <p className={styles.hint}>This is the demo board. It never syncs. Leave the demo to set up sync on your own board.</p>
          <button type="button" className={styles.linkButton} onClick={leaveDemo}>
            <LogOut size={13} strokeWidth={1.75} aria-hidden="true" />
            Leave demo
          </button>
        </>
      )}

      {showFlow ? (
        <SyncSetupFlow
          key={flowAt ?? 'intro'}
          start={flowAt ?? 'intro'}
          existing={bring}
          changing={(configured || embedded) && flowAt !== null && flowAt !== 'intro' && flowAt !== 'done'}
          onExit={exit}
          onStart={() => {
            bringMoved.current = true;
            setFlowAt((f) => f ?? 'intro');
          }}
          status={statusLine}
        />
      ) : configured ? (
        <div className={flow.card} role="group" aria-label="Sync status">
          {statusLine}
          {blocking && (
            <p className={styles.error} role="alert">
              {s.signedInAs && blocking === 'auth' ? 'Your GitHub sign-in ended. Sign in again to keep syncing. Your changes are safe on this device.' : errorMessage(blocking)}
            </p>
          )}
          <div className={flow.actions} data-align="start">
            {blocking && blocking !== 'invalid' && (s.signedInAs && blocking !== 'notFound' ? (
              <button type="button" className={styles.primary} onClick={toSignIn}>
                Sign in again
              </button>
            ) : (
              <button type="button" className={styles.primary} onClick={() => setFlowAt(blocking === 'notFound' ? 'repo' : 'paste')}>
                {blocking === 'notFound' ? 'Fix the repository' : 'Paste a new token'}
              </button>
            ))}
            <button type="button" className={styles.button} onClick={syncNow} disabled={s.phase === 'syncing' || !!s.choice}>
              <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
              Sync now
            </button>
            <button type="button" className={styles.button} onClick={() => (s.signedInAs && signIn ? toSignIn() : setFlowAt('repo'))}>
              Change
            </button>
            <button type="button" className={styles.cancel} onClick={forgetToken}>
              {s.signedInAs ? 'Sign out of GitHub' : 'Turn off'}
            </button>
          </div>
          {s.signedInAs && (
            <p className={flow.later}>
              Signing out forgets the sign-in on this device. To revoke access everywhere, use{' '}
              <a className={flow.repoLink} href={AUTHORIZATIONS_URL} target="_blank" rel="noopener noreferrer">
                GitHub’s Applications page
              </a>
              .
            </p>
          )}
        </div>
      ) : (
        !demo && (
          <div className={flow.off}>
            {!embedded && (
              <>
                <div className={backup.head}>
                  <span className={backup.offWord}>Sync is off</span>
                  <RecommendedTag />
                </div>
                <SyncWhy />
              </>
            )}
            <div className={styles.buttons}>
              {signIn ? (
                <>
                  <button type="button" className={styles.primary} onClick={toSignIn}>
                    Sign in with GitHub
                  </button>
                  <button type="button" className={styles.linkButton} onClick={() => setFlowAt('repo')}>
                    Use a token instead
                  </button>
                </>
              ) : (
                <button type="button" className={styles.primary} onClick={() => setFlowAt('repo')}>
                  Set up sync
                </button>
              )}
              {snoozable && (
                <button type="button" className={styles.linkButton} onClick={() => snoozeNotice()} data-snooze="">
                  Remind me in a week
                </button>
              )}
            </div>
            {!embedded && !snoozable && snoozedUntil !== null && snoozedUntil > now.getTime() && (
              <p className={styles.fieldHint}>The reminder in the header is hidden until {formatShortDate(new Date(snoozedUntil).toISOString(), now)}.</p>
            )}
          </div>
        )
      )}

      {s.choice && <ConnectChoice local={s.choice.local} remote={s.choice.remote} />}

      {configured && (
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
      )}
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
        <button ref={first} type="button" className={styles.choice} onClick={() => resolveChoice('merge')} data-connect-first>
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
