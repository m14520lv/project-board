import { ArrowLeft, History, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatTimestamp } from '../../logic/format';
import { boardCounts } from '../../logic/merge';
import { errorMessage } from '../../logic/sync';
import type { BoardData } from '../../logic/schema';
import { GitHubError, type Commit } from '../../sync/github';
import { loadHistory, loadVersion, restoreVersion, useSync } from '../../sync/engine';
import styles from '../SettingsPanel.module.css';

type View =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'list'; commits: Commit[] }
  | { kind: 'preview'; commits: Commit[]; commit: Commit; data: BoardData | null }
  | { kind: 'error'; message: string };

const messageOf = (e: unknown) => errorMessage(e instanceof GitHubError ? e.kind : 'server');
/** "sync: Mac · Safari 2026-…" reads as "Mac · Safari". */
const deviceOf = (c: Commit) => c.message.match(/^sync: (.+) \d{4}-\d{2}-\d{2}T/)?.[1] ?? c.message.split('\n')[0];

/** Settings → History (§2.2): the last 50 versions of data.json, a read-only preview, and Restore. */
export function HistorySettings() {
  const enabled = useSync((s) => s.enabled);
  const [view, setView] = useState<View>({ kind: 'idle' });
  const back = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!enabled) setView({ kind: 'idle' });
  }, [enabled]);
  useEffect(() => {
    if (view.kind === 'preview') back.current?.focus();
  }, [view.kind]);

  if (!enabled) return null;

  const open = async () => {
    setView({ kind: 'loading' });
    try {
      setView({ kind: 'list', commits: await loadHistory() });
    } catch (e) {
      setView({ kind: 'error', message: messageOf(e) });
    }
  };

  const preview = async (commits: Commit[], commit: Commit) => {
    setView({ kind: 'preview', commits, commit, data: null });
    try {
      const data = await loadVersion(commit.sha);
      setView({ kind: 'preview', commits, commit, data });
    } catch (e) {
      setView({ kind: 'error', message: messageOf(e) });
    }
  };

  return (
    <section className={styles.section} aria-labelledby="settings-history" data-settings-section="history">
      <h3 id="settings-history" className={styles.heading}>
        History
      </h3>
      <p className={styles.hint}>Every sync is a version on GitHub. Look at an older one and restore it if you need to.</p>

      {(view.kind === 'idle' || view.kind === 'error') && (
        <div className={styles.buttons}>
          <button type="button" className={styles.button} onClick={open}>
            <History size={14} strokeWidth={1.75} aria-hidden="true" />
            Show versions
          </button>
        </div>
      )}
      {view.kind === 'error' && (
        <p className={styles.error} role="alert">
          {view.message}
        </p>
      )}
      {view.kind === 'loading' && <p className={styles.hint}>Loading versions…</p>}

      {view.kind === 'list' &&
        (view.commits.length === 0 ? (
          <p className={styles.hint}>No versions yet.</p>
        ) : (
          <ul className={styles.versions} aria-label="Versions">
            {view.commits.map((c, i) => (
              <li key={c.sha}>
                <button type="button" className={styles.version} onClick={() => preview(view.commits, c)}>
                  <span className={styles.versionDate}>{c.date ? formatTimestamp(c.date) : 'Unknown date'}</span>
                  <span className={styles.versionMeta}>
                    {deviceOf(c)}
                    {i === 0 && ' · Current'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}

      {view.kind === 'preview' && (
        <div className={styles.confirm} role="group" aria-labelledby="version-title">
          <button ref={back} type="button" className={styles.linkButton} onClick={() => setView({ kind: 'list', commits: view.commits })}>
            <ArrowLeft size={13} strokeWidth={1.75} aria-hidden="true" />
            All versions
          </button>
          <p id="version-title" className={styles.confirmTitle}>
            {view.commit.date ? formatTimestamp(view.commit.date) : 'Version'}
          </p>
          {view.data ? (
            <VersionPreview data={view.data} />
          ) : (
            <p className={styles.confirmText} aria-live="polite">
              Loading…
            </p>
          )}
          <div className={styles.confirmActions}>
            <button
              type="button"
              className={styles.primary}
              disabled={!view.data}
              onClick={() => {
                if (!view.data) return;
                restoreVersion(view.data, view.commit.date ? formatTimestamp(view.commit.date) : 'History');
                setView({ kind: 'idle' });
              }}
            >
              <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
              Restore this version
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Read-only: titles and counts only, rendered as text. */
function VersionPreview({ data }: { data: BoardData }) {
  const c = boardCounts(data);
  const live = data.projects.filter((p) => !p.deletedAt).sort((a, b) => a.order - b.order);
  return (
    <>
      <p className={styles.confirmText}>
        {c.projects} project{c.projects === 1 ? '' : 's'}, {c.items} item{c.items === 1 ? '' : 's'}. Restoring makes this the current board on
        every device. You can undo it right after.
      </p>
      <ul className={styles.previewList} aria-label="Projects in this version">
        {live.map((p) => (
          <li key={p.id}>
            <span className={styles.previewTitle}>{p.title || 'Untitled'}</span>
            <span className={styles.versionMeta}>
              {p.items.filter((i) => !i.deletedAt).length} items{p.archivedAt ? ' · Archived' : ''}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
