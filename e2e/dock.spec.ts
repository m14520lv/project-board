import type { BrowserContext, Page } from '@playwright/test';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { FakeBridge } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';
import { atStop, tour, tourButton } from './tour';

/** §19.6 Use it as a Mac app (D-169): the manifest and icons, the nudge, and pairing inside the Dock app. */

const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const MAC_FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0';
const MAC_APP = `${MAC_SAFARI} ProjectBoardMac/1.0.0`;
const WINDOWS_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const nudge = (page: Page) => page.locator('[data-dock-nudge]');
const local = boardOf([project('p1', 'Website refresh', [item('a', 'Draft the landing copy')])]);

/** Like a window opened from the Dock: `display-mode: standalone` matches. Playwright can't emulate it directly. */
async function standalone(context: BrowserContext) {
  await context.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => {
      if (!/display-mode:\s*standalone/.test(query)) return real(query);
      const none = () => undefined;
      return { matches: true, media: query, onchange: null, addEventListener: none, removeEventListener: none, addListener: none, removeListener: none, dispatchEvent: () => false };
    };
  });
}

/** PNG width and height, from its IHDR chunk. */
const pngSize = (b: Buffer) => ({ width: b.readUInt32BE(16), height: b.readUInt32BE(20), colorType: b[25] });

test.describe('manifest and icons (D-169)', () => {
  test('installable: the manifest is valid, relative to the base path, and its icons exist at their sizes', async ({ page }) => {
    await openBoard(page, '');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(href).toBe('./manifest.webmanifest');
    const manifestUrl = new URL(href!, page.url());
    const res = await page.request.get(manifestUrl.href);
    expect(res.status()).toBe(200);
    const m = (await res.json()) as {
      id: string;
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      background_color: string;
      theme_color: string;
      icons: { src: string; sizes: string; type: string; purpose: string }[];
    };
    expect(m).toMatchObject({ id: './', name: 'Project Board', short_name: 'Projects', start_url: './', scope: './', display: 'standalone' });
    // Relative, so a fork's BASE_PATH works with no edits: they resolve to the folder the app is served from.
    expect(new URL(m.start_url, manifestUrl).pathname).toBe(new URL('./', page.url()).pathname);

    const bg = await page.evaluate(() => {
      document.documentElement.style.colorScheme = 'light';
      const v = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase();
      document.documentElement.style.colorScheme = '';
      return v;
    });
    expect(m.background_color).toBe(bg);
    expect(m.theme_color).toBe(bg);

    for (const purpose of ['any', 'maskable']) {
      for (const size of [192, 512]) expect(m.icons.some((i) => i.purpose === purpose && i.sizes === `${size}x${size}` && i.type === 'image/png')).toBe(true);
    }
    for (const icon of m.icons) {
      const r = await page.request.get(new URL(icon.src, manifestUrl).href);
      expect(r.status(), icon.src).toBe(200);
      expect(r.headers()['content-type']).toContain(icon.type === 'image/svg+xml' ? 'svg' : 'png');
      if (icon.type !== 'image/png') continue;
      const { width, height } = pngSize(await r.body());
      expect(`${width}x${height}`, icon.src).toBe(icon.sizes);
    }

    const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    const t = pngSize(await (await page.request.get(new URL(touch!, page.url()).href)).body());
    // 180 px and opaque (RGB, no alpha): Safari shows transparency as black.
    expect(t).toEqual({ width: 180, height: 180, colorType: 2 });
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'Project Board');
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
    await expect(page.locator('meta[name="theme-color"]')).toHaveCount(2);
  });
});

