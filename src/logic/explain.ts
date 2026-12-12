/**
 * The ⓘ explainers beside Settings → Assist's switches (D-161): when one is open, and where its card goes. Pure; the
 * component listens and measures.
 */
import type { Rect, Size } from './coach';

/**
 * `hover`: the mouse is on the button, and leaving it closes the card. `pinned`: a click, tap, Enter, or Space opened
 * it, and it stays until a second press, Esc, a press elsewhere, or focus leaves. Keyboard focus alone doesn't open
 * it: tabbing through Settings or the tour stays quiet, and the button's description already carries the words.
 */
export type ExplainerState = 'closed' | 'hover' | 'pinned';

export type ExplainerEvent = 'hover' | 'unhover' | 'blur' | 'press' | 'escape' | 'outside';

export function nextExplainer(state: ExplainerState, event: ExplainerEvent): ExplainerState {
  switch (event) {
    case 'hover':
      return state === 'closed' ? 'hover' : state;
    case 'unhover':
      return state === 'hover' ? 'closed' : state;
    case 'blur':
      return state === 'pinned' ? 'closed' : state;
    // A click on a card the hover already opened keeps it open: the click meant "show me".
    case 'press':
      return state === 'pinned' ? 'closed' : 'pinned';
    case 'escape':
    case 'outside':
      return 'closed';
  }
}

export interface ExplainerPlacement {
  x: number;
  y: number;
  /** Below the button, or above it when there's more room there. */
  side: 'below' | 'above';
  /** The button's center, from the card's left edge: where the card grows from. */
  originX: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** Centered on the button, below it unless only above has room, and always inside the viewport's margins. */
export function placeExplainer(anchor: Rect, box: Size, view: Size, gap: number, margin: number): ExplainerPlacement {
  const roomBelow = view.height - margin - (anchor.y + anchor.height + gap);
  const roomAbove = anchor.y - gap - margin;
  const side = box.height > roomBelow && (box.height <= roomAbove || roomAbove > roomBelow) ? 'above' : 'below';
  const wanted = side === 'below' ? anchor.y + anchor.height + gap : anchor.y - gap - box.height;
  const y = clamp(wanted, margin, view.height - margin - box.height);
  const center = anchor.x + anchor.width / 2;
  const x = clamp(center - box.width / 2, margin, view.width - margin - box.width);
  return { x, y, side, originX: clamp(center - x, 0, box.width) };
}
