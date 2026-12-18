import { Category, revealCategory } from './Category';
import { AlertTriangle, Check, ExternalLink, Info, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { deviceBridgeSupport } from '../../lib/platform';
import { isWorking } from '../../logic/bridgeUpdate';
import { DOCK_DISMISS_KEY, macAppReleaseUrl, showDockNudge } from '../../logic/dockApp';
import { formatQuota } from '../../logic/voice';
import { VOICE_PREFS_KEY } from '../../logic/voiceKeys';
import {
  accurateLine,
  cloudErrorText,
  liveEngine,
  progressRatio,
  quotaUsed,
  readVoicePrefs,
  readWordLimit,
  resetsText,
  usageText,
  MAX_WORD_LIMIT,
  MIN_WORD_LIMIT,
  type AccurateModel,
  type VoicePrefs,
  type VoiceStatus,
} from '../../logic/voiceStatus';
import { useBoard } from '../../store/board';
import { BridgeError, bridgeOrigin, getToken } from '../../tracker/bridge';
import { syncTracker, useTracker } from '../../tracker/engine';
import { updateBridge, useBridgeUpdate } from '../../tracker/update';
import { bridgeSetupUrl, downloadModel, getVoiceStatus, pauseModel, removeCloudKey, removeModel, setWordLimit } from '../../voice/client';
import { inMacApp, macHasVoice, postToMac } from '../../voice/mac';
import trackerStyles from '../tracker/Tracker.module.css';
import panel from '../SettingsPanel.module.css';
import { BridgeUpdateLine, UpdateCommand } from './BridgeUpdateLine';
import { useStandalone } from './DockAppNudge';
import { ExplainedToggle } from './Explainer';
import styles from './VoiceSettings.module.css';

/** While the model downloads, the bar moves; otherwise a slow look for changes made in the Mac app. */
const FAST_MS = 1500;
const SLOW_MS = 15_000;

type Load = { kind: 'loading' | 'old' | 'offline' | 'unpaired' | 'error' } | { kind: 'ok'; status: VoiceStatus };

/**
 * §20 Settings → Voice. Voice itself is the Mac app's: this section shows how it's set up on the bridge and offers the
 * downloads and limits that live there. It reads `/voice/status` only while Settings is open. A cloud key is never
 * typed here; "Add your key" hands off to the Mac app (or the bridge's own page), which keeps it in the keychain.
 */
export function VoiceSettings() {
  const demo = useBoard((s) => s.mode === 'demo');
  const trackerName = useBoard((s) => s.board?.settings.tracker.name ?? 'the bridge');
  const paired = useTracker((s) => s.connection !== 'unpaired') && !!getToken();

  const run = useBridgeUpdate((s) => s.run);
  const build = useTracker((s) => s.info?.build);
  const offline = useTracker((s) => s.connection === 'offline');
  const native = !demo && deviceBridgeSupport() === 'mac' && macHasVoice();
  const updating = isWorking(run);
  // Contract 2 has an updater but no voice routes. Its preflight can fail before any HTTP status reaches the page.
  const old = !!build && build.contract < 3 && !offline;
  const { load, refresh, setAccurate } = useVoiceStatus(native && paired && !updating && !old, build?.commit);
  let body;
  let summary: string;
  if (!native) {
    summary = demo ? 'Demo · Off' : inMacApp() ? 'Update Mac app' : 'Requires Mac app';
    body = <NeedsApp demo={demo} />;
  } else if (updating) {
    summary = run.phase === 'restarting' || (run.phase === 'running' && run.step === 'restarting') ? 'Bridge restarting…' : 'Bridge updating…';
    body = <p className={panel.hint} role="status">{summary} Voice will reconnect automatically.</p>;
  } else if (!paired || load.kind === 'unpaired') {
    summary = 'Board disconnected';
    body = (
      <>
        <p className={panel.hint}>Voice runs through the bridge on your Mac. Connect it under {trackerName}.</p>
        <button type="button" className={panel.linkButton} onClick={() => revealCategory('tracker')}>Open board connection</button>
      </>
    );
  } else if (old || load.kind === 'old') {
    summary = 'Update bridge';
    body = <BridgeTooOld />;
  } else if (load.kind === 'ok') {
    const { accurate, labels } = load.status;
    summary = accurate.state === 'not_installed' ? 'Model download needed' : accurate.state === 'error' ? 'Download failed' : accurateLine(accurate, labels.sharedSource);
    body = <VoiceReady status={load.status} refresh={refresh} setAccurate={setAccurate} />;
  } else if (load.kind === 'loading') {
    summary = 'Checking…';
    body = <p className={panel.hint}>Checking voice on the bridge…</p>;
  } else {
    summary = load.kind === 'offline' ? 'Bridge offline' : 'Status unavailable';
    body = (
      <>
        <Problem text={load.kind === 'offline' ? 'The bridge is offline. Start it on your Mac, then try again.' : 'The bridge didn’t return voice status. Try again in a moment.'} />
        <button type="button" className={panel.button} onClick={() => { void syncTracker(); void refresh(); }}>Try again</button>
      </>
    );
  }

  return (
    <Category id="voice" title="Voice" summary={summary}>
      {body}
      {native && <>
        <p className={panel.hint}>The board and Mac voice pair separately. If the shortcut asks to connect, pair voice in the Mac app.</p>
        <button type="button" className={panel.linkButton} onClick={() => postToMac({ type: 'settings' })}>Open Mac voice settings</button>
      </>}
    </Category>
  );
}

function NeedsApp({ demo }: { demo: boolean }) {
  const standalone = useStandalone();
  const mac = deviceBridgeSupport() === 'mac';
  const app = inMacApp();
  // Settings → Basics already offers the app in a Mac browser; one download path (D-175) unless it was dismissed.
  const basicsOffers = showDockNudge({ userAgent: navigator.userAgent, standalone, maxTouchPoints: navigator.maxTouchPoints }, dockDismissed(), demo);
  return (
    <>
      <p className={panel.hint}>
        {demo
          ? 'Voice works in the Project Board Mac app with the bridge, so the demo can’t record.'
          : app
            ? 'Voice needs the latest Project Board Mac app.'
            : mac
              ? `Voice needs the Project Board Mac app: hold a shortcut, say what to add or send, and confirm what it proposes.${basicsOffers ? ' Get it under Use it as a Mac app.' : ''}`
              : 'Voice needs the Project Board Mac app, on a Mac with the bridge.'}
      </p>
      {mac && !demo && (app || !basicsOffers) && (
        <div className={panel.buttons}>
          <a className={panel.button} href={macAppReleaseUrl(window.location)} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
            {app ? 'Get the latest Mac app' : 'Get the Mac app'}
          </a>
        </div>
      )}
    </>
  );
}

const dockDismissed = (): boolean => {
  try {
    return localStorage.getItem(DOCK_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
};

function useVoiceStatus(enabled: boolean, commit: string | null | undefined) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const timer = useRef<number | undefined>(undefined);
  const generation = useRef(0);
  const live = useRef(false);

  const refresh = useCallback(async () => {
    if (!live.current) return;
    const request = ++generation.current;
    window.clearTimeout(timer.current);
    let next: Load;
    try {
      next = { kind: 'ok', status: await getVoiceStatus() };
    } catch (err) {
      const reason = err instanceof BridgeError ? err.kind : 'error';
      next = { kind: reason === 'not_found' ? 'old' : reason === 'offline' || reason === 'unpaired' ? reason : 'error' };
      if (request === generation.current && reason === 'unpaired') void syncTracker();
    }
    if (request !== generation.current) return;
    setLoad(next);
    const fast = next.kind === 'ok' && (next.status.accurate.state === 'downloading' || next.status.live.speechify.pending);
    timer.current = window.setTimeout(() => void refresh(), fast ? FAST_MS : SLOW_MS);
  }, []);

  useEffect(() => {
    setLoad({ kind: 'loading' });
    if (!enabled) return;
    live.current = true;
    void refresh();
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      generation.current++;
      live.current = false;
      window.clearTimeout(timer.current);
    };
  }, [enabled, commit, refresh]);

  const setAccurate = useCallback((accurate: AccurateModel | null) => {
    if (accurate) setLoad((l) => (l.kind === 'ok' ? { kind: 'ok', status: { ...l.status, accurate } } : l));
    void refresh();
  }, [refresh]);

  return { load, refresh, setAccurate };
}

function usePrefs() {
  const [prefs, setPrefs] = useState<VoicePrefs>(() => readVoicePrefs(localStorage.getItem(VOICE_PREFS_KEY)));
  const update = (patch: Partial<VoicePrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try {
      localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(next));
    } catch {
      // Private mode: the choice lasts for this page.
    }
    postToMac({ type: 'prefs', prefs: next });
  };
  return [prefs, update] as const;
}

