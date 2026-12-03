import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';

/** Wednesday, Dec 2 2026, 9:30 local. The fixed "now" for deterministic tests (§14.2). */
export const FIXED_NOW = new Date('2026-12-02T09:30:00-08:00');

type Fixtures = { consoleGuard: void };

/** Every test fails on any console error or warning, or an uncaught page error (§14.3). */
export const test = base.extend<Fixtures>({
  consoleGuard: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error' || msg.type() === 'warning') problems.push(`[${msg.type()}] ${msg.text()}`);
      });
      page.on('pageerror', (err) => problems.push(`[pageerror] ${err.message}`));
      await use();
      expect(problems, 'console errors or warnings').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function openBoard(page: Page, query = '?demo=1'): Promise<void> {
  await page.clock.install({ time: FIXED_NOW });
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

/** Zero serious or critical axe violations (§14.3). */
export async function expectNoSeriousA11yViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
  expect(serious, 'serious/critical axe violations').toEqual([]);
}
