import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPostQueue } from './postQueue';

const timers = { set: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number, clear: (id: number) => clearTimeout(id) };

describe('createPostQueue (auto-post undo)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs after the delay, once', () => {
    const q = createPostQueue(10_000, timers);
    const run = vi.fn();
    expect(q.schedule('e1', run)).toBe(true);
    expect(q.pending('e1')).toBe(true);
    vi.advanceTimersByTime(9_999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(q.pending('e1')).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('undo before the delay means it never posts', () => {
    const q = createPostQueue(10_000, timers);
    const run = vi.fn();
    q.schedule('e1', run);
    vi.advanceTimersByTime(5_000);
    expect(q.cancel('e1')).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(run).not.toHaveBeenCalled();
    expect(q.cancel('e1')).toBe(false);
  });

  it('undo after it posted is a no-op', () => {
    const q = createPostQueue(10_000, timers);
    const run = vi.fn();
    q.schedule('e1', run);
    vi.advanceTimersByTime(10_000);
    expect(q.cancel('e1')).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('never queues the same entry twice; other entries are independent', () => {
    const q = createPostQueue(10_000, timers);
    const a = vi.fn();
    const b = vi.fn();
    q.schedule('e1', a);
    expect(q.schedule('e1', a)).toBe(false);
    q.schedule('e2', b);
    q.cancel('e2');
    vi.advanceTimersByTime(10_000);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
  });
});
