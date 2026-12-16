/**
 * "Use it as a Mac app" (D-169): the hosted page installs as its own window in the Dock, from Safari (File → Add to
 * Dock…) or Chrome and Edge (Install). Pure rules only; the component reads the browser.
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

export interface DockSteps {
  /** Shown first: the browser this page is open in. */
  primary: { browser: string; steps: string[] };
  /** The other browser's way, smaller. */
  other: { browser: string; steps: string[] } | null;
}

const SAFARI = { browser: 'Safari', steps: ['Choose File → Add to Dock…', 'Click Add. Project Board opens in its own window and stays in the Dock.'] };
const CHROME = {
  browser: 'Chrome or Edge',
  steps: ['Click the install icon at the right of the address bar, or open the ⋮ menu → Cast, save, and share → Install page as app…', 'Click Install.'],
};

export function dockSteps(browser: DockBrowser): DockSteps {
  if (browser === 'chromium') return { primary: CHROME, other: SAFARI };
  if (browser === 'safari') return { primary: SAFARI, other: CHROME };
  // Firefox has no install on the Mac: point at the two that do.
  return { primary: { browser: 'Safari', steps: ['Open this page in Safari, then choose File → Add to Dock…'] }, other: CHROME };
}
