import { Check, CloudOff, Copy, RefreshCw } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { bridgeInstallCommand, moveStep, SETUP_STEPS, SETUP_TITLES, stepNumber, type SetupStep } from '../../logic/setup';
import { finishSetup } from '../../store/setup';
import { useUi } from '../../store/ui';
import * as bridge from '../../tracker/bridge';
import { useTracker } from '../../tracker/engine';
import { Sheet } from '../assist/Sheet';
import { AssistSettings } from '../settings/AssistSettings';
import { SyncSettings } from '../settings/SyncSettings';
import { TrackerSettings } from '../settings/TrackerSettings';
import assist from '../assist/Assist.module.css';
import panel from '../SettingsPanel.module.css';
import styles from './Setup.module.css';

const COPIED_MS = 1500;

/** §19 first-run setup. Its own chunk; every step is the matching Settings section, so behavior lives in one place. */
export function SetupSheet() {
  const open = useUi((s) => s.setupOpen);
  return createPortal(<AnimatePresence>{open && <Steps key="setup" />}</AnimatePresence>, document.body);
}

function Steps() {
  const [step, setStep] = useState<SetupStep>('welcome');
  const go = (by: 1 | -1) => {
    const next = moveStep(step, by);
    if (next) setStep(next);
    else finishSetup();
  };
  const last = step === SETUP_STEPS.at(-1);

  const footer = (
    <>
      <span className={assist.footNote}>
        Step {stepNumber(step)} of {SETUP_STEPS.length}
      </span>
      {step !== 'welcome' && (
        <button type="button" className={assist.cancel} onClick={() => go(-1)}>
          Back
        </button>
      )}
      {!last && (
        <button type="button" className={assist.cancel} onClick={finishSetup}>
          Skip
        </button>
      )}
      <button type="button" className={assist.primary} onClick={() => go(1)} data-autofocus>
        {step === 'welcome' ? 'Get started' : last ? 'Done' : 'Next'}
      </button>
    </>
  );

  return (
    <Sheet id="setup" title={SETUP_TITLES[step]} onClose={finishSetup} footer={footer}>
      {step === 'welcome' && <Welcome />}
      {step === 'data' && (
        <>
          <p className={assist.hint}>Your board is saved in this browser and works offline. That’s all one device needs; sync is only for more devices.</p>
          <div className={styles.sections}>
            <SyncSettings />
          </div>
        </>
      )}
      {step === 'connections' && <Connections />}
      {step === 'features' && (
        <>
          <p className={assist.hint}>Turn on what you’ll use. These choices sync with your board; you can change them in Settings.</p>
          <div className={styles.sections}>
            <AssistSettings />
            <TrackerSettings />
          </div>
        </>
      )}
    </Sheet>
  );
}

function Welcome() {
  return (
    <>
      <p className={styles.lead}>One card per project, a checklist on each, and a Today rail for what to do next.</p>
      <p className={assist.hint}>
        Choose where your data lives, connect the optional bridge, and pick features. It takes a minute, and you can change all of it
        later in Settings.
      </p>
      <div className={panel.buttons}>
        <a className={`${panel.button} ${styles.demo}`} href="./?demo=1">
          Try the demo
        </a>
      </div>
      <p className={assist.hint}>The demo is fake data in memory only. It never saves or syncs.</p>
    </>
  );
}

type BridgeCheck = 'checking' | 'found' | 'absent';

function Connections() {
  const paired = useTracker((s) => s.connection !== 'unpaired');
  const [check, setCheck] = useState<BridgeCheck>('checking');
  const [copied, setCopied] = useState(false);
  const command = bridgeInstallCommand(window.location.origin);

  const ping = () => {
    setCheck('checking');
    bridge.health().then(
      () => setCheck('found'),
      () => setCheck('absent'),
    );
  };
  useEffect(ping, []);

  const copy = () => {
    void navigator.clipboard?.writeText(command).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), COPIED_MS);
    });
  };

  const label = paired ? 'Connected to this browser' : check === 'checking' ? 'Checking…' : check === 'found' ? 'Running on this Mac' : 'Not found on this Mac';

  return (
    <section className={panel.section} aria-labelledby="setup-bridge">
      <h3 id="setup-bridge" className={panel.heading}>
        Bridge
      </h3>
      <p className={assist.hint}>
        The bridge is optional: a small helper on your Mac that links cards to a work tracker and runs AI and your work calendar. Without
        it, everything else works the same.
      </p>
      <p className={panel.syncLine} data-state={paired || check === 'found' ? 'synced' : 'local'} aria-live="polite">
        {check === 'absent' && !paired ? <CloudOff size={13} strokeWidth={2} aria-hidden="true" /> : <span className={panel.syncDot} aria-hidden="true" />}
        Bridge: {label}
      </p>
      {check === 'absent' && !paired && (
        <>
          <p className={assist.hint}>If you have the bridge, run this once in its folder so it answers this page, then check again:</p>
          <div className={styles.command}>
            <code className={styles.code}>{command}</code>
            <button type="button" className={panel.linkButton} onClick={copy}>
              {copied ? <Check size={13} strokeWidth={2} aria-hidden="true" /> : <Copy size={13} strokeWidth={1.75} aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </>
      )}
      {!paired && (
        <div className={panel.buttons}>
          <button type="button" className={panel.button} onClick={ping} disabled={check === 'checking'}>
            <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
            Check again
          </button>
        </div>
      )}
      {!paired && check === 'found' && <p className={assist.hint}>Connect it to this browser in the next step.</p>}
    </section>
  );
}
