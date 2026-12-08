/**
 * Delayed posts with undo (§17.4 auto-post): each key runs once after `delayMs` unless cancelled first. Scheduling a
 * key that is already waiting does nothing, so a post can never be queued twice.
 */
export interface Timers {
  set: (fn: () => void, ms: number) => number;
  clear: (id: number) => void;
}

export interface PostQueue {
  schedule: (key: string, run: () => void) => boolean;
  /** True when it was still waiting, so the post never happens. */
  cancel: (key: string) => boolean;
  pending: (key: string) => boolean;
}

export function createPostQueue(delayMs: number, timers: Timers): PostQueue {
  const waiting = new Map<string, number>();
  return {
    schedule(key, run) {
      if (waiting.has(key)) return false;
      waiting.set(
        key,
        timers.set(() => {
          waiting.delete(key);
          run();
        }, delayMs),
      );
      return true;
    },
    cancel(key) {
      const id = waiting.get(key);
      if (id === undefined) return false;
      timers.clear(id);
      waiting.delete(key);
      return true;
    },
    pending: (key) => waiting.has(key),
  };
}
