import { AlertTriangle, Check, Copy, ExternalLink, Lock, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import {
  DEVICE_PAGE,
  installUrl,
  preselectRepo,
  readDevicePoll,
  readDeviceStart,
  signInMessage,
  sortRepos,
  suggestRepoName,
  type DeviceStart,
  type GitHubTokens,
  type PickRepo,
  type SignInProblem,
} from '../../logic/githubAuth';
import { checkMessage, isRepoName, newRepoUrl, type CheckMessage } from '../../logic/syncSetup';
import { connectSignedIn, currentSignIn, useSync } from '../../sync/engine';
import { createRepo, getLogin, GitHubError, listInstallationRepos, listInstallations } from '../../sync/github';
import * as bridge from '../../tracker/bridge';
import { BridgeError } from '../../tracker/bridge';
import { connectBridge, useTracker } from '../../tracker/engine';
import styles from '../SettingsPanel.module.css';
import flow from './SyncSetup.module.css';
import css from './GitHubSignIn.module.css';

type Phase =
  | { at: 'pairing' }
  | { at: 'starting' }
  | { at: 'code'; start: DeviceStart }
  | { at: 'account' }
  | { at: 'install' }
  | { at: 'pick'; repos: PickRepo[] }
  | { at: 'problem'; problem: SignInProblem };

/** The bridge on this Mac offers Sign in with GitHub (its owner registered a GitHub App, D-168). */
export function useSignInAvailable(): boolean {
  return useTracker((t) => t.info?.github.ready === true);
}

/** Starts sign-in from a click: pairs with the bridge first when this browser isn't paired yet. */
export function beginSignIn(): void {
  if (useTracker.getState().connection === 'unpaired') pairForSignIn();
}

let pairing: Promise<string> | null = null;

/**
 * Sign in when this browser isn't paired with the bridge yet: pairs first. Call it from inside the click, since the
 * bridge's Allow window has to open before anything is awaited (D-149).
 */
export function pairForSignIn(): void {
  pairing = connectBridge();
}

/** The create-a-repo row in the picker. */
const CREATE = '\u0000create';

interface Props {
  /** Sync is on: the section shows its last card. `isPrivate` false adds the public-repo warning. */
  onDone: (isPrivate: boolean) => void;
  onCancel: () => void;
  onUseToken: () => void;
  /** Bring your board (§19.1): an existing repository is preselected instead of Create. */
  existing?: boolean;
}

function problemOf(e: unknown): SignInProblem {
  if (e instanceof BridgeError) return e.kind === 'github_setup' ? 'setup' : e.kind === 'offline' || e.kind === 'timeout' || e.kind === 'unpaired' ? 'bridge' : 'github';
  return 'github';
}

/**
 * §2.6 Sign in with GitHub (D-168): the bridge runs GitHub's device flow; this shows the one-time code, waits calmly,
 * then sets up the repo: create a private one, or pick one the app may use. The tokens stay in this component's memory
 * until the repo checks out, then go where a pasted token goes. Nothing here renders, logs, or sends them elsewhere.
 */
export function GitHubSignIn({ onDone, onCancel, onUseToken, existing = false }: Props) {
  const id = useId();
  const paired = useTracker((t) => t.connection !== 'unpaired');
  const pairingUrl = useTracker((t) => t.pairingUrl);
  const appSlug = useTracker((t) => t.info?.github.appSlug ?? null);
  // A sign-in sync already found dead (revoked, or its refresh refused) is never reused: Sign in again means a new code.
  const reuse = useSync((s) => s.signedInAs !== null && s.error !== 'auth');
  const [phase, setPhase] = useState<Phase>(() => ({ at: reuse ? 'account' : paired ? 'starting' : 'pairing' }));
  const [copied, setCopied] = useState(false);
  const [choice, setChoice] = useState<string>(CREATE);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [pickProblem, setPickProblem] = useState<CheckMessage | null>(null);
  const tokens = useRef<{ tokens: GitHubTokens; login: string } | null>(null);
  const flowId = useRef<string | null>(null);
  const alive = useRef(true);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    alive.current = true;
    // Already signed in (Change): straight to the repositories, no new code.
    if (reuse) {
      void currentSignIn().then((held) => {
        if (!alive.current) return;
        if (!held) {
          if (paired) void start();
          else setPhase({ at: 'problem', problem: 'pairing' });
          return;
        }
        tokens.current = held;
        void loadAccount();
      });
    } else if (paired) void start();
    return () => {
      alive.current = false;
      if (flowId.current) void bridge.githubDeviceCancel(flowId.current).catch(() => undefined);
    };
  }, []);

  // Each phase puts focus on its first control, so keyboard and screen reader users keep their place.
  useEffect(() => {
    const t = window.setTimeout(() => root.current?.querySelector<HTMLElement>('[data-step-focus]')?.focus({ preventScroll: true }), 0);
    return () => window.clearTimeout(t);
  }, [phase.at]);

  const start = useCallback(async () => {
    setPhase({ at: 'starting' });
    setCopied(false);
    try {
      const s = readDeviceStart(await bridge.githubDeviceStart());
      if (!alive.current) return;
      if (!s) throw new BridgeError('error');
      flowId.current = s.flow;
      setPhase({ at: 'code', start: s });
    } catch (e) {
      if (alive.current) setPhase({ at: 'problem', problem: problemOf(e) });
    }
  }, []);

  /** Who signed in and where the app is installed: the picker, or the install step when it's installed nowhere. */
  const loadAccount = useCallback(async () => {
    const held = tokens.current;
    if (!held) return;
    setPhase({ at: 'account' });
    try {
      const installs = await listInstallations(held.tokens.accessToken);
      if (!alive.current) return;
      if (installs.length === 0) {
        setPhase({ at: 'install' });
        return;
      }
      const lists = await Promise.all(installs.map((i) => listInstallationRepos(held.tokens.accessToken, i.id)));
      if (!alive.current) return;
      const repos = sortRepos(lists.flat());
      const pre = preselectRepo(repos, existing);
      setChoice(pre ? `${pre.owner}/${pre.repo}` : CREATE);
      setName((n) => n || suggestRepoName(repos.filter((r) => r.owner.toLowerCase() === held.login.toLowerCase()).map((r) => r.repo)));
      setPhase({ at: 'pick', repos });
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof GitHubError && e.kind === 'auth') {
        // The held sign-in was revoked on GitHub: drop it and get a new code.
        tokens.current = null;
        if (useTracker.getState().connection !== 'unpaired') void start();
        else setPhase({ at: 'problem', problem: 'pairing' });
        return;
      }
      setPhase({ at: 'problem', problem: 'github' });
    }
  }, [start, existing]);

  // Pairing first, when this browser isn't paired with the bridge yet: the Allow window opened with the click.
  useEffect(() => {
    if (phase.at !== 'pairing') return;
    if (paired) {
      void start();
      return;
    }
    const waiting = pairing;
    void waiting?.then((result) => {
      if (alive.current && result !== 'paired' && pairing === waiting) setPhase({ at: 'problem', problem: result === 'not_running' ? 'bridge' : 'pairing' });
    });
  }, [phase.at, paired, start]);

  // While the code is up: ask the bridge every interval (it asks GitHub no faster), and at once on coming back.
  const code = phase.at === 'code' ? phase.start : null;
  // A layout effect: the listeners are on before the code paints, so coming straight back is never missed.
  useLayoutEffect(() => {
    if (!code) return;
    let timer: number | undefined;
    let polling = false;
    let again = false;
    let wait = code.interval * 1000;
    const deadline = Date.now() + code.expiresIn * 1000;
    const check = async () => {
      if (!alive.current) return;
      if (polling) {
        again = true;
        return;
      }
      if (Date.now() > deadline) {
        flowId.current = null;
        setPhase({ at: 'problem', problem: 'expired' });
        return;
      }
      polling = true;
      try {
        const answer = readDevicePoll(await bridge.githubDevicePoll(code.flow), Date.now());
        if (!alive.current) return;
        if (answer.status === 'pending') {
          wait = answer.interval * 1000;
          return;
        }
        flowId.current = null;
        if (answer.status !== 'authorized') {
          setPhase({ at: 'problem', problem: answer.status });
          return;
        }
        const login = await getLogin(answer.tokens.accessToken);
        if (!alive.current) return;
        tokens.current = { tokens: answer.tokens, login };
        void loadAccount();
      } catch (e) {
        if (!alive.current) return;
        // A blip retries on the next tick; a misconfigured app or a missing bridge won't fix itself.
        const p = problemOf(e);
        if (p === 'setup' || (e instanceof BridgeError && e.kind === 'unpaired')) setPhase({ at: 'problem', problem: p });
      } finally {
        polling = false;
        if (alive.current) {
          window.clearTimeout(timer);
          timer = window.setTimeout(() => void check(), again ? 0 : wait);
          again = false;
        }
      }
    };
    timer = window.setTimeout(() => void check(), wait);
    const now = () => {
      if (document.visibilityState === 'visible') void check();
    };
    window.addEventListener('focus', now);
    document.addEventListener('visibilitychange', now);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', now);
      document.removeEventListener('visibilitychange', now);
    };
  }, [code, loadAccount]);

  // The install step checks again on its own when the user comes back from GitHub.
  useEffect(() => {
    if (phase.at !== 'install') return;
    const again = () => {
      if (document.visibilityState === 'visible') void loadAccount();
    };
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [phase.at, loadAccount]);

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code.userCode);
      setCopied(true);
    } catch {
      // No clipboard permission: the code is on screen to type.
    }
  };

  const finish = async (owner: string, repo: string) => {
    const held = tokens.current;
    if (!held) return;
    const result = await connectSignedIn(owner, repo, held.tokens, held.login);
    if (!alive.current) return;
    if (result.kind === 'ok') {
      tokens.current = null;
      onDone(result.private);
      return;
    }
    setPickProblem(checkMessage(result.error));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const held = tokens.current;
    if (!held || busy || phase.at !== 'pick') return;
    setPickProblem(null);
    if (choice === CREATE) {
      const n = name.trim();
      if (!isRepoName(n)) {
        setPickProblem(signInMessage('badName'));
        return;
      }
      setBusy(true);
      try {
        const made = await createRepo(held.tokens.accessToken, n);
        await finish(made.owner, made.repo);
      } catch (err) {
        if (alive.current) {
          const kind = err instanceof GitHubError ? err.kind : 'server';
          setPickProblem(signInMessage(kind === 'conflict' ? 'nameTaken' : kind === 'forbidden' || kind === 'notFound' ? 'createForbidden' : 'github'));
        }
      } finally {
        if (alive.current) setBusy(false);
      }
      return;
    }
    const [owner = '', repo = ''] = choice.split('/');
    setBusy(true);
    await finish(owner, repo);
    if (alive.current) setBusy(false);
  };

  const cancel = (
    <button type="button" className={styles.cancel} onClick={onCancel}>
      Cancel
    </button>
  );
  const tokenLink = (
    <button type="button" className={styles.linkButton} onClick={onUseToken}>
      Use a token instead
    </button>
  );
  const install = installUrl(appSlug);

  return (
    <div ref={root} className={css.root} role="group" aria-labelledby={`${id}-title`} data-github-signin={phase.at}>
      {(phase.at === 'pairing' || phase.at === 'starting' || phase.at === 'account') && (
        <>
          <h4 id={`${id}-title`} className={flow.title}>
            {phase.at === 'pairing' ? 'Allow this browser on your Mac' : phase.at === 'starting' ? 'Asking GitHub for a code' : 'Signed in. Finding your repositories'}
          </h4>
          <p className={css.waiting}>
            <span className={css.pulse} aria-hidden="true" />
            <span role="status">
              {phase.at === 'pairing'
                ? 'Click Allow on the bridge’s page. Sign-in continues on its own.'
                : phase.at === 'starting'
                  ? 'One moment…'
                  : 'Checking which repositories Project Board may use…'}
            </span>
          </p>
          {phase.at === 'pairing' && pairingUrl && (
            <a className={styles.linkButton} href={pairingUrl} target="_blank" rel="noopener noreferrer" data-step-focus>
              <ExternalLink size={13} strokeWidth={1.75} aria-hidden="true" />
              Open the Allow page
            </a>
          )}
          <div className={flow.actions}>{cancel}</div>
        </>
      )}

      {phase.at === 'code' && (
        <>
          <h4 id={`${id}-title`} className={flow.title}>
            Enter this code on GitHub
          </h4>
          <div className={css.codeRow}>
            <output className={css.code} aria-label={`One-time code ${phase.start.userCode.split('').join(' ')}`} data-testid="device-code">
              {phase.start.userCode}
            </output>
            <button type="button" className={styles.button} onClick={() => void copy()} aria-live="polite">
              {copied ? <Check size={14} strokeWidth={2} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.75} aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <ol className={flow.steps}>
            <li>Open GitHub’s device page and paste the code.</li>
            <li>
              Click <strong className={flow.em}>Authorize</strong>. Project Board can then read and write only the repositories you let it use.
            </li>
          </ol>
          <div className={styles.buttons}>
            <a className={styles.primary} href={DEVICE_PAGE} target="_blank" rel="noopener noreferrer" onClick={() => void copy()} data-step-focus>
              <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
              Copy code and open GitHub
            </a>
          </div>
          <p className={css.waiting}>
            <span className={css.pulse} aria-hidden="true" />
            <span role="status">Waiting for GitHub. This continues on its own; the code works for 15 minutes.</span>
          </p>
          <div className={flow.actions}>{cancel}</div>
        </>
      )}

      {phase.at === 'install' && (
        <>
          <h4 id={`${id}-title`} className={flow.title}>
            Let Project Board use your board repository
          </h4>
          <p className={flow.text}>GitHub asks which repositories it may use. Give it just the one that holds your board.</p>
          <ol className={flow.steps}>
            <li>
              No board repository yet?{' '}
              <a className={flow.repoLink} href={newRepoUrl()} target="_blank" rel="noopener noreferrer">
                Create one on GitHub
              </a>
              . Keep it <strong className={flow.em}>Private</strong>.
            </li>
            <li>
              {install ? 'Install Project Board' : 'On GitHub, install the Project Board app'}, choose <strong className={flow.em}>Only select repositories</strong>, and pick
              your board repository.
            </li>
            <li>Come back here. This checks again on its own.</li>
          </ol>
          <div className={styles.buttons}>
            {install && (
              <a className={styles.primary} href={install} target="_blank" rel="noopener noreferrer" data-step-focus>
                <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
                Install on GitHub
              </a>
            )}
            <button type="button" className={styles.button} onClick={() => void loadAccount()} {...(install ? {} : { 'data-step-focus': '' })}>
              <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
              Check again
            </button>
          </div>
          <div className={flow.actions}>{cancel}</div>
        </>
      )}

      {phase.at === 'pick' && (
        <form onSubmit={(e) => void submit(e)} noValidate>
          <h4 id={`${id}-title`} className={flow.title}>
            Where should your board live?
          </h4>
          <fieldset className={css.choices} aria-labelledby={`${id}-title`}>
            <label className={css.choice} data-on={choice === CREATE || undefined}>
              <input type="radio" name={`${id}-repo`} checked={choice === CREATE} onChange={() => setChoice(CREATE)} data-step-focus={choice === CREATE ? '' : undefined} />
              <span className={css.choiceBody}>
                <span className={css.choiceTitle}>Create my private board repo</span>
                <span className={css.choiceText}>A new, empty private repository. The board adds its file.</span>
                {choice === CREATE && (
                  <span className={css.nameRow}>
                    <span className={css.owner}>{tokens.current?.login}/</span>
                    <input
                      className={styles.input}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-label="Repository name"
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="none"
                    />
                  </span>
                )}
              </span>
            </label>
            {phase.repos.length > 0 && <p className={css.listLabel}>Or use an existing repository</p>}
            <div className={css.list}>
              {phase.repos.map((r) => {
                const key = `${r.owner}/${r.repo}`;
                return (
                  <label key={key} className={css.choice} data-on={choice === key || undefined}>
                    <input type="radio" name={`${id}-repo`} checked={choice === key} onChange={() => setChoice(key)} data-step-focus={choice === key ? '' : undefined} />
                    <span className={css.choiceBody}>
                      <span className={css.choiceTitle}>{key}</span>
                      <span className={css.choiceText} data-tone={r.private ? undefined : 'warn'}>
                        {r.private ? (
                          <>
                            <Lock size={11} strokeWidth={2} aria-hidden="true" /> Private
                          </>
                        ) : (
                          <>
                            <AlertTriangle size={11} strokeWidth={2} aria-hidden="true" /> Public: anyone could read your board
                          </>
                        )}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          {pickProblem && (
            <div className={flow.problem} role="alert">
              <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
              <p>
                <span className={flow.problemTitle}>{pickProblem.title}</span> {pickProblem.fix}
              </p>
            </div>
          )}
          <div className={flow.actions}>
            {cancel}
            <button type="submit" className={styles.primary} disabled={busy}>
              {busy ? (choice === CREATE ? 'Creating…' : 'Testing…') : choice === CREATE ? 'Create & turn on sync' : 'Turn on sync'}
            </button>
          </div>
        </form>
      )}

      {phase.at === 'problem' && (
        <>
          <h4 id={`${id}-title`} className={flow.title}>
            Sign in with GitHub
          </h4>
          <div className={flow.problem} role="alert">
            <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
            <p>
              <span className={flow.problemTitle}>{signInMessage(phase.problem).title}</span> {signInMessage(phase.problem).fix}
            </p>
          </div>
          <div className={flow.actions}>
            {tokenLink}
            {cancel}
            {phase.problem !== 'setup' && (
              <button
                type="button"
                className={styles.primary}
                data-step-focus
                onClick={() => {
                  if (tokens.current) void loadAccount();
                  else if (paired) void start();
                  else {
                    pairForSignIn();
                    setPhase({ at: 'pairing' });
                  }
                }}
              >
                {phase.problem === 'expired' ? 'Get a new code' : 'Try again'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
