import { AlertTriangle, ExternalLink } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  checkMessage,
  DEFAULT_REPO_NAME,
  moveSyncStep,
  newRepoUrl,
  newTokenUrl,
  parseRepoInput,
  PUBLIC_REPO_WARNING,
  SYNC_STEPS,
  syncStepNumber,
  TOKEN_SETTINGS_PATH,
  type CheckMessage,
  type SyncStep,
} from '../../logic/syncSetup';
import { checkAndConnect, useSync } from '../../sync/engine';
import { dur, easeOut } from '../../styles/motion';
import { beginSignIn, GitHubSignIn, useSignInAvailable } from './GitHubSignIn';
import styles from '../SettingsPanel.module.css';
import flow from './SyncSetup.module.css';
import { RecommendedTag, SyncWhy } from './SyncRecommended';

/** One card slides a few pixels toward where it's going; reduced motion keeps only the fade (MotionConfig). */
const slide = {
  enter: (d: 1 | -1) => ({ opacity: 0, x: 12 * d }),
  center: { opacity: 1, x: 0, transition: { duration: dur.base, ease: easeOut } },
  exit: (d: 1 | -1) => ({ opacity: 0, x: -12 * d, transition: { duration: dur.fast, ease: easeOut } }),
};

type FlowStep = SyncStep | 'github' | 'bring';

interface SyncSetupFlowProps {
  /**
   * Where to start: the intro for a first setup, `repo` for Change, `paste` for a new token, `github` to sign in, `bring`
   * for Bring your board's sign-in card (§19.1).
   */
  start?: FlowStep;
  /** The board is already in a repository (Bring your board): the repository step asks for it, sign-in preselects one. */
  existing?: boolean;
  /** Leaves the flow: "Not now" on the intro, Cancel while changing, Done at the end. */
  onExit: (reason: 'later' | 'cancel' | 'done') => void;
  /** Cancel instead of "Not now" on the intro, for Change. */
  changing?: boolean;
  /** The status line for the last card, from the section around it. */
  status: ReactNode;
  /** Leaving the intro: the section keeps the cards up even once the token is saved, so the last card can show. */
  onStart?: () => void;
}

/**
 * §2.3 Settings → Sync when sync isn't set up yet: five short cards, one thing each, in plain words. Nothing is saved
 * until the last check passes; the token is typed into a password field and never shown again.
 */
