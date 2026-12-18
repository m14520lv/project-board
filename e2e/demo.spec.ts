import type { Page } from '@playwright/test';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { expect, expectNoSeriousA11yViolations, openBoard, settle, test } from './fixtures';
import { tour, welcomeField } from './tour';

/** The demo's way out (D-157): a quiet "Demo board · Leave demo" pill in the header, ⌘K, and Settings → Sync. */

const badge = (page: Page) => page.getByRole('banner').getByRole('group', { name: 'Demo board' });
const leave = (page: Page) => badge(page).getByRole('button', { name: 'Leave demo' });
const board = (page: Page) => page.getByRole('main', { name: 'Board' });
const DEMO_CARD = 'Mobile app 2.4';

/** The board as saved in IndexedDB. */
function stored(page: Page) {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open('project-board');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const req = open.result.transaction('kv').objectStore('kv').get('board');
          req.onsuccess = () => resolve(JSON.stringify(req.result ?? null));
          req.onerror = () => reject(req.error);
        };
      }),
  );
}

async function ownBoard(page: Page): Promise<string> {
  await openBoard(page, '');
  await importBoard(page, boardOf([project('p1', 'Website refresh', [item('a', 'Draft the landing copy')])]));
  await expect(page.getByRole('article', { name: 'Website refresh', exact: true })).toBeVisible();
  await expect.poll(async () => (await stored(page)).includes('Website refresh')).toBe(true);
  return stored(page);
}

test('the demo shows its pill; your own board doesn’t', async ({ page }) => {
  await openBoard(page, '');
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
  await page.goto('./?demo=1');
  await expect(badge(page)).toBeVisible();
  await expect(badge(page)).toContainText('Demo board');
  await expect(leave(page)).toBeVisible();
});

test('Leave demo returns to your own board, untouched by anything done in the demo', async ({ page }) => {
  const before = await ownBoard(page);

  await page.goto('./?demo=1');
  await expect(page.getByRole('article', { name: DEMO_CARD, exact: true })).toBeVisible();
  // An edit in the demo stays in the demo.
  await page.getByRole('banner').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project title' }).fill('Only in the demo');
  await page.keyboard.press('Enter');
  await settle(page, 60);

  await leave(page).click();
  await expect(page).toHaveURL(/\/project-board\/$/);
  await expect(page.getByRole('article', { name: 'Website refresh', exact: true })).toBeVisible();
  await expect(page.getByRole('article', { name: DEMO_CARD, exact: true })).toHaveCount(0);
  await expect(board(page).getByText('Only in the demo')).toHaveCount(0);
  await expect(badge(page)).toHaveCount(0);
  expect(await stored(page)).toBe(before);

  // Leaving replaced the demo in history, so Back doesn't reopen it.
  await page.goBack();
  await expect(page).not.toHaveURL(/demo=1/);
});

