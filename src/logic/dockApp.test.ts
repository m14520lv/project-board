import { describe, expect, it } from 'vitest';
import { MAC_APP_ASSET, dockBrowser, dockSteps, isMac, isMacApp, macAppDownloadUrl, showDockNudge } from './dockApp';

const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const EDGE = `${CHROME} Edg/143.0.0.0`;
const FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const MAC_APP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.2 Safari/605.1.15 ProjectBoardMac/1.0.0';

describe('isMac', () => {
  it('knows a Mac from an iPhone, an iPad, and Windows', () => {
    expect(isMac({ userAgent: SAFARI, maxTouchPoints: 0 })).toBe(true);
    expect(isMac({ userAgent: CHROME, maxTouchPoints: 1 })).toBe(true);
    expect(isMac({ userAgent: SAFARI, maxTouchPoints: 5 })).toBe(false);
    expect(isMac({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe(false);
    expect(isMac({ userAgent: IPHONE, maxTouchPoints: 0 })).toBe(false);
    expect(isMac({ userAgent: WINDOWS, maxTouchPoints: 0 })).toBe(false);
  });
});

describe('dockBrowser', () => {
  it('names the browser', () => {
    expect(dockBrowser(SAFARI)).toBe('safari');
    expect(dockBrowser(CHROME)).toBe('chromium');
    expect(dockBrowser(EDGE)).toBe('chromium');
    expect(dockBrowser(FIREFOX)).toBe('firefox');
    expect(dockBrowser('Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15')).toBe('other');
    expect(dockBrowser('')).toBe('other');
  });
});

describe('isMacApp', () => {
  it('knows the Mac app by its token, and it still reads as Safari on a Mac', () => {
    expect(isMacApp(MAC_APP)).toBe(true);
    expect(dockBrowser(MAC_APP)).toBe('safari');
    expect(isMac({ userAgent: MAC_APP, maxTouchPoints: 0 })).toBe(true);
    for (const ua of [SAFARI, CHROME, FIREFOX, 'Mozilla/5.0 NotProjectBoardMac/1.0']) expect(isMacApp(ua)).toBe(false);
  });
});

describe('macAppDownloadUrl', () => {
  const latest = (repo: string) => `https://github.com/${repo}/releases/latest/download/${MAC_APP_ASSET}`;

  it('downloads from the repo the page is served from', () => {
    expect(macAppDownloadUrl({ hostname: 'm14520lv.github.io', pathname: '/project-board/' })).toBe(latest('m14520lv/project-board'));
    expect(macAppDownloadUrl({ hostname: 'Someone.GitHub.io', pathname: '/my-board/index.html' })).toBe(latest('Someone/my-board'));
    expect(macAppDownloadUrl({ hostname: 'someone.github.io', pathname: '/' })).toBe(latest('someone/someone.github.io'));
  });

  it('falls back to the upstream repo off GitHub Pages', () => {
    for (const hostname of ['localhost', '127.0.0.1', 'board.example.com', 'evil.github.io.example.com']) {
      expect(macAppDownloadUrl({ hostname, pathname: '/project-board/' })).toBe(latest('m14520lv/project-board'));
    }
  });
});

describe('showDockNudge', () => {
  const mac = { userAgent: SAFARI, standalone: false, maxTouchPoints: 0 };

  it('shows in a Mac browser tab', () => {
    expect(showDockNudge(mac, false, false)).toBe(true);
  });

  it('hides inside the app, once dismissed, on the demo, and off the Mac', () => {
    expect(showDockNudge({ ...mac, standalone: true }, false, false)).toBe(false);
    expect(showDockNudge({ ...mac, userAgent: MAC_APP }, false, false)).toBe(false);
    expect(showDockNudge(mac, true, false)).toBe(false);
    expect(showDockNudge(mac, false, true)).toBe(false);
    expect(showDockNudge({ ...mac, userAgent: WINDOWS }, false, false)).toBe(false);
  });
});

describe('dockSteps', () => {
  it('leads with the browser in use and offers the other', () => {
    expect(dockSteps('safari').primary.browser).toBe('Safari');
    expect(dockSteps('safari').primary.steps[0]).toContain('File → Add to Dock');
    expect(dockSteps('safari').other?.browser).toBe('Chrome or Edge');
    expect(dockSteps('chromium').primary.browser).toBe('Chrome or Edge');
    expect(dockSteps('chromium').primary.steps.join(' ')).toContain('Install');
    expect(dockSteps('chromium').other?.browser).toBe('Safari');
  });

  it('sends Firefox and unknown browsers to Safari or Chrome', () => {
    for (const b of ['firefox', 'other'] as const) {
      expect(dockSteps(b).primary.steps[0]).toContain('Open this page in Safari');
      expect(dockSteps(b).other?.browser).toBe('Chrome or Edge');
    }
  });
});
