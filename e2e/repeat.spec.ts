import type { Page } from '@playwright/test';
import { clickRowAction, expect, expectNoSeriousA11yViolations, openBoard, settle, test } from './fixtures';

/** SPEC §5.7: a repeating item, set from the date picker's "Repeat…"; checking it off brings the next one. */

const TEXT = 'Draft the launch-day checklist';
const card = (page: Page) => page.getByRole('main', { name: 'Board' }).getByRole('article', { name: 'Spring launch', exact: true });
const openRow = (page: Page) => card(page).locator('li[data-item-id]:not([data-done])').filter({ hasText: TEXT });
const doneRow = (page: Page) => card(page).locator('li[data-item-id][data-done]').filter({ hasText: TEXT });

test('Repeat… sets a rule, the row shows it, and checking it off brings the next one', async ({ page }) => {
  await openBoard(page);
  await clickRowAction(openRow(page), 'due');
  await page.locator('[data-repeat-open]').click();
  const picker = page.getByRole('dialog', { name: 'Repeat' });
  await picker.getByText('Every week', { exact: true }).click();
  await expect(picker.getByText('Repeats every week on Fri')).toBeVisible();
  await picker.getByRole('button', { name: 'Thursday' }).click();
  await expect(picker.getByRole('button', { name: 'Thursday' })).toHaveAttribute('aria-pressed', 'true');
  await expect(picker.getByText('Repeats every week on Thu, Fri')).toBeVisible();
  await settle(page);
  await expectNoSeriousA11yViolations(page);
  await picker.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(picker).toBeHidden();

  await expect(openRow(page).getByRole('img', { name: 'Repeats every week on Thu, Fri' })).toBeVisible();

  // Fri Dec 11 is done; the next one is Thu Dec 17, and only the open one still says it repeats.
  await openRow(page).getByRole('checkbox', { name: TEXT }).click();
  await expect(doneRow(page)).toHaveCount(1);
  await expect(openRow(page)).toHaveCount(1);
  await expect(openRow(page).getByRole('button', { name: /^Due Dec 17\b/ })).toBeVisible();
  await expect(openRow(page).getByRole('img', { name: /^Repeats/ })).toBeVisible();
  await expect(doneRow(page).getByRole('img', { name: /^Repeats/ })).toHaveCount(0);

  // Unchecking takes back the untouched next one: one open row again, on its old date.
  await doneRow(page).getByRole('checkbox', { name: TEXT }).click();
  await expect(doneRow(page)).toHaveCount(0);
  await expect(openRow(page)).toHaveCount(1);
  await expect(openRow(page).getByRole('button', { name: /^Due Dec 11\b/ })).toBeVisible();
  await expect(openRow(page).getByRole('img', { name: 'Repeats every week on Thu, Fri' })).toBeVisible();
});

test('Never stops the repeat and keeps the date', async ({ page }) => {
  await openBoard(page);
  await clickRowAction(openRow(page), 'due');
  await page.locator('[data-repeat-open]').click();
  await page.getByRole('dialog', { name: 'Repeat' }).getByText('Every workday', { exact: true }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(openRow(page).getByRole('img', { name: 'Repeats every workday' })).toBeVisible();

  // From the keyboard this time (⌥D, §5.5).
  await openRow(page).locator('textarea').focus();
  await page.keyboard.press('Alt+KeyD');
  await expect(page.locator('[data-repeat-open]')).toContainText('Every workday');
  await page.locator('[data-repeat-open]').click();
  await page.getByRole('dialog', { name: 'Repeat' }).getByText('Never', { exact: true }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(openRow(page).getByRole('img', { name: /^Repeats/ })).toHaveCount(0);
  await expect(openRow(page).getByRole('button', { name: /^Due Dec 11\b/ })).toBeVisible();
});
