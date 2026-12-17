// Screenshot review loop (SPEC §14.4). Usage: npm run screens -- <pass-name> [baseURL]
// Writes PNGs to review/<pass-name>/ (gitignored). Uses the dev server by default.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const pass = process.argv[2] ?? 'pass';
const base = process.argv[3] ?? 'http://localhost:5173/';
const outDir = new URL(`../review/${pass}/`, import.meta.url);
const only = process.env.ONLY?.split(',');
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
  },
  'status-focus': async (page, vp) => {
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
  'row-hover': async (page, vp) => {
    if (vp.width < 900) return false;
    await page.locator('li[data-item-id]').filter({ hasText: 'Compare the two renewal quotes' }).hover();
    await page.waitForTimeout(400);
    return true;
  },
  'date-picker': async (page) => {
    await page.locator('li[data-item-id]').filter({ hasText: 'Draft the launch-day checklist' }).locator('textarea').focus();
    await page.keyboard.press('Alt+KeyD');
    await page.getByRole('textbox', { name: 'Type a date' }).waitFor();
    await page.keyboard.type('fri next');
    await page.waitForTimeout(400);
    return true;
  },
  'repeat-picker': async (page) => {
    await page.locator('li[data-item-id]').filter({ hasText: 'Draft the launch-day checklist' }).locator('textarea').focus();
    await page.keyboard.press('Alt+KeyD');
    await page.locator('[data-repeat-open]').click();
    await page.getByText('Every week', { exact: true }).click();
    await page.waitForTimeout(400);
    return true;
  },
  'repeat-row': async (page) => {
    await page.locator('li[data-item-id]').filter({ hasText: 'Draft the launch-day checklist' }).locator('textarea').focus();
    await page.keyboard.press('Alt+KeyD');
    await page.locator('[data-repeat-open]').click();
    await page.getByText('Every workday', { exact: true }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.waitForTimeout(400);
    return true;
  },
  'quick-add': async (page, vp) => {
    if (vp.width < 900) {
      await page.getByRole('banner').getByRole('button', { name: 'New item' }).tap();
    } else {
      await page.keyboard.press('ControlOrMeta+k');
      await page.getByRole('combobox').fill('new item');
      await page.keyboard.press('Enter');
    }
    await page.getByRole('textbox', { name: 'What needs doing?' }).fill('Call the venue about parking');
    await page.waitForTimeout(400);
    return true;
  },
  'quick-add-card': async (page, vp) => {
    if (vp.width >= 900) return false;
    await page.getByRole('banner').getByRole('button', { name: 'New item' }).tap();
    await page.getByRole('combobox', { name: 'Card' }).selectOption({ label: 'Vendor contract renewal' });
    await page.getByRole('button', { name: 'Today', exact: true }).tap();
    await page.waitForTimeout(400);
    return true;
  },
  'priority-menu': async (page) => {
    await page.locator('li[data-item-id]').filter({ hasText: 'Finalize pricing page copy' }).getByRole('button', { name: 'Priority 1' }).click();
    await page.waitForTimeout(400);
    return true;
  },
  tokens: async (page) => {
    const ta = page.locator('li[data-item-id]').filter({ hasText: 'Upload the conference receipts' }).locator('textarea');
    await ta.focus();
    await ta.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
    await page.keyboard.type(' by @friday !2');
    await page.waitForTimeout(200);
    return true;
  },
  'rail-drag': async (page, vp) => {
    if (vp.width < 900) return false;
    await page.locator('aside [data-item-id]').filter({ hasText: 'Fix the crash on cold start' }).focus();
    await page.keyboard.press('Space');
    await page.waitForTimeout(100);
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(400);
    return true;
  },
  'rail-done': async (page, vp) => {
    if (vp.width < 900) return false;
    await page.getByRole('button', { name: /Done today/ }).click();
    await page.waitForTimeout(300);
    return true;
  },
  settings: async (page) => {
    await page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true }).click();
    await page.waitForTimeout(500);
    return true;
  },
  palette: async (page) => {
    await page.getByRole('banner').getByRole('button', { name: /^Search/ }).click();
    await page.waitForTimeout(400);
    return true;
  },
  'palette-query': async (page) => {
    await page.getByRole('banner').getByRole('button', { name: /^Search/ }).click();
    await page.getByRole('combobox').waitFor();
    await page.keyboard.type('launch');
    await page.waitForTimeout(400);
    return true;
  },
  archived: async (page) => {
    const toggle = page.getByRole('button', { name: /^Archived projects/ });
    if (!(await toggle.count())) return false;
    await toggle.click();
    await page.waitForTimeout(500);
    await page.locator('#archived-projects').scrollIntoViewIfNeeded();
    return true;
  },
  collapsed: async (page) => {
    await page.getByRole('button', { name: 'More for Spring launch' }).click();
    await page.getByRole('menuitem', { name: 'Collapse' }).click();
    await page.waitForTimeout(500);
    return true;
  },
  'card-lifted': async (page, vp) => {
    if (vp.width < 900) return false;
    await page.getByRole('button', { name: 'Reorder Spring launch' }).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(500);
    return true;
  },
  'mobile-row-actions': async (page, vp) => {
    if (vp.width >= 900) return false;
    await page.locator('li[data-item-id]').filter({ hasText: 'Draft the launch-day checklist' }).locator('textarea').tap();
    await page.waitForTimeout(300);
    return true;
  },
  'tracker-preview': async (page) => {
    await page.getByRole('button', { name: /^WT 2062:/ }).click();
    await page.waitForTimeout(400);
    return true;
  },
  'tracker-link': async (page, vp) => {
    const card = page.getByRole('article', { name: 'Vendor contract renewal' });
    if (vp.width >= 900) await card.hover();
    const add = card.getByRole('button', { name: /^Link Vendor contract renewal/ });
    if (!(await add.count())) return false;
    await add.click();
    await page.waitForTimeout(400);
    return true;
  },
  'tracker-history': async (page) => {
    await page.getByRole('button', { name: 'Status history for Mobile app 2.4' }).click();
    await page.waitForTimeout(400);
    return true;
  },
  'tracker-status-hover': async (page, vp) => {
    if (vp.width < 900) return false;
    await page.getByRole('article', { name: 'Mobile app 2.4' }).getByText('Status', { exact: true }).hover();
    await page.waitForTimeout(400);
    return true;
  },
  'overdue-tip': async (page, vp) => {
    if (vp.width < 900) return false;
    await page.getByRole('article', { name: 'Vendor contract renewal' }).getByRole('img', { name: 'Overdue' }).hover();
    await page.waitForTimeout(600);
    return true;
  },
  'address-tip': async (page, vp) => {
    if (vp.width < 900) return false;
    await page.getByRole('button', { name: /^Address, .*overdue\. Change date$/ }).first().hover();
    await page.waitForTimeout(600);
    return true;
  },
  'mobile-today': async (page, vp) => {
    if (vp.width >= 900) return false;
    await page.getByRole('tab', { name: 'Today' }).click();
    await page.waitForTimeout(400);
    return true;
  },
  // §18 assist
  capture: async (page) => {
    await page.getByRole('button', { name: 'Capture with AI' }).click();
    await page.waitForTimeout(400);
    return true;
  },
  'plan-day': async (page) => {
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox').fill('plan my day');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    return true;
  },
  digest: async (page) => {
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox').fill('week wrap');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    return true;
  },
  keywords: async (page) => {
    await page.getByRole('button', { name: 'More for Spring launch' }).click();
    await page.getByRole('menuitem', { name: 'Meeting keywords…' }).click();
    await page.waitForTimeout(500);
    return true;
  },
  'suggestion-menu': async (page) => {
    await page.getByRole('group', { name: /^Suggestion:/ }).first().hover();
    await page.getByRole('button', { name: 'Suggestion options' }).first().click();
    await page.waitForTimeout(400);
    return true;
  },
  'settings-assist': async (page) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('[data-settings-section="assist"] > h3 button').click();
    await page.locator('[data-settings-section="assist"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    return true;
  },
};

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
for (const scheme of ['light', 'dark']) {
  for (const vp of viewports) {
    for (const [state, run] of Object.entries(states)) {
      if (only && !only.includes(state)) continue;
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
      await page.getByRole('main', { name: 'Board' }).locator('article').first().waitFor();
      if (await run(page, vp)) {
        const file = fileURLToPath(new URL(`${state}-${scheme}-${vp.name}.png`, outDir));
        // Phones get the viewport, as seen: a full-page capture paints the fixed tab bar mid-page.
        await page.screenshot({ path: file, fullPage: vp.width >= 900 });
        console.log('saved', file);
      }
      await context.close();
    }
  }
}
await browser.close();
