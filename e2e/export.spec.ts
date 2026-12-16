import type { BrowserContext, Page } from '@playwright/test';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';

/** SPEC §9.3: Copy as Markdown or text, from a card's ⋯ menu and from ⌘K, with a download when the clipboard says no. */

type Copied = { copied: string[] };

/** Records what the app writes to the clipboard, or refuses every write, the way a denied permission does. */
async function stubClipboard(context: BrowserContext, refuse = false) {
  await context.addInitScript((refuse) => {
    const w = window as unknown as Copied;
    w.copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => (refuse ? Promise.reject(new DOMException('Denied', 'NotAllowedError')) : (w.copied.push(text), Promise.resolve())),
      },
    });
  }, refuse);
}

const toast = (page: Page, text: string) => page.getByRole('status').locator('> *', { hasText: text });
const copied = (page: Page) => page.evaluate(() => (window as unknown as Copied).copied);
const menuFor = async (page: Page, title: string) => {
  await page.getByRole('button', { name: `More for ${title}` }).click();
  return page.getByRole('menu');
};

test('a card copies as Markdown, then as text with done items', async ({ page, context }) => {
  await stubClipboard(context);
  await openBoard(page);

  const menu = await menuFor(page, 'Spring launch');
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Include done items' })).toHaveAttribute('aria-checked', 'false');
  await expectNoSeriousA11yViolations(page);
  await menu.getByRole('menuitem', { name: 'Copy as Markdown' }).click();
  await expect(toast(page, 'Copied as Markdown')).toBeVisible();
  const [md] = await copied(page);
  expect(md!.split('\n')[0]).toBe('# Spring launch');
  expect(md).toContain('- [ ] Finalize pricing page copy — Today, #1');
  expect(md).toContain('- [ ] Send the beta invite list to support — Tomorrow');
  expect(md).not.toContain('Lock the launch date');

  const again = await menuFor(page, 'Spring launch');
  await again.getByRole('menuitemcheckbox', { name: 'Include done items' }).click();
  await expect(again.getByRole('menuitemcheckbox', { name: 'Include done items' })).toHaveAttribute('aria-checked', 'true');
  await again.getByRole('menuitem', { name: 'Copy as text' }).click();
  await expect(toast(page, 'Copied as text')).toBeVisible();
  const text = (await copied(page))[1]!;
  expect(text.split('\n')[0]).toBe('Spring launch');
  expect(text).toContain('○ Finalize pricing page copy — Today, #1');
  expect(text).toContain('✓ Lock the launch date');
  expect(text).not.toContain('# ');
});

test('⌘K copies the board and Today', async ({ page, context }) => {
  await stubClipboard(context);
  await openBoard(page);

  await page.keyboard.press('ControlOrMeta+k');
  // Only on request: the empty palette stays short.
  await expect(page.getByRole('option', { name: 'Copy board as Markdown' })).toHaveCount(0);
  await page.getByRole('combobox').fill('copy board as markdown');
  await page.keyboard.press('Enter');
  await expect(toast(page, 'Copied as Markdown')).toBeVisible();
  const board = (await copied(page))[0]!;
  expect(board.split('\n')[0]).toBe('# Projects · Wed, Dec 2');
  expect(board).toContain('\n## Spring launch\n');
  expect(board).toContain('\n## Vendor contract renewal\n');
  await expect(page.getByRole('combobox')).toHaveCount(0);

  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox').fill('copy today as text');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await copied(page)).length).toBe(2);
  const today = (await copied(page))[1]!;
  expect(today.split('\n')[0]).toBe('Today · Wed, Dec 2');
  expect(today).toMatch(/^Address$/m);
  expect(today).toContain('○ Finalize pricing page copy — Spring launch, #1');
});

test('when the clipboard says no, the text downloads instead', async ({ page, context }) => {
  await stubClipboard(context, true);
  await openBoard(page);
  const menu = await menuFor(page, 'Spring launch');
  const download = page.waitForEvent('download');
  await menu.getByRole('menuitem', { name: 'Copy as Markdown' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('project-board-spring-launch-2026-12-02.md');
  await expect(toast(page, 'downloaded as project-board-spring-launch-2026-12-02.md')).toBeVisible();
});
