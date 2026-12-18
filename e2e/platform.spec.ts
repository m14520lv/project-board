import type { Page } from '@playwright/test';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { expect, expectNoSeriousA11yViolations, openBoard, settle, test } from './fixtures';
import { atStop, toBridgeStop, tour, tourButton } from './tour';

/** §17.5 the bridge needs a Mac (D-166): what each kind of device says, and that only a Mac ever asks for a bridge. */
test.use({ setupSeen: false });

const MAC_ONLY = 'Needs a Mac. Windows isn’t supported yet.';
const FROM_YOUR_MAC = 'Connect from your Mac; this device shows the last synced data.';
/** On a Mac before any bridge answers, the Mac and the company network in the one line (D-163, D-166). */
const ON_A_MAC = 'Needs a Mac, and maybe your company network (VPN). Windows isn’t supported yet.';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const section = (page: Page, name: string) => settings(page).locator(`[data-settings-section="${name}"]`);
const requirement = (scope: ReturnType<Page['locator']>) => scope.locator('[data-bridge-requirement]');

/** Every request this page makes to either bridge port. */
function bridgeRequests(page: Page): string[] {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (/^https?:\/\/127\.0\.0\.1:4732[12]\//.test(r.url())) asked.push(r.url());
  });
  return asked;
}

async function skipTour(page: Page) {
  await tourButton(page, 'Skip tour').click();
  await expect(tour(page)).toHaveCount(0);
}

test.describe('on Windows', () => {
  test.use({ uaPlatform: 'Windows' });

  test('the tour and Settings say it needs a Mac, with no install steps, and never ask for a bridge', async ({ page }) => {
    const asked = bridgeRequests(page);
    await openBoard(page, '');
    await toBridgeStop(page);
    await atStop(page, 'bridge', 'Optional: the bridge');
    await expect(requirement(tour(page))).toHaveText(MAC_ONLY);
    await expect(requirement(tour(page)).locator('svg')).toHaveCount(1);
    await expect(tour(page).locator('code')).toHaveCount(0);
    await expect(tour(page).getByText(/^Bridge: /)).toHaveCount(0);
    await expect(tour(page).getByRole('button', { name: 'Check again', exact: true })).toHaveCount(0);
    await settle(page, 30);
    await expectNoSeriousA11yViolations(page);
    await skipTour(page);

    await openSettings(page, 'tracker', 'assist');
    const tracker = section(page, 'tracker');
    await expect(requirement(tracker)).toHaveText(MAC_ONLY);
    await expect(tracker.getByRole('button', { name: /^Connect / })).toHaveCount(0);
    await expect(tracker.getByText(/^Bridge: /)).toHaveCount(0);

    // Each switch says it, so the section itself doesn't add a fourth.
    const assist = section(page, 'assist');
    await expect(requirement(assist)).toHaveCount(0);
    // AI and the calendar are on by default and stay clickable, so they can be turned off; chat is off, so it can't be
    // turned on here. All three say why.
    for (const [name, on] of [
      [/^AI capture/, true],
      [/^Work calendar/, true],
      [/^Chat to-dos/, false],
    ] as const) {
      const toggle = assist.getByRole('checkbox', { name });
      await expect(toggle).toBeChecked({ checked: on });
      await expect(toggle).toBeEnabled({ enabled: on });
      await expect(assist.locator('label').filter({ has: page.getByRole('checkbox', { name }) })).toContainText(MAC_ONLY);
    }
    // Gray, like every hint: never the alert or warning color.
    const colors = await requirement(tracker).evaluate((el) => {
      const css = getComputedStyle(document.documentElement);
      const probe = (v: string) => {
        const p = document.createElement('span');
        p.style.color = css.getPropertyValue(v);
        document.body.append(p);
        const c = getComputedStyle(p).color;
        p.remove();
        return c;
      };
      return { text: getComputedStyle(el).color, gray: probe('--text-3') };
    });
    expect(colors.text).toBe(colors.gray);
    await expectNoSeriousA11yViolations(page);
    expect(asked).toEqual([]);
  });
});

