import { AlertTriangle, Download, X } from 'lucide-react';
import { useState } from 'react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { DOCK_DISMISS_KEY, dockBrowser, dockSteps, macAppDownloadUrl, showDockNudge } from '../../logic/dockApp';
import { useBoard } from '../../store/board';
import { useSync } from '../../sync/engine';
import styles from '../SettingsPanel.module.css';
import flow from './SyncSetup.module.css';
import css from './DockAppNudge.module.css';

const dismissed = (): boolean => {
  try {
    return localStorage.getItem(DOCK_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
};

/** Running as an installed app already: Safari's Dock app and Chrome's both report a standalone display mode. */
export function useStandalone(): boolean {
  const standalone = useMediaQuery('(display-mode: standalone)');
  const overlay = useMediaQuery('(display-mode: window-controls-overlay)');
  return standalone || overlay || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * "Use it as a Mac app" (D-169, D-172), in Settings and on the tour's last stop: the downloadable Mac app, how to add the
 * page to the Dock in this browser, and why sync comes first (either app keeps its own storage). Only on a Mac, never
 * inside either app, and gone once dismissed.
 */
export function DockAppNudge({ variant }: { variant: 'settings' | 'tour' }) {
  const standalone = useStandalone();
  const demo = useBoard((b) => b.mode === 'demo');
  const syncOn = useSync((s) => s.enabled);
  const [hidden, setHidden] = useState(dismissed);
  if (!showDockNudge({ userAgent: navigator.userAgent, standalone, maxTouchPoints: navigator.maxTouchPoints }, hidden, demo)) return null;

  const steps = dockSteps(dockBrowser(navigator.userAgent));
  const hide = () => {
    try {
      localStorage.setItem(DOCK_DISMISS_KEY, '1');
    } catch {
      // Private mode: hidden for this page only.
    }
    setHidden(true);
  };

  const body = (
    <>
      <p className={flow.text}>
        Two ways to give Project Board its own window and Dock icon: the Mac app is a small download with its own menus; the
        Dock app is built into {steps.primary.browser}.
      </p>
      <p className={css.browser}>Mac app</p>
      <div className={css.download}>
        <a className={styles.button} href={macAppDownloadUrl(window.location)} target="_blank" rel="noopener noreferrer" data-mac-app-download="">
          <Download size={14} strokeWidth={1.75} aria-hidden="true" />
          Get the Mac app
        </a>
      </div>
      <p className={flow.later}>
        macOS asks once, since it isn’t from the App Store: open it, then click Open Anyway in System Settings → Privacy &amp; Security.
      </p>
      <p className={css.browser}>Dock app, built into {steps.primary.browser}</p>
      <ol className={flow.steps}>
        {steps.primary.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {steps.other && variant === 'settings' && (
        <p className={flow.later}>
          In {steps.other.browser}: {steps.other.steps.join(' ')}
        </p>
      )}
      <p className={css.note}>
        Either one keeps its own storage, separate from this browser. With sync on, sign in to sync in the app and your board comes
        along.
      </p>
      {!syncOn && (
        <p className={css.warn}>
          <AlertTriangle size={12} strokeWidth={2} aria-hidden="true" />
          Without sync, either app opens with an empty board. Turn it on first.
        </p>
      )}
    </>
  );

  if (variant === 'tour') {
    return (
      <div className={css.tour} role="group" aria-labelledby="dock-nudge-title" data-dock-nudge="tour">
        <div className={css.head}>
          <p id="dock-nudge-title" className={css.title}>
            Use it as a Mac app
          </p>
          <button type="button" className={css.hide} onClick={hide} aria-label="Hide Use it as a Mac app">
            <X size={13} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        {body}
      </div>
    );
  }

  return (
    <section className={styles.section} aria-labelledby="settings-dock" data-settings-section="dock">
      <h3 id="settings-dock" className={styles.heading}>
        Use it as a Mac app
      </h3>
      <div className={flow.card} data-dock-nudge="settings">
        {body}
        <div className={flow.actions} data-align="start">
          <button type="button" className={styles.linkButton} onClick={hide}>
            Don’t show again
          </button>
        </div>
      </div>
    </section>
  );
}
