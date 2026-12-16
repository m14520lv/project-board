import type { Page } from '@playwright/test';
import { boardOf, importBoard, item, openMoreSettings, openSettings, project } from './boards';
import { FakeBridge } from './bridge';
import { expect, FIXED_NOW, openBoard, test, type NativeTiming } from './fixtures';
import { FakeGitHub, OWNER, REPO, TOKEN } from './github';
import { largeBoard } from './largeBoard';
import { atStop, startTour, tour } from './tour';

/**
 * Resource guardrails (D-171): a hidden tab wakes nothing, a still page draws no frames, and a heavy board stays quick
 * to type in and to open things on. Thresholds are generous on purpose; each guards against a regression an order of
 * magnitude worse than today's numbers, not against a busy runner.
 */

/** Counts every timer and frame callback the page runs while counting is on, by kind, delay, and where it was set. */
function countCallbacks() {
  const counts: Record<string, number> = {};
  const state = { on: false, counts };
  (window as unknown as { __callbacks: typeof state }).__callbacks = state;
  const site = () => (new Error().stack ?? '').split('\n').slice(3, 5).map((s) => s.trim()).join(' < ');
  const wrap = (kind: string, fn: unknown) => {
    if (typeof fn !== 'function') return fn;
    const key = `${kind} ${site()}`;
    return function (this: unknown, ...args: unknown[]) {
      if (state.on) counts[key] = (counts[key] ?? 0) + 1;
      return (fn as (...a: unknown[]) => unknown).apply(this, args);
    };
  };
  const { setTimeout: st, setInterval: si, requestAnimationFrame: raf } = window;
  window.setTimeout = ((fn: unknown, ms?: number, ...a: unknown[]) => st(wrap(`timeout(${ms ?? 0})`, fn) as TimerHandler, ms, ...a)) as typeof setTimeout;
  window.setInterval = ((fn: unknown, ms?: number, ...a: unknown[]) => si(wrap(`interval(${ms ?? 0})`, fn) as TimerHandler, ms, ...a)) as typeof setInterval;
  window.requestAnimationFrame = (fn) => raf(wrap('frame', fn) as FrameRequestCallback);
}

const startCounting = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __callbacks: { on: boolean; counts: Record<string, number> } }).__callbacks;
    for (const k of Object.keys(s.counts)) delete s.counts[k];
    s.on = true;
  });

const stopCounting = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __callbacks: { on: boolean; counts: Record<string, number> } }).__callbacks;
    s.on = false;
    return { ...s.counts };
  });

/** ⌘K, a query once the search box has focus, then Escape until it's gone. */
async function search(page: Page, query: string) {
  await page.keyboard.press('ControlOrMeta+KeyK');
  await expect(page.getByRole('combobox', { name: 'Search projects, items, and commands' })).toBeFocused();
  await page.keyboard.type(query, { delay: 15 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Search' })).toHaveCount(0);
}

const setVisibility = (page: Page, state: 'hidden' | 'visible') =>
  page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
    Object.defineProperty(document, 'hidden', { value: v === 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);

test.describe('a hidden tab', () => {
  test('runs no timers or frames, with sync and the bridge on, and catches up when shown', async ({ page }) => {
    const board = boardOf([project('p1', 'Website refresh', [item('a', 'Draft the brief')])]);
    const gh = new FakeGitHub(board);
    await gh.attach(page);
    await FakeBridge.install(page, { paired: true });
    await page.addInitScript(
      ([owner, repo, token]) => {
        localStorage.setItem('project-board:sync-owner', owner);
        localStorage.setItem('project-board:sync-repo', repo);
        localStorage.setItem('project-board:sync-token', token);
      },
      [OWNER, REPO, TOKEN] as const,
    );
    await page.clock.install({ time: FIXED_NOW });
    // Added after the clock, so it wraps the installed timers and frames.
    await page.addInitScript(countCallbacks);
    await page.goto('./');
    await expect(page.getByRole('article', { name: 'Website refresh' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Sync status: Synced/ })).toBeVisible({ timeout: 10_000 });

    await setVisibility(page, 'hidden');
    // Timers set before hiding (a refresh already on its way) may fire once; nothing may keep firing after that.
    await page.clock.runFor(11 * 60_000);
    await startCounting(page);
    await page.clock.runFor(30 * 60_000);
    expect(await stopCounting(page), 'timer or frame callbacks while hidden').toEqual({});

    const pulls = gh.requests.length;
    await setVisibility(page, 'visible');
    await expect.poll(() => gh.requests.length, { message: 'pulls again once shown' }).toBeGreaterThan(pulls);
  });
});

test.describe('a first visit', () => {
  test.use({ setupSeen: false });

  test('a settled tour still re-places its card when its text reflows with no DOM change', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openBoard(page, '');
    await startTour(page);
    // Past the follow loop's quiet frames, so it's asleep when the text grows (as with a late web font on Linux).
    await page.waitForTimeout(1500);
    const before = (await tour(page).boundingBox())!;
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.textContent = '[role="dialog"][data-stop] * { font-size: 21px !important; line-height: 1.5 !important; }';
      document.head.append(style);
    });
    await page.waitForTimeout(1000);
    await atStop(page, 'sync');
    const after = (await tour(page).boundingBox())!;
    expect(after.height, 'the text did grow').toBeGreaterThan(before.height + 20);
    expect(Math.round(after.y + after.height)).toBeLessThanOrEqual(844 - 8);
  });
});