test.describe('the nudge in Settings (D-169)', () => {
  test.describe('Safari on a Mac', () => {
    test.use({ userAgent: MAC_SAFARI });

    test('shows Safari’s steps first, why sync comes first, and stays dismissed', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page);
      const section = settings(page).getByRole('region', { name: 'Use it as a Mac app' });
      await expect(section).toBeVisible();
      await expect(section.getByText('Dock app, built into Safari', { exact: true })).toBeVisible();
      await expect(section.getByRole('listitem').first()).toHaveText('Choose File → Add to Dock…');
      await expect(section.getByText(/In Chrome or Edge:/)).toBeVisible();
      await expect(section.getByText('Either one keeps its own storage, separate from this browser.', { exact: false })).toBeVisible();
      await expect(section.getByText('Without sync, either app opens with an empty board. Turn it on first.')).toBeVisible();
      await section.scrollIntoViewIfNeeded();
      await expectNoSeriousA11yViolations(page);

      await section.getByRole('button', { name: 'Don’t show again' }).click();
      await expect(nudge(page)).toHaveCount(0);
      await page.reload();
      await openSettings(page);
      await expect(settings(page).getByRole('heading', { name: 'Sync', exact: true })).toBeVisible();
      await expect(nudge(page)).toHaveCount(0);
    });

    test('offers the Mac app download first, says how it differs from the Dock app, and the one macOS step (D-172)', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page);
      const section = settings(page).getByRole('region', { name: 'Use it as a Mac app' });
      await expect(
        section.getByText('Two ways to give Project Board its own window and Dock icon: the Mac app is a small download with its own menus; the Dock app is built into Safari.'),
      ).toBeVisible();
      await expect(section.getByText('Mac app', { exact: true })).toBeVisible();
      const link = section.getByRole('link', { name: 'Get the Mac app' });
      await expect(link).toBeVisible();
      // Off GitHub Pages (here, the local preview) it points at the upstream repo's newest release.
      await expect(link).toHaveAttribute('href', 'https://github.com/m14520lv/project-board/releases/latest/download/Project-Board-mac.zip');
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /noopener/);
      await expect(section.getByText('macOS asks once, since it isn’t from the App Store: open it, then click Open Anyway in System Settings → Privacy & Security.')).toBeVisible();
      // Gray by default: the option's words step down the ramp; only the button's label is ink.
      const colors = await section.evaluate((el) => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--text-3)';
        el.append(probe);
        const text3 = getComputedStyle(probe).color;
        probe.remove();
        const later = [...el.querySelectorAll('p')].find((p) => p.textContent?.startsWith('macOS asks once'))!;
        return { later: getComputedStyle(later).color, text3 };
      });
      expect(colors.later).toBe(colors.text3);
      await section.scrollIntoViewIfNeeded();
      await expectNoSeriousA11yViolations(page);
    });

    test('never inside the Dock app itself', async ({ page, context }) => {
      await standalone(context);
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page);
      await expect(settings(page).getByRole('heading', { name: 'Sync', exact: true })).toBeVisible();
      await expect(nudge(page)).toHaveCount(0);
    });

    test('never on the demo board', async ({ page }) => {
      await openBoard(page);
      await openSettings(page);
      await expect(settings(page).getByRole('heading', { name: 'Sync', exact: true })).toBeVisible();
      await expect(nudge(page)).toHaveCount(0);
    });
  });

  test.describe('Chrome on a Mac', () => {
    test.use({ userAgent: MAC_CHROME });

    test('leads with Chrome’s Install', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page);
      const section = settings(page).getByRole('region', { name: 'Use it as a Mac app' });
      await expect(section.getByText('Dock app, built into Chrome or Edge', { exact: true })).toBeVisible();
      await expect(section.getByRole('listitem').last()).toHaveText('Click Install.');
      await expect(section.getByText(/In Safari: Choose File → Add to Dock…/)).toBeVisible();
    });
  });

  test.describe('inside the Mac app (D-172)', () => {
    test.use({ userAgent: MAC_APP });

    test('no nudge: it is the Mac app', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page);
      await expect(settings(page).getByRole('heading', { name: 'Sync', exact: true })).toBeVisible();
      await expect(nudge(page)).toHaveCount(0);
    });
  });

  test.describe('Firefox on a Mac', () => {
    test.use({ userAgent: MAC_FIREFOX });

    test('Firefox has no Dock app of its own, so the Mac app comes first and Safari’s way follows', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page);
      const section = settings(page).getByRole('region', { name: 'Use it as a Mac app' });
      await expect(section.getByRole('link', { name: 'Get the Mac app' })).toBeVisible();
      await expect(section.getByText('Dock app, built into Safari', { exact: true })).toBeVisible();
      await expect(section.getByRole('listitem').first()).toHaveText('Open this page in Safari, then choose File → Add to Dock…');
    });
  });

  test.describe('not a Mac', () => {
    test.use({ userAgent: WINDOWS_CHROME });

    test('no nudge on Windows', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page);
      await expect(settings(page).getByRole('heading', { name: 'Sync', exact: true })).toBeVisible();
      await expect(nudge(page)).toHaveCount(0);
    });
  });
});

