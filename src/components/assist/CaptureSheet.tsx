import { AlertTriangle, ImagePlus, Loader2, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { aiAvailability, aiErrorText, askAi, AVAILABILITY_TEXT, useAiAvailability } from '../../assist/engine';
import { usePlanContext } from '../../hooks/usePlan';
import { isMac } from '../../lib/platform';
import { prepareImage } from '../../lib/image';
import { applyProposals, captureRequest, parseProposals, type AiImage, type CaptureMode, type Proposal } from '../../logic/ai';
import { liveProjects } from '../../logic/ops';
import type { Project } from '../../logic/schema';
import { shortDay } from '../../logic/plan';
import { useBoard } from '../../store/board';
import { useToasts } from '../../store/toasts';
import { Sheet } from './Sheet';
import styles from './Assist.module.css';

interface CaptureSheetProps {
  mode: CaptureMode;
  projectId?: string | null;
  eventTitle?: string;
  onClose: () => void;
}

type Phase = { kind: 'input' } | { kind: 'reading' } | { kind: 'review'; rows: Row[] } | { kind: 'error'; message: string };

interface Row extends Proposal {
  on: boolean;
}

const PLANS = [null, 'today', 'tomorrow'] as const;
const NO_PROJECTS: Project[] = [];
const planLabel = (p: Row['plan']) => (p === 'today' ? 'Do today' : p === 'tomorrow' ? 'Do tomorrow' : 'No plan');

/**
 * §18.5 Capture: a prompt, pasted text, a screenshot, or a photo becomes proposed items. Nothing is written until the
 * user approves, row by row; the approved rows go in as one undo step.
 */
export function CaptureSheet({ mode: initialMode, projectId = null, eventTitle, onClose }: CaptureSheetProps) {
  const ctx = usePlanContext();
  const availability = useAiAvailability();
  const projects = useBoard(useShallow((s) => (s.board ? liveProjects(s.board) : NO_PROJECTS)));
  const [mode, setMode] = useState<CaptureMode>(initialMode);
  const [text, setText] = useState('');
  const [target, setTarget] = useState<string | null>(projectId ?? null);
  const [image, setImage] = useState<{ image: AiImage; preview: string; name: string } | null>(null);
  const [imageNote, setImageNote] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'input' });
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const attach = async (blob: Blob, name: string) => {
    setImageNote(null);
    const r = await prepareImage(blob);
    if (r.ok) setImage({ image: r.image, preview: r.preview, name });
    else setImageNote(r.reason);
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/'));
    if (!f) return;
    e.preventDefault();
    void attach(f, 'Pasted image');
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    setOver(false);
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
    if (!f) return;
    e.preventDefault();
    void attach(f, f.name);
  };

  const canAsk = availability === 'ready' && (text.trim().length > 0 || image !== null);

  const ask = async () => {
    const board = useBoard.getState().board;
    if (!board || !canAsk || aiAvailability() !== 'ready') return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setPhase({ kind: 'reading' });
    try {
      const req = captureRequest(board, ctx, { mode, text, image: image?.image, projectId: target, eventTitle });
      const raw = await askAi(req, controller.signal);
      const rows = parseProposals(raw, useBoard.getState().board ?? board, mode === 'notes' ? target : null).map((p) => ({ ...p, on: p.projectId !== null }));
      setPhase(rows.length > 0 ? { kind: 'review', rows } : { kind: 'error', message: 'No items found in that. Try adding a little more detail.' });
    } catch (err) {
      if (controller.signal.aborted) return;
      setPhase({ kind: 'error', message: aiErrorText(err) });
    }
  };

  const update = (key: string, patch: Partial<Row>) =>
    setPhase((p) => (p.kind === 'review' ? { kind: 'review', rows: p.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) } : p));

  const approved = phase.kind === 'review' ? phase.rows.filter((r) => r.on && r.projectId !== null && r.text.trim()) : [];

  const add = () => {
    if (approved.length === 0) return;
    const { commit, breakGroup, revert } = useBoard.getState();
    breakGroup();
    const step = commit((b, t) => applyProposals(b, approved.map((r) => ({ ...r, text: r.text.trim() })), () => crypto.randomUUID(), ctx, t));
    onClose();
    if (step) useToasts.getState().show(approved.length === 1 ? 'Added 1 item' : `Added ${approved.length} items`, { label: 'Undo', run: () => revert(step) });
  };

  const send = isMac ? '⌘↩' : 'Ctrl+Enter';
  const title = mode === 'notes' ? (eventTitle ? `Notes from ${eventTitle}` : 'Meeting notes') : 'Capture';

  const footer =
    phase.kind === 'review' ? (
      <>
        <span className={styles.footNote}>Only checked items are added. You can undo right after.</span>
        <button type="button" className={styles.cancel} onClick={() => setPhase({ kind: 'input' })}>
          Back
        </button>
        <button type="button" className={styles.primary} onClick={add} disabled={approved.length === 0} data-testid="capture-add">
          {approved.length === 1 ? 'Add 1 item' : `Add ${approved.length} items`}
        </button>
      </>
    ) : (
      <>
        <span className={styles.footNote}>
          {availability === 'ready' ? `Sent through the bridge on your Mac. Nothing is added until you approve it.` : AVAILABILITY_TEXT[availability]}
        </span>
        <button type="button" className={styles.cancel} onClick={onClose}>
          Cancel
        </button>
        <button type="button" className={styles.primary} onClick={() => void ask()} disabled={!canAsk || phase.kind === 'reading'} aria-keyshortcuts={isMac ? 'Meta+Enter' : 'Control+Enter'}>
          {phase.kind === 'reading' ? <Loader2 size={14} strokeWidth={2} className={styles.spin} aria-hidden="true" /> : <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />}
          {phase.kind === 'reading' ? 'Reading…' : 'Find items'}
        </button>
      </>
    );

  return (
    <Sheet id="capture" title={title} onClose={onClose} footer={footer}>
      {phase.kind === 'review' ? (
        <ReviewList rows={phase.rows} projects={projects} ctx={ctx} onChange={update} />
      ) : (
        <>
          <div className={styles.segmented} role="group" aria-label="What are you capturing?">
            <button type="button" className={styles.segment} aria-pressed={mode === 'items'} onClick={() => setMode('items')}>
              Items
            </button>
            <button type="button" className={styles.segment} aria-pressed={mode === 'notes'} onClick={() => setMode('notes')}>
              Meeting notes
            </button>
          </div>
          <div
            className={styles.drop}
            data-over={over ? '' : undefined}
            onDragOver={(e) => {
              if ([...e.dataTransfer.items].some((i) => i.type.startsWith('image/'))) {
                e.preventDefault();
                setOver(true);
              }
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
          >
            <textarea
              className={styles.textarea}
              aria-label={mode === 'notes' ? 'Meeting notes' : 'What to capture'}
              placeholder={
                mode === 'notes'
                  ? 'Paste the notes. Action items become to-dos; decisions and FYIs are skipped.'
                  : 'Type, paste, or drop a screenshot. “Email Sam the pricing FAQ by Friday, and book the review room tomorrow.”'
              }
              value={text}
              data-autofocus
              disabled={phase.kind === 'reading'}
              onChange={(e) => setText(e.target.value)}
              onPaste={onPaste}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (isMac ? e.metaKey : e.ctrlKey)) {
                  e.preventDefault();
                  void ask();
                }
              }}
            />
          </div>
          <div className={styles.attach}>
            {image ? (
              <span className={styles.thumb}>
                <img src={image.preview} alt="" />
                {image.name}
                <button type="button" className={styles.icon} aria-label="Remove image" onClick={() => setImage(null)}>
                  <X size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </span>
            ) : (
              <button type="button" className={styles.button} onClick={() => file.current?.click()}>
                <ImagePlus size={14} strokeWidth={1.75} aria-hidden="true" />
                Add a photo or screenshot
              </button>
            )}
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/heic"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void attach(f, f.name);
              }}
            />
            {mode === 'notes' && (
              <label className={styles.field}>
                <span className="sr-only">Project</span>
                <select className={styles.select} value={target ?? ''} data-missing={target ? undefined : ''} onChange={(e) => setTarget(e.target.value || null)}>
                  <option value="">Any project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title || 'Untitled'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <span className={`${styles.footNote} ${styles.keyHint}`}>{send} to send</span>
          </div>
          {imageNote && (
            <p className={styles.error} role="alert">
              <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
              {imageNote}
            </p>
          )}
          {phase.kind === 'error' && (
            <p className={styles.error} role="alert">
              <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
              {phase.message}
            </p>
          )}
          {phase.kind === 'reading' && (
            <p className={styles.hint} role="status">
              Reading…
            </p>
          )}
        </>
      )}
    </Sheet>
  );
}