test('Leave demo keeps the rest of the address', async ({ page }) => {
  await openBoard(page, '?x=1&demo=1#top');
  await leave(page).click();
  await expect(page).toHaveURL(/\/project-board\/\?x=1#top$/);
  await expect(badge(page)).toHaveCount(0);
});

test.describe('a first-time visitor', () => {
  test.use({ setupSeen: false });

  test('Try the demo, then Leave demo, lands back on the welcome board', async ({ page }) => {
    await openBoard(page, '');
    await expect(welcomeField(page)).toBeFocused();
    await page.getByRole('main', { name: 'Board' }).getByRole('link', { name: 'Try the demo' }).click();
    await expect(badge(page)).toBeVisible();
    await expect(welcomeField(page)).toHaveCount(0);

    await leave(page).click();
    await expect(page.getByRole('heading', { name: 'Welcome to your board' })).toBeVisible();
    await expect(welcomeField(page)).toBeFocused();
    await expect(tour(page)).toHaveCount(0);
  });

  test('opening the demo link directly, then leaving, lands on the welcome board', async ({ page }) => {
    await openBoard(page, '?demo=1');
    await leave(page).click();
    await expect(welcomeField(page)).toBeFocused();
  });
});

test('⌘K offers Leave demo only on the demo board', async ({ page }) => {
  await openBoard(page, '');
  await page.keyboard.press('ControlOrMeta+KeyK');
  const palette = page.getByRole('dialog', { name: 'Search' });
  await palette.getByRole('combobox').fill('leave');
  await expect(palette.getByRole('option', { name: /Leave demo/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.goto('./?demo=1');
  await expect(badge(page)).toBeVisible();
  await page.keyboard.press('ControlOrMeta+KeyK');
  await palette.getByRole('combobox').fill('leave');
  await palette.getByRole('option', { name: /Leave demo/ }).click();
  await expect(page).toHaveURL(/\/project-board\/$/);
  await expect(badge(page)).toHaveCount(0);
});

test('Settings → Sync on the demo offers Leave demo', async ({ page }) => {
  await openBoard(page, '?demo=1');
  await openSettings(page, 'sync', 'tracker');
  const settings = page.getByRole('dialog', { name: 'Settings' }).locator('[data-settings-section="sync"]');
  await expect(settings.getByText('This is the demo board. It never syncs. Leave the demo to set up sync')).toBeVisible();
  await settings.getByRole('button', { name: 'Leave demo' }).click();
  await expect(page).toHaveURL(/\/project-board\/$/);
  await expect(badge(page)).toHaveCount(0);
});

test('the tracker section on the demo offers Leave demo', async ({ page }) => {
  await openBoard(page, '?demo=1');
  await openSettings(page, 'sync', 'tracker');
  const section = page.locator('[data-settings-section="tracker"]');
  await expect(section.getByText('This is the demo board. It never connects. Leave the demo to connect')).toBeVisible();
  // Nothing can connect here, so Connections doesn't pitch the bridge.
  await expect(page.getByRole('group', { name: 'Connections' })).toBeVisible();
  await expect(page.getByText('They run through a small bridge on your Mac')).toHaveCount(0);
  await section.getByRole('button', { name: 'Leave demo' }).click();
  await expect(page).toHaveURL(/\/project-board\/$/);
  await expect(badge(page)).toHaveCount(0);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the pill stays gray and passes axe, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openBoard(page, '?demo=1');
    const colors = await badge(page).evaluate((el) => {
      const probe = (v: string) => {
        const i = document.createElement('i');
        i.style.color = `var(${v})`;
        document.body.append(i);
        const c = getComputedStyle(i).color;
        i.remove();
        return c;
      };
      return {
        bg: getComputedStyle(el).backgroundColor,
        text: getComputedStyle(el).color,
        button: getComputedStyle(el.querySelector('button')!).color,
        text3: probe('--text-3'),
        text2: probe('--text-2'),
      };
    });
    expect(colors.bg).toBe('rgba(0, 0, 0, 0)');
    expect(colors.text).toBe(colors.text3);
    expect(colors.button).toBe(colors.text2);
    await expectNoSeriousA11yViolations(page);
  });
}

test.describe('390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the pill takes the wordmark’s place, fits, and a tap leaves', async ({ page }) => {
    await openBoard(page, '?demo=1');
    await expect(badge(page)).toHaveText(/^Leave demo$/, { useInnerText: true });
    const pill = (await badge(page).boundingBox())!;
    const search = (await page.getByRole('banner').getByRole('button', { name: /^Search/ }).boundingBox())!;
    expect(pill.x + pill.width).toBeLessThanOrEqual(search.x);
    // The pill takes the wordmark's place, which stays the page's heading.
    await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeAttached();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await expectNoSeriousA11yViolations(page);
    await leave(page).tap();
    await expect(page).toHaveURL(/\/project-board\/$/);
    await expect(badge(page)).toHaveCount(0);
  });
});
