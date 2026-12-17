import { Download, Settings, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useLayoutEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { PRIVACY_SETTINGS_URL } from '../../logic/dockApp';
import { dur, easeOut } from '../../styles/motion';
import styles from '../SettingsPanel.module.css';
import css from './MacAppSheet.module.css';

const FOCUSABLE = 'button:not([disabled]), [href]';

interface Props {
  open: boolean;
  onClose: () => void;
  /** The download, for "Download again". */
  href: string;
  /** Where focus goes back to: Safari doesn't focus a clicked link, so the opener can't be read from the page. */
  opener?: RefObject<HTMLElement | null>;
}

/**
 * §19.6 Get the Mac app: the download starts from the click, and this sheet walks through macOS's one-time check for an
 * app that isn't signed by Apple (D-172): Done on "Not Opened", Open Anyway in Privacy & Security, then open it again.
 * The drawings are plain HTML: simplified, never Apple's own artwork.
 */
export function MacAppSheet({ open, onClose, href, opener }: Props) {
  return createPortal(<AnimatePresence>{open && <Sheet onClose={onClose} href={href} opener={opener} />}</AnimatePresence>, document.body);
}

function Sheet({ onClose, href, opener: back }: Omit<Props, 'open'>) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  // A modal <dialog> sits above Settings and the tour (the top layer) and makes everything behind it inert.
  useLayoutEffect(() => {
    const d = dialog.current;
    const active = document.activeElement;
    const opener = back?.current ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    if (d && !d.open) d.showModal();
    card.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
    return () => {
      if (d?.open) d.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  // Keys stay in the sheet: Settings, the tour, and the board's shortcuts listen on the document behind it.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== 'Tab' || !card.current) return;
      const nodes = [...card.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      e.preventDefault();
      const i = nodes.indexOf(document.activeElement as HTMLElement);
      nodes[i === -1 ? 0 : (i + (e.shiftKey ? -1 : 1) + nodes.length) % nodes.length]?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <dialog
      ref={dialog}
      className={css.dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-why`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      data-mac-app-sheet=""
    >
      <motion.div
        className={css.scrim}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: reduced ? dur.fast : dur.base, ease: easeOut } }}
        exit={{ opacity: 0, transition: { duration: dur.fast, ease: easeOut } }}
        onClick={onClose}
        aria-hidden="true"
      />
      <motion.div
        ref={card}
        className={css.card}
        initial={{ opacity: 0, scale: 0.96, y: 4 }}
        animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: reduced ? dur.fast : dur.popoverIn, ease: easeOut } }}
        exit={{ opacity: 0, scale: 0.98, transition: { duration: dur.fast, ease: easeOut } }}
      >
        <div className={css.head}>
          <h2 id={`${id}-title`} className={css.title}>
            Open the Mac app the first time
          </h2>
          <button type="button" className={css.close} onClick={onClose} aria-label="Close" data-autofocus="">
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <p className={css.lead}>
          Your download has started. Move <strong className={css.em}>Project Board</strong> from Downloads into Applications, then
          double-click it.
        </p>
        <p id={`${id}-why`} className={css.why}>
          The app isn’t signed by Apple yet, so macOS asks once.
        </p>

        <ol className={css.steps}>
          <li className={css.step}>
            <span className={css.number} aria-hidden="true">
              1
            </span>
            <div className={css.stepBody}>
              <p className={css.stepText}>
                When macOS says “Not Opened”, click <strong className={css.em}>Done</strong>, not Move to Trash.
              </p>
              <figure className={css.figure} role="img" aria-label="The macOS message “Project Board” Not Opened, with Done highlighted">
                <MockAlert title="“Project Board” Not Opened" text="Apple could not verify “Project Board” is free of malware that may harm your Mac or compromise your privacy." buttons={['Move to Trash', 'Done']} />
              </figure>
            </div>
          </li>

          <li className={css.step}>
            <span className={css.number} aria-hidden="true">
              2
            </span>
            <div className={css.stepBody}>
              <p className={css.stepText}>
                Open System Settings → Privacy &amp; Security, scroll down to Security, and click{' '}
                <strong className={css.em}>Open Anyway</strong> next to Project Board. Enter your Mac password if it asks.
              </p>
              <div className={styles.buttons}>
                <a className={styles.button} href={PRIVACY_SETTINGS_URL} data-privacy-settings="">
                  <Settings size={14} strokeWidth={1.75} aria-hidden="true" />
                  Open Privacy &amp; Security
                </a>
              </div>
              <p className={css.later}>If nothing opens, choose Apple menu → System Settings, then Privacy &amp; Security.</p>
              <figure className={css.figure} role="img" aria-label="Privacy & Security’s Security section: “Project Board” was blocked to protect your Mac, with Open Anyway highlighted">
                <div className={css.pane} aria-hidden="true">
                  <span className={css.paneLabel}>Security</span>
                  <span className={css.paneRow}>
                    <span className={css.paneText}>“Project Board” was blocked to protect your Mac.</span>
                    <span className={css.mockButton} data-on="">
                      Open Anyway
                    </span>
                  </span>
                </div>
              </figure>
            </div>
          </li>

          <li className={css.step}>
            <span className={css.number} aria-hidden="true">
              3
            </span>
            <div className={css.stepBody}>
              <p className={css.stepText}>
                Open Project Board again and click <strong className={css.em}>Open Anyway</strong> to confirm. From then on it opens like any
                other app.
              </p>
              <figure className={css.figure} role="img" aria-label="The macOS message Open “Project Board”?, with Open Anyway highlighted">
                <MockAlert title="Open “Project Board”?" text="Apple is not able to verify that it is free from malware." buttons={['Done', 'Open Anyway']} />
              </figure>
            </div>
          </li>
        </ol>

        <p className={css.later}>On macOS 14 or earlier: Control-click Project Board in Applications, choose Open, then click Open.</p>

        <div className={css.actions}>
          <a className={styles.linkButton} href={href} target="_blank" rel="noopener noreferrer">
            <Download size={13} strokeWidth={1.75} aria-hidden="true" />
            Download again
          </a>
          <button type="button" className={styles.primary} onClick={onClose}>
            Got it
          </button>
        </div>
      </motion.div>
    </dialog>
  );
}

/** A macOS alert in miniature: the app's own icon, a title, a line, and buttons, the last one highlighted. */
function MockAlert({ title, text, buttons }: { title: string; text: string; buttons: string[] }) {
  return (
    <div className={css.alert} aria-hidden="true">
      <img className={css.icon} src="./icons/icon.svg" alt="" width="36" height="36" />
      <span className={css.alertTitle}>{title}</span>
      <span className={css.alertText}>{text}</span>
      <span className={css.alertButtons}>
        {buttons.map((b, i) => (
          <span key={b} className={css.mockButton} data-on={i === buttons.length - 1 ? '' : undefined}>
            {b}
          </span>
        ))}
      </span>
    </div>
  );
}
