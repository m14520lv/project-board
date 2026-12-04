import { create } from 'zustand';
import type { MobileView } from '../components/MobileTabs';
import type { ItemRef } from '../logic/schedule';

/** View state shared across components. Never saved and never part of undo. */
interface UiState {
  view: MobileView;
  settingsOpen: boolean;
  /** A rail click asking the board to show an item (§8); `seq` makes each click a new request. */
  jump: (ItemRef & { seq: number }) | null;
  setView: (view: MobileView) => void;
  setSettingsOpen: (open: boolean) => void;
  jumpTo: (ref: ItemRef) => void;
}

let seq = 0;

export const useUi = create<UiState>((set) => ({
  view: 'board',
  settingsOpen: false,
  jump: null,
  setView: (view) => set({ view }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  jumpTo: (ref) => set({ jump: { ...ref, seq: ++seq } }),
}));
