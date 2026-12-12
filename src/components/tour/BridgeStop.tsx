import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { bridgeNote } from '../../logic/network';
import { reachLabel } from '../../logic/reach';
import { probeBridge, useTracker } from '../../tracker/engine';
import { BridgeReachHelp } from '../settings/BridgeReachHelp';
import assist from '../assist/Assist.module.css';
import panel from '../SettingsPanel.module.css';

/** §19 the tour's bridge stop, when no bridge answers on this Mac: what it is, and the one command that installs it. */
export function BridgeStop() {
  const paired = useTracker((s) => s.connection !== 'unpaired');
  const reach = useTracker((s) => s.reach);
  const probing = useTracker((s) => s.probing);
  const info = useTracker((s) => s.info);
  const [checked, setChecked] = useState(false);

  const ping = () => {
    void probeBridge().then(() => setChecked(true));
  };
  useEffect(ping, []);

  const checking = probing || !checked;
  const note = bridgeNote(info);
  const missing = !paired && !checking && reach !== null && reach !== 'found' ? reach : null;
  const label = paired ? 'Connected to this browser' : checking ? 'Checking…' : missing ? reachLabel(missing) : 'Running on this Mac';
  // D-152: green once connected, amber while checking or waiting on the browser, red when it can't be reached. Running
  // but not yet connected stays gray: the next stop connects it.
  const state = paired ? 'synced' : checking || missing === 'asking' ? 'pending' : missing ? 'error' : 'local';

  return (
    <div className={panel.section}>
      <p className={panel.syncLine} data-state={state} aria-live="polite">
        <span className={panel.syncDot} aria-hidden="true" />
        <span>
          Bridge: <span className={panel.syncWord}>{label}</span>
        </span>
      </p>
      {missing && <BridgeReachHelp reach={missing} />}
      {!paired && (
        <div className={panel.buttons}>
          <button type="button" className={panel.button} onClick={ping} disabled={checking}>
            <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
            Check again
          </button>
        </div>
      )}
      {!paired && !checking && !missing && <p className={assist.hint}>Connect it to this browser in the next step.</p>}
      {!checking && note && <p className={assist.hint}>{note}</p>}
    </div>
  );
}
