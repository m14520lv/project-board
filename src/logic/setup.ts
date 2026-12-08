import type { BoardData } from './schema';

/** §19 first-run setup: four short steps, each one reusing a Settings section. */
export const SETUP_STEPS = ['welcome', 'data', 'connections', 'features'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export const SETUP_TITLES: Record<SetupStep, string> = {
  welcome: 'Welcome',
  data: 'Your data',
  connections: 'Connections',
  features: 'Features',
};

/** What the app knows at load. Anything that shows the board is already in use counts as set up. */
export interface SetupGate {
  mode: 'loading' | 'local' | 'demo';
  /** `settings.setupDone`, synced with the board. */
  setupDone: boolean;
  /** This device finished or skipped setup before, even if an undo or an older client reset the synced flag. */
  deviceDone: boolean;
  hasProjects: boolean;
  /** A GitHub token is saved on this device. */
  syncConfigured: boolean;
  /** A bridge is paired with this browser. */
  bridgePaired: boolean;
}

/** Shown only on a fresh, unconfigured local board; never in the demo, so current users are never interrupted (D-131). */
export function needsSetup(g: SetupGate): boolean {
  return g.mode === 'local' && !g.setupDone && !g.deviceDone && !g.hasProjects && !g.syncConfigured && !g.bridgePaired;
}

export function stepNumber(step: SetupStep): number {
  return SETUP_STEPS.indexOf(step) + 1;
}

/** The step after (`1`) or before (`-1`) this one, or null past either end. */
export function moveStep(step: SetupStep, by: 1 | -1): SetupStep | null {
  return SETUP_STEPS[SETUP_STEPS.indexOf(step) + by] ?? null;
}

/** Marks setup done. Returns the same board when it already is, so a background apply records nothing. */
export function completeSetup(board: BoardData, now: string): BoardData {
  if (board.settings.setupDone) return board;
  return { ...board, settings: { ...board.settings, setupDone: true, updatedAt: now } };
}

/** The one command that installs the bridge and lets it answer this app's origin (a fork's Pages URL, for example). */
export function bridgeInstallCommand(origin: string): string {
  return `npm run bridge:install -- --origin ${origin}`;
}
