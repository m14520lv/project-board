/** For `memo` comparators: true when `a` and `b` agree on every listed field. */
export function sameFields<T>(a: T, b: T, keys: readonly (keyof T)[]): boolean {
  return keys.every((k) => a[k] === b[k]);
}
