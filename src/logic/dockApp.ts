/**
 * "Use it as a Mac app" (D-169, D-172): the downloadable Mac app first, or the hosted page as its own window in the Dock
 * from Safari (File → Add to Dock…) or Chrome and Edge (Install). Pure rules only; the component reads the browser.
 */

export type DockBrowser = 'safari' | 'chromium' | 'firefox' | 'other';

export interface DockEnv {
  userAgent: string;
  /** `matchMedia('(display-mode: standalone)')` (or `window-controls-overlay`): already running as an app. */
  standalone: boolean;
  /** iPadOS reports a Mac user agent; touch points tell them apart. */
  maxTouchPoints: number;
}

export const DOCK_DISMISS_KEY = 'project-board:dock-nudge-dismissed';

export function isMac(env: Pick<DockEnv, 'userAgent' | 'maxTouchPoints'>): boolean {
  return /Macintosh|Mac OS X/.test(env.userAgent) && !/iPhone|iPad|iPod/.test(env.userAgent) && env.maxTouchPoints <= 1;
}

export function dockBrowser(ua: string): DockBrowser {
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Edg\/|Chrome\/|Chromium\//.test(ua)) return 'chromium';
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return 'safari';
  return 'other';
}

/** The downloadable Mac app (D-172) adds this token to its Safari user agent. */
export function isMacApp(ua: string): boolean {
  return /\bProjectBoardMac\//.test(ua);
}

/** Only on a Mac, only in a browser tab (never inside the Dock app or the Mac app), and only until dismissed. Never on the demo. */
export function showDockNudge(env: DockEnv, dismissed: boolean, demo: boolean): boolean {
  return !demo && !dismissed && !env.standalone && !isMacApp(env.userAgent) && isMac(env);
}

export const MAC_APP_ASSET = 'Project-Board-mac.zip';

/**
 * System Settings → Privacy & Security, where Open Anyway is (macOS 13 and later). A browser asks before it opens
 * System Settings, or ignores the link, so the path is always written out beside it.
 */
export const PRIVACY_SETTINGS_URL = 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension';
const UPSTREAM_REPO = 'm14520lv/project-board';

/**
 * Where the Mac app downloads from: the newest GitHub Release of the repo this page is served from, so a fork's page
 * offers the fork's own build (which opens the fork's site). `<owner>.github.io/<repo>/` → that repo; a user site
 * (`<owner>.github.io/`) → `<owner>.github.io`; anywhere else (dev, a custom domain) → the upstream repo.
 */
export function macAppDownloadUrl(location: { hostname: string; pathname: string }): string {
  const owner = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname)?.[1];
  const first = location.pathname.split('/').find(Boolean);
  const repo = owner ? `${owner}/${first ?? `${owner}.github.io`}` : UPSTREAM_REPO;
  return `https://github.com/${repo}/releases/latest/download/${MAC_APP_ASSET}`;
}

/** The release page behind that download, whose notes walk through the first open (D-182). */
export const macAppReleaseUrl = (location: { hostname: string; pathname: string }): string =>
  macAppDownloadUrl(location).replace(`/download/${MAC_APP_ASSET}`, '');

/**
 * The Mac app is the recommended way (§19.6, §9.1); the browser's own Dock app is the one secondary line under it, in
 * the words of the browser this page is open in.
 */
export function dockLine(browser: DockBrowser): string {
  if (browser === 'safari') return 'Or, without a download: in Safari, choose File → Add to Dock…';
  if (browser === 'chromium') return 'Or, without a download: in Chrome or Edge, click the install icon at the right of the address bar.';
  // Firefox has no install on the Mac.
  return 'Or, without a download: open this page in Safari and choose File → Add to Dock…';
}
