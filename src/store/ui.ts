import { create } from 'zustand';
import type { MobileView } from '../components/MobileTabs';

/** What a jump (rail click, ⌘K result) should show: an item row, or the card's title or status row. */
export type JumpTarget = { projectId: string } & ({ itemId: string } | { part: 'title' | 'status' });

/** Settings sections that can be asked for, e.g. by the sync dot's error state. */
export type SettingsSection = 'sync' | 'tracker' | 'history' | 'data' | null;

/** View state shared across components. Never saved and never part of undo. */
interface UiState {
  view: MobileView;
  settingsOpen: boolean;
  settingsSection: SettingsSection;
  paletteOpen: boolean;
  archivedOpen: boolean;
  /** A request to show something on the board (§8, §9); `seq` makes each request new. */
  jump: (JumpTarget & { seq: number }) | null;
  setView: (view: MobileView) => void;
  setSettingsOpen: (open: boolean, section?: SettingsSection) => void;
  setPaletteOpen: (open: boolean) => void;
  setArchivedOpen: (open: boolean) => void;
  jumpTo: (target: JumpTarget) => void;
}

let seq = 0;

export const useUi = create<UiState>((set) => ({
  view: 'board',
  settingsOpen: false,
  settingsSection: null,
  paletteOpen: false,
  archivedOpen: false,
  jump: null,
  setView: (view) => set({ view }),
  setSettingsOpen: (settingsOpen, settingsSection = null) => set({ settingsOpen, settingsSection }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setArchivedOpen: (archivedOpen) => set({ archivedOpen }),
  jumpTo: (target) => set({ jump: { ...target, seq: ++seq } }),
}));
