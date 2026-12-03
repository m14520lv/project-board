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
  height: number;
}

export function masonryLayout(heights: readonly number[], width: number, o: MasonryOptions): MasonryLayout {
  if (o.single !== undefined) {
    const columnWidth = Math.max(0, Math.min(o.single, width));
    const x = (width - columnWidth) / 2;
    let y = 0;
    const positions = heights.map((h) => {
      const p = { x, y };
      y += h + o.gap;
      return p;
    });
    return { columns: 1, columnWidth, positions, height: Math.max(0, y - o.gap) };
  }

  const columns = Math.max(1, Math.floor((width + o.gap) / (o.minWidth + o.gap)));
  const fit = (width - o.gap * (columns - 1)) / columns;
  const columnWidth = Math.max(0, Math.min(o.maxWidth, fit));
  const tops = new Array<number>(columns).fill(0);
  const positions = heights.map((h) => {
    let col = 0;
    for (let c = 1; c < columns; c++) if (tops[c]! < tops[col]!) col = c;
    const p = { x: col * (columnWidth + o.gap), y: tops[col]! };
    tops[col] = p.y + h + o.gap;
    return p;
  });
  const used = tops.filter((t) => t > 0);
  return { columns, columnWidth, positions, height: used.length ? Math.max(...used) - o.gap : 0 };
}