export function SyncSetupFlow({ start = 'intro', existing = false, onExit, changing = false, status, onStart }: SyncSetupFlowProps) {
  const saved = useSync();
  const id = useId();
  const [step, setStep] = useState<FlowStep>(start);
  const signIn = useSignInAvailable();
  const [dir, setDir] = useState<1 | -1>(1);
  const [repoText, setRepoText] = useState(saved.owner && saved.repo ? `${saved.owner}/${saved.repo}` : '');
  const [repoError, setRepoError] = useState(false);
  const [token, setToken] = useState('');
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<CheckMessage | null>(null);
  const [isPublic, setIsPublic] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const moved = useRef(start !== 'intro');
  const ref = parseRepoInput(repoText);

  // After a move, focus lands on the new card's first control, so keyboard users keep their place.
  useEffect(() => {
    if (!moved.current) return;
    const t = window.setTimeout(() => body.current?.querySelector<HTMLElement>('[data-step-focus]')?.focus({ preventScroll: true }), 0);
    return () => window.clearTimeout(t);
  }, [step]);

  const go = (by: 1 | -1) => {
    const next = step === 'github' || step === 'bring' ? 'repo' : step === 'repo' && by === -1 && start === 'bring' ? 'bring' : moveSyncStep(step, by);
    if (!next) return;
    moved.current = true;
    if (step === 'intro' || step === start) onStart?.();
    setDir(by);
    setProblem(null);
    setStep(next);
  };

  const nextFromRepo = (e: FormEvent) => {
    e.preventDefault();
    if (!ref) {
      setRepoError(true);
      return;
    }
    go(1);
  };

  const test = async (e: FormEvent) => {
    e.preventDefault();
    if (!ref || checking) return;
    if (!token.trim() && !saved.tokenHint) return;
    setChecking(true);
    setProblem(null);
    const result = await checkAndConnect(ref.owner, ref.repo, token || null);
    setChecking(false);
    if (result.kind === 'error') {
      setProblem(checkMessage(result.error));
      return;
    }
    setToken('');
    setIsPublic(!result.private);
    go(1);
  };

  const toSignIn = () => {
    beginSignIn();
    moved.current = true;
    if (step === 'intro' || step === start) onStart?.();
    setDir(1);
    setStep('github');
  };

  const number = step === 'github' || step === 'bring' ? 0 : syncStepNumber(step);
  const back =
    step !== 'intro' && step !== 'done' && !(changing && step === start) ? (
      <button type="button" className={styles.cancel} onClick={() => go(-1)}>
        Back
      </button>
    ) : changing && step !== 'done' ? (
      <button type="button" className={styles.cancel} onClick={() => onExit('cancel')}>
        Cancel
      </button>
    ) : null;

  return (
    <div className={flow.card} role="group" aria-labelledby={`${id}-title`} data-sync-setup={step}>
      <div className={flow.top}>
        <span className={flow.progress} aria-hidden={step === 'intro' ? undefined : 'true'}>
          {step === 'intro' ? 'Sync is off' : step === 'github' ? 'Sign in with GitHub' : step === 'bring' ? 'Bring your board' : `Step ${number} of ${SYNC_STEPS.length}`}
        </span>
        {step === 'intro' && !changing && <RecommendedTag />}
        <span className="sr-only" aria-live="polite">
          {number === 0 || step === 'intro' ? '' : `Step ${number} of ${SYNC_STEPS.length}`}
        </span>
      </div>
      <AnimatePresence mode="wait" initial={false} custom={dir}>
        <motion.div
          key={step}
          ref={body}
          className={flow.body}
          custom={dir}
          variants={slide}
          initial="enter"
          animate="center"
          exit="exit"
        >
          {step === 'intro' && (
            <>
              <h4 id={`${id}-title`} className={flow.title}>
                Use your board on every device
              </h4>
              <p className={flow.text}>
                Sync saves your board to a private GitHub repository that you own. Any device you set up with the same repository
                shows the same board. Nothing is public, and nothing goes anywhere else.
              </p>
              <SyncWhy />
              <div className={flow.actions}>
                {changing ? (
                  <button type="button" className={styles.cancel} onClick={() => onExit('cancel')}>
                    Cancel
                  </button>
                ) : (
                  <button type="button" className={styles.cancel} onClick={() => onExit('later')}>
                    Not now
                  </button>
                )}
                {signIn ? (
                  <button type="button" className={styles.primary} onClick={toSignIn} data-step-focus>
                    Sign in with GitHub
                  </button>
                ) : (
                  <button type="button" className={styles.primary} onClick={() => go(1)} data-step-focus>
                    Set up sync
                  </button>
                )}
              </div>
              {signIn && (
                <button type="button" className={styles.linkButton} onClick={() => go(1)}>
                  Use a token instead
                </button>
              )}
            </>
          )}

          {step === 'bring' && (
            <>
              <h4 id={`${id}-title`} className={flow.title}>
                Sign in to bring your board
              </h4>
              <p className={flow.text}>
                Your board is in the GitHub repository you sync with. Sign in, choose that repository, and it comes to this device.
              </p>
              <div className={flow.actions}>
                <button type="button" className={styles.cancel} onClick={() => onExit('later')}>
                  Not now
                </button>
                <button type="button" className={styles.primary} onClick={toSignIn} data-step-focus>
                  Sign in with GitHub
                </button>
              </div>
              <button type="button" className={styles.linkButton} onClick={() => go(1)}>
                Use a token instead
              </button>
            </>
          )}

          {step === 'github' && (
            <GitHubSignIn
              existing={existing}
              onDone={(isPrivate) => {
                setIsPublic(!isPrivate);
                setDir(1);
                setStep('done');
              }}
              onCancel={() => (start === 'github' ? onExit('cancel') : (setDir(-1), setStep(start === 'bring' ? 'bring' : 'intro')))}
              onUseToken={() => {
                setDir(1);
                setStep('repo');
              }}
            />
          )}

          {step === 'repo' && (
            <form onSubmit={nextFromRepo} noValidate>
              {existing ? (
                <>
                  <h4 id={`${id}-title`} className={flow.title}>
                    Your board’s repository
                  </h4>
                  <p className={flow.text}>
                    Paste the link of the private repository your board already syncs to. Another device shows it in Settings → Sync.
                  </p>
                </>
              ) : (
                <>
                  <h4 id={`${id}-title`} className={flow.title}>
                    Create a private repository
                  </h4>
                  <p className={flow.text}>
                    This opens GitHub with the name filled in. Keep it <strong className={flow.em}>Private</strong>, then click Create
                    repository. It can stay empty; the board adds its file.
                  </p>
                  <dl className={flow.mock} aria-label="What GitHub’s page should look like">
                    <div>
                      <dt>Repository name</dt>
                      <dd>{DEFAULT_REPO_NAME}</dd>
                    </div>
                    <div>
                      <dt>Visibility</dt>
                      <dd>
                        <span className={flow.radio} aria-hidden="true" /> Public <span className={flow.radio} data-on="" aria-hidden="true" />{' '}
                        <strong className={flow.em}>Private</strong>
                      </dd>
                    </div>
                    <div>
                      <dt>README, .gitignore, license</dt>
                      <dd>Not needed</dd>
                    </div>
                  </dl>
                  <div className={styles.buttons}>
                    <a className={styles.button} href={newRepoUrl(ref?.repo ?? DEFAULT_REPO_NAME, ref?.owner)} target="_blank" rel="noopener noreferrer" data-step-focus>
                      <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
                      Open GitHub
                    </a>
                  </div>
                </>
              )}
              <label className={`${styles.field} ${flow.gap}`}>
                <span className={styles.label}>Your repository</span>
                <input
                  className={styles.input}
                  value={repoText}
                  onChange={(e) => {
                    setRepoText(e.target.value);
                    setRepoError(false);
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  placeholder={`your-name/${DEFAULT_REPO_NAME}`}
                  aria-invalid={repoError || undefined}
                  data-step-focus={existing ? '' : undefined}
                  aria-describedby={`${id}-repo-hint`}
                />
                <span id={`${id}-repo-hint`} className={repoError ? flow.fieldError : styles.fieldHint}>
                  {repoError ? (
                    <>
                      <AlertTriangle size={12} strokeWidth={2} aria-hidden="true" /> That isn’t a repository address. Paste its link, like
                      https://github.com/your-name/{DEFAULT_REPO_NAME}.
                    </>
                  ) : ref ? (
                    `Owner ${ref.owner} · Name ${ref.repo}`
                  ) : (
                    'Paste its link from the address bar, or type owner/name.'
                  )}
                </span>
              </label>
              <div className={flow.actions}>
                {back}
                <button type="submit" className={styles.primary}>
                  Next
                </button>
              </div>
            </form>
          )}

          {step === 'token' && ref && (
            <>
              <h4 id={`${id}-title`} className={flow.title}>
                Make a token for it
              </h4>
              <p className={flow.text}>A token is a password that only lets this board save to {ref.repo}.</p>
              <ol className={flow.steps}>
                <li>Open the token page. The name, owner, and permission are filled in.</li>
                <li>
                  Under Repository access, choose <strong className={flow.em}>Only select repositories</strong> and pick {ref.repo}.
                </li>
                <li>
                  Check that Contents says <strong className={flow.em}>Read and write</strong>.
                </li>
                <li>Click Generate token, then copy it. GitHub shows it only once.</li>
              </ol>
              <div className={styles.buttons}>
                <a className={styles.button} href={newTokenUrl(ref)} target="_blank" rel="noopener noreferrer" data-step-focus>
                  <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
                  Open the token page
                </a>
              </div>
              <p className={flow.later}>Find it later at {TOKEN_SETTINGS_PATH}.</p>
              <div className={flow.actions}>
                {back}
                <button type="button" className={styles.primary} onClick={() => go(1)}>
                  Next
                </button>
              </div>
            </>
          )}

          {step === 'paste' && ref && (
            <form onSubmit={(e) => void test(e)} noValidate>
              <h4 id={`${id}-title`} className={flow.title}>
                Paste the token
              </h4>
              <p className={flow.text}>
                For {ref.owner}/{ref.repo}. It stays on this device and is only ever sent to GitHub.
              </p>
              <label className={`${styles.field} ${flow.gap}`}>
                <span className={styles.label}>Token</span>
                <input
                  className={styles.input}
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  placeholder={saved.tokenHint ? `Keep ${saved.tokenHint}, or paste a new one` : 'github_pat_…'}
                  data-step-focus
                />
              </label>
              {problem && (
                <div className={flow.problem} role="alert">
                  <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
                  <p>
                    <span className={flow.problemTitle}>{problem.title}</span> {problem.fix}
                  </p>
                </div>
              )}
              <div className={flow.actions}>
                {back}
                <button type="submit" className={styles.primary} disabled={checking || (!token.trim() && !saved.tokenHint)}>
                  {checking ? 'Testing…' : 'Test & turn on sync'}
                </button>
              </div>
            </form>
          )}

          {step === 'done' && (
            <>
              <h4 id={`${id}-title`} className={flow.title}>
                Sync is on
              </h4>
              {status}
              {isPublic && (
                <div className={flow.problem} data-tone="warn" role="status">
                  <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
                  <p>{PUBLIC_REPO_WARNING}</p>
                </div>
              )}
              <ul className={flow.facts}>
                <li>Manage it any time in Settings → Sync.</li>
                <li>
                  {saved.signedInAs
                    ? 'On another device, or in the Mac app, open this board and sign in with GitHub there too.'
                    : 'On another device, open this board, set up sync with the same repository, and make a new token for that device.'}
                </li>
              </ul>
              <div className={flow.actions}>
                <button type="button" className={styles.primary} onClick={() => onExit('done')} data-step-focus>
                  Done
                </button>
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
