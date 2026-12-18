import type { BrowserContext, Page } from '@playwright/test';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { FakeBridge } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';
import { atStop, startTour, tour, tourButton } from './tour';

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

    test('one recommended path, then Safari’s Dock app in one line, why sync comes first, and it stays dismissed', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page, 'dock');
      const section = settings(page).getByRole('region', { name: 'Use it as a Mac app' });
      await expect(section).toBeVisible();
      // In Basics (§9.1), after Sync, Backup, and Appearance.
      await expect(settings(page).getByRole('group', { name: 'Basics' }).getByRole('region', { name: 'Use it as a Mac app' })).toBeVisible();
      // One way to get the Dock app, in this browser's words, and no list of steps or second browser.
      await expect(section.locator('[data-dock-line]')).toHaveText('Or, without a download: in Safari, choose File → Add to Dock…');
      await expect(section.getByRole('listitem')).toHaveCount(0);
      await expect(section.getByText(/Chrome or Edge/)).toHaveCount(0);
      await expect(section.getByText('Turn on sync first: either app keeps its own storage, so without sync it opens with an empty board.')).toBeVisible();
      await section.scrollIntoViewIfNeeded();
      await expectNoSeriousA11yViolations(page);

      await section.getByRole('button', { name: 'Don’t show again' }).click();
      await expect(nudge(page)).toHaveCount(0);
      await page.reload();
      await openSettings(page, 'dock');
      await expect(settings(page).getByRole('heading', { name: 'Sync', exact: true })).toBeVisible();
      await expect(nudge(page)).toHaveCount(0);
    });

    test('recommends the Mac app download, with the one macOS step (D-172)', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page, 'dock');
      const section = settings(page).getByRole('region', { name: 'Use it as a Mac app' });
      await expect(section.getByText('Its own window, Dock icon, and menus, in a small download.')).toBeVisible();
      const link = section.getByRole('link', { name: 'Get the Mac app' });
      await expect(link).toBeVisible();
      // The download is the section's only button-styled control besides Don't show again.
      await expect(section.locator('[data-mac-app-download]')).toHaveCount(1);
      // Off GitHub Pages (here, the local preview) it points at the upstream repo's newest release.
      await expect(link).toHaveAttribute('href', 'https://github.com/m14520lv/project-board/releases/latest/download/Project-Board-mac.zip');
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /noopener/);
      await expect(section.getByText('macOS asks once, since it isn’t signed by Apple yet: open it, then click Open Anyway in System Settings → Privacy & Security.')).toBeVisible();
      // Gray by default: the option's words step down the ramp; only the button's label is ink.
      const colors = await section.evaluate((el) => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--text-3)';
        el.append(probe);
        const text3 = getComputedStyle(probe).color;
        probe.remove();
        const later = [...el.querySelectorAll('p')].find((p) => p.textContent?.startsWith('macOS asks once'))!;
        const line = el.querySelector('[data-dock-line]')!;
        return { later: getComputedStyle(later).color, line: getComputedStyle(line).color, text3 };
      });
      expect(colors.later).toBe(colors.text3);
      expect(colors.line).toBe(colors.text3);
      await section.scrollIntoViewIfNeeded();
      await expectNoSeriousA11yViolations(page);
    });

    test('never inside the Dock app itself', async ({ page, context }) => {
      await standalone(context);
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page, 'dock');
      await expect(settings(page).getByRole('heading', { name: 'Sync', exact: true })).toBeVisible();
      await expect(nudge(page)).toHaveCount(0);
    });

    test('never on the demo board', async ({ page }) => {
      await openBoard(page);
      await openSettings(page, 'dock');
      await expect(settings(page).getByRole('heading', { name: 'Sync', exact: true })).toBeVisible();
      await expect(nudge(page)).toHaveCount(0);
    });
  });

  test.describe('Chrome on a Mac', () => {
    test.use({ userAgent: MAC_CHROME });

    test('the one Dock line is Chrome’s Install', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page, 'dock');
      const section = settings(page).getByRole('region', { name: 'Use it as a Mac app' });
      await expect(section.locator('[data-dock-line]')).toHaveText(
        'Or, without a download: in Chrome or Edge, click the install icon at the right of the address bar.',
      );
    });
  });

  test.describe('inside the Mac app (D-172)', () => {
    test.use({ userAgent: MAC_APP });

    test('no nudge: it is the Mac app', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page, 'dock');
      await expect(settings(page).getByRole('heading', { name: 'Sync', exact: true })).toBeVisible();
      await expect(nudge(page)).toHaveCount(0);
    });
  });

  test.describe('Firefox on a Mac', () => {
    test.use({ userAgent: MAC_FIREFOX });

    test('Firefox has no Dock app of its own, so the Mac app comes first and Safari’s way follows', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page, 'dock');
      const section = settings(page).getByRole('region', { name: 'Use it as a Mac app' });
      await expect(section.getByRole('link', { name: 'Get the Mac app' })).toBeVisible();
      await expect(section.locator('[data-dock-line]')).toHaveText('Or, without a download: open this page in Safari and choose File → Add to Dock…');
    });
  });

  test.describe('not a Mac', () => {
    test.use({ userAgent: WINDOWS_CHROME });

    test('no nudge on Windows', async ({ page }) => {
      await openBoard(page, '');
      await importBoard(page, local);
      await openSettings(page, 'dock');
      await expect(settings(page).getByRole('heading', { name: 'Sync', exact: true })).toBeVisible();
      await expect(nudge(page)).toHaveCount(0);
    });
  });
});

