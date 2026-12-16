/**
 * §17.7 bridge updates (D-177). The bridge says on `/health` which code it runs, what its API promises (`contract`), and
 * whether a newer version is ready; a bridge with `POST /update` updates itself, restarts, and rolls back on its own if
 * the new version fails. The app reads that, shows one quiet line in Settings, and warns in the header only when the
 * bridge is too old for this app. Everything here is pure.
 */

/** Why a bridge can't update itself from its folder. */
export type UpdateBlock = 'local_changes' | 'branch' | 'diverged' | 'not_git';
const BLOCKS: readonly UpdateBlock[] = ['local_changes', 'branch', 'diverged', 'not_git'];
export type UpdateOutcome = 'updated' | 'current' | 'rolled_back' | 'refused' | 'failed';
const OUTCOMES: readonly UpdateOutcome[] = ['updated', 'current', 'rolled_back', 'refused', 'failed'];

export interface UpdateOffer {
  available: boolean;
  latest: { version: string | null; commit: string | null } | null;
  blocked: UpdateBlock | null;
  /** An update is running now, at this step. */
  running: { step: string } | null;
  /** How the last update ended, and when (ISO). */
  last: { outcome: UpdateOutcome; finishedAt: string | null } | null;
}

export interface BridgeBuild {
  version: string | null;
  commit: string | null;
  /** What the bridge's API promises the app. A bridge without the field is 1: every bridge before updates. */
  contract: number;
  /** The bridge has `POST /update`. */
  updater: boolean;
  /** What to run in the bridge's folder to update it by hand. */
  updateCommand: string;
  update: UpdateOffer | null;
}

/** For a bridge that doesn't name its own command: it has no `bridge:update` yet, but this works on every one. */
export const FALLBACK_UPDATE_COMMAND = 'git pull --ff-only && npm run bridge:install';

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

function readOffer(raw: unknown): UpdateOffer | null {
  const r = obj(raw);
  if (!r) return null;
  const latest = obj(r.latest);
  const running = obj(r.running);
  const last = obj(r.last);
  return {
    available: r.available === true,
    latest: latest ? { version: str(latest.version, 20), commit: str(latest.commit, 12) } : null,
    blocked: BLOCKS.includes(r.blocked as UpdateBlock) ? (r.blocked as UpdateBlock) : null,
    running: running ? { step: str(running.step, 20) ?? 'starting' } : null,
    last: last && OUTCOMES.includes(last.outcome as UpdateOutcome) ? { outcome: last.outcome as UpdateOutcome, finishedAt: str(last.finishedAt, 40) } : null,
  };
}

/** `/health`'s version fields. Anything missing reads as an older bridge's. */
export function readBuild(raw: unknown): BridgeBuild {
  const r = obj(raw) ?? {};
  const contract = typeof r.contract === 'number' && Number.isInteger(r.contract) && r.contract >= 0 ? r.contract : 1;
  return {
    version: str(r.version, 20),
    commit: str(r.commit, 12),
    contract,
    updater: r.updater === true,
    updateCommand: str(r.updateCommand, 80) ?? FALLBACK_UPDATE_COMMAND,
    update: readOffer(r.update),
  };
}

/**
 * What this app needs from the bridge, and what breaks below it. Every bridge so far meets contract 1, so the header
 * warning never shows yet; an app change that needs more from the bridge adds a line here, with what stops working.
 */
export const BRIDGE_NEEDS: readonly { contract: number; breaks: string }[] = [{ contract: 1, breaks: 'linked cards won’t sync or post' }];

/** What breaks with this bridge, in this app: empty when it's new enough. */
export const contractGap = (contract: number, needs: readonly { contract: number; breaks: string }[] = BRIDGE_NEEDS): string[] =>
  needs.filter((n) => n.contract > contract).map((n) => n.breaks);

/** The header warning, with what breaks. */
export const tooOldText = (breaks: readonly string[]): string => `The bridge on this Mac is too old for this version of Project Board: ${breaks.join('; ')}.`;

const BLOCK_WORDS: Record<UpdateBlock, string> = {
  local_changes: 'its folder has local changes',
  branch: 'its folder isn’t on the main branch',
  diverged: 'its folder has commits of its own',
  not_git: 'it wasn’t downloaded with git',
};
export const blockText = (block: UpdateBlock): string => `It can’t update itself: ${BLOCK_WORDS[block]}.`;

