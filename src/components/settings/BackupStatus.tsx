import { AlertTriangle, CheckCircle2, FileText, HardDrive } from 'lucide-react';
import { useState } from 'react';
import { allowBackupFile, bridgeOffersBackup, chooseBackupFile, revealBackup, stopBackupFile, useBackup } from '../../backup/engine';
import { backupMethod, savedAgo, storageLine } from '../../logic/backup';
import { useNow } from '../../hooks/useNow';
import { useTracker } from '../../tracker/engine';
import panel from '../SettingsPanel.module.css';
import styles from './Backup.module.css';

/**
 * §2.5 Settings → Backup: whether the browser keeps the board, and the backup file beside sync: the bridge's file on
 * this Mac, a file this browser keeps writing, or a reminder to download one. Never in the demo.
 */
export function BackupStatus() {
  const now = useNow();
  const b = useBackup();
  const bridge = useTracker((t) => bridgeOffersBackup(t));
  const method = backupMethod({ bridge, fileApi: b.fileApi });
  const storage = storageLine(b.storage);
  const [revealFailed, setRevealFailed] = useState(false);

  return (
    <ul className={styles.lines} data-backup-status="">
      <li className={styles.line} data-storage={b.storage}>
        {storage.tone === 'warn' ? (
          <AlertTriangle size={13} strokeWidth={2} data-tone="warn" aria-hidden="true" />
        ) : storage.tone === 'ok' ? (
          <CheckCircle2 size={13} strokeWidth={2} data-tone="ok" aria-hidden="true" />
        ) : (
          <HardDrive size={13} strokeWidth={1.75} aria-hidden="true" />
        )}
        <span className={styles.lineText}>
          <span>
            Browser storage:{' '}
            <span className={styles.word} data-tone={storage.tone}>
              {storage.word}
            </span>
          </span>
          <span className={styles.detail}>{storage.detail}</span>
        </span>
      </li>

      {method === 'bridge' && (
        <li className={styles.line} data-backup="bridge">
          {b.bridge === 'error' || b.bridge === 'no_access' ? (
            <AlertTriangle size={13} strokeWidth={2} data-tone="warn" aria-hidden="true" />
          ) : (
            <FileText size={13} strokeWidth={1.75} aria-hidden="true" />
          )}
          <span className={styles.lineText}>
            <span className={styles.inline}>
              <span aria-live="polite">
                Backup file:{' '}
                {b.bridge === 'no_access' ? (
                  <span className={styles.word} data-tone="warn">
                    macOS blocked the Documents folder
                  </span>
                ) : b.bridge === 'error' ? (
                  <span className={styles.word} data-tone="warn">
                    Couldn’t save. Retrying after the next change.
                  </span>
                ) : b.bridgeSavedAt ? (
                  savedAgo(b.bridgeSavedAt, now)
                ) : (
                  'saving soon'
                )}
              </span>
              {b.bridgeSavedAt && b.bridge !== 'no_access' && (
                <button
                  type="button"
                  className={panel.linkButton}
                  onClick={() => void revealBackup().then((ok) => setRevealFailed(!ok))}
                >
                  Show in Finder
                </button>
              )}
            </span>
            <span className={styles.detail}>
              {b.bridge === 'no_access'
                ? 'Allow it in System Settings → Privacy & Security → Files and Folders, then make any change.'
                : revealFailed
                  ? 'Couldn’t open Finder. The file is in Documents → Project Board.'
                  : 'Saved by the bridge in Documents → Project Board on this Mac, with a copy for each of the last 7 days.'}
            </span>
          </span>
        </li>
      )}

      {method === 'file' && (
        <li className={styles.line} data-backup="file">
          {b.file === 'needs_permission' || b.file === 'error' ? (
            <AlertTriangle size={13} strokeWidth={2} data-tone="warn" aria-hidden="true" />
          ) : (
            <FileText size={13} strokeWidth={1.75} aria-hidden="true" />
          )}
          <span className={styles.lineText}>
            <span aria-live="polite">
              Backup file:{' '}
              {b.file === 'none' ? (
                'not set up'
              ) : b.file === 'needs_permission' ? (
                <span className={styles.word} data-tone="warn">
                  needs your OK to keep saving
                </span>
              ) : b.file === 'error' ? (
                <span className={styles.word} data-tone="warn">
                  couldn’t save to {b.fileName ?? 'the file'}
                </span>
              ) : (
                <>
                  {b.fileName} · {b.fileSavedAt ? savedAgo(b.fileSavedAt, now) : 'saving…'}
                </>
              )}
            </span>
            <span className={styles.detail}>
              {b.file === 'none'
                ? 'Pick a file on this computer, and the board keeps it up to date.'
                : b.file === 'needs_permission'
                  ? 'The browser asks again after a restart. Nothing is saved until you allow it.'
                  : 'Updated a few seconds after each change.'}
            </span>
            <span className={panel.buttons}>
              {b.file === 'none' && (
                <button type="button" className={panel.button} onClick={() => void chooseBackupFile()}>
                  Keep a backup file…
                </button>
              )}
              {b.file === 'needs_permission' && (
                <button type="button" className={panel.primary} onClick={() => void allowBackupFile()}>
                  Allow saving
                </button>
              )}
              {b.file !== 'none' && (
                <>
                  <button type="button" className={panel.linkButton} onClick={() => void chooseBackupFile()}>
                    Change file…
                  </button>
                  <button type="button" className={panel.linkButton} onClick={() => void stopBackupFile()}>
                    Stop
                  </button>
                </>
              )}
            </span>
          </span>
        </li>
      )}

      {method === 'download' && (
        <li className={styles.line} data-backup="download">
          <FileText size={13} strokeWidth={1.75} aria-hidden="true" />
          <span className={styles.lineText}>
            <span>Backup file: download one now and then</span>
            <span className={styles.detail}>This browser can’t keep a file up to date by itself. You’ll get a reminder each week until sync is on.</span>
          </span>
        </li>
      )}
    </ul>
  );
}
