import { motion } from 'motion/react';
import {
  memo,
  type ChangeEvent,
  type ClipboardEvent,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type SyntheticEvent,
} from 'react';
import type { Item, ItemKind } from '../../logic/schema';
import { dur, springLayout } from '../../styles/motion';
import styles from './Items.module.css';

/** What a row needs from its editor. One stable object per card, so rows only re-render when their own item changes. */
export interface RowApi {
  register: (id: string, el: RowElements | null) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>, item: Item) => void;
  onChange: (e: ChangeEvent<HTMLTextAreaElement>, item: Item) => void;
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>, item: Item) => void;
  onSelect: (e: SyntheticEvent<HTMLTextAreaElement>, item: Item) => void;
  onFocus: (item: Item) => void;
  onRowMouseDown: (e: MouseEvent<HTMLElement>, item: Item) => void;
  onToggle: (item: Item) => void;
  onKind: (item: Item, kind: ItemKind) => void;
}

export interface RowElements {
  textarea: HTMLTextAreaElement;
  mirror: HTMLElement;
}

const KIND_LABEL: Record<ItemKind, string> = { check: 'Checklist item', bullet: 'Bullet', text: 'Text' };
const KIND_OPTIONS: { kind: ItemKind; label: string }[] = [
  { kind: 'check', label: 'Checklist' },
  { kind: 'bullet', label: 'Bullet' },
  { kind: 'text', label: 'Text' },
];

export type PlanPill = { plan: 'today' | 'tomorrow'; label: string };

interface RowProps {
  item: Item;
  api: RowApi;
  selected: boolean;
  /** On a done row this is the pill it had when checked, fading out during the sink hold. */
  plan: PlanPill | null;
  /** Changes only when rows are added, removed, or reordered; typing never triggers a layout animation (D-70). */
  layoutKey: string;
}

/** One row of the items document (§5.4): plan pill, marker, then the text as a textarea over its mirror (D-27). */
export const ItemRow = memo(function ItemRow({ item, api, selected, plan, layoutKey }: RowProps) {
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
      data-done={item.done ? '' : undefined}
      data-selected={selected ? '' : undefined}
      style={{ '--indent': item.indent } as CSSProperties}
      onMouseDown={(e) => api.onRowMouseDown(e, item)}
    >
      {plan && (
        <span className={styles.plan} data-plan={plan.plan} aria-hidden={item.done || undefined}>
          {plan.label}
        </span>
      )}
      {item.kind !== 'text' && (
        <span className={styles.markerSlot}>
          {item.kind === 'check' ? (
            <button
              type="button"
              role="checkbox"
              aria-checked={item.done}
              aria-label={item.text || 'Empty item'}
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
          <span className={styles.kinds} role="group" aria-label="Kind">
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
                onClick={() => api.onKind(item, o.kind)}
              />
            ))}
          </span>
        </span>
      )}
      <div className={styles.field}>
        <div
          ref={(mirror) => {
            const textarea = mirror?.nextElementSibling;
            if (mirror && textarea instanceof HTMLTextAreaElement) api.register(item.id, { mirror, textarea });
            return () => api.register(item.id, null);
          }}
          className={styles.mirror}
          aria-hidden="true"
        >
          {`${item.text}\u200b`}
        </div>
        <textarea
          className={styles.input}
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
        />
      </div>
    </motion.li>
  );
});
