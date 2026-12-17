import { create } from 'zustand';
import type { MobileView } from '../components/MobileTabs';
import type { CaptureMode } from '../logic/ai';

/** What a jump (rail click, ⌘K result) should show: an item row, or the card's title or status row. */
export type JumpTarget = { projectId: string } & ({ itemId: string } | { part: 'title' | 'status' | 'notes' });

/** Settings sections that can be asked for, e.g. by the sync dot's error state. */
export type SettingsSection = 'sync' | 'tracker' | 'assist' | 'voice' | 'history' | 'data' | null;

/** Why Settings opened, when it changes what a section starts with: `bring` (§19.1) starts Sync at an existing repository. */
export type SettingsIntent = 'bring' | null;

/** A backup file chosen on the welcome board (§19.1), for Settings → Backup to check and confirm. */
export interface RestoreFile {
  name: string;
  text: string;
}

/** §18 assist sheets. One at a time; each is a floating glass layer over the board. */
export type AssistSheet =
  | { kind: 'capture'; mode: CaptureMode; projectId?: string | null; eventTitle?: string }
  | { kind: 'plan' }
  | { kind: 'digest' }
  | { kind: 'match'; eventTitle: string | null; projectId?: string; dismiss?: { key: string; expires: string } };

/** View state shared across components. Never saved and never part of undo. */
interface UiState {
  view: MobileView;
  settingsOpen: boolean;
  settingsSection: SettingsSection;
  settingsIntent: SettingsIntent;
  restoreFile: RestoreFile | null;
  paletteOpen: boolean;
  archivedOpen: boolean;
  /** A request to show something on the board (§8, §9); `seq` makes each request new. */
  jump: (JumpTarget & { seq: number }) | null;
  sheet: AssistSheet | null;
  /** A request for a card's status composer to open with an AI draft; `seq` makes each request new. */
  draftStatus: { projectId: string; seq: number } | null;
  /** §19 the tour. `tourIntro` false skips its Welcome stop: the empty board already said hello (§19.1). */
  setupOpen: boolean;
  tourIntro: boolean;
  featureTour: boolean;
  offerFeatures: boolean;
  /** A request for a card's items to open a new row with the caret in it; `seq` makes each request new. */
  addItem: { projectId: string; seq: number } | null;
  /** A request for a card to open its note field (§5.8); `seq` makes each request new. */
  addNote: { projectId: string; seq: number } | null;
  /** §10.1 quick add: the one-field sheet. */
  quickAddOpen: boolean;
  setQuickAddOpen: (open: boolean) => void;
  setView: (view: MobileView) => void;
  setSettingsOpen: (open: boolean, section?: SettingsSection, intent?: SettingsIntent) => void;
  /** Opens Settings → Backup with this file waiting to be checked and confirmed there. */
  restoreFrom: (file: RestoreFile) => void;
  takeRestoreFile: () => RestoreFile | null;
  setPaletteOpen: (open: boolean) => void;
  setArchivedOpen: (open: boolean) => void;
  jumpTo: (target: JumpTarget) => void;
  openSheet: (sheet: AssistSheet | null) => void;
  requestDraft: (projectId: string) => void;
  setSetupOpen: (open: boolean, intro?: boolean) => void;
  requestAddItem: (projectId: string) => void;
  requestAddNote: (projectId: string) => void;
}

let seq = 0;

export const useUi = create<UiState>((set, get) => ({
  view: 'board',
  settingsOpen: false,
  settingsSection: null,
  settingsIntent: null,
  restoreFile: null,
  paletteOpen: false,
  archivedOpen: false,
  jump: null,
  sheet: null,
  draftStatus: null,
  setupOpen: false,
  tourIntro: true,
  featureTour: false,
  offerFeatures: false,
  addItem: null,
  addNote: null,
  quickAddOpen: false,
  setQuickAddOpen: (quickAddOpen) => set({ quickAddOpen }),
  setView: (view) => set({ view }),
  setSettingsOpen: (settingsOpen, settingsSection = null, settingsIntent = null) => set({ settingsOpen, settingsSection, settingsIntent }),
  restoreFrom: (restoreFile) => set({ restoreFile, settingsOpen: true, settingsSection: 'data', settingsIntent: null }),
  takeRestoreFile: () => {
    const file = get().restoreFile;
    if (file) set({ restoreFile: null });
    return file;
  },
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setArchivedOpen: (archivedOpen) => set({ archivedOpen }),
  jumpTo: (target) => set({ jump: { ...target, seq: ++seq } }),
  openSheet: (sheet) => set({ sheet }),
  requestDraft: (projectId) => set({ draftStatus: { projectId, seq: ++seq } }),
  setSetupOpen: (setupOpen, tourIntro = true) => set(setupOpen ? { setupOpen, tourIntro, featureTour: false } : { setupOpen, featureTour: false, offerFeatures: false }),
  requestAddItem: (projectId) => set({ addItem: { projectId, seq: ++seq } }),
  requestAddNote: (projectId) => set({ addNote: { projectId, seq: ++seq } }),
}));
