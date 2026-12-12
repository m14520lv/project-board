import type { MouseEvent } from 'react';
import { rawOffset, splitLinks, type LinkInfo, type Part } from '../../logic/links';
import { Tooltip } from '../Tooltip';
import { LinkMark } from './LinkMark';
import styles from './Links.module.css';

interface PillProps {
  link: LinkInfo;
  /** Inside something that is already a button or a drag handle: the pill only shows where the link goes. */
  inert?: boolean;
}

/** D-160: a link as a compact gray pill, its mark and a short label. Opens in a new tab; the tooltip has the full URL. */
export function LinkPill({ link, inert = false }: PillProps) {
  if (inert) {
    return (
      <span className={styles.pill} data-link-kind={link.kind} data-inert="">
        <LinkMark kind={link.kind} />
        <span className={styles.label}>{link.label}</span>
      </span>
    );
  }
  return (
    <Tooltip content={<span className={styles.url}>{link.href}</span>}>
      <a
        className={styles.pill}
        data-link-kind={link.kind}
        href={link.href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={link.name}
        draggable={false}
      >
        <LinkMark kind={link.kind} />
        <span className={styles.label}>{link.label}</span>
      </a>
    </Tooltip>
  );
}

interface TextProps {
  text: string;
  /** Precomputed `splitLinks(text)`, when the caller already has it. */
  parts?: readonly Part[];
  inert?: boolean;
  /** Wrap each run of words in a span that knows its raw offset, for `caretFromPoint`. */
  offsets?: boolean;
}

/** User text with its links as pills. Words stay plain text nodes; nothing is parsed as markup. */
export function LinkText({ text, parts = splitLinks(text), inert, offsets }: TextProps) {
  return parts.map((p, i) =>
    p.type === 'link' ? (
      <LinkPill key={i} link={p.link} inert={inert} />
    ) : offsets ? (
      <span key={i} data-part={i}>
        {p.text}
      </span>
    ) : (
      p.text
    ),
  );
}

type CaretDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

/** Where a click on the pill view lands in the raw text, so editing starts at the same words. The end when unsure. */
export function caretFromPoint(e: MouseEvent<HTMLElement>, parts: readonly Part[], length: number): number {
  const doc = document as CaretDocument;
  let node: Node | null = null;
  let offset = 0;
  if (doc.caretPositionFromPoint) {
    const pos = doc.caretPositionFromPoint(e.clientX, e.clientY);
    if (pos) [node, offset] = [pos.offsetNode, pos.offset];
  } else {
    const range = doc.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (range) [node, offset] = [range.startContainer, range.startOffset];
  }
  const el = node instanceof Element ? node : node?.parentElement;
  const span = el?.closest<HTMLElement>('[data-part]');
  const part = span && e.currentTarget.contains(span) ? parts[Number(span.dataset.part)] : undefined;
  return part && node?.nodeType === Node.TEXT_NODE ? rawOffset(part, offset) : length;
}
