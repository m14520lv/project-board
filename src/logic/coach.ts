/**
 * §19 the tour's coach mark: where the box goes next to its target, which side its arrow is on, and the spotlight's
 * hole. Pure geometry in CSS pixels; the component measures and animates.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** The side of the target the box sits on. `none`: no target, so no arrow. */
export type Side = 'top' | 'bottom' | 'left' | 'right' | 'none';

export interface Placement {
  x: number;
  y: number;
  side: Side;
  /** Along the box's edge facing the target: the arrow's center, from the box's left (top/bottom) or top (left/right). */
  arrow: number;
}

export interface PlaceOptions {
  /** Space between the target and the box, the arrow sits in it. */
  gap: number;
  /** Space kept from the viewport's edges. */
  margin: number;
  /** Narrow screens: a full-width card at the bottom, pointing up (or above a low target, pointing down). */
  sheet: boolean;
  /** Keeps the arrow this far from the box's corners. */
  inset: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** The box's place for this target. Every result stays inside the viewport, however small. */
export function placeCoach(target: Rect | null, box: Size, view: Size, o: PlaceOptions): Placement {
  const maxX = view.width - box.width - o.margin;
  const maxY = view.height - box.height - o.margin;

  if (!target) {
    return {
      x: clamp((view.width - box.width) / 2, o.margin, maxX),
      y: o.sheet ? clamp(maxY, o.margin, maxY) : clamp((view.height - box.height) / 2, o.margin, maxY),
      side: 'none',
      arrow: 0,
    };
  }

  const cx = target.x + target.width / 2;
  const cy = target.y + target.height / 2;
  const alongX = (x: number) => clamp(cx - x, o.inset, box.width - o.inset);
  const alongY = (y: number) => clamp(cy - y, o.inset, box.height - o.inset);
  const below = target.y + target.height + o.gap;
  const above = target.y - o.gap - box.height;

  if (o.sheet) {
    const x = clamp(o.margin, o.margin, maxX);
    // Docked at the bottom unless that would cover the target; then just above it.
    const docked = maxY;
    if (docked >= below) return { x, y: clamp(docked, o.margin, maxY), side: 'bottom', arrow: alongX(x) };
    if (above >= o.margin) return { x, y: above, side: 'top', arrow: alongX(x) };
    return { x, y: clamp(below, o.margin, maxY), side: 'bottom', arrow: alongX(x) };
  }

  const room = {
    bottom: view.height - o.margin - below - box.height,
    top: above - o.margin,
    left: target.x - o.gap - box.width - o.margin,
    right: view.width - o.margin - (target.x + target.width + o.gap) - box.width,
  };
  const fits = (Object.keys(room) as (keyof typeof room)[]).filter((k) => room[k] >= 0);
  const side = fits[0] ?? (Object.keys(room) as (keyof typeof room)[]).reduce((a, b) => (room[b] > room[a] ? b : a));

  if (side === 'bottom' || side === 'top') {
    const x = clamp(cx - box.width / 2, o.margin, maxX);
    return { x, y: clamp(side === 'bottom' ? below : above, o.margin, maxY), side, arrow: alongX(x) };
  }
  const y = clamp(cy - box.height / 2, o.margin, maxY);
  const x = side === 'left' ? target.x - o.gap - box.width : target.x + target.width + o.gap;
  return { x: clamp(x, o.margin, maxX), y, side, arrow: alongY(y) };
}

/** The spotlight's hole: the target padded, kept inside the viewport. */
export function holeRect(target: Rect, pad: number, view: Size): Rect {
  const x = clamp(target.x - pad, 0, view.width);
  const y = clamp(target.y - pad, 0, view.height);
  const right = Math.min(view.width, target.x + target.width + pad);
  const bottom = Math.min(view.height, target.y + target.height + pad);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

const n = (v: number) => Math.round(v * 10) / 10;

/**
 * An SVG mask for the backdrop: everything opaque except a rounded hole over `hole` (even-odd fill), as a data URL for
 * `mask-image`. With no hole, the whole viewport.
 */
export function holeMask(hole: Rect | null, radius: number, view: Size): string {
  const W = n(view.width);
  const H = n(view.height);
  let d = `M0 0H${W}V${H}H0Z`;
  if (hole && hole.width > 0 && hole.height > 0) {
    const r = n(Math.min(radius, hole.width / 2, hole.height / 2));
    const x = n(hole.x);
    const y = n(hole.y);
    const R = n(hole.x + hole.width);
    const B = n(hole.y + hole.height);
    d += `M${n(x + r)} ${y}H${n(R - r)}A${r} ${r} 0 0 1 ${R} ${n(y + r)}V${n(B - r)}A${r} ${r} 0 0 1 ${n(R - r)} ${B}H${n(x + r)}A${r} ${r} 0 0 1 ${x} ${n(B - r)}V${n(y + r)}A${r} ${r} 0 0 1 ${n(x + r)} ${y}Z`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><path fill-rule="evenodd" d="${d}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
