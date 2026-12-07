/**
 * Menu-aim geometry: while the pointer travels from a trigger to its menu, it stays inside the convex hull of the point
 * where it left the trigger and the menu's box (widened by a little slack), like Radix's pointer grace area.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function inBox(p: Point, b: Box, slack = 0): boolean {
  return p.x >= b.left - slack && p.x <= b.right + slack && p.y >= b.top - slack && p.y <= b.bottom + slack;
}

const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Whether `p` is inside (or on an edge of) the triangle a-b-c, in either winding. */
export function inTriangle(p: Point, a: Point, b: Point, c: Point): boolean {
  const d1 = cross(a, b, p);
  const d2 = cross(b, c, p);
  const d3 = cross(c, a, p);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/**
 * True while the pointer is on its way from `apex` to the menu: inside the hull of the apex and the menu widened by
 * `slack`. The hull of a point and a convex box is the box plus one triangle per box edge.
 */
export function inSafeArea(p: Point, apex: Point, menu: Box, slack: number): boolean {
  if (inBox(p, menu, slack)) return true;
  const l = menu.left - slack;
  const r = menu.right + slack;
  const t = menu.top - slack;
  const b = menu.bottom + slack;
  const corners: Point[] = [
    { x: l, y: t },
    { x: r, y: t },
    { x: r, y: b },
    { x: l, y: b },
  ];
  return corners.some((c, i) => inTriangle(p, apex, c, corners[(i + 1) % 4]!));
}