test.describe('the first-open sheet (§19.6)', () => {
  test.use({ userAgent: MAC_SAFARI });

  const sheet = (page: Page) => page.getByRole('dialog', { name: 'Open the Mac app the first time' });

  /** Get the Mac app opens GitHub's download in a tab of its own; here GitHub answers with nothing. */
  async function getTheApp(page: Page, context: BrowserContext) {
    const asked: string[] = [];
    // Only the download's tab: axe opens pages of its own in this context.
    context.on('page', (tab) => void tab.opener().then((from) => (from === page ? tab.close() : undefined)).catch(() => undefined));
    await context.route('https://github.com/**', (r) => {
      asked.push(r.request().url());
      return r.fulfill({ status: 204 });
    });
    await openBoard(page, '');
    await importBoard(page, local);
    await openSettings(page, 'dock');
    const link = settings(page).getByRole('link', { name: 'Get the Mac app' });
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect.poll(() => asked).toEqual(['https://github.com/m14520lv/project-board/releases/latest/download/Project-Board-mac.zip']);
    await expect(sheet(page)).toBeVisible();
    return link;
  }

  test('starts the download and shows the three steps, with the drawings, the Settings link, and why', async ({ page, context }) => {
    await getTheApp(page, context);
    const d = sheet(page);
    await expect(d).toHaveAccessibleDescription('The app isn’t signed by Apple yet, so macOS asks once.');
    const steps = d.getByRole('listitem');
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toContainText('When macOS says “Not Opened”, click Done, not Move to Trash.');
    await expect(steps.nth(1)).toContainText('Open System Settings → Privacy & Security, scroll down to Security, and click Open Anyway next to Project Board.');
    await expect(steps.nth(2)).toContainText('Open Project Board again and click Open Anyway to confirm. From then on it opens like any other app.');
    // Drawings, not screenshots: each is one image to assistive tech, and the button to click is the highlighted one.
    await expect(d.getByRole('img', { name: 'The macOS message “Project Board” Not Opened, with Done highlighted' })).toBeVisible();
    await expect(d.locator('[data-on]').first()).toHaveText('Done');
    await expect(d.getByRole('img', { name: /Open Anyway highlighted/ })).toHaveCount(2);
    const privacy = d.getByRole('link', { name: 'Open Privacy & Security' });
    await expect(privacy).toHaveAttribute('href', 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension');
    await expect(privacy).not.toHaveAttribute('target', /.+/);
    await expect(d.getByText('If nothing opens, choose Apple menu → System Settings, then Privacy & Security.')).toBeVisible();
    await expect(d.getByText('On macOS 14 or earlier: Control-click Project Board in Applications, choose Open, then click Open.')).toBeVisible();
    await expect(d.getByRole('link', { name: 'Download again' })).toHaveAttribute('href', /\/releases\/latest\/download\/Project-Board-mac\.zip$/);
    await expect(d.getByRole('button', { name: 'Close' })).toBeFocused();

    // A solid card, not glass; gray words, with only the bold button names in ink.
    const look = await d.evaluate((el) => {
      const card = el.querySelector('h2')!.closest('div')!.parentElement!;
      const probe = document.createElement('span');
      el.append(probe);
      probe.style.color = 'var(--text-3)';
      const text3 = getComputedStyle(probe).color;
      probe.style.backgroundColor = 'var(--surface)';
      const surface = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const why = el.querySelector('[id$="-why"]')!;
      return { bg: getComputedStyle(card).backgroundColor, blur: getComputedStyle(card).backdropFilter, surface, why: getComputedStyle(why).color, text3 };
    });
    expect(look.bg).toBe(look.surface);
    expect(look.blur === 'none' || look.blur === '').toBe(true);
    expect(look.why).toBe(look.text3);
    await expectNoSeriousA11yViolations(page);
  });

  test('Esc closes only the sheet, Settings stays, and focus goes back to the link; Tab stays inside', async ({ page, context }) => {
    const link = await getTheApp(page, context);
    const d = sheet(page);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      expect(await d.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(d).toHaveCount(0);
    await expect(settings(page)).toBeVisible();
    await expect(link).toBeFocused();
  });

  test('Got it and the scrim close it', async ({ page, context }) => {
    await getTheApp(page, context);
    await sheet(page).getByRole('button', { name: 'Got it' }).click();
    await expect(sheet(page)).toHaveCount(0);
    await settings(page).getByRole('link', { name: 'Get the Mac app' }).click();
    await expect(sheet(page)).toBeVisible();
    await page.mouse.click(8, 8);
    await expect(sheet(page)).toHaveCount(0);
    await expect(settings(page)).toBeVisible();
  });

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('the card fades without moving or scaling', async ({ page, context }) => {
      await getTheApp(page, context);
      const transform = await sheet(page).evaluate((el) => getComputedStyle(el.querySelector('h2')!.closest('div')!.parentElement!).transform);
      expect(transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)').toBe(true);
    });
  });

  test.describe('dark', () => {
    test.use({ colorScheme: 'dark' });

    test('no serious axe violations', async ({ page, context }) => {
      await getTheApp(page, context);
      await expectNoSeriousA11yViolations(page);
    });
  });
});

