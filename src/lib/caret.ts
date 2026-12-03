/**
 * Caret geometry for item rows (D-27). A row is a textarea over a hidden mirror with the same text and metrics, so the
 * mirror's text node tells where any offset sits on screen.
 */

interface Point {
  x: number;
  top: number;
}

const range = document.createRange();

function textNode(mirror: HTMLElement): Text | null {
  const node = mirror.firstChild;
  return node instanceof Text ? node : null;
}

/** Screen position of the caret at `offset`. The mirror ends with a zero-width space, so `offset + 1` always exists. */
export function caretPoint(mirror: HTMLElement, offset: number): Point {
  const node = textNode(mirror);
  if (!node) {
    const r = mirror.getBoundingClientRect();
    return { x: r.left, top: r.top };
  }
  const o = Math.max(0, Math.min(offset, node.length - 1));
  range.setStart(node, o);
  range.setEnd(node, o + 1);
  const rects = range.getClientRects();
  // A range across a soft wrap has one rect per line; the caret before the character sits on the last one.
  const r = rects[rects.length - 1] ?? range.getBoundingClientRect();
  return { x: r.left, top: r.top };
}

const sameLine = (a: Point, b: Point) => Math.abs(a.top - b.top) < 2;

export function onFirstLine(mirror: HTMLElement, offset: number): boolean {
  return sameLine(caretPoint(mirror, offset), caretPoint(mirror, 0));
}

export function onLastLine(mirror: HTMLElement, offset: number, length: number): boolean {
  return sameLine(caretPoint(mirror, offset), caretPoint(mirror, length));
}

/** The offset on the row's first or last line whose caret sits closest to `x` (the ↑/↓ goal column). */
export function offsetAtX(mirror: HTMLElement, length: number, x: number, line: 'first' | 'last'): number {
  const anchor = caretPoint(mirror, line === 'first' ? 0 : length);
  let best = line === 'first' ? 0 : length;
  let bestDist = Infinity;
  const step = line === 'first' ? 1 : -1;
  for (let o = line === 'first' ? 0 : length; o >= 0 && o <= length; o += step) {
    const p = caretPoint(mirror, o);
    if (!sameLine(p, anchor)) break;
    const d = Math.abs(p.x - x);
    if (d < bestDist) {
      bestDist = d;
      best = o;
    }
  }
  return best;
}
