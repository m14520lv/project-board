import { motion } from 'motion/react';
import { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ItemKind } from '../../logic/schema';
import { dur, easeOut } from '../../styles/motion';
import styles from './Items.module.css';

export interface SlashOption {
  id: string;
  label: string;
  hint: string;
  kind?: ItemKind;
  plan?: 'today' | 'tomorrow';
  due?: true;
}

/** §5.4 slash menu. */
const OPTIONS: SlashOption[] = [
  { id: 'check', label: 'Checklist', hint: '[ ]', kind: 'check' },
  { id: 'bullet', label: 'Bullet', hint: '-', kind: 'bullet' },
  { id: 'text', label: 'Text', hint: '', kind: 'text' },
  { id: 'today', label: 'Do today', hint: '!t', plan: 'today' },
  { id: 'tomorrow', label: 'Do tomorrow', hint: '!tm', plan: 'tomorrow' },
  { id: 'due', label: 'Due date…', hint: '⌥D', due: true },
];

/** Options whose label has a word starting with the query, e.g. "to" finds "Do today" and "Do tomorrow". */
export function slashOptions(query: string): SlashOption[] {
  const q = query.trim().toLowerCase();
  return OPTIONS.filter((o) => q === '' || o.label.toLowerCase().split(' ').some((w) => w.startsWith(q)));
}

interface Props {
  anchor: HTMLElement;
  query: string;
  active: number;
  onHover: (index: number) => void;
  onChoose: (option: SlashOption) => void;
}

/** A glass listbox under the row. It never takes focus: typing continues in the row, and ↑/↓/Enter drive the menu. */
export function SlashMenu({ anchor, query, active, onHover, onChoose }: Props) {
  const options = slashOptions(query);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    setPlace({ left: r.left, top: r.top + Math.min(r.height, 22) + 4 });
  }, [anchor]);

  return createPortal(
    <motion.div
      className={styles.slash}
      role="listbox"
      aria-label="Turn into"
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? 'visible' : 'hidden' }}
      initial={{ opacity: 0, scale: 0.96, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: dur.popoverIn, ease: easeOut } }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {options.map((o, i) => (
        <div
          key={o.id}
          role="option"
          aria-selected={i === active}
          className={styles.slashOption}
          onPointerEnter={() => onHover(i)}
          onClick={() => onChoose(o)}
        >
          <span>{o.label}</span>
          {o.hint && <span className={styles.slashHint}>{o.hint}</span>}
        </div>
      ))}
    </motion.div>,
    document.body,
  );
}
