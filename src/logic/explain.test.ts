import { describe, expect, it } from 'vitest';
import { nextExplainer, placeExplainer, type ExplainerEvent, type ExplainerState } from './explain';

const states: ExplainerState[] = ['closed', 'hover', 'pinned'];
const after = (event: ExplainerEvent) => states.map((s) => nextExplainer(s, event));

describe('nextExplainer', () => {
  it('opens on hover and closes when the mouse leaves, unless a press pinned it', () => {
    expect(after('hover')).toEqual(['hover', 'hover', 'pinned']);
    expect(after('unhover')).toEqual(['closed', 'closed', 'pinned']);
  });

  it('a press pins a closed or hovered card and closes a pinned one', () => {
    expect(after('press')).toEqual(['pinned', 'pinned', 'closed']);
  });

  it('losing focus closes a pinned card and leaves a hovered one', () => {
    expect(after('blur')).toEqual(['closed', 'hover', 'closed']);
  });

  it('Esc and a press elsewhere always close it', () => {
    expect(after('escape')).toEqual(['closed', 'closed', 'closed']);
    expect(after('outside')).toEqual(['closed', 'closed', 'closed']);
  });

  it('hover, click, then mouse away keeps it open; a second click closes it', () => {
    let s: ExplainerState = 'closed';
    for (const e of ['hover', 'press', 'unhover'] as const) s = nextExplainer(s, e);
    expect(s).toBe('pinned');
    expect(nextExplainer(s, 'press')).toBe('closed');
  });
});

describe('placeExplainer', () => {
  const view = { width: 1440, height: 900 };
  const box = { width: 288, height: 260 };

  it('sits centered below the button', () => {
    const p = placeExplainer({ x: 1000, y: 200, width: 20, height: 20 }, box, view, 6, 8);
    expect(p).toEqual({ x: 1010 - 144, y: 226, side: 'below', originX: 144 });
  });

  it('flips above a button near the bottom', () => {
    const p = placeExplainer({ x: 1000, y: 800, width: 20, height: 20 }, box, view, 6, 8);
    expect(p.side).toBe('above');
    expect(p.y).toBe(800 - 6 - 260);
  });

  it('stays below when neither side fits but below has more room, clamped inside the viewport', () => {
    const short = { width: 1440, height: 300 };
    const p = placeExplainer({ x: 100, y: 100, width: 20, height: 20 }, box, short, 6, 8);
    expect(p.side).toBe('below');
    expect(p.y).toBe(300 - 8 - 260);
  });

  it('goes above when neither side fits but above has more room', () => {
    const short = { width: 1440, height: 300 };
    const p = placeExplainer({ x: 100, y: 180, width: 20, height: 20 }, box, short, 6, 8);
    expect(p.side).toBe('above');
    expect(p.y).toBe(8);
  });

  it('keeps inside the left and right margins on a phone, growing from the button', () => {
    const phone = { width: 390, height: 844 };
    const right = placeExplainer({ x: 350, y: 300, width: 20, height: 20 }, box, phone, 6, 8);
    expect(right.x).toBe(390 - 8 - 288);
    expect(right.originX).toBe(360 - right.x);
    const left = placeExplainer({ x: 0, y: 300, width: 20, height: 20 }, box, phone, 6, 8);
    expect(left.x).toBe(8);
    expect(left.originX).toBe(2);
  });

  it('a card wider than the view starts at the margin', () => {
    const p = placeExplainer({ x: 100, y: 100, width: 20, height: 20 }, { width: 400, height: 100 }, { width: 300, height: 600 }, 6, 8);
    expect(p.x).toBe(8);
    expect(p.originX).toBe(102);
  });
});
