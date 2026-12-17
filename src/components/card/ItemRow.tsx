import { CalendarDays, Hash, RotateCw } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  memo,
  useMemo,
  type ChangeEvent,
  type ClipboardEvent,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { linkText, splitLinks } from '../../logic/links';
import type { DueTone, PlanContext } from '../../logic/plan';
import { describeRepeat } from '../../logic/repeat';
import type { Item, ItemKind } from '../../logic/schema';
import { findTokens } from '../../logic/tokens';
import { dur, easeOut, springLayout, springPop } from '../../styles/motion';
import { caretFromPoint, LinkText } from '../links/LinkText';
import { PlanPill, planStyles, PriorityBadge, type ShownPlan } from '../plan/Plan';
import { Tooltip } from '../Tooltip';
import styles from './Items.module.css';
import { closeKindMenu, markerEnter, markerLeave, markerMove } from './kindMenu';

/** What a row needs from its editor. One stable object per card, so rows only re-render when their own item changes. */
export interface RowApi {
  register: (id: string, el: RowElements | null) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>, item: Item) => void;
  onChange: (e: ChangeEvent<HTMLTextAreaElement>, item: Item) => void;
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>, item: Item) => void;
  onSelect: (e: SyntheticEvent<HTMLTextAreaElement>, item: Item) => void;
  onFocus: (item: Item) => void;
  onRowMouseDown: (e: MouseEvent<HTMLElement>, item: Item) => void;
  onTextClick: (e: MouseEvent<HTMLTextAreaElement>, item: Item) => void;
  onContextMenu: (e: MouseEvent<HTMLElement>, item: Item) => void;
  /** §10: a touch long-press opens the same menu as a right-click. */
  onRowPointerDown: (e: PointerEvent<HTMLElement>, item: Item) => void;
  onToggle: (item: Item) => void;
  onKind: (item: Item, kind: ItemKind) => void;
  onDue: (item: Item) => void;
  onBadge: (item: Item, el: HTMLElement) => void;
}

export interface RowElements {
  row: HTMLElement;
  textarea: HTMLTextAreaElement;
  mirror: HTMLElement;
}

const KIND_LABEL: Record<ItemKind, string> = { check: 'Checklist item', bullet: 'Bullet', text: 'Text' };
const KIND_OPTIONS: { kind: ItemKind; label: string }[] = [
  { kind: 'check', label: 'Checklist' },
  { kind: 'bullet', label: 'Bullet' },
  { kind: 'text', label: 'Text' },
];

export type PlanView = { plan: ShownPlan; label: string };

interface RowProps {
  item: Item;
  api: RowApi;
  selected: boolean;
  /** On a done row this is the pill it had when checked, fading out during the sink hold. */
  plan: PlanView | null;
  /** On an Address row: how long ago its date was, for the pill's tooltip, e.g. "2 days overdue". */
  overdue: string | null;
  /** The date chip, shown in the pill slot when the row's date maps to no plan (D-129). */
  dueTone: DueTone | null;
  dueLabel: string | null;
  rank: number | null;
  /** Today and Address rows without a number offer "Set priority" in their hover actions (§7). */
  prioritized: boolean;
  ctx: PlanContext;
  /** Tokens (lowercased) the user kept as plain words; they don't highlight. */
  kept: ReadonlySet<string> | undefined;
  /** Changes only when rows are added, removed, or reordered; typing never triggers a layout animation (D-70). */
  layoutKey: string;
}

/** The text with inline tokens wrapped for the highlight layer (§5.4, D-27). */
function mirrorText(text: string, ctx: PlanContext, kept: ReadonlySet<string> | undefined, done: boolean): ReactNode {
  if (done || !/[!@]/.test(text)) return `${text}\u200b`;
  const tokens = findTokens(text, ctx, kept);
  if (tokens.length === 0) return `${text}\u200b`;
  const out: ReactNode[] = [];
  let at = 0;
  for (const t of tokens) {
    out.push(text.slice(at, t.start), <mark key={t.start} className={styles.token}>{text.slice(t.start, t.end)}</mark>);
    at = t.end;
  }
  out.push(`${text.slice(at)}\u200b`);
  return out;
}

/** §5.7: a quiet ↻ after the pill or date chip. The words are its name and tooltip; the icon alone is never the signal. */
function RepeatMark({ label }: { label: string }) {
  return (
    <Tooltip content={label}>
      <span className={styles.repeat} role="img" aria-label={label} data-repeat="">
        <RotateCw size={12} strokeWidth={1.75} aria-hidden="true" />
      </span>
    </Tooltip>
  );
}

/**
 * One row of the items document (§5.4): priority badge, the plan pill or date chip, marker, the text as a textarea over
 * its mirror (D-27), and the hover actions.
 */
