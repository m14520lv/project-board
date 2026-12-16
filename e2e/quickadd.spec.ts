import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, expectNoSeriousA11yViolations, FIXED_NOW, openBoard, settle, test } from './fixtures';

/** SPEC §10.1: quick add on a phone, from the header's +, ⌘K, or the home-screen icon's "New item" shortcut. */

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const board = (page: Page) => page.getByRole('main', { name: 'Board' });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'New item' });
const field = (page: Page) => sheet(page).getByRole('textbox', { name: 'What needs doing?' });
const card = (page: Page, title: string) => board(page).getByRole('article', { name: title, exact: true });
const toast = (page: Page, text: string) => page.getByRole('status').locator('> *', { hasText: text });

test.describe('on an iPhone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, userAgent: IPHONE_UA, uaPlatform: null });

  test('the header + adds to a new Inbox for today, and Undo takes it back', async ({ page }) => {
    await openBoard(page);
    const plus = page.getByRole('banner').getByRole('button', { name: 'New item' });
    await expect(plus).toBeVisible();
    await expect(card(page, 'Inbox')).toHaveCount(0);

    await plus.tap();
    await expect(field(page)).toBeFocused();
    await expect(sheet(page).getByRole('combobox', { name: 'Card' })).toHaveValue('inbox');
    await expect(sheet(page).getByRole('button', { name: 'Add' })).toBeDisabled();
    await settle(page);
    await expectNoSeriousA11yViolations(page);

    await field(page).fill('Call the venue about parking');
    await sheet(page).getByRole('group', { name: 'When' }).getByRole('button', { name: 'Today' }).tap();
    await sheet(page).getByRole('button', { name: 'Add' }).tap();
    await expect(sheet(page)).toBeHidden();
    await expect(toast(page, 'Added to Inbox')).toBeVisible();
    const row = card(page, 'Inbox').locator('li[data-item-id]').filter({ hasText: 'Call the venue about parking' });
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute('data-plan', 'today');

    await toast(page, 'Added to Inbox').getByRole('button', { name: 'Undo' }).tap();
    await expect(card(page, 'Inbox')).toHaveCount(0);
  });

  test('a chosen card and Tomorrow; the sheet remembers the card', async ({ page }) => {
    await openBoard(page);
    await page.getByRole('banner').getByRole('button', { name: 'New item' }).tap();
    await field(page).fill('Ask legal about the indemnity clause');
    await sheet(page).getByRole('combobox', { name: 'Card' }).selectOption({ label: 'Vendor contract renewal' });
    await sheet(page).getByRole('group', { name: 'When' }).getByRole('button', { name: 'Tomorrow' }).tap();
    await field(page).press('Enter');
    await expect(toast(page, 'Added to Vendor contract renewal')).toBeVisible();
    const row = card(page, 'Vendor contract renewal').locator('li[data-item-id]').filter({ hasText: 'Ask legal about the indemnity clause' });
    await expect(row).toHaveAttribute('data-plan', 'tomorrow');

    await page.getByRole('banner').getByRole('button', { name: 'New item' }).tap();
    await expect(sheet(page).getByRole('combobox', { name: 'Card' })).toHaveValue(/.+/);
    await expect(sheet(page).getByRole('combobox', { name: 'Card' }).locator('option:checked')).toHaveText('Vendor contract renewal');
    await expect(sheet(page).getByRole('group', { name: 'When' }).getByRole('button', { name: 'No date' })).toHaveAttribute('aria-pressed', 'true');
    await sheet(page).getByRole('button', { name: 'Close' }).tap();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByRole('banner').getByRole('button', { name: 'New item' })).toBeFocused();
  });

  test('from the home screen: the "New item" shortcut opens the sheet on your own board', async ({ page }) => {
    const manifest = JSON.parse(await readFile(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8')) as {
      display: string;
      shortcuts: { name: string; url: string }[];
    };
    expect(manifest.display).toBe('standalone');
    const shortcut = manifest.shortcuts.find((s) => s.name === 'New item')!;
    expect(shortcut.url).toBe('./?add=1');

    // Launched from the home screen, Safari reports a standalone display mode.
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }));
    await page.clock.install({ time: FIXED_NOW });
    await page.goto(shortcut.url);
    await expect(field(page)).toBeFocused();
    // The launch parameter is spent, so a reload doesn't open the sheet again.
    await expect.poll(() => new URL(page.url()).search).toBe('');
    const box = (await sheet(page).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThan(844 / 2);

    await field(page).fill('Renew the parking permit');
    await sheet(page).getByRole('button', { name: 'Add' }).tap();
    await expect(card(page, 'Inbox').locator('li[data-item-id]').filter({ hasText: 'Renew the parking permit' })).toBeVisible();

    await page.waitForTimeout(800); // the debounced save (D-69)
    await page.reload();
    await expect(card(page, 'Inbox').locator('li[data-item-id]').filter({ hasText: 'Renew the parking permit' })).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  });
});

test('on a wide screen: no header +, ⌘K "New item…" opens it, Esc closes it', async ({ page }) => {
  await openBoard(page);
  await expect(page.getByRole('banner').getByRole('button', { name: 'New item' })).toBeHidden();
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox').fill('new item');
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeFocused();
  await field(page).fill('Nothing saved');
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(board(page).getByText('Nothing saved')).toHaveCount(0);
});
