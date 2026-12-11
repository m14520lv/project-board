import { describe, expect, it } from 'vitest';
import { holeMask, holeRect, placeCoach, type PlaceOptions } from './coach';

const view = { width: 1440, height: 900 };
const box = { width: 360, height: 220 };
const desk: PlaceOptions = { gap: 14, margin: 12, sheet: false, inset: 22 };
const sheet: PlaceOptions = { ...desk, sheet: true };

describe('placeCoach', () => {
  it('centers without a target, or docks at the bottom on a narrow screen', () => {
    expect(placeCoach(null, box, view, desk)).toEqual({ x: 540, y: 340, side: 'none', arrow: 0 });
    const phone = { width: 390, height: 844 };
    expect(placeCoach(null, { width: 366, height: 300 }, phone, sheet)).toEqual({ x: 12, y: 532, side: 'none', arrow: 0 });
  });

  it('goes below a header button, kept inside the right edge, with the arrow under the button', () => {
    const gear = { x: 1396, y: 14, width: 28, height: 28 };
    const p = placeCoach(gear, box, view, desk);
    expect(p.side).toBe('bottom');
    expect(p.y).toBe(56);
    expect(p.x).toBe(1440 - 360 - 12);
    expect(p.arrow).toBe(360 - 22);
    expect(placeCoach({ ...gear, x: 1200 }, box, view, desk).arrow).toBe(180);
  });

  it('keeps the arrow off the corners', () => {
    const p = placeCoach({ x: 1430, y: 10, width: 8, height: 8 }, box, view, desk);
    expect(p.arrow).toBe(360 - 22);
    const q = placeCoach({ x: 0, y: 10, width: 4, height: 4 }, box, view, desk);
    expect(q.arrow).toBe(22);
  });

  it('goes above a low target', () => {
    const p = placeCoach({ x: 600, y: 800, width: 100, height: 40 }, box, view, desk);
    expect(p).toMatchObject({ side: 'top', y: 800 - 14 - 220 });
  });

  it('goes beside a tall target: left of the rail, right of a left column', () => {
    const rail = { x: 1140, y: 56, width: 300, height: 844 };
    const p = placeCoach(rail, box, view, desk);
    expect(p.side).toBe('left');
    expect(p.x).toBe(1140 - 14 - 360);
    expect(p.y).toBe(56 + 422 - 110);
    expect(p.arrow).toBe(110);
    const left = placeCoach({ x: 0, y: 56, width: 300, height: 844 }, box, view, desk);
    expect(left).toMatchObject({ side: 'right', x: 314 });
  });

  it('picks the roomiest side and clamps when nothing fits', () => {
    const huge = { x: 0, y: 0, width: 1440, height: 900 };
    const p = placeCoach(huge, box, view, desk);
    expect(p.x).toBeGreaterThanOrEqual(12);
    expect(p.x).toBeLessThanOrEqual(1440 - 360 - 12);
    expect(p.y).toBeGreaterThanOrEqual(12);
    expect(p.y).toBeLessThanOrEqual(900 - 220 - 12);
    const tallish = placeCoach({ x: 200, y: 100, width: 1040, height: 760 }, box, view, desk);
    expect(tallish.side).toBe('top');
    expect(tallish.y).toBe(12);
    const wide = placeCoach({ x: 100, y: 50, width: 900, height: 800 }, box, view, desk);
    expect(wide).toMatchObject({ side: 'right', x: 1014 });
  });

  it('on a phone docks at the bottom pointing up, or sits above a low target pointing down', () => {
    const phone = { width: 390, height: 844 };
    const card = { width: 366, height: 300 };
    const dot = { x: 300, y: 14, width: 28, height: 28 };
    expect(placeCoach(dot, card, phone, sheet)).toEqual({ x: 12, y: 532, side: 'bottom', arrow: 314 - 12 });
    const tab = { x: 200, y: 790, width: 170, height: 40 };
    expect(placeCoach(tab, card, phone, sheet)).toMatchObject({ x: 12, y: 790 - 14 - 300, side: 'top' });
    // Neither fits: the box stays on screen below.
    const mid = { x: 20, y: 200, width: 350, height: 500 };
    expect(placeCoach(mid, card, phone, sheet)).toMatchObject({ side: 'bottom', y: 532 });
  });

  it('stays on screen even when the box is bigger than the viewport', () => {
    const p = placeCoach(null, { width: 2000, height: 2000 }, view, desk);
    expect(p).toMatchObject({ x: 12, y: 12 });
  });
});

describe('holeRect', () => {
  it('pads the target and keeps it in the viewport', () => {
    expect(holeRect({ x: 100, y: 100, width: 20, height: 10 }, 6, view)).toEqual({ x: 94, y: 94, width: 32, height: 22 });
    expect(holeRect({ x: -10, y: 890, width: 30, height: 30 }, 6, view)).toEqual({ x: 0, y: 884, width: 26, height: 16 });
    expect(holeRect({ x: 2000, y: 2000, width: 10, height: 10 }, 6, view)).toEqual({ x: 1440, y: 900, width: 0, height: 0 });
  });
});

describe('holeMask', () => {
  const decode = (url: string) => decodeURIComponent(url.slice('url("data:image/svg+xml,'.length, -2));

  it('is the whole viewport with no hole', () => {
    const svg = decode(holeMask(null, 12, view));
    expect(svg).toContain('viewBox="0 0 1440 900"');
    expect(svg).toContain('d="M0 0H1440V900H0Z"');
    expect(decode(holeMask({ x: 1, y: 1, width: 0, height: 4 }, 12, view))).toContain('d="M0 0H1440V900H0Z"');
  });

  it('cuts a rounded hole, its radius capped by the hole’s size', () => {
    const svg = decode(holeMask({ x: 10, y: 20, width: 100, height: 40 }, 12, view));
    expect(svg).toContain('fill-rule="evenodd"');
    expect(svg).toContain('M22 20H98A12 12 0 0 1 110 32V48');
    const small = decode(holeMask({ x: 0.04, y: 0, width: 10, height: 6 }, 12, view));
    expect(small).toContain('A3 3');
  });
});
