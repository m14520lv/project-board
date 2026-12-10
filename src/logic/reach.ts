/**
 * §17.5 why a bridge check failed. A blocked request and a bridge that isn't running look the same to the page (both
 * reject with a TypeError), so the answer comes from what the browser is known to do (D-148):
 * - WebKit (Safari) blocks http://127.0.0.1 from an https page as mixed content, so there it can only use the bridge's
 *   HTTPS port, which works once this Mac trusts the bridge's own certificate.
 * - Chromium asks before a public page may reach loopback ("Local network access"); denied, or not answered yet, it
 *   fails the same way.
 * - Firefox lets an https page reach http loopback.
 */
export type BrowserEngine = 'webkit' | 'blink' | 'gecko';
export type LocalNetworkPermission = 'granted' | 'denied' | 'prompt' | 'unknown';
/** found: it answered. absent: nothing answered and nothing blocked it. The rest: the browser stood in the way. */
export type BridgeReach = 'found' | 'absent' | 'needs_trust' | 'blocked' | 'asking';

/** Every iOS browser is WebKit, whatever it calls itself. */
export function browserEngine(userAgent: string): BrowserEngine {
  if (/\b(?:CriOS|FxiOS|EdgiOS)\//.test(userAgent)) return 'webkit';
  if (/\bFirefox\//.test(userAgent)) return 'gecko';
  if (/Chrome\/|\bChromium\/|\bEdg\//.test(userAgent)) return 'blink';
  return 'webkit';
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface Page {
  protocol: string;
  hostname: string;
}

const isLoopback = (page: Page) => LOOPBACK_HOSTS.has(page.hostname) || page.hostname.endsWith('.localhost');

/** Safari blocks the bridge's http port from this page, so asking it would only log the browser's own error. */
export const httpBlocked = (page: Page, engine: BrowserEngine): boolean => engine === 'webkit' && page.protocol === 'https:' && !isLoopback(page);

/** Why nothing answered, from this page in this browser. */
export function unreachable(page: Page, engine: BrowserEngine, permission: LocalNetworkPermission): Exclude<BridgeReach, 'found'> {
  const loopback = isLoopback(page);
  if (engine === 'webkit') return httpBlocked(page, engine) ? 'needs_trust' : 'absent';
  if (engine === 'blink' && !loopback) {
    if (permission === 'denied') return 'blocked';
    if (permission === 'prompt') return 'asking';
  }
  return 'absent';
}

/** The words after "Bridge: " for a bridge this browser can't use. */
export function reachLabel(reach: Exclude<BridgeReach, 'found'>): string {
  switch (reach) {
    case 'needs_trust':
      return 'Safari can’t reach it yet';
    case 'blocked':
      return 'Blocked by your browser';
    case 'asking':
      return 'Waiting for your browser’s permission';
    default:
      return 'Not found on this Mac';
  }
}

/** The one-line reason for a toast or the header dot's tooltip. */
export function reachReason(reach: BridgeReach | null): string {
  switch (reach) {
    case 'needs_trust':
    case 'blocked':
    case 'asking':
      return 'browser can’t reach the bridge';
    default:
      return 'bridge not running';
  }
}
