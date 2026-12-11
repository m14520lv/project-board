import type { Page } from '@playwright/test';
import { openSettings } from './boards';
import { BRIDGE_TOKEN, FakeBridge, HTTPS_APP_ORIGIN, SECURE_BRIDGE, TOKEN_KEY, serveOverHttps, setLocalNetwork, stubLocalNetwork } from './bridge';
import { expect, expectNoSeriousA11yViolations, FIXED_NOW, openBoard, test } from './fixtures';

/**
 * §17.5 a bridge this browser can't reach vs. one that isn't there (D-148). On an https page (like the hosted site),
 * Safari reaches the bridge only over its HTTPS port, and Chromium only with Local network access allowed. Every case
 * runs in both engines: the user agent and the permission are set per spec, and the fake bridge decides what answers.
 */

const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';
const INSTALL = `npm run bridge:install -- --origin ${HTTPS_APP_ORIGIN}`;

const sheet = (page: Page) => page.getByRole('dialog').filter({ has: page.getByText(/^Step \d of 4$/) });
const footer = (page: Page, name: string) => sheet(page).getByRole('button', { name, exact: true });

async function openHttps(page: Page): Promise<void> {
  const url = await serveOverHttps(page.context());
  await page.clock.install({ time: FIXED_NOW });
  await page.goto(url);
  await expect(page.getByRole('main', { name: 'Board' })).toBeAttached();
}

async function toConnections(page: Page): Promise<void> {
  await footer(page, 'Get started').click();
  await footer(page, 'Next').click();
  await expect(sheet(page)).toHaveAccessibleName('Connections');
}

/** The board's tracker settings as saved in IndexedDB. */
function storedTracker(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ name: string; label: string } | undefined>((resolve, reject) => {
        const open = indexedDB.open('project-board');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const req = open.result.transaction('kv').objectStore('kv').get('board');
          req.onsuccess = () => resolve(req.result?.settings?.tracker);
          req.onerror = () => reject(req.error);
        };
      }),
  );
}

