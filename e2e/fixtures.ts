import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type BrowserContext, type Locator, type Page } from '@playwright/test';

/** Wednesday, Dec 2 2026, 9:30 local. The fixed "now" for deterministic tests (§14.2). */
export const FIXED_NOW = new Date('2026-12-02T09:30:00-08:00');

type Fixtures = { consoleGuard: void; noRealBridge: void; seedSetup: void; seedPlatform: void; animationTimeline: void; nativeTiming: void };

/** The browser's own clock and frames, kept on `window.native` before a test installs its clock (D-144). */
export type NativeTiming = { now: () => number; raf: (cb: FrameRequestCallback) => number };
type Options = { setupSeen: boolean; uaPlatform: string | null };

export const SETUP_KEY = 'project-board:setup-done';

/** Marks first-run setup as done on this device (§19), so a fresh empty board opens straight to the board. */
export async function skipSetup(context: BrowserContext): Promise<void> {
  await context.addInitScript((key) => localStorage.setItem(key, '1'), SETUP_KEY);
}

/**
 * Refuses both bridge ports (§17.6, D-148), so nothing reaches a real bridge on the machine running the tests. The
 * `noRealBridge` fixture does this for the test's own context; any context a spec makes itself must call it too.
 */
export async function blockRealBridge(context: BrowserContext): Promise<void> {
  await context.route('http://127.0.0.1:47321/**', (route) => route.abort('connectionrefused'));
  await context.route('https://127.0.0.1:47322/**', (route) => route.abort('connectionrefused'));
}

