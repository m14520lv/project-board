/** How long the next IndexedDB save waits: a pause in edits, but never past the max wait since the first unsaved edit (D-69). */
export function saveDelay(firstPendingAt: number, at: number, debounceMs: number, maxWaitMs: number): number {
  return Math.max(0, Math.min(debounceMs, firstPendingAt + maxWaitMs - at));
}
