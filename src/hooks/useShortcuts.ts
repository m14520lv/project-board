import { useEffect, useRef } from 'react';
import { isMac } from '../lib/platform';
import { useBoard } from '../store/board';

export function isTextField(el: EventTarget | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || el.matches('input, textarea, select'));
}

/**
 * Global keys (§5.4, §9, D-31): N for a new project outside text fields; ⌘Z / ⇧⌘Z (Ctrl off Mac) for board undo/redo.
 * Inside a text field, ⌘Z is left to the browser's native text undo.
 */
export function useGlobalShortcuts(onNewProject: () => void): void {
  const latest = useRef(onNewProject);
  latest.current = onNewProject;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || isTextField(e.target)) return;
      const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (mod && !e.altKey && e.code === 'KeyZ') {
        e.preventDefault();
        const { undo, redo } = useBoard.getState();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (!mod && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'KeyN') {
        e.preventDefault();
        latest.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
