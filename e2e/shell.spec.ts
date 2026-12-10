import { openSettings } from './boards';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';

test.describe('board shell (M0)', () => {
  test('renders header, empty board, and the Today rail', async ({ page }) => {
    await openBoard(page, '');

    const header = page.getByRole('banner');
    await expect(header.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Search' })).toBeVisible();
    await expect(header.getByRole('button', { name: 'New project' })).toBeVisible();
    await expect(header.getByRole('button', { name: /^Sync status:/ })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Settings' })).toBeVisible();

    await expect(page.getByRole('main', { name: 'Board' }).getByText('No projects yet')).toBeVisible();

    const rail = page.getByRole('complementary', { name: 'Today' });
    await expect(rail.getByRole('heading', { name: 'Today' })).toBeVisible();
    await expect(rail.getByText('Wed, Dec 2')).toBeVisible();
    await expect(rail.getByText(/Nothing planned yet/)).toBeVisible();
  });

  test('panels still animate in after a reload long after the clock was installed (D-134)', async ({ page }) => {
    await openBoard(page, '');
    // On a slow runner the gap between installing the clock and a reload grows past the expect timeout.
    await page.clock.fastForward(8_000);
    await page.reload();
    await expect(page.getByText('No projects yet')).toBeVisible();
    await openSettings(page);
  });

  test('ships the strict CSP in the production build', async ({ page }) => {
    await openBoard(page);
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    expect(csp).toBe(
      "default-src 'self'; connect-src 'self' https://api.github.com https://127.0.0.1:47322 http://127.0.0.1:47321; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'",
    );
  });

  test('uses the system font, and only downloads Inter where the Apple font is missing', async ({ page }) => {
    const fontRequests: string[] = [];
    page.on('request', (req) => {
      if (req.resourceType() === 'font') fontRequests.push(req.url());
    });
    await openBoard(page);
    await page.waitForLoadState('networkidle');

    // Chromium serializes BlinkMacSystemFont as "system-ui", so compare family names loosely.
    const families = await page.evaluate(() =>
      getComputedStyle(document.body)
        .fontFamily.split(',')
        .map((f) => f.trim().replace(/"/g, '')),
    );
    expect(families[0]).toBe('-apple-system');
    expect(families.indexOf('Inter')).toBeGreaterThan(families.indexOf('SF Pro Display'));
    expect(families.some((f) => /serif/i.test(f) && f !== 'sans-serif')).toBe(false);

    if (process.platform === 'darwin') {
      expect(fontRequests, 'no web fonts on Apple platforms').toEqual([]);
    } else {
      expect(fontRequests.length).toBeGreaterThan(0);
      for (const url of fontRequests) expect(url).toMatch(/\/assets\/inter-latin(-ext)?-wght-normal-[\w-]+\.woff2$/);
    }
    for (const url of fontRequests) expect(new URL(url).origin).toBe(new URL(page.url()).origin);
  });

  test('self-hosts the Inter fallback under the CSP', async ({ page }) => {
    await openBoard(page);
    const faces = await page.evaluate(async () => {
      const loaded = await document.fonts.load('600 15px Inter');
      return loaded.map((f) => ({ family: f.family, status: f.status }));
    });
    expect(faces.length).toBeGreaterThan(0);
    for (const f of faces) expect(f).toEqual({ family: 'Inter', status: 'loaded' });
  });

  test('sync dot explains its state in a tooltip on keyboard focus', async ({ page }) => {
    await openBoard(page);
    const dot = page.getByRole('button', { name: /^Sync status:/ });
    // WebKit on macOS skips buttons on Tab by default, so move focus programmatically after a keypress (keyboard modality).
    await page.keyboard.press('Shift');
    await dot.focus();
    await expect(dot).toBeFocused();
    await expect(page.locator('[class*="bubble"]')).toHaveText('Saved on this device · Sync is off');
    await expect(dot).toHaveAccessibleDescription('Saved on this device · Sync is off');
  });

  test('has no serious accessibility violations in light mode', async ({ page }) => {
    await openBoard(page);
    await expectNoSeriousA11yViolations(page);
  });

  test('has no serious accessibility violations in dark mode', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openBoard(page);
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(28, 27, 25)');
    await expectNoSeriousA11yViolations(page);
  });
});

test.describe('mobile shell (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('switches between Board and Today with the bottom tabs', async ({ page }) => {
    await openBoard(page);
    const tabs = page.getByRole('tablist', { name: 'View' });
    const board = page.getByRole('main', { name: 'Board' });
    const rail = page.getByRole('complementary', { name: 'Today' });

    await expect(tabs.getByRole('tab', { name: 'Board' })).toHaveAttribute('aria-selected', 'true');
    await expect(board).toBeVisible();
    await expect(rail).toBeHidden();

    await tabs.getByRole('tab', { name: 'Today' }).click();
    await expect(rail).toBeVisible();
    await expect(board).toBeHidden();

    await tabs.getByRole('tab', { name: 'Today' }).press('ArrowLeft');
    await expect(tabs.getByRole('tab', { name: 'Board' })).toBeFocused();
    await expect(board).toBeVisible();
  });

  test('has no serious accessibility violations', async ({ page }) => {
    await openBoard(page);
    await expectNoSeriousA11yViolations(page);
  });
});