test.describe('on Chromium', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'long tasks and heap metrics are Chromium APIs');

  test('a still page draws no frames, and neither does an open tour once it settles', async ({ page }) => {
    await page.addInitScript(countCallbacks);
    await page.goto('./');
    await importBoard(page, boardOf([project('p1', 'Website refresh', [item('a', 'Draft the brief'), item('b', 'Book the review')])]));
    await expect(page.getByRole('article', { name: 'Website refresh' })).toBeVisible();
    await page.mouse.move(2, 890);
    await page.waitForTimeout(2500);
    await startCounting(page);
    await page.waitForTimeout(1500);
    expect(await stopCounting(page), 'frame or timer callbacks on a still board').toEqual({});

    await openSettings(page);
    await openMoreSettings(page);
    await page.getByRole('button', { name: 'Run setup again' }).click();
    await expect(page.locator('[role="dialog"][data-stop]')).toBeVisible();
    await page.mouse.move(2, 890);
    await page.waitForTimeout(2500);
    await startCounting(page);
    await page.waitForTimeout(1500);
    const counts = await stopCounting(page);
    expect(Object.keys(counts).filter((k) => k.startsWith('frame')), 'frames while the tour sits still').toEqual([]);
  });

  test.describe('a large board (30 cards × 40 items, long histories)', () => {
    // Importing and repeatedly opening dialogs over ~50k nodes outlasts the default 30 s on CI's runners.
    test.describe.configure({ timeout: 120_000 });
    test.beforeEach(async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, largeBoard(FIXED_NOW));
      await expect(page.getByRole('article', { name: /^Project 30 / })).toBeAttached();
      await page.evaluate(() => {
        const w = window as unknown as { longTasks: number[] };
        w.longTasks = [];
        new PerformanceObserver((list) => list.getEntries().forEach((e) => w.longTasks.push(Math.round(e.duration)))).observe({ type: 'longtask' });
      });
    });

    const idle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestIdleCallback(() => r(), { timeout: 3000 })));
    const longTasks = (page: Page) => page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks.splice(0));

    test('typing in an item stays quick, and opening things has no long task over 200 ms', async ({ page }) => {
      const card = page.getByRole('article', { name: /^Project 15 / });
      await card.scrollIntoViewIfNeeded();
      const field = card.getByRole('list', { name: 'Items', exact: true }).locator(':scope > li textarea').nth(3);
      await field.focus();
      await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
      // Keystroke-to-frame cost, measured like the demo board's gate (D-73, D-144).
      await page.evaluate(() => {
        const w = window as unknown as { costs: number[]; native: NativeTiming };
        const { now, raf } = w.native;
        w.costs = [];
        let t0 = 0;
        window.addEventListener('keydown', () => (t0 = now()), true);
        document.addEventListener('input', () => {
          const handled = now() - t0;
          raf(() => {
            const s = now();
            void (document.activeElement as HTMLElement).getBoundingClientRect();
            void document.body.offsetHeight;
            w.costs.push(handled + now() - s);
          });
        });
      });
      const sentence = ' and a forty character sentence typed in.';
      const p95s: number[] = [];
      for (let round = 0; round < 3; round++) {
        await idle(page);
        await page.keyboard.type(sentence, { delay: 15 });
        await expect.poll(() => page.evaluate(() => (window as unknown as { costs: number[] }).costs.length)).toBe(sentence.length);
        const costs = await page.evaluate(() => (window as unknown as { costs: number[] }).costs.splice(0).sort((a, b) => a - b));
        p95s.push(costs[Math.ceil(0.95 * costs.length) - 1]!);
      }
      expect(Math.min(...p95s), `keystroke p95 per round: ${p95s.map((x) => x.toFixed(1)).join(', ')} ms`).toBeLessThanOrEqual(24);

      const settings = page.getByRole('dialog', { name: 'Settings' });
      const history = page.getByRole('dialog', { name: /^Status history for / });
      for (let i = 0; i < 2; i++) {
        await idle(page);
        await openSettings(page);
        await page.keyboard.press('Escape');
        await expect(settings).toBeHidden();
        await card.getByRole('button', { name: /^Status history for / }).click();
        await expect(history).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(history).toHaveCount(0);
        await search(page, 'vendor budget');
      }
      await idle(page);
      const tasks = await longTasks(page);
      expect(tasks.filter((t) => t > 200), `long tasks: ${tasks.join(', ')} ms`).toEqual([]);
    });

    test('opening and closing things leaks no listeners or nodes', async ({ page }) => {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Performance.enable');
      const sample = async () => {
        await page.waitForTimeout(600);
        await cdp.send('HeapProfiler.collectGarbage');
        const { metrics } = await cdp.send('Performance.getMetrics');
        const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
        return { listeners: m.JSEventListeners!, nodes: m.Nodes! };
      };
      const card = page.getByRole('article', { name: /^Project 15 / });
      const cycle = async () => {
        await openSettings(page);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
        await card.getByRole('button', { name: /^Status history for / }).click();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog', { name: /^Status history for / })).toHaveCount(0);
        await search(page, 'notes');
      };
      await cycle();
      const before = await sample();
      for (let i = 0; i < 5; i++) await cycle();
      const after = await sample();
      expect(after.listeners - before.listeners, `listeners ${before.listeners} → ${after.listeners}`).toBeLessThanOrEqual(25);
      expect(after.nodes - before.nodes, `nodes ${before.nodes} → ${after.nodes}`).toBeLessThanOrEqual(200);
    });
  });
});
