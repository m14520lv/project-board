import type { BoardData } from './schema';

/**
 * §19 first-run tour: one coach mark that moves between the board's real places, one choice per stop. Stops whose
 * feature can't run here are left out: with no bridge answering, one install stop stands in for the bridge's four.
 */
export const TOUR_STOPS = ['welcome', 'sync', 'bridge', 'tracker', 'ai', 'calendar', 'suggestions', 'chat', 'done'] as const;
export const FEATURE_STOPS = ['planning', 'capture', 'actions', 'protection'] as const;
export type TourStop = (typeof TOUR_STOPS)[number] | (typeof FEATURE_STOPS)[number];

export interface TourAvailability {
  /** The bridge answered on this Mac (paired or not). */
  bridge: boolean;
  /** That bridge offers chat to-dos (`capabilities.chat` isn't `off`). */
  chat: boolean;
  /** Start with Welcome. Left out when the tour opens from the welcome board, which already said it (§19.1). */
  intro?: boolean;
}

export function tourStops(a: TourAvailability): TourStop[] {
  return TOUR_STOPS.filter((s) => {
    if (s === 'welcome') return a.intro !== false;
    if (s === 'bridge') return !a.bridge;
    if (s === 'tracker' || s === 'ai' || s === 'calendar') return a.bridge;
    if (s === 'chat') return a.bridge && a.chat;
    return true;
  });
}

/**
 * Where the tour stands once the stops change under it (the bridge started answering, or stopped): the stop itself if
 * it's still there, the bridge's install stop and its tracker stop stand in for each other, and anything else falls
 * back to the nearest stop before it.
 */
export function resolveStop(stops: readonly TourStop[], current: TourStop): TourStop {
  if (stops.includes(current)) return current;
  if (current === 'bridge' && stops.includes('tracker')) return 'tracker';
  if ((current === 'tracker' || current === 'ai' || current === 'calendar' || current === 'chat') && stops.includes('bridge')) return 'bridge';
  for (let i = TOUR_STOPS.findIndex(s => s === current) - 1; i >= 0; i--) {
    const s = TOUR_STOPS[i]!;
    if (stops.includes(s)) return s;
  }
  return stops[0] ?? 'welcome';
}

/** The stop after (`1`) or before (`-1`) this one, or null past either end. */
export function moveStop(stops: readonly TourStop[], current: TourStop, by: 1 | -1): TourStop | null {
  const i = stops.indexOf(current);
  return i === -1 ? null : (stops[i + by] ?? null);
}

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

/**
 * §19.1 the welcome's quiet line for someone who already uses the board elsewhere: it lives in their sync repository, not
 * here. Inside the Mac app it says why the app starts empty: it keeps its own copy (D-172). Rendered as
 * "{lead} Bring your board: sign in to sync."
 */
export function bringBoardLead(macApp: boolean): string {
  return macApp ? 'This app keeps its own copy.' : 'Already use Project Board?';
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

/**
 * The tour's Chat to-dos choice (pre-switched on, D-155) lands when the tour ends, and only if its stop was shown, so the
 * bridge offered chat. Returns the same board when nothing changes.
 */
export function applyTourChat(board: BoardData, on: boolean, shown: boolean, now: string): BoardData {
  if (!shown || board.settings.chat === on) return board;
  return { ...board, settings: { ...board.settings, chat: on, updatedAt: now } };
}
