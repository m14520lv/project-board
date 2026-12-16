import { create } from 'zustand';
import { isWorking, nextRun, type UpdateBlock, type UpdateRun } from '../logic/bridgeUpdate';
import * as bridge from './bridge';
import { BridgeError } from './bridge';
import { syncTracker, useTracker } from './engine';

/**
 * §17.7 Update now (D-177): asks the bridge to update itself, then follows `/health` until it says how that ended. The
 * bridge restarts on the way, so a stretch of no answer is expected. The run is this page's only; a reload starts idle.
 */
const POLL_MS = 1500;

export const useBridgeUpdate = create<{ run: UpdateRun }>(() => ({ run: { phase: 'idle' } }));
const set = (run: UpdateRun) => useBridgeUpdate.setState({ run });
const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

export async function updateBridge(): Promise<void> {
  if (isWorking(useBridgeUpdate.getState().run)) return;
  const from = useTracker.getState().info?.build.commit ?? null;
  const startedAt = Date.now();
  set({ phase: 'starting' });
  try {
    await bridge.startUpdate();
  } catch (err) {
    const kind = err instanceof BridgeError ? err.kind : 'error';
    // Busy: one is already running (another tab, or the nightly one), so follow that.
    if (kind === 'not_found') return set({ phase: 'unsupported' });
    if (kind === 'rate_limited') return set({ phase: 'limited' });
    if (kind === 'blocked') return set({ phase: 'blocked', block: ((err as BridgeError).reason as UpdateBlock | null) ?? null });
    if (kind !== 'busy') return set({ phase: 'failed' });
  }
  for (;;) {
    await wait(POLL_MS);
    let run: UpdateRun;
    try {
      run = nextRun(from, startedAt, Date.now(), (await bridge.health()).build);
    } catch {
      run = nextRun(from, startedAt, Date.now(), 'offline');
    }
    set(run);
    if (!isWorking(run)) break;
  }
  // The new bridge's name, capabilities, and update line, and a fresh sync.
  void syncTracker();
}

// Disconnecting forgets the last run, so connecting again starts from the plain line.
useTracker.subscribe((s, prev) => {
  if (s.connection === 'unpaired' && prev.connection !== 'unpaired' && !isWorking(useBridgeUpdate.getState().run)) set({ phase: 'idle' });
});