test.describe('the nudge on the tour’s last stop (D-169)', () => {
  test.use({ setupSeen: false, userAgent: MAC_SAFARI });

  test('shows on Done with a close button, and not in the Dock app', async ({ page }) => {
    await openBoard(page, '');
    await startTour(page);
    for (let i = 0; i < 12; i++) {
      if ((await tour(page).getAttribute('data-stop')) === 'done') break;
      await tourButton(page, 'Next').click();
    }
    await atStop(page, 'done');
    const card = tour(page).getByRole('group', { name: 'Use it as a Mac app' });
    await expect(card).toBeVisible();
    await expect(card.getByRole('link', { name: 'Get the Mac app' })).toHaveAttribute('href', /\/releases\/latest\/download\/Project-Board-mac\.zip$/);
    await expect(card.locator('[data-dock-line]')).toHaveText('Or, without a download: in Safari, choose File → Add to Dock…');
    await expectNoSeriousA11yViolations(page);
    await card.getByRole('button', { name: 'Hide Use it as a Mac app' }).click();
    await expect(nudge(page)).toHaveCount(0);
    await expect(tourButton(page, 'Done')).toBeVisible();
  });

  test.describe('inside the Mac app (D-172)', () => {
    test.use({ userAgent: `${MAC_SAFARI} ProjectBoardMac/1.0.0` });

    test('the Done stop has no nudge', async ({ page }) => {
      await openBoard(page, '');
      await startTour(page);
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
    await openSettings(page, 'tracker');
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
