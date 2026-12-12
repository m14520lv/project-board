import type { NetworkNeed } from './network';

/**
 * §17.5 which devices can run the bridge (D-166). The bridge is a macOS login item, so its features need a Mac. On any
 * other device the app says so instead of showing install steps, and it never asks for a bridge there. An iPhone or
 * iPad can't run it either, but it can show what a Mac synced.
 */

export type DevicePlatform = 'mac' | 'ios' | 'windows' | 'android' | 'linux' | 'chromeos' | 'unknown';

export interface PlatformSignals {
  /** `navigator.userAgentData?.platform` (Chromium only): "macOS", "Windows", "Linux", "Android", "Chrome OS"… */
  uaPlatform?: string | null;
  userAgent: string;
  /** `navigator.maxTouchPoints`: iPadOS Safari calls itself a Mac, and only touch gives it away. */
  maxTouchPoints?: number;
}

const BY_UA_PLATFORM: Record<string, DevicePlatform> = {
  macos: 'mac',
  ios: 'ios',
  windows: 'windows',
  android: 'android',
  linux: 'linux',
  'chrome os': 'chromeos',
  chromeos: 'chromeos',
};

export function devicePlatform({ uaPlatform, userAgent, maxTouchPoints = 0 }: PlatformSignals): DevicePlatform {
  const named = BY_UA_PLATFORM[(uaPlatform ?? '').trim().toLowerCase()];
  if (named) return named;
  if (/\b(?:iPhone|iPad|iPod)\b/.test(userAgent)) return 'ios';
  // Android's user agent also says Linux, and Windows on ARM can say ARM; both are checked before the broad ones.
  if (/\bAndroid\b/.test(userAgent)) return 'android';
  if (/\bWindows\b/.test(userAgent)) return 'windows';
  if (/\bCrOS\b/.test(userAgent)) return 'chromeos';
  if (/\bMacintosh\b|\bMac OS X\b/.test(userAgent)) return maxTouchPoints > 1 ? 'ios' : 'mac';
  if (/\bLinux\b|\bX11\b/.test(userAgent)) return 'linux';
  return 'unknown';
}

/**
 * mac: can run the bridge. ios: an iPhone or iPad, which shows what the Mac synced. other: Windows, Linux, Android, and
 * ChromeOS. A device we can't tell counts as a Mac, so nobody who can run the bridge is turned away.
 */
export type BridgeSupport = 'mac' | 'ios' | 'other';

export function bridgeSupport(platform: DevicePlatform): BridgeSupport {
  if (platform === 'mac' || platform === 'unknown') return 'mac';
  return platform === 'ios' ? 'ios' : 'other';
}

export const MAC_ONLY = 'Needs a Mac. Windows isn’t supported yet.';
export const FROM_YOUR_MAC = 'Connect from your Mac; this device shows the last synced data.';

/**
 * The one requirements line wherever the bridge is introduced (D-166): the Mac, and on a Mac the company network when
 * the bridge needs it. Other devices get only why they can't run it; the network doesn't matter there.
 */
export function requirementText(support: BridgeSupport, network: NetworkNeed = null): string {
  if (support !== 'mac') return unavailableText(support)!;
  if (network === null) return MAC_ONLY;
  if (network === 'maybe') return 'Needs a Mac, and maybe your company network (VPN). Windows isn’t supported yet.';
  const how = network.clause ? `: ${network.clause}.` : ' (VPN).';
  return `Needs a Mac on your company network${how} Windows isn’t supported yet.`;
}

/** Why the bridge's features can't run here, or null on a Mac. */
export function unavailableText(support: BridgeSupport): string | null {
  if (support === 'mac') return null;
  return support === 'ios' ? FROM_YOUR_MAC : MAC_ONLY;
}
