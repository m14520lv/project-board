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
}
