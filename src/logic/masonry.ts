/** JS shortest-column masonry (D-33). Cards keep data order in the DOM; only their positions are computed here. */
export interface MasonryOptions {
  minWidth: number;
  maxWidth: number;
  gap: number;
  /** Single centered column up to this width (mobile, D-34). */
  single?: number | undefined;
}

export interface MasonryLayout {
  columns: number;
  columnWidth: number;
  positions: { x: number; y: number }[];
  /** Column index per card, to pin with `keep` on the next layout. */
  columnOf: number[];
  height: number;
}

/**
 * `keep` pins each card to a previous column, so a card growing or shrinking only moves the cards below it in
 * its own column (D-67). It's ignored unless it has one valid column per card.
 */
export function masonryLayout(
  heights: readonly number[],
  width: number,
  o: MasonryOptions,
  keep?: readonly number[],
): MasonryLayout {
  if (o.single !== undefined) {
    const columnWidth = Math.max(0, Math.min(o.single, width));
    const x = (width - columnWidth) / 2;
    let y = 0;
    const positions = heights.map((h) => {
      const p = { x, y };
      y += h + o.gap;
      return p;
    });
    return { columns: 1, columnWidth, positions, columnOf: heights.map(() => 0), height: Math.max(0, y - o.gap) };
  }

  // Before the stylesheet applies, the size tokens read 0, which would ask for infinitely many columns.
  const fitCount = Math.floor((width + o.gap) / (o.minWidth + o.gap));
  const columns = Number.isFinite(fitCount) && fitCount >= 1 ? fitCount : 1;
  const fit = (width - o.gap * (columns - 1)) / columns;
  const columnWidth = Math.max(0, Math.min(o.maxWidth, fit));
  const pinned =
    keep?.length === heights.length && keep.every((c) => Number.isInteger(c) && c >= 0 && c < columns) ? keep : undefined;
  const tops = new Array<number>(columns).fill(0);
  const columnOf: number[] = [];
  const positions = heights.map((h, i) => {
    let col = pinned?.[i] ?? 0;
    if (!pinned) for (let c = 1; c < columns; c++) if (tops[c]! < tops[col]!) col = c;
    const p = { x: col * (columnWidth + o.gap), y: tops[col]! };
    tops[col] = p.y + h + o.gap;
    columnOf.push(col);
    return p;
  });
  const used = tops.filter((t) => t > 0);
  return { columns, columnWidth, positions, columnOf, height: used.length ? Math.max(...used) - o.gap : 0 };
}