/** Every test fails on any console error or warning, or an uncaught page error (§14.3). */
export const test = base.extend<Fixtures & Options>({
  // Specs about first-run setup opt out with test.use({ setupSeen: false }); every other spec starts past it.
  setupSeen: [true, { option: true }],
  seedSetup: [
    async ({ context, setupSeen }, use) => {
      if (setupSeen) await skipSetup(context);
      await use();
    },
    { auto: true },
  ],
  // The bridge runs only on a Mac (D-166), but "Desktop Chrome" says Windows in its user agent and Chromium's
  // userAgentData reports the machine running it (Linux on CI). Every spec is a Mac unless it says otherwise with
  // test.use({ uaPlatform: 'Windows' }), or null for no userAgentData at all, like Safari, so only the user agent counts
  // (an iPhone's, for example).
  uaPlatform: ['macOS', { option: true }],
  seedPlatform: [
    async ({ context, uaPlatform }, use) => {
      await context.addInitScript((platform) => {
        Object.defineProperty(Navigator.prototype, 'userAgentData', {
          configurable: true,
          get: () => (platform ? { platform, mobile: false, brands: [] } : undefined),
        });
      }, uaPlatform);
      await use();
    },
    { auto: true },
  ],
  // The installed clock keeps counting across a reload, but each new document's `document.timeline` starts again at 0.
  // Motion sets a WAAPI animation's startTime from `performance.now()`, so after a reload every hardware-accelerated
  // animation would wait out the whole gap on its first frame (D-134). In a real browser the two clocks agree; this
  // keeps them agreeing.
  animationTimeline: [
    async ({ context }, use) => {
      await context.addInitScript(() => {
        const desc = Object.getOwnPropertyDescriptor(Animation.prototype, 'startTime');
        if (!desc?.get || !desc.set) return;
        const { get, set } = desc;
        Object.defineProperty(Animation.prototype, 'startTime', {
          configurable: true,
          get,
          set(this: Animation, value: CSSNumberish | null) {
            const timeline = Number(document.timeline.currentTime);
            const shift = typeof value === 'number' && Number.isFinite(timeline) ? performance.now() - timeline : 0;
            set.call(this, typeof value === 'number' ? value - shift : value);
          },
        });
      });
      await use();
    },
    { auto: true },
  ],
  // The installed clock's performance.now() counts whole milliseconds, and its requestAnimationFrame is a timer that
  // isn't tied to painting. Measurements of keystroke cost and of what each painted frame shows use these instead.
  // Fixture init scripts run before the clock's, so these are the browser's own.
  nativeTiming: [
    async ({ context }, use) => {
      await context.addInitScript(() => {
        const native: NativeTiming = { now: performance.now.bind(performance), raf: requestAnimationFrame.bind(window) };
        (window as unknown as { native: NativeTiming }).native = native;
      });
      await use();
    },
    { auto: true },
  ],
  // Tests never reach a real bridge on the machine running them (§17.6). FakeBridge routes registered later win.
  noRealBridge: [
    async ({ context }, use) => {
      await blockRealBridge(context);
      await use();
    },
    { auto: true },
  ],
  consoleGuard: [
    async ({ page }, use) => {
      const problems: string[] = [];
      // WebKit follows its mixed-content warning for the bridge's http port with a bare error that names no URL.
      let bridgeBlocked = false;
      page.on('console', (msg) => {
        if (msg.type() !== 'error' && msg.type() !== 'warning') return;
        if (bridgeBlocked && msg.text() === 'Not allowed to request resource') {
          bridgeBlocked = false;
          return;
        }
        bridgeBlocked = /requested insecure content from http:\/\/127\.0\.0\.1:47321\//.test(msg.text());
        // The browser's own network log for an HTTP error from the (mocked) GitHub API is expected in sync tests;
        // the app itself never logs, so anything else still fails.
        if (/^Failed to load resource/.test(msg.text()) && msg.location().url.startsWith('https://api.github.com/')) return;
        // Same for the (mocked) local tracker bridge on either port: refused connections, HTTP errors, its CORS
        // rejections, and WebKit's mixed-content block of its http port from an https page (§17, D-148).
        if (/127\.0\.0\.1:4732[12]/.test(msg.text()) || /^https?:\/\/127\.0\.0\.1:4732[12]\//.test(msg.location().url)) return;
        problems.push(`[${msg.type()}] ${msg.text()}`);
      });
      // WebKit also reports that blocked request as a page error ("… 127.0.0.1:47321/health due to access control checks").
      page.on('pageerror', (err) => {
        if (/127\.0\.0\.1:4732[12]\/\S* due to access control checks/.test(err.message)) return;
        problems.push(`[pageerror] ${err.message}`);
      });
      await use();
      expect(problems, 'console errors or warnings').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function openBoard(page: Page, query = '?demo=1', now: Date = FIXED_NOW): Promise<void> {
  await page.clock.install({ time: now });
  await page.goto(`./${query}`);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole('main', { name: 'Board' }).locator('article, h2').first()).toBeVisible();
}

/**
 * Moves "now" by whole days and lets the app recompute through its visibilitychange path (§4).
 * Avoids page.clock.fastForward, which shifts performance.now() but not document.timeline, so WAAPI-backed exit animations stall.
 */
export async function advanceDays(page: Page, days: number): Promise<void> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(now + days * 86_400_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}

/**
 * Lets animations finish. The installed clock flows with real time, so a real wait keeps `performance.now()` and
 * `document.timeline` together; `runFor` would push the first ahead and freeze WAAPI-backed animations (D-61).
 */
export async function settle(page: Page, steps = 30): Promise<void> {
  await page.waitForTimeout(steps * 16);
}

/**
 * Clicks one of an item row's hover actions (§5.4) as a person does: point at it, see it, click. The actions take the
 * pointer only while the row is hovered, and Playwright checks what's under the point before it moves the mouse, so
 * once a row has moved or scrolled away from a resting pointer (a picker closing, the card reflowing, the sticky
 * header in the way) a plain click would retry forever against the row's own text. The row goes to mid-screen, clear
 * of the header, and the pointer moves onto the action until it's live.
 */
export async function clickRowAction(row: Locator, action: string): Promise<void> {
  const button = row.locator(`[data-action="${action}"]`);
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  // Waits for the row to stop moving.
  await row.hover();
  await expect(async () => {
    await button.hover({ force: true });
    await expect(button).toHaveCSS('pointer-events', 'auto', { timeout: 500 });
  }).toPass({ timeout: 5_000 });
  await button.click();
}

/**
 * Zero serious or critical axe violations (§14.3). `exclude` leaves out decorative, aria-hidden pictures whose text is
 * caught mid-fade by a looping animation; their still frames are scanned in full under reduced motion (D-161).
 */
export async function expectNoSeriousA11yViolations(page: Page, { exclude = [] }: { exclude?: string[] } = {}): Promise<void> {
  // Scan settled toasts: mid-fade, a toast is deliberately low-contrast, which axe reads as a violation. A toast that
  // starts fading out during the scan (its timer ran out) makes that scan unreliable, so it's taken again.
  const toasts = () =>
    page.getByRole('status').locator('> *').evaluateAll((els) => els.map((e) => `${e.textContent}|${getComputedStyle(e).opacity}`).join('\n'));
  const settled = async () => {
    await expect.poll(async () => (await toasts()).split('\n').every((t) => t === '' || t.endsWith('|1'))).toBe(true);
    return toasts();
  };
  // Mid-entrance, a sheet's text is deliberately faint too; on a slow runner the scan can land there (D-136).
  const entering = () =>
    page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(Number(a.effect?.getComputedTiming().endTime))).length,
    );
  // Motion runs a fade that also moves or scales on JS frames, not WAAPI, so getAnimations() can't see it. Every
  // element's opacity that isn't 1, sampled twice ~100 ms apart, must agree before a scan and still agree after (D-145).
  // Endless animations (the syncing dot's pulse) are left out, as above.
  const fades = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('*')]
        .map((e, i) => [i, getComputedStyle(e).opacity, e.getAnimations().some((a) => !Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))] as const)
        .filter(([, o, endless]) => o !== '1' && !endless)
        .map(([i, o]) => `${i}:${o}`)
        .join(' '),
    );
  const still = async () => {
    await expect
      .poll(async () => {
        const a = await fades();
        await page.waitForTimeout(100);
        return a === (await fades());
      })
      .toBe(true);
    return fades();
  };
  let serious: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    await expect.poll(entering).toBe(0);
    const before = await settled();
    const opacities = await still();
    const results = await exclude.reduce((axe, selector) => axe.exclude(selector), new AxeBuilder({ page })).analyze();
    serious = results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
    if ((await toasts()) === before && (await fades()) === opacities) break;
  }
  expect(serious, 'serious/critical axe violations').toEqual([]);
}
