import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

/** §19 the first-run tour's coach mark: a dialog named by its stop's title. */
export const tour = (page: Page): Locator => page.locator('[role="dialog"][data-stop]');

export const tourButton = (page: Page, name: string): Locator => tour(page).getByRole('button', { name, exact: true });

/** Waits for the coach mark to settle on a stop. */
export async function atStop(page: Page, stop: string, title?: string | RegExp): Promise<void> {
  await expect(tour(page)).toHaveAttribute('data-stop', stop);
  if (title) await expect(tour(page)).toHaveAccessibleName(title);
}

/** Welcome → Sync → the bridge's stop: the install stop without a bridge, its tracker stop with one. */
export async function toBridgeStop(page: Page): Promise<void> {
  await tourButton(page, 'Start').click();
  await atStop(page, 'sync');
  await tourButton(page, 'Next').click();
  await expect(tour(page)).toHaveAttribute('data-stop', /^(bridge|tracker)$/);
}
