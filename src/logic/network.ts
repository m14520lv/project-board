/**
 * §17.5 the company network (D-163). Some bridges only reach their tracker, AI, calendar, and chat from inside a
 * company network. The app stays generic: it says "company network (VPN)", and any specific name comes from the
 * bridge's own hint on `/health`.
 */

export type NetworkFeature = 'tracker' | 'ai' | 'calendar' | 'chat';
const FEATURES: readonly NetworkFeature[] = ['tracker', 'ai', 'calendar', 'chat'];

export interface BridgeNetwork {
  /** The features that only work on the company network. */
  needs: NetworkFeature[];
  /** Whether the bridge's last call reached it; null before any call, or from an older bridge. */
  reachable: boolean | null;
}

/**
 * `/health`'s `network`. An older bridge has none: one that sends a network hint (D-157) needs the network for its
 * tracker at least; one without a hint needs nothing we know of.
 */
export function readNetwork(raw: unknown, hint: string): BridgeNetwork {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const listed = Array.isArray(r?.needs) ? (r.needs as unknown[]) : null;
  const needs = listed ? FEATURES.filter((f) => listed.includes(f)) : hint ? (['tracker'] as NetworkFeature[]) : [];
  return { needs, reachable: typeof r?.reachable === 'boolean' ? r.reachable : null };
}

/** "Connect to the office VPN." → "connect to the office VPN", keeping a leading acronym ("VPN required") as it is. */
const clause = (hint: string): string => {
  const h = hint.trim().replace(/[\s.]+$/, '');
  return /^[A-Z][a-z]/.test(h) ? h.charAt(0).toLowerCase() + h.slice(1) : h;
};

/** "Needs your company network: connect to the office VPN." with the bridge's hint, else the generic words. */
export function needsNetworkText(hint: string): string {
  const h = clause(hint);
  return h ? `Needs your company network: ${h}.` : 'Needs your company network (VPN).';
}

/** What AI, calendar, and chat say under their switch while the network is out of reach: one line, as three repeat. */
export const offNetworkText = (hint: string): string => needsNetworkText(hint);

/**
 * Whether the network is out of reach, after a `/health` answer: the bridge's own word when it has one, else what the
 * app saw last (an older bridge says nothing).
 */
export const afterHealth = (off: boolean, reachable: boolean | null): boolean => (reachable === null ? off : !reachable);

/** Whether `feature` should say it needs the network: the bridge says it does, and the network is out of reach. */
export const offNetworkFor = (network: BridgeNetwork | null | undefined, feature: NetworkFeature, off: boolean): boolean =>
  off && network !== null && network !== undefined && network.needs.includes(feature);

/**
 * What the bridge's requirements line (D-166) says about the network: the bridge's hint as a clause when one of
 * `features` needs it, `before` while no bridge has answered (the app can't know yet), or null when none does.
 */
export type NetworkNeed = { clause: string } | 'maybe' | null;

export function networkNeed(
  info: { networkHint: string; network: BridgeNetwork } | null | undefined,
  features: readonly NetworkFeature[],
  before: 'maybe' | null = null,
): NetworkNeed {
  if (!info) return before;
  return features.some((f) => info.network.needs.includes(f)) ? { clause: clause(info.networkHint) } : null;
}
