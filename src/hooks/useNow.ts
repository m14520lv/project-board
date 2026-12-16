import { useState, useSyncExternalStore } from 'react';

const TICK_MS = 60_000;

let now = new Date();
let timer: number | undefined;
const listeners = new Set<() => void>();

function refresh() {
  now = new Date();
  for (const l of listeners) l();
}

/** One clock for every caller, ticking only while the tab is visible: a hidden tab wakes nothing. */
function sync() {
  const run = listeners.size > 0 && document.visibilityState === 'visible';
  if (run && timer === undefined) timer = window.setInterval(refresh, TICK_MS);
  if (!run && timer !== undefined) {
    window.clearInterval(timer);
    timer = undefined;
  }
}

function onVisibility() {
  if (document.visibilityState === 'visible') refresh();
  sync();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) document.addEventListener('visibilitychange', onVisibility);
  listeners.add(listener);
  sync();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) document.removeEventListener('visibilitychange', onVisibility);
    sync();
  };
}

const snapshot = () => now;

/** Current time, refreshed every 60 s and when the tab becomes visible, so derived dates roll over at midnight (§4). */
export function useNow(): Date {
  // A component that mounts between ticks starts from its own mount time, as if it had its own clock.
  const [mount] = useState(() => ({ tick: now, at: new Date() }));
  const tick = useSyncExternalStore(subscribe, snapshot);
  return tick === mount.tick ? mount.at : tick;
}
