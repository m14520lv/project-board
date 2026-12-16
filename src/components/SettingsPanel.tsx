import { Download, Upload, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { config as zodConfig } from 'zod/mini';
import zodEnglish from 'zod/v4/locales/en.js';
import { describeImport, readImport, replaceBoard, type ImportSummary } from '../logic/transfer';
import { downloadBackup } from '../backup/engine';
import type { BoardData } from '../logic/schema';
import { exportBoard } from '../store/actions';
import { useBoard } from '../store/board';
import { runSetupAgain, settingsClosed, settingsOpened } from '../store/setup';
import { useToasts } from '../store/toasts';
import { useUi } from '../store/ui';
import { dur, easeIos, easeOut } from '../styles/motion';
import { HistorySettings } from './settings/HistorySettings';
import { DockAppNudge } from './settings/DockAppNudge';
import { SyncSettings } from './settings/SyncSettings';
import { TrackerSettings } from './settings/TrackerSettings';
import { AssistSettings } from './settings/AssistSettings';
import { BackupStatus } from './settings/BackupStatus';
import styles from './SettingsPanel.module.css';

// Restore from backup file shows why a file didn't validate. The board's own parse needs no words, so they load here.
zodConfig(zodEnglish());

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([type="file"]), [tabindex]:not([tabindex="-1"])';
const focusable = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest('[inert]'));

/** Settings (D-37): a glass slide-over on the right with Sync, History, and Data (§2.2). */
export function SettingsPanel() {
  const open = useUi((s) => s.settingsOpen);
  useEffect(() => {
    if (open) settingsOpened();
  }, [open]);
  return createPortal(<AnimatePresence onExitComplete={settingsClosed}>{open && <Panel />}</AnimatePresence>, document.body);
}

type Pending = { kind: 'confirm'; data: BoardData; summary: ImportSummary; name: string } | { kind: 'error'; message: string } | null;

function Panel() {
  const ref = useRef<HTMLElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<Pending>(null);
  const demo = useBoard((s) => s.mode === 'demo');
  const close = () => useUi.getState().setSettingsOpen(false);

  useEffect(() => {
    // Safari doesn't focus a clicked button, so fall back to the header's Settings button.
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : document.querySelector<HTMLElement>('[data-settings-trigger]');
    const section = useUi.getState().settingsSection;
    const target = section && ref.current?.querySelector<HTMLElement>(`[data-settings-section="${section}"]`);
    if (target) {
      target.scrollIntoView({ block: 'start' });
      (focusable(target)[0] ?? ref.current?.querySelector<HTMLElement>(FOCUSABLE))?.focus({ preventScroll: true });
    } else {
      ref.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    }
    // Only when focus went down with the panel: whatever opened in its place keeps it.
    return () => {
      const now = document.activeElement;
      if (!now || now === document.body) opener?.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (pending?.kind === 'confirm') ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [pending]);

  // Esc works wherever focus is, even after the confirm box it was in goes away.
  useEffect(() => {
    const onEscape = (e: globalThis.KeyboardEvent) => {
      // Still mounted while it fades out: an Esc then belongs to whatever opened in its place.
      if (e.key !== 'Escape' || e.defaultPrevented || !useUi.getState().settingsOpen) return;
      e.preventDefault();
      if (pending?.kind === 'confirm') cancelImport();
      else close();
    };
    document.addEventListener('keydown', onEscape);
    return () => document.removeEventListener('keydown', onEscape);
  });

  const cancelImport = () => {
    setPending(null);
    importButton.current?.focus();
  };

  /** Tab cycles inside the panel. Handled by hand, since Safari skips buttons in its own tab order. */
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Tab' || !ref.current) return;
    const nodes = focusable(ref.current);
    if (nodes.length === 0) return;
    e.preventDefault();
    const i = nodes.indexOf(document.activeElement as HTMLElement);
    const next = i === -1 ? 0 : (i + (e.shiftKey ? -1 : 1) + nodes.length) % nodes.length;
    nodes[next]?.focus();
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const result = readImport(await f.text());
    setPending(result.kind === 'ok' ? { kind: 'confirm', data: result.data, summary: result.summary, name: f.name } : result);
  };

  const confirmImport = () => {
    if (pending?.kind !== 'confirm') return;
    const { commit, breakGroup, revert } = useBoard.getState();
    breakGroup();
    const step = commit((b, t) => replaceBoard(b, pending.data, t));
    setPending(null);
    close();
    if (step) useToasts.getState().show('Board imported', { label: 'Undo', run: () => revert(step) });
  };

  return (
    <>
      <motion.div
        className={styles.backdrop}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: dur.base, ease: easeOut } }}
        exit={{ opacity: 0, transition: { duration: dur.fast, ease: easeOut } }}
        onClick={close}
      />
      <motion.aside
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        className={styles.panel}
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0, transition: { duration: dur.slow, ease: easeIos } }}
        exit={{ opacity: 0, x: 24, transition: { duration: dur.base, ease: easeOut } }}
        onKeyDown={onKeyDown}
      >
        <div className={styles.head}>
          <h2 id="settings-title" className={styles.title}>
            Settings
          </h2>
          <button type="button" className={styles.close} aria-label="Close settings" onClick={close}>
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <SyncSettings />
        <DockAppNudge variant="settings" />
        <TrackerSettings />
        <AssistSettings />
        <HistorySettings />

        <section className={styles.section} aria-labelledby="settings-data" data-settings-section="data">
          <h3 id="settings-data" className={styles.heading}>
            Backup
          </h3>
          <p className={styles.hint}>A backup file is a second copy of the whole board, not a replacement for sync. Restoring one replaces the board.</p>
          {!demo && <BackupStatus />}
          <div className={styles.buttons}>
            <button type="button" className={styles.button} onClick={demo ? exportBoard : downloadBackup}>
              <Download size={14} strokeWidth={1.75} aria-hidden="true" />
              Download a backup
            </button>
            <button ref={importButton} type="button" className={styles.button} onClick={() => file.current?.click()}>
              <Upload size={14} strokeWidth={1.75} aria-hidden="true" />
              Restore from backup file…
            </button>
            <input ref={file} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={onFile} />
          </div>

          {pending?.kind === 'error' && (
            <p className={styles.error} role="alert">
              Couldn’t restore that file. {pending.message}
            </p>
          )}
          {pending?.kind === 'confirm' && (
            <div className={styles.confirm} role="group" aria-labelledby="import-title">
              <p id="import-title" className={styles.confirmTitle}>
                Replace your board with “{pending.name}”?
              </p>
              <p className={styles.confirmText}>
                It has {describeImport(pending.summary)} Everything on the board now is replaced. You can undo this right after.
              </p>
              <div className={styles.confirmActions}>
                <button type="button" className={styles.cancel} onClick={cancelImport}>
                  Cancel
                </button>
                <button type="button" className={styles.danger} data-autofocus onClick={confirmImport}>
                  Replace board
                </button>
              </div>
            </div>
          )}
        </section>

        {!demo && (
          <section className={styles.section} aria-labelledby="settings-setup" data-settings-section="setup">
            <h3 id="settings-setup" className={styles.heading}>
              Setup
            </h3>
            <p className={styles.hint}>Walk through your data, connections, and features again.</p>
            <button type="button" className={styles.linkButton} onClick={runSetupAgain}>
              Run setup again
            </button>
          </section>
        )}
      </motion.aside>
    </>
  );
}
