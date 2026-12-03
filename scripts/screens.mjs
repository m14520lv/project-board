// Screenshot review loop (SPEC §14.4). Usage: npm run screens -- <pass-name> [baseURL]
// Writes PNGs to review/<pass-name>/ (gitignored). Uses the dev server by default.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const pass = process.argv[2] ?? 'pass';
const base = process.argv[3] ?? 'http://localhost:5173/';
const outDir = new URL(`../review/${pass}/`, import.meta.url);
const NOW = new Date('2026-12-02T09:30:00-08:00');

const viewports = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
];

/** Extra states, run after the board loads. Each returns false when it doesn't apply yet. */
const states = {
  board: async () => true,
  tooltip: async (page) => {
    await page.keyboard.press('Shift');
    await page.getByRole('button', { name: /^Sync status:/ }).focus();
    await page.waitForTimeout(250);
    return true;
  },
  'card-hover': async (page, vp) => {
    if (vp.width < 900) return false;
    await page.getByRole('article', { name: 'Vendor contract renewal' }).hover();
    await page.waitForTimeout(400);
    return true;
  },
  'card-menu': async (page) => {
    await page.getByRole('button', { name: 'More for Spring launch' }).click();
    await page.waitForTimeout(400);
    return true;
  },
  'delete-confirm': async (page, vp) => {
    if (vp.width < 900) return false;
    await page.getByRole('button', { name: 'More for Spring launch' }).click();
    await page.getByRole('menuitem', { name: 'Delete project…' }).click();
    await page.waitForTimeout(400);
    return true;
  },
  toast: async (page) => {
    await page.getByRole('button', { name: 'More for Reading list' }).click();
    await page.getByRole('menuitem', { name: 'Delete project…' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.waitForTimeout(500);
    return true;
  },
  'title-edit': async (page) => {
    await page.getByRole('button', { name: 'Spring launch', exact: true }).click();
    await page.waitForTimeout(200);
    return true;
  },
  'status-hover': async (page, vp) => {
    if (vp.width < 900) return false;
    await page.getByRole('article', { name: 'Vendor contract renewal' }).getByText('Status', { exact: true }).hover();
    await page.waitForTimeout(400);
    return true;
  },
  'status-history': async (page) => {
    await page.getByRole('button', { name: 'Status history for Spring launch' }).click();
    await page.waitForTimeout(400);
    return true;
  },
  'status-compose': async (page) => {
    await page.getByRole('button', { name: 'Archive status for Vendor contract renewal' }).click();
    await page.waitForTimeout(400);
    return true;
  },
  'status-saved': async (page) => {
    await page.getByRole('button', { name: 'Archive status for Vendor contract renewal' }).click();
    await page.keyboard.type('Legal signed off; countersigning Friday.');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(120);
    return true;
  },  'status-focus': async (page, vp) => {
    if (vp.width < 900) return false;
    await page.keyboard.press('Shift');
    await page.getByRole('button', { name: 'Archive status for Vendor contract renewal' }).focus();
    await page.waitForTimeout(250);
    await page.getByRole('button', { name: 'Status history for Hiring: design systems lead' }).focus();
    await page.waitForTimeout(250);
    return true;
  },
  'status-fix': async (page) => {
    await page.getByRole('button', { name: 'Waiting on legal review before we can sign.' }).click();
    await page.waitForTimeout(200);
    return true;
  },
  'mobile-today': async (page, vp) => {
    if (vp.width >= 900) return false;
    await page.getByRole('tab', { name: 'Today' }).click();
    await page.waitForTimeout(400);
    return true;
  },
};

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
for (const scheme of ['light', 'dark']) {
  for (const vp of viewports) {
    for (const [state, run] of Object.entries(states)) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        colorScheme: scheme,
        deviceScaleFactor: 2,
        timezoneId: 'America/Los_Angeles',
        locale: 'en-US',
        hasTouch: vp.width < 900,
      });
      const page = await context.newPage();
      await page.clock.install({ time: NOW });
      await page.goto(new URL('?demo=1', base).href);
      await page.evaluate(() => document.fonts.ready);
      if (await run(page, vp)) {
        const file = fileURLToPath(new URL(`${state}-${scheme}-${vp.name}.png`, outDir));
        await page.screenshot({ path: file, fullPage: true });
        console.log('saved', file);
      }
      await context.close();
    }
  }
}
await browser.close();
