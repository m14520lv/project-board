import { Loader2, RotateCw, Sparkles } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { UpdateDraft } from '../../assist/useDraft';
import { cleanStatusText } from '../../logic/ops';
import { DRAFT_LENGTHS, type DraftLength } from '../../logic/statusDraft';
import { dur, easeOut } from '../../styles/motion';
import styles from './UpdateDraft.module.css';

const LENGTH_WORD: Record<DraftLength, string> = { short: 'Short', normal: 'Normal' };

interface UpdateDraftPanelProps {
  name: string;
  draft: UpdateDraft;
  onAccept: (text: string) => void;
}

/**
 * §18.6 Draft my update (D-176): the bridge's draft, inline under the status row, editable as text. "Use as status"
 * (or Enter) saves it like a typed status; it posts only through the send arrow and its confirm. Esc or Discard drops it.
 */
export function UpdateDraftPanel({ name, draft, onAccept }: UpdateDraftPanelProps) {
  const reduced = useReducedMotion();
  const [value, setValue] = useState(draft.text);
  const field = useRef<HTMLTextAreaElement>(null);

  // Every new answer replaces the field, edits included: that's what Regenerate asks for.
  useEffect(() => {
    if (draft.version === 0) return;
    setValue(draft.text);
    const el = field.current;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(draft.text.length, draft.text.length);
  }, [draft.version, draft.text]);

  // Grows with its text; a set height, never animated.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  const text = cleanStatusText(value);
  const waiting = draft.busy && draft.version === 0;
  const accept = () => {
    if (text && !draft.busy) onAccept(text);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      accept();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      draft.discard();
    }
  };

  return (
    <motion.section
      className={styles.panel}
      aria-label={`Draft update for ${name}`}
      aria-busy={draft.busy}
      initial={{ opacity: 0, y: reduced ? 0 : -4 }}
      animate={{ opacity: 1, y: 0, transition: { duration: reduced ? dur.fast : dur.base, ease: easeOut } }}
      exit={{ opacity: 0, transition: { duration: dur.fast, ease: easeOut } }}
    >
      <div className={styles.head}>
        <Sparkles size={12} strokeWidth={1.75} aria-hidden="true" className={styles.mark} />
        <span className={styles.title}>Draft update</span>
        <div className={styles.lengths} role="group" aria-label="Draft length">
          {DRAFT_LENGTHS.map((l) => (
            <button key={l} type="button" className={styles.length} aria-pressed={draft.length === l} disabled={draft.busy} onClick={() => draft.length !== l && draft.setLength(l)}>
              {LENGTH_WORD[l]}
            </button>
          ))}
        </div>
      </div>

      <textarea
        ref={field}
        className={styles.field}
        data-voice-field="draft"
        rows={2}
        value={waiting ? '' : value}
        placeholder={waiting ? 'Drafting…' : 'What’s the latest?'}
        aria-label={`Draft update for ${name}`}
        readOnly={draft.busy}
        spellCheck
        enterKeyHint="done"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
      />

      <div className={styles.foot}>
        <p className={styles.basis} aria-live="polite">
          {waiting ? 'Reading what’s done since the last update…' : draft.basis}
        </p>
        <div className={styles.actions}>
          <button type="button" className={styles.quiet} onClick={draft.discard}>
            Discard
          </button>
          <button type="button" className={styles.quiet} disabled={draft.busy} onClick={draft.regenerate}>
            {draft.busy ? (
              <Loader2 size={12} strokeWidth={2} className={styles.spin} aria-hidden="true" />
            ) : (
              <RotateCw size={12} strokeWidth={2} aria-hidden="true" />
            )}
            Regenerate
          </button>
          <button type="button" className={styles.accept} disabled={draft.busy || !text} onClick={accept}>
            Use as status
          </button>
        </div>
      </div>
    </motion.section>
  );
}
