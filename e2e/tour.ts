import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

/** §19 the first-run tour's coach mark: a dialog named by its stop's title. */
export const tour = (page: Page): Locator => page.locator('[role="dialog"][data-stop]');

/**
 * A button in the coach mark once it has settled (`data-moving` covers the content swap and the glide). Under the test
 * clock the glide advances in timer steps, so it can look still for two frames mid-way; a press then lands where the
 * button was, on the blocker.
 * To assert a button is absent, use `tour(page).getByRole(…)`: this one also matches nothing while the box moves.
 */
export const tourButton = (page: Page, name: string): Locator =>
  page.locator('[role="dialog"][data-stop]:not([data-moving])').getByRole('button', { name, exact: true });

/** Waits for the coach mark to settle on a stop. */
export async function atStop(page: Page, stop: string, title?: string | RegExp): Promise<void> {
  await expect(tour(page)).toHaveAttribute('data-stop', stop);
  if (title) await expect(tour(page)).toHaveAccessibleName(title);
  await expect(tour(page)).not.toHaveAttribute('data-moving');
}

/** §19.1 the welcome board's field, where a first run starts typing. */
export const welcomeField = (page: Page): Locator => page.getByRole('textbox', { name: 'Name your first project' });

/** A first run opens the tour from the welcome board's Take the tour, which starts at Sync (its Welcome is the board). */
export async function startTour(page: Page): Promise<void> {
  await page.getByRole('main', { name: 'Board' }).getByRole('button', { name: 'Take the tour' }).click();
  await atStop(page, 'sync', 'Sync to your own GitHub');
}

/**
 * On to the bridge's stop: the install stop without a bridge, its tracker stop with one. From the welcome board
 * through Take the tour, or from the tour's Welcome stop (Run setup again).
 */
export async function toBridgeStop(page: Page): Promise<void> {
  if ((await tour(page).count()) === 0) await startTour(page);
  else await tourButton(page, 'Start').click();
  await atStop(page, 'sync');
  await tourButton(page, 'Next').click();
  await expect(tour(page)).toHaveAttribute('data-stop', /^(bridge|tracker)$/);
}