function BridgeTooOld() {
  const build = useTracker((s) => s.info?.build ?? null);
  const run = useBridgeUpdate((s) => s.run);
  return (
    <div data-voice="too-old">
      <p className={panel.hint}>Update the bridge to use voice.</p>
      {run.phase === 'done' && build ? (
        <>
          <p className={panel.hint}>This version still has no voice support. Check again or run this in the bridge folder:</p>
          <UpdateCommand command={build.updateCommand} />
          <button type="button" className={panel.linkButton} onClick={() => void syncTracker()}>Check again</button>
        </>
      ) : run.phase !== 'idle' ? (
        <BridgeUpdateLine />
      ) : build?.updater ? (
        <div className={`${panel.buttons} ${styles.gap}`}>
          <button type="button" className={panel.button} onClick={() => void updateBridge()}>
            <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
            Update now
          </button>
        </div>
      ) : (
        build && <UpdateCommand command={build.updateCommand} />
      )}
    </div>
  );
}

interface ReadyProps {
  status: VoiceStatus;
  refresh: () => Promise<void>;
  setAccurate: (model: AccurateModel | null) => void;
}

function VoiceReady({ status, refresh, setAccurate }: ReadyProps) {
  const [prefs, setPrefs] = usePrefs();
  const cloud = status.live.speechify;
  const engine = liveEngine(prefs, cloud.connected);
  const liveName = useId();

  return (
    <div className={styles.stack}>
      <AccurateCard model={status.accurate} name={status.labels.accurate} sharedSource={status.labels.sharedSource} setAccurate={setAccurate} />
      <p className={styles.row}>
        <span>Shortcut</span>
        <span className={styles.rowValue}>Set in the Mac app</span>
        <button type="button" className={panel.linkButton} aria-label="Change the shortcut in the Mac app" onClick={() => postToMac({ type: 'settings' })}>
          Change
        </button>
      </p>

      <fieldset className={styles.choice}>
        <legend className={styles.legend}>Live text while you speak</legend>
        <label className={trackerStyles.toggle}>
          <input type="radio" name={liveName} checked={engine === 'apple'} onChange={() => setPrefs({ live: 'apple' })} />
          <span>
            On this Mac
            <span className={trackerStyles.toggleHint}>Apple’s on-device speech. Nothing leaves your Mac.</span>
          </span>
        </label>
        <label className={`${trackerStyles.toggle} ${cloud.connected ? '' : styles.off}`}>
          <input type="radio" name={liveName} checked={engine === 'cloud'} disabled={!cloud.connected} onChange={() => setPrefs({ live: 'cloud' })} />
          <span>
            {status.labels.speechify} cloud live
            <span className={trackerStyles.toggleHint}>
              {cloud.pending ? 'Checking your key…' : cloud.connected ? 'Faster with names and jargon. Audio goes to the service with your key.' : 'Add your key below to use it.'}
            </span>
          </span>
        </label>
      </fieldset>

      <ExplainedToggle topic="voice">
        <label className={trackerStyles.toggle}>
          <input type="checkbox" checked={prefs.accurate} onChange={(e) => setPrefs({ accurate: e.target.checked })} />
          <span>
            Accurate final pass
            <span className={trackerStyles.toggleHint}>
              {status.accurate.state === 'ready'
                ? 'When you stop, the text is checked again on your Mac before anything is proposed.'
                : 'Needs the accurate model above. Until then, the live text is used.'}
            </span>
          </span>
        </label>
      </ExplainedToggle>

      <Category id="cloud" title="Advanced voice" summary={`${status.labels.speechify} · ${cloud.pending ? 'Checking key…' : cloud.connected ? 'Connected' : 'Optional'}`}>
        <CloudCard status={status} refresh={refresh} />
      </Category>

      <p className={styles.note}>
        {status.slack.canSend
          ? 'Slack: messages go out from the Mac app after you confirm each one.'
          : 'Slack: sending isn’t set up on the bridge, so voice offers Copy and open Slack instead.'}
      </p>
      <p className={styles.note}>Keep the Mac app open at login so the shortcut always works. You can turn that on in the Mac app.</p>
    </div>
  );
}

