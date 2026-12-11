import type { Page } from '@playwright/test';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { FakeBridge } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, SETUP_KEY, test } from './fixtures';

/** §19 first-run setup (D-131). These specs start like a brand-new visitor: nothing done on this device. */
test.use({ setupSeen: false });

const sheet = (page: Page) => page.getByRole('dialog').filter({ has: page.getByText(/^Step \d of 4$/) });
const footer = (page: Page, name: string) => sheet(page).getByRole('button', { name, exact: true });

/** The board as saved in IndexedDB, to know a change is on disk before a reload. */
function stored(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ projects: unknown[]; settings: { setupDone?: boolean } } | undefined>((resolve, reject) => {
        const open = indexedDB.open('project-board');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const req = open.result.transaction('kv').objectStore('kv').get('board');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        };
      }),
  );
}

test('a first run walks through data, connections, and features, and Done sticks across reloads', async ({ page }) => {
  await openBoard(page, '');
  await expect(sheet(page)).toHaveAccessibleName('Welcome');
  await expect(sheet(page).getByRole('link', { name: 'Try the demo' })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await footer(page, 'Get started').click();
  await expect(sheet(page)).toHaveAccessibleName('Your data');
  await expect(sheet(page).getByRole('form', { name: 'GitHub sync' })).toBeVisible();
  await expect(sheet(page).getByText('Step 2 of 4')).toBeVisible();

  await footer(page, 'Next').click();
  await expect(sheet(page)).toHaveAccessibleName('Connections');
  // The fixture refuses every request to the bridge port, so this is "not installed".
  await expect(sheet(page).getByText('Bridge: Not found on this Mac')).toBeVisible();
  // D-152: a red dot beside the reason.
  await expect(sheet(page).locator('p[data-state]').filter({ hasText: /^Bridge: / })).toHaveAttribute('data-state', 'error');
  const origin = new URL(page.url()).origin;
  await expect(sheet(page).locator('code')).toHaveText(`npm run bridge:install -- --origin ${origin}`);
  await expectNoSeriousA11yViolations(page);

  await footer(page, 'Back').click();
  await expect(sheet(page)).toHaveAccessibleName('Your data');
  await footer(page, 'Next').click();
  await footer(page, 'Next').click();
  await expect(sheet(page)).toHaveAccessibleName('Features');
  await expect(sheet(page).getByRole('checkbox', { name: /AI capture/ })).toBeChecked();
  await sheet(page).getByRole('checkbox', { name: /^Suggestions/ }).uncheck();
  await expect(footer(page, 'Skip')).toHaveCount(0);
  await footer(page, 'Done').click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible();

  // The synced flag alone keeps it away: clear this device's flag, and the saved board still says done.
  await expect.poll(async () => (await stored(page))?.settings.setupDone).toBe(true);
  await page.evaluate((key) => localStorage.removeItem(key), SETUP_KEY);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(sheet(page)).toHaveCount(0);

  // The feature choice made during setup was kept.
  await openSettings(page);
  await expect(page.getByRole('dialog', { name: 'Settings' }).getByRole('checkbox', { name: /^Suggestions/ })).not.toBeChecked();
});

test('Skip closes setup for good on this device, and Settings can run it again', async ({ page }) => {
  await openBoard(page, '');
  await footer(page, 'Skip').click();
  await expect(sheet(page)).toBeHidden();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(sheet(page)).toHaveCount(0);

  await openSettings(page);
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Run setup again' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
  await expect(sheet(page)).toHaveAccessibleName('Welcome');
  await expect(footer(page, 'Get started')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
});

test('the demo never shows setup, and has no Run setup again', async ({ page }) => {
  await openBoard(page, '?demo=1');
  await page.waitForTimeout(500);
  await expect(sheet(page)).toHaveCount(0);
  await openSettings(page);
  await expect(page.getByRole('button', { name: 'Run setup again' })).toHaveCount(0);
});

test('Try the demo opens the demo board', async ({ page }) => {
  await openBoard(page, '');
  await sheet(page).getByRole('link', { name: 'Try the demo' }).click();
  await expect(page).toHaveURL(/\?demo=1$/);
  await expect(page.getByRole('main', { name: 'Board' }).locator('article').first()).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
});

test('an existing board with projects never sees setup, even saved before the flag existed', async ({ page }) => {
  await openBoard(page, '');
  await footer(page, 'Skip').click();
  // boardOf uses the default settings, so setupDone is false, like a board from before §19.
  await importBoard(page, boardOf([project('p1', 'Website refresh', [item('a', 'Draft the landing copy')])], { setupDone: false }));
  await expect.poll(async () => (await stored(page))?.projects.length).toBe(1);
  await page.evaluate((key) => localStorage.removeItem(key), SETUP_KEY);
  await page.reload();
  await expect(page.getByRole('article', { name: 'Website refresh', exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(sheet(page)).toHaveCount(0);
});

test('with a running bridge, Connections says so and drops the install hint', async ({ page }) => {
  await FakeBridge.install(page);
  await openBoard(page, '');
  await footer(page, 'Get started').click();
  await footer(page, 'Next').click();
  await expect(sheet(page).getByText('Bridge: Running on this Mac')).toBeVisible();
  // D-152: running but not yet connected is gray; the next step connects it, and until then it says Disconnected in red.
  const line = sheet(page).locator('p[data-state]').filter({ hasText: /^Bridge: / });
  await expect(line).toHaveAttribute('data-state', 'local');
  await expect(sheet(page).locator('code')).toHaveCount(0);
  await footer(page, 'Next').click();
  await expect(sheet(page).getByRole('button', { name: 'Connect Work tracker' })).toBeVisible();
  await expect(line).toHaveText('Bridge: Disconnected');
  await expect(line).toHaveAttribute('data-state', 'error');
});
