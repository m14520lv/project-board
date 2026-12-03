import { expect, openBoard, test } from './fixtures';

const viewports = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
] as const;

for (const scheme of ['light', 'dark'] as const) {
  for (const vp of viewports) {
    test(`demo board ${scheme} ${vp.name} @visual`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openBoard(page);
      await expect(page).toHaveScreenshot(`board-${scheme}-${vp.name}.png`, { fullPage: true });
    });
  }

  test(`card menu ${scheme} 1440 @visual`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await openBoard(page);
    await page.getByRole('button', { name: 'More for Spring launch' }).click();
    // Motion drives the fade in JS, so wait for the end state rather than for CSS animations.
    await expect(page.getByRole('menu', { name: 'Spring launch options' })).toHaveCSS('opacity', '1');
    await expect(page).toHaveScreenshot(`card-menu-${scheme}-1440.png`);
  });

  test(`status history ${scheme} 1440 @visual`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await openBoard(page);
    await page.getByRole('button', { name: 'Status history for Spring launch' }).click();
    await expect(page.getByRole('dialog', { name: 'Status history for Spring launch' })).toHaveCSS('opacity', '1');
    await expect(page).toHaveScreenshot(`status-history-${scheme}-1440.png`);
  });
}