test.describe('the nudge on the tour’s last stop (D-169)', () => {
  test.use({ setupSeen: false, userAgent: MAC_SAFARI });

  test('shows on Done with a close button, and not in the Dock app', async ({ page }) => {
    await openBoard(page, '');
    await tourButton(page, 'Start').click();
    for (let i = 0; i < 12; i++) {
      if ((await tour(page).getAttribute('data-stop')) === 'done') break;
      await tourButton(page, 'Next').click();
    }
    await atStop(page, 'done');
    const card = tour(page).getByRole('group', { name: 'Use it as a Mac app' });
    await expect(card).toBeVisible();
    await expect(card.getByRole('link', { name: 'Get the Mac app' })).toHaveAttribute('href', /\/releases\/latest\/download\/Project-Board-mac\.zip$/);
    await expect(card.getByText('Dock app, built into Safari', { exact: true })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await card.getByRole('button', { name: 'Hide Use it as a Mac app' }).click();
    await expect(nudge(page)).toHaveCount(0);
    await expect(tourButton(page, 'Done')).toBeVisible();
  });

  test.describe('inside the Mac app (D-172)', () => {
    test.use({ userAgent: `${MAC_SAFARI} ProjectBoardMac/1.0.0` });

    test('the Done stop has no nudge', async ({ page }) => {
      await openBoard(page, '');
      await tourButton(page, 'Start').click();
      for (let i = 0; i < 12; i++) {
        if ((await tour(page).getAttribute('data-stop')) === 'done') break;
        await tourButton(page, 'Next').click();
      }
      await atStop(page, 'done');
      await expect(tourButton(page, 'Done')).toBeVisible();
      await expect(nudge(page)).toHaveCount(0);
    });
  });
});

test.describe('pairing inside the Dock app (D-169)', () => {
  test.use({ userAgent: MAC_SAFARI });

  test('the Allow page opens straight to its address, and the hint says it opens in the browser', async ({ page, context }) => {
    await standalone(context);
    const bridge = await FakeBridge.install(page, { paired: false });
    await openBoard(page, '');
    await importBoard(page, local);
    await openSettings(page);
    await expect.poll(() => bridge.log.filter((l) => l.path === '/health').length).toBeGreaterThan(0);
    const popupPromise = context.waitForEvent('page');
    await settings(page).getByRole('button', { name: /^Connect / }).click();
    const popup = await popupPromise;
    await expect(popup.getByRole('heading', { name: /^Allow Project Board/ })).toBeVisible();
    await expect(settings(page).getByText('The Allow page opens in your browser. Click Allow there, then come back to this window.', { exact: false })).toBeVisible();
    // A Dock app's window has no opener link back; claiming connects anyway.
    await popup.evaluate(() => {
      window.opener = null;
    });
    await popup.getByRole('button', { name: 'Allow' }).click();
    await expect(settings(page).getByText(/Bridge: Connected/)).toBeVisible();
  });
});