test.describe('first run', () => {
  test.use({ setupSeen: false });

  test.describe('Safari', () => {
    test.use({ userAgent: SAFARI });

    test('on an https page, an unreachable bridge asks for the certificate step instead of saying "not found"', async ({ page }) => {
      await openHttps(page);
      await toConnections(page);
      const s = sheet(page);
      await expect(s.getByText('Bridge: Safari can’t reach it yet')).toBeVisible();
      await expect(s.getByText('Bridge: Not found on this Mac')).toHaveCount(0);
      await expect(s.getByText(/approve the macOS password prompt that trusts its certificate/)).toBeVisible();
      await expect(s.locator('code')).toHaveText(INSTALL);
      await expect(s.getByRole('link', { name: 'the bridge’s HTTPS check' })).toHaveAttribute('href', `${SECURE_BRIDGE}/health`);
      await expectNoSeriousA11yViolations(page);

      await footer(page, 'Next').click();
      await expect(sheet(page)).toHaveAccessibleName('Features');
      await expect(sheet(page).getByText('Bridge: Safari can’t reach it yet')).toBeVisible();
      await sheet(page).getByRole('button', { name: 'Connect Tracker' }).click();
      await expect(sheet(page).getByText('Bridge: Safari can’t reach it yet')).toBeVisible();
      await expect(sheet(page).locator('code')).toHaveText(INSTALL);
    });

    test('with the trusted certificate it connects over HTTPS, and the bridge’s name shows before pairing', async ({ page, context }) => {
      const bridge = await FakeBridge.install(page, { secure: true }, HTTPS_APP_ORIGIN);
      await openHttps(page);
      await toConnections(page);
      await expect(sheet(page).getByText('Bridge: Running on this Mac')).toBeVisible();
      await expect(sheet(page).getByText(/links cards to Work tracker and runs AI/)).toBeVisible();
      await expect(sheet(page).locator('code')).toHaveCount(0);
      await expect.poll(async () => (await storedTracker(page))?.name).toBe('Work tracker');

      await footer(page, 'Next').click();
      const s = sheet(page);
      await expect(s.getByRole('heading', { name: 'Work tracker' })).toBeVisible();
      const popupPromise = context.waitForEvent('page');
      await s.getByRole('button', { name: 'Connect Work tracker' }).click();
      const popup = await popupPromise;
      // Clicked before the ticket is ready, the window opens blank and then goes to the Allow page (D-149).
      await expect(popup.getByRole('button', { name: 'Allow' })).toBeVisible();
      expect(popup.url().startsWith(`${SECURE_BRIDGE}/pair?`)).toBe(true);
      await popup.getByRole('button', { name: 'Allow' }).click();
      await expect(s.getByText(/Bridge: Connected/)).toBeVisible();
      expect(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY)).toBe(BRIDGE_TOKEN);
      expect(bridge.log.some((l) => l.secure && l.path === '/pair/claim')).toBe(true);
      expect(bridge.log.filter((l) => l.path !== '/pair' && l.path !== '/pair/approve').every((l) => l.origin === HTTPS_APP_ORIGIN)).toBe(true);
    });
  });

  test.describe('Chrome', () => {
    test.use({ userAgent: CHROME });

    test('with Local network access denied, it says the browser blocked it and how to allow it', async ({ page, context }) => {
      await stubLocalNetwork(context, 'denied');
      await openHttps(page);
      await toConnections(page);
      await expect(sheet(page).getByText('Bridge: Blocked by your browser')).toBeVisible();
      await expect(sheet(page).getByText(/set “Local network access” to Allow, then reload this page/)).toBeVisible();
      await expect(sheet(page).locator('code')).toHaveCount(0);
      await expectNoSeriousA11yViolations(page);
    });

    test('while the browser asks, it says so, and checks again once allowed', async ({ page, context }) => {
      await stubLocalNetwork(context, 'prompt');
      const bridge = await FakeBridge.install(page, { offline: true, secure: true }, HTTPS_APP_ORIGIN);
      await openHttps(page);
      await toConnections(page);
      await expect(sheet(page).getByText('Bridge: Waiting for your browser’s permission')).toBeVisible();
      await expect(sheet(page).getByText(/Click Allow in its prompt/)).toBeVisible();
      bridge.offline = false;
      await setLocalNetwork(page, 'granted');
      await expect(sheet(page).getByText('Bridge: Running on this Mac')).toBeVisible();
    });

    test('with access granted and nothing answering, it is simply not found', async ({ page, context }) => {
      await stubLocalNetwork(context, 'granted');
      await openHttps(page);
      await toConnections(page);
      await expect(sheet(page).getByText('Bridge: Not found on this Mac')).toBeVisible();
      await expect(sheet(page).locator('code')).toHaveText(INSTALL);
    });
  });

  test('the bridge’s name, learned before pairing, stays after the bridge goes away', async ({ page }) => {
    const bridge = await FakeBridge.install(page);
    await openBoard(page, '');
    await toConnections(page);
    await expect(sheet(page).getByText('Bridge: Running on this Mac')).toBeVisible();
    await expect.poll(async () => (await storedTracker(page))?.name).toBe('Work tracker');
    await footer(page, 'Skip').click();
    bridge.offline = true;
    await page.reload();
    await openSettings(page);
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect(settings.getByRole('heading', { name: 'Work tracker' })).toBeVisible();
    await expect(settings.getByText('Bridge: Not found on this Mac')).toBeVisible();
    await expect(settings.getByRole('button', { name: 'Connect Work tracker' })).toBeVisible();
  });
});

test.describe('paired', () => {
  test.use({ userAgent: SAFARI });

  test('a paired Safari that can’t reach the bridge says why in Settings and in the header', async ({ page }) => {
    await FakeBridge.install(page, { paired: true, offline: true }, HTTPS_APP_ORIGIN);
    await openHttps(page);
    await expect(page.getByRole('button', { name: /^Sync status: .*Tracker: browser can’t reach the bridge/ })).toBeVisible();
    await openSettings(page);
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect(settings.getByText(/^Bridge: Safari can’t reach it yet/)).toBeVisible();
    await expect(settings.locator('code')).toHaveText(INSTALL);
  });
});
