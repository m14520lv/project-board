import { useEffect } from 'react';
import { isMac } from '../lib/platform';
import { newProject, openCapture } from '../store/actions';
import { useBoard } from '../store/board';
import { useUi } from '../store/ui';

export function isTextField(el: EventTarget | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || el.matches('input, textarea, select'));
}

/**
 * Global keys (§5.4, §9, D-31): ⌘K (Ctrl+K off Mac) opens search from anywhere, text fields included; N makes a new
 * project and C opens AI capture outside text fields; ⌘Z / ⇧⌘Z do board undo/redo. Inside a text field, ⌘Z is left to native text undo.
 */
export function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (mod && !e.altKey && !e.shiftKey && e.code === 'KeyK') {
        e.preventDefault();
        const ui = useUi.getState();
        ui.setPaletteOpen(!ui.paletteOpen);
        return;
      }
      if (isTextField(e.target)) return;
      // A dialog that's open, or still loading its chunk, owns the keyboard: nothing typed at it may edit the board.
      const { paletteOpen, settingsOpen, sheet, setupOpen } = useUi.getState();
      if (paletteOpen || settingsOpen || sheet || setupOpen) return;
      if (mod && !e.altKey && e.code === 'KeyZ') {
        e.preventDefault();
        const { undo, redo } = useBoard.getState();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (!mod && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'KeyN') {
        e.preventDefault();
        newProject();
        return;
      }
      if (!mod && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'KeyC' && useBoard.getState().board?.settings.ai) {
        e.preventDefault();
        openCapture();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