/** "1.2.0 (abc1234)", or whichever half is known. */
export const versionLabel = (v: { version: string | null; commit: string | null } | null): string =>
  v === null ? '' : v.version && v.commit ? `${v.version} (${v.commit})` : (v.version ?? v.commit ?? '');

/** An update the app started, as the app sees it. */
export type UpdateRun =
  | { phase: 'idle' }
  | { phase: 'starting' }
  | { phase: 'running'; step: string }
  /** The bridge isn't answering: it's restarting onto the new version. */
  | { phase: 'restarting' }
  | { phase: 'done'; version: string | null; commit: string | null }
  | { phase: 'rolled_back' }
  | { phase: 'failed' }
  /** This bridge has no `POST /update`: the command does it. */
  | { phase: 'unsupported' }
  | { phase: 'limited' }
  | { phase: 'blocked'; block: UpdateBlock | null }
  | { phase: 'timeout' };

/** How long the app waits for the bridge to come back before it says so. npm ci and a rollback can take a while. */
export const UPDATE_WAIT_MS = 3 * 60_000;
/** The bridge's clock and this page's are the same Mac's; this only absorbs rounding. */
const CLOCK_SLACK_MS = 2000;

export const isWorking = (run: UpdateRun): boolean => run.phase === 'starting' || run.phase === 'running' || run.phase === 'restarting';

/**
 * The next state of an update started at `startedAt` from commit `from`, after one `/health` check (`offline` when it
 * didn't answer). Ends on the bridge's own outcome when it has one, else on a new commit answering.
 */
export function nextRun(from: string | null, startedAt: number, now: number, health: BridgeBuild | 'offline'): UpdateRun {
  const late = now - startedAt > UPDATE_WAIT_MS;
  if (health === 'offline') return late ? { phase: 'timeout' } : { phase: 'restarting' };
  const u = health.update;
  if (u?.running) return late ? { phase: 'timeout' } : { phase: 'running', step: u.running.step };
  const finished = u?.last?.finishedAt ? Date.parse(u.last.finishedAt) : NaN;
  if (u?.last && finished >= startedAt - CLOCK_SLACK_MS) {
    const outcome = u.last.outcome;
    if (outcome === 'updated' || outcome === 'current') return { phase: 'done', version: health.version, commit: health.commit };
    return outcome === 'rolled_back' ? { phase: 'rolled_back' } : { phase: 'failed' };
  }
  if (health.commit !== null && from !== null && health.commit !== from) return { phase: 'done', version: health.version, commit: health.commit };
  return late ? { phase: 'timeout' } : { phase: 'starting' };
}

const STEP_WORDS: Record<string, string> = {
  starting: 'starting',
  fetching: 'checking for the new version',
  pulling: 'downloading',
  installing: 'installing',
  checking: 'checking that it loads',
  restarting: 'restarting',
  rolling_back: 'going back to the previous version',
};

/** The Settings line while an update runs. */
export function workingText(run: UpdateRun): string {
  const step = run.phase === 'running' ? (STEP_WORDS[run.step] ?? run.step) : run.phase === 'restarting' ? 'restarting' : 'starting';
  return `Updating the bridge: ${step}…`;
}

/** The Settings line once an update ended, with the command to run when it's needed. */
export function resultText(run: UpdateRun, command: string): { text: string; command: string | null; warn: boolean } | null {
  switch (run.phase) {
    case 'done':
      return { text: `Bridge updated${run.version || run.commit ? ` to ${versionLabel(run)}` : ''}.`, command: null, warn: false };
    case 'rolled_back':
      return { text: 'The update didn’t start, so the bridge went back to the version it had. It’s running as before.', command: null, warn: true };
    case 'failed':
      return { text: 'The bridge couldn’t update. To see why, run this in its folder:', command, warn: true };
    case 'unsupported':
      return { text: 'This bridge can’t update from here. Run this in its folder:', command, warn: false };
    case 'limited':
      return { text: 'Tried a few times already. Try again in a few minutes.', command: null, warn: true };
    case 'blocked':
      return { text: run.block ? `${blockText(run.block)} Fix that, then run this in its folder:` : 'The bridge can’t update itself. Run this in its folder:', command, warn: true };
    case 'timeout':
      return { text: 'The bridge hasn’t come back yet. Check again in a minute, or run this in its folder:', command, warn: true };
    default:
      return null;
  }
}
