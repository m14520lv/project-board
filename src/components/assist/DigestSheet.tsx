import { AlertTriangle, Copy, Loader2, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { aiErrorText, askAi, useAiAvailability } from '../../assist/engine';
import { usePlanContext } from '../../hooks/usePlan';
import { parseText } from '../../logic/ai';
import { formatMinutes } from '../../logic/calendar';
import { digestRequest, digestText, weeklyDigest } from '../../logic/digest';
import { formatShortDate } from '../../logic/format';
import { useBoard } from '../../store/board';
import { useToasts } from '../../store/toasts';
import { Sheet } from './Sheet';
import styles from './Assist.module.css';

/** §18.8 the Friday wrap-up: what got done this week, by project, to read or copy into a message. */
export function DigestSheet({ onClose }: { onClose: () => void }) {
  const ctx = usePlanContext();
  const availability = useAiAvailability();
  const board = useBoard((s) => s.board);
  const digest = useMemo(() => (board ? weeklyDigest(board, ctx) : null), [board, ctx]);
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  if (!digest) return null;

  const recap = async () => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError(null);
    try {
      const text = parseText(await askAi(digestRequest(digest), controller.signal), 'summary');
      if (text) setSummary(text);
      else setError('The AI didn’t write a recap. Try again in a moment.');
    } catch (err) {
      if (!controller.signal.aborted) setError(aiErrorText(err));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(digestText(digest, summary));
      useToasts.getState().show('Wrap-up copied');
    } catch {
      useToasts.getState().show('Couldn’t copy. Select the text instead.');
    }
  };

  const week = formatShortDate(new Date(`${digest.weekOf}T12:00:00`).toISOString(), ctx.now);
  const footer = (
    <>
      {availability === 'ready' && digest.total > 0 && (
        <button type="button" className={styles.button} onClick={() => void recap()} disabled={busy}>
          {busy ? <Loader2 size={14} strokeWidth={2} className={styles.spin} aria-hidden="true" /> : <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />}
          {busy ? 'Writing…' : summary ? 'Rewrite recap' : 'Write a recap'}
        </button>
      )}
      <span className={styles.footNote} />
      <button type="button" className={styles.cancel} onClick={onClose}>
        Close
      </button>
      <button type="button" className={styles.primary} onClick={() => void copy()} data-autofocus>
        <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
        Copy
      </button>
    </>
  );

  return (
    <Sheet id="digest" title={`Week of ${week}`} onClose={onClose} footer={footer}>
      <p className={styles.stats}>
        <span className="tabular">{digest.total} done</span>
        {digest.meetingMinutes > 0 && <span className="tabular">{formatMinutes(digest.meetingMinutes)} of meetings</span>}
        {digest.carried > 0 && <span className="tabular">{digest.carried} overdue {digest.carried === 1 ? 'carries' : 'carry'} into next week</span>}
      </p>
      {summary && <p className={styles.summary}>{summary}</p>}
      {error && (
        <p className={styles.error} role="alert">
          <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
          {error}
        </p>
      )}
      {digest.projects.length === 0 && <p className={styles.hint}>Nothing checked off yet this week.</p>}
      {digest.projects.map((p) => (
        <div key={p.id} className={styles.doneGroup}>
          <p className={styles.subhead}>{p.title}</p>
          <ul>
            {p.done.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>
      ))}
      {digest.statusesDue.length > 0 && <p className={styles.hint}>Status due: {digest.statusesDue.join(', ')}.</p>}
    </Sheet>
  );
}