export const ItemRow = memo(function ItemRow(props: RowProps) {
  const { item, api, selected, plan, overdue, dueTone, dueLabel, rank, prioritized, ctx, kept, layoutKey } = props;
  const mirror = useMemo(() => mirrorText(item.text, ctx, kept, item.done), [item.text, ctx, kept, item.done]);
  const parts = useMemo(() => {
    const p = splitLinks(item.text);
    return p.some((x) => x.type === 'link') ? p : null;
  }, [item.text]);
  const open = !item.done;

  return (
    <motion.li
      layout="position"
      layoutDependency={layoutKey}
      transition={{ layout: springLayout }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: dur.fast } }}
      className={styles.row}
      data-item-id={item.id}
      data-kind={item.kind}
      data-plan={plan?.plan}
      data-done={item.done ? '' : undefined}
      data-selected={selected ? '' : undefined}
      style={{ '--indent': item.indent } as CSSProperties}
      onMouseDown={(e) => api.onRowMouseDown(e, item)}
      onContextMenu={(e) => api.onContextMenu(e, item)}
      onPointerDown={(e) => api.onRowPointerDown(e, item)}
    >
      {open && plan?.plan === 'address' && <span className={planStyles.addressBar} aria-hidden="true" />}
      {open && rank !== null && <PriorityBadge rank={rank} onClick={(e) => api.onBadge(item, e.currentTarget)} />}
      {/* The leading slot shows the plan pill or the date chip, never both (D-129). Either one opens the date picker. */}
      <AnimatePresence initial={false} mode="popLayout">
        {plan ? (
          <motion.span
            key={plan.plan + plan.label}
            className={styles.pillSlot}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1, transition: springPop }}
            exit={{ opacity: 0, scale: 0.9, transition: { duration: dur.pillOut, ease: easeOut } }}
          >
            <PlanPill plan={plan.plan} label={plan.label} detail={overdue} hidden={item.done} onClick={() => api.onDue(item)} />
          </motion.span>
        ) : (
          open &&
          dueTone &&
          dueLabel && (
            <motion.span
              key={`date:${dueLabel}`}
              className={styles.pillSlot}
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1, transition: springPop }}
              exit={{ opacity: 0, scale: 0.9, transition: { duration: dur.pillOut, ease: easeOut } }}
            >
              <button
                type="button"
                tabIndex={-1}
                className={styles.due}
                data-tone={dueTone}
                aria-label={`Due ${dueLabel}${dueTone === 'soon' ? ', soon' : ''}. Change due date`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => api.onDue(item)}
              >
                <CalendarDays size={12} strokeWidth={1.75} aria-hidden="true" />
                <span className="tabular">{dueLabel}</span>
              </button>
            </motion.span>
          )
        )}
      </AnimatePresence>
      {open && item.repeat && <RepeatMark label={`Repeats ${describeRepeat(item.repeat, item.due)}`} />}
      {item.kind !== 'text' && (
        <span className={styles.markerSlot} onPointerEnter={markerEnter} onPointerMove={markerMove} onPointerLeave={markerLeave}>
          {item.kind === 'check' ? (
            <button
              type="button"
              role="checkbox"
              aria-checked={item.done}
              aria-label={linkText(item.text) || 'Empty item'}
              className={styles.check}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => api.onToggle(item)}
            >
              <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
                <path className={styles.tick} d="M5.5 9.2l2.3 2.3 4.7-4.9" pathLength={1} />
              </svg>
            </button>
          ) : (
            <span className={styles.bullet} aria-hidden="true" />
          )}
          <span className={styles.kinds} role="group" aria-label="Kind" data-kinds="">
            {KIND_OPTIONS.map((o) => (
              <button
                key={o.kind}
                type="button"
                tabIndex={-1}
                className={styles.kind}
                data-kind={o.kind}
                aria-label={o.label}
                aria-pressed={item.kind === o.kind}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  closeKindMenu();
                  api.onKind(item, o.kind);
                }}
              />
            ))}
          </span>
        </span>
      )}
      <div className={styles.field} data-links={parts ? '' : undefined}>
        <div
          ref={(m) => {
            const textarea = m?.nextElementSibling;
            const row = m?.closest('li');
            if (m && row && textarea instanceof HTMLTextAreaElement) api.register(item.id, { row, mirror: m, textarea });
            return () => api.register(item.id, null);
          }}
          className={styles.mirror}
          aria-hidden="true"
        >
          {mirror}
        </div>
        <textarea
          className={styles.input}
          data-voice-field="item"
          value={item.text}
          rows={1}
          spellCheck
          enterKeyHint="enter"
          aria-label={item.done ? `${KIND_LABEL[item.kind]}, done` : KIND_LABEL[item.kind]}
          onChange={(e) => api.onChange(e, item)}
          onKeyDown={(e) => api.onKeyDown(e, item)}
          onPaste={(e) => api.onPaste(e, item)}
          onSelect={(e) => api.onSelect(e, item)}
          onFocus={() => api.onFocus(item)}
          onClick={(e) => api.onTextClick(e, item)}
        />
        {/* D-160: at rest, links show as pills; a click on the words edits the raw text at the same spot. */}
        {parts && (
          <div
            className={styles.display}
            onMouseDown={(e) => {
              if (e.button !== 0 || e.shiftKey || (e.target as Element).closest('a')) return;
              const ta = e.currentTarget.parentElement?.querySelector('textarea');
              if (!ta) return;
              e.preventDefault();
              const at = caretFromPoint(e, parts, item.text.length);
              ta.focus({ preventScroll: true });
              ta.setSelectionRange(at, at);
            }}
          >
            <LinkText text={item.text} parts={parts} offsets />
          </div>
        )}
      </div>
      {open && (
        <span className={styles.trail}>
          <span
            className={styles.actions}
            onMouseDown={(e) => {
              if (e.target !== e.currentTarget) return;
              const ta = e.currentTarget.closest('li')?.querySelector('textarea');
              if (!ta) return;
              e.preventDefault();
              ta.focus();
              ta.setSelectionRange(ta.value.length, ta.value.length);
            }}
          >
            {prioritized && rank === null && (
              <Tooltip content="Set priority · ⌥1–9">
                <button
                  type="button"
                  tabIndex={-1}
                  className={styles.action}
                  data-action="priority"
                  aria-label="Set priority"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => api.onBadge(item, e.currentTarget)}
                >
                  <Hash size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </Tooltip>
            )}
            <Tooltip content="Due date · ⌥D">
              <button
                type="button"
                tabIndex={-1}
                className={styles.action}
                data-action="due"
                aria-label="Due date"
                aria-pressed={item.due !== null}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => api.onDue(item)}
              >
                <CalendarDays size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </Tooltip>
          </span>
        </span>
      )}
    </motion.li>
  );
});
