import { describe, expect, it, vi } from 'vitest';
import { makeBoard, makeItem, makeProject } from '../test/factories';
import { useBoard, warmUp } from './board';

describe('warmUp', () => {
  it('never changes store state, so it adds no undo step and schedules no save', () => {
    const board = makeBoard([makeProject({ items: [makeItem({ text: 'Draft the plan' })] })]);
    useBoard.setState({ mode: 'local', board, past: [], future: [] });
    const listener = vi.fn();
    const unsubscribe = useBoard.subscribe(listener);

    warmUp();

    unsubscribe();
    expect(listener).not.toHaveBeenCalled();
    const s = useBoard.getState();
    expect(s.board).toBe(board);
    expect(s.past).toEqual([]);
    expect(s.future).toEqual([]);
  });

  it('is a no-op before the board loads', () => {
    useBoard.setState({ board: null });
    expect(() => warmUp()).not.toThrow();
  });
});