function AccurateCard({ model, name, sharedSource, setAccurate }: { model: AccurateModel; name: string; sharedSource: string | null; setAccurate: (m: AccurateModel | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const act = (fn: () => Promise<AccurateModel | null>) => async () => {
    setBusy(true);
    setFailed(false);
    setConfirming(false);
    try {
      setAccurate(await fn());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const line = accurateLine(model, sharedSource);
  const moving = model.state === 'downloading' || model.state === 'paused';
  const ratio = progressRatio(model.progress);
  const state = model.state === 'ready' ? 'synced' : model.state === 'error' ? 'error' : undefined;

  return (
    <div className={styles.card} data-accurate={model.state} aria-busy={busy || undefined}>
      <p className={styles.cardTitle}>{name} model</p>
      <p className={panel.syncLine} data-state={state} role="status">
        {model.state === 'error' ? (
          <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
        ) : model.state === 'unsupported' ? (
          <Info size={13} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <span className={panel.syncDot} aria-hidden="true" />
        )}
        {model.state === 'ready' ? (
          <span>
            <span className={panel.syncWord}>Ready</span>
            {line.slice('Ready'.length)}
          </span>
        ) : (
          <span className={model.state === 'error' ? panel.syncWord : undefined}>{line}</span>
        )}
      </p>
      {moving && model.phase !== 'runtime' && model.phase !== 'verify' && (
        <div
          className={styles.bar}
          role="progressbar"
          aria-label={`${name} model download`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={model.progress?.total ? Math.round(ratio * 100) : undefined}
          data-paused={model.state === 'paused' ? '' : undefined}
        >
          <span className={styles.fill} style={{ '--ratio': ratio } as CSSProperties} />
        </div>
      )}
      {model.state === 'not_installed' && <p className={styles.cardHint}>Runs on your Mac and never sends audio anywhere. The download is about 3 GB.</p>}
      {failed && (
        <p className={`${panel.syncLine} ${styles.problem}`} data-state="error" role="alert">
          <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
          The bridge didn’t answer. Try again.
        </p>
      )}
      {confirming ? (
        <div className={panel.confirmActions}>
          <button type="button" className={panel.cancel} onClick={() => setConfirming(false)}>
            Keep it
          </button>
          <button type="button" className={panel.danger} onClick={act(removeModel)}>
            Remove model
          </button>
        </div>
      ) : (
        <div className={panel.buttons}>
          {model.state === 'not_installed' && (
            <button type="button" className={panel.button} disabled={busy} onClick={act(downloadModel)}>
              Download (about 3 GB)
            </button>
          )}
          {model.state === 'downloading' && (
            <button type="button" className={panel.button} disabled={busy} onClick={act(pauseModel)}>
              Pause
            </button>
          )}
          {model.state === 'paused' && (
            <button type="button" className={panel.button} disabled={busy} onClick={act(downloadModel)}>
              Resume
            </button>
          )}
          {moving && (
            <button type="button" className={panel.button} disabled={busy} onClick={act(removeModel)}>
              Cancel
            </button>
          )}
          {model.state === 'error' && (
            <button type="button" className={panel.button} disabled={busy} onClick={act(downloadModel)}>
              <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
              Try again
            </button>
          )}
          {model.state === 'ready' && model.source !== 'shared' && (
            <button type="button" className={panel.button} disabled={busy} onClick={() => setConfirming(true)}>
              Remove
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function CloudCard({ status, refresh }: { status: VoiceStatus; refresh: () => Promise<void> }) {
  const cloud = status.live.speechify;
  const name = status.labels.speechify;
  const cloudError = cloudErrorText(cloud.error);
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const addKey = () => {
    if (!postToMac({ type: 'add-speechify-key' })) window.open(bridgeSetupUrl(bridgeOrigin()), '_blank', 'noopener');
  };
  const remove = async () => {
    setConfirming(false);
    setFailed(false);
    try {
      await removeCloudKey();
    } catch {
      setFailed(true);
    }
    void refresh();
  };

  if (cloud.pending) return <p className={panel.hint} role="status">Checking your key…</p>;
  if (!cloud.connected) {
    return (
      <div className={styles.card} data-cloud="off">
        <p className={styles.cardTitle}>{name} cloud live</p>
        <p className={styles.cardHint}>Optional, and each person uses their own key. Without one, voice uses your Mac’s own speech.</p>
        <ol className={styles.steps}>
          <li>Create an account and an API key with {name}.</li>
          <li>Choose Add your key. The Mac app asks for it and keeps it in your Mac’s keychain, never on this website.</li>
          <li>Set a monthly word limit here, so it never runs past what you planned.</li>
        </ol>
        {cloudError && <Problem text={cloudError} />}
        <div className={panel.buttons}>
          {status.labels.signupUrl && (
            <a className={panel.button} href={status.labels.signupUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
              Create account
            </a>
          )}
          <button type="button" className={panel.button} onClick={addKey}>
            Add your key
          </button>
        </div>
      </div>
    );
  }

  const used = quotaUsed(cloud);
  const low = used >= 0.9;
  const details = [resetsText(cloud.resetsAt), usageText(cloud.usage)].filter(Boolean).join(' · ');
  return (
    <div className={styles.card} data-cloud="on">
      <p className={styles.cardTitle}>{name} cloud live</p>
      <p className={panel.syncLine} data-state="synced">
        <span className={panel.syncDot} aria-hidden="true" />
        <span>
          <span className={panel.syncWord}>Connected</span> · Key <span className="tabular">•••• {cloud.last4 ?? '····'}</span>
        </span>
      </p>
      <div className={styles.meterRow}>
        <div
          className={styles.bar}
          role="meter"
          aria-label="Words used this month"
          aria-valuemin={0}
          aria-valuemax={cloud.wordLimit}
          aria-valuenow={Math.min(cloud.wordsUsed, cloud.wordLimit)}
          aria-valuetext={formatQuota(cloud.wordsUsed, cloud.wordLimit)}
          data-low={low ? '' : undefined}
        >
          <span className={styles.fill} style={{ '--ratio': used } as CSSProperties} />
        </div>
        <p className={`${styles.quota} tabular`} data-low={low ? '' : undefined}>
          {low && <AlertTriangle size={12} strokeWidth={2} aria-hidden="true" />}
          {formatQuota(cloud.wordsUsed, cloud.wordLimit)}
          {low && <span className={styles.lowWord}>· Almost out</span>}
        </p>
        {details && <p className={styles.cardHint}>{details}</p>}
      </div>
      {cloudError && <Problem text={cloudError} />}
      <LimitEditor limit={cloud.wordLimit} onSaved={refresh} />
      {failed && <Problem text="The bridge didn’t remove the key. Try again." />}
      {confirming ? (
        <div className={panel.confirm} role="group" aria-labelledby="voice-remove-key">
          <p id="voice-remove-key" className={panel.confirmTitle}>
            Remove your {name} key?
          </p>
          <p className={panel.confirmText}>Voice goes back to your Mac’s own speech. You can add a key again any time.</p>
          <div className={panel.confirmActions}>
            <button type="button" className={panel.cancel} onClick={() => setConfirming(false)}>
              Keep it
            </button>
            <button type="button" className={panel.danger} onClick={() => void remove()}>
              Remove key
            </button>
          </div>
        </div>
      ) : (
        <div className={panel.buttons}>
          <button type="button" className={panel.button} onClick={addKey}>
            Replace key
          </button>
          <button type="button" className={panel.button} onClick={() => setConfirming(true)}>
            Remove
          </button>
        </div>
      )}
    </div>
  );
}

function LimitEditor({ limit, onSaved }: { limit: number; onSaved: () => Promise<void> }) {
  const id = useId();
  const [text, setText] = useState(() => limit.toLocaleString('en-US'));
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'invalid' | 'failed'>('idle');
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const words = readWordLimit(text);
    if (words === null) return setState('invalid');
    setState('saving');
    try {
      await setWordLimit(words);
      setText(words.toLocaleString('en-US'));
      setState('saved');
      void onSaved();
    } catch {
      setState('failed');
    }
  };
  const hint =
    state === 'invalid'
      ? `Enter a whole number from ${MIN_WORD_LIMIT.toLocaleString('en-US')} to ${MAX_WORD_LIMIT.toLocaleString('en-US')}.`
      : state === 'failed'
        ? 'The bridge didn’t save it. Try again.'
        : 'Voice stops using the cloud at the limit and goes back to your Mac’s own speech.';
  return (
    <form className={styles.limit} onSubmit={(e) => void save(e)}>
      <label className={panel.label} htmlFor={id}>
        Monthly word limit
      </label>
      <div className={styles.limitRow}>
        <input
          id={id}
          className={`${panel.input} tabular`}
          inputMode="numeric"
          autoComplete="off"
          value={text}
          aria-invalid={state === 'invalid' || undefined}
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            setText(e.target.value);
            setState('idle');
          }}
        />
        <button type="submit" className={panel.button} disabled={state === 'saving'}>
          {state === 'saved' ? <Check size={14} strokeWidth={2} aria-hidden="true" /> : null}
          {state === 'saved' ? 'Saved' : 'Save'}
        </button>
      </div>
      <p id={`${id}-hint`} className={state === 'invalid' || state === 'failed' ? `${styles.cardHint} ${styles.problemText}` : styles.cardHint}>
        {(state === 'invalid' || state === 'failed') && <AlertTriangle size={12} strokeWidth={2} aria-hidden="true" />}
        {hint}
      </p>
    </form>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <p className={`${panel.syncLine} ${styles.problem}`} data-state="error" role="alert">
      <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
      <span className={panel.syncWord}>{text}</span>
    </p>
  );
}
