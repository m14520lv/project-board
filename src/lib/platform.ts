import type { NetworkNeed } from '../logic/network';
import { bridgeSupport, devicePlatform, requirementText, unavailableText, type BridgeSupport } from '../logic/platform';

export const isMac: boolean =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

/** Display label for the primary modifier, e.g. "⌘K" on Mac and "Ctrl K" elsewhere. */
export function modKey(key: string): string {
  return isMac ? `⌘${key}` : `Ctrl ${key}`;
}

let support: BridgeSupport | null = null;

/** Whether this device can run the bridge (§17.5, D-166). Read once: the device doesn't change while the page is open. */
export function deviceBridgeSupport(): BridgeSupport {
  if (support) return support;
  if (typeof navigator === 'undefined') return (support = 'mac');
  const uaPlatform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform;
  return (support = bridgeSupport(devicePlatform({ uaPlatform, userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints })));
}

/** What the bridge's features say on a device that can't run it, or null on a Mac. */
export const deviceUnavailableText = (): string | null => unavailableText(deviceBridgeSupport());

/** The requirements line wherever the bridge is introduced, for this device. */
export const bridgeRequirementText = (network: NetworkNeed = null): string => requirementText(deviceBridgeSupport(), network);