function ReviewList({
  rows,
  projects,
  ctx,
  onChange,
}: {
  rows: Row[];
  projects: Project[];
  ctx: ReturnType<typeof usePlanContext>;
  onChange: (key: string, patch: Partial<Row>) => void;
}) {
  return (
    <>
      <p className={styles.hint} role="status">
        {rows.length === 1 ? 'Found 1 item.' : `Found ${rows.length} items.`} Edit, uncheck, or pick a project, then add.
      </p>
      <ul className={styles.proposals} aria-label="Proposed items">
        {rows.map((r) => {
          const next = PLANS[(PLANS.indexOf(r.plan) + 1) % PLANS.length]!;
          return (
            <li key={r.key} className={styles.proposal} data-off={r.on ? undefined : ''}>
              <input type="checkbox" checked={r.on} aria-label={`Add “${r.text}”`} disabled={r.projectId === null} onChange={(e) => onChange(r.key, { on: e.target.checked })} />
              <input className={styles.rowInput} value={r.text} aria-label="Item text" onChange={(e) => onChange(r.key, { text: e.target.value })} />
              <div className={styles.rowMeta}>
                <select
                  className={styles.select}
                  aria-label={`Project for “${r.text}”`}
                  value={r.projectId ?? ''}
                  data-missing={r.projectId ? undefined : ''}
                  onChange={(e) => onChange(r.key, { projectId: e.target.value || null, on: Boolean(e.target.value) })}
                >
                  <option value="">Choose a project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title || 'Untitled'}
                    </option>
                  ))}
                </select>
                <button type="button" className={styles.tag} aria-label={`${planLabel(r.plan)}. Change plan for “${r.text}”`} onClick={() => onChange(r.key, { plan: next })}>
                  {planLabel(r.plan)}
                </button>
                {r.due && (
                  <span className={styles.tag}>
                    Due {shortDay(r.due, ctx)}
                    <button type="button" className={styles.icon} aria-label={`Clear due date for “${r.text}”`} onClick={() => onChange(r.key, { due: null })}>
                      <X size={12} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
