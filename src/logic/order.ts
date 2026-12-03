/** Fractional ordering (D-26): new positions sit between neighbours, so two devices rarely collide. */
export function orderBefore(orders: readonly number[]): number {
  return orders.length === 0 ? 0 : Math.min(...orders) - 1;
}

export function orderAfter(orders: readonly number[]): number {
  return orders.length === 0 ? 0 : Math.max(...orders) + 1;
}

export function orderBetween(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return (b as number) - 1;
  if (b === null) return a + 1;
  return (a + b) / 2;
}