test.describe('on Windows, with a board a Mac set up', () => {
  test.use({ uaPlatform: 'Windows', setupSeen: true });

  test('a switch the Mac turned on stays on, and can be turned off here', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, boardOf([project('p1', 'Pricing', [item('i1', 'Draft the deck')])], { ai: true, setupDone: true }));
    await openSettings(page, 'tracker', 'assist');
    const ai = section(page, 'assist').getByRole('checkbox', { name: /^AI capture/ });
    await expect(ai).toBeChecked();
    await expect(ai).toBeEnabled();
    await expect(section(page, 'assist').locator('label').filter({ has: page.getByRole('checkbox', { name: /^AI capture/ }) })).toContainText(MAC_ONLY);
    await ai.uncheck();
    await expect(ai).toBeDisabled();
  });
});

test.describe('on an iPhone', () => {
  test.use({ uaPlatform: null, userAgent: IPHONE, viewport: { width: 390, height: 844 }, hasTouch: true });

  test('it says to connect from the Mac, and never asks for a bridge', async ({ page }) => {
    const asked = bridgeRequests(page);
    await openBoard(page, '');
    await toBridgeStop(page);
    await atStop(page, 'bridge');
    await expect(requirement(tour(page))).toHaveText(FROM_YOUR_MAC);
    await expect(tour(page).locator('code')).toHaveCount(0);
    await settle(page, 30);
    await expectNoSeriousA11yViolations(page);
    await skipTour(page);

    await openSettings(page, 'tracker', 'assist');
    await expect(requirement(section(page, 'tracker'))).toHaveText(FROM_YOUR_MAC);
    await expect(section(page, 'tracker').getByRole('button', { name: /^Connect / })).toHaveCount(0);
    await expect(section(page, 'assist').getByRole('checkbox', { name: /^Chat to-dos/ })).toBeDisabled();
    await expectNoSeriousA11yViolations(page);
    expect(asked).toEqual([]);
  });
});

test.describe('on a Mac', () => {
  test('the requirement shows beside the install steps, which start with the installer', async ({ page }) => {
    await openBoard(page, '');
    await toBridgeStop(page);
    await atStop(page, 'bridge');
    await expect(requirement(tour(page))).toHaveText(ON_A_MAC);
    await expect(tour(page).getByText('Bridge: Not found on this Mac')).toBeVisible();
    await expect(
      tour(page).getByText(/double-click the installer from whoever shared the bridge with you\. It opens a setup page that walks you through each step/),
    ).toBeVisible();
    const origin = new URL(page.url()).origin;
    await expect(tour(page).locator('code')).toHaveText(`npm run bridge:install -- --origin ${origin}`);
    await expect(tourButton(page, 'Check again')).toBeVisible();
    await skipTour(page);

    await openSettings(page, 'tracker', 'assist');
    await expect(requirement(section(page, 'tracker'))).toHaveText(ON_A_MAC);
    await expect(section(page, 'tracker').getByRole('button', { name: /^Connect / })).toBeVisible();
    await expect(section(page, 'assist').getByRole('checkbox', { name: /^AI capture/ })).toBeEnabled();
    // §9.1: said once for everything in Connections, beside the Connect button, where you act on it.
    await expect(requirement(section(page, 'assist'))).toHaveCount(0);
    await expect(requirement(settings(page))).toHaveCount(1);
    await expect(settings(page).getByRole('group', { name: 'Connections' }).getByText('Optional. They run through a small bridge on your Mac.')).toBeVisible();
    const order = await section(page, 'tracker').evaluate((el) => {
      const line = el.querySelector('[data-bridge-requirement]')!;
      const connect = [...el.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Connect'))!;
      return line.compareDocumentPosition(connect) & Node.DOCUMENT_POSITION_FOLLOWING ? 'line first' : 'button first';
    });
    expect(order).toBe('line first');
    await expectNoSeriousA11yViolations(page);
  });
});
