import { create } from 'zustand';
import { afterHealth, offNetworkFor, offNetworkText, type NetworkFeature } from '../logic/network';
import { BridgeError } from '../tracker/bridge';
import { useTracker } from '../tracker/engine';

/**
 * D-163 whether the company network is out of reach, as far as this device knows: set by any bridge call that answers
 * `needs_network`, cleared by one that gets through, and replaced by the bridge's own word on each `/health`.
 */
export const useNetwork = create<{ off: boolean }>(() => ({ off: false }));

/** After a calendar, chat, or AI call: a `needs_network` answer marks the network out of reach. */
export function noteNetwork(err: unknown): void {
  if (err instanceof BridgeError && err.kind === 'needs_network') useNetwork.setState({ off: true });
}

export const noteReached = (): void => useNetwork.setState({ off: false });

export const noteHealth = (reachable: boolean | null): void => useNetwork.setState((s) => ({ off: afterHealth(s.off, reachable) }));

/** The calm line a feature shows while the network it needs is out of reach, or null. */
export function useOffNetworkText(feature: NetworkFeature): string | null {
  const info = useTracker((s) => s.info);
  const trackerOff = useTracker((s) => s.connection === 'needs_network');
  const off = useNetwork((s) => s.off);
  return offNetworkFor(info?.network, feature, off || trackerOff) ? offNetworkText(info?.networkHint ?? '') : null;
}
