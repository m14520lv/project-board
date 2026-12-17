import type { Page } from '@playwright/test';
import { boardOf, importBoard, item, openMoreSettings, openSettings, project } from './boards';
import { FakeBridge } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, settle, test } from './fixtures';
import { atStop, toBridgeStop, tour, tourButton, welcomeField } from './tour';

/**
 * D-163 the company network, up front and per feature. The fake bridge's hint is "Connect to the office VPN"; the app
 * itself only ever says "company network (VPN)".
 */

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
/** D-166: one requirements line for the Mac and the company network. */
const NOTE = 'Needs a Mac on your company network: connect to the office VPN. Windows isn’t supported yet.';
const MAYBE = 'Needs a Mac, and maybe your company network (VPN). Windows isn’t supported yet.';
const OFF = 'Needs your company network: connect to the office VPN.';
const ALL = ['tracker', 'ai', 'calendar', 'chat'];

/** The note is a quiet hint: the same gray as the section's other hints, never the ink of the heading. */
async function expectGray(page: Page, text: string) {
  const colors = await page.evaluate((t) => {
    const note = [...document.querySelectorAll('p')].find((p) => p.textContent === t)!;
    const heading = note.closest('section, [role="dialog"]')!.querySelector('h2, h3')!;
    const probe = document.createElement('span');
    probe.style.color = 'var(--text-3)';
    note.append(probe);
    const gray = getComputedStyle(probe).color;
    probe.remove();
    return { note: getComputedStyle(note).color, gray, heading: getComputedStyle(heading).color };
  }, text);
  expect(colors.note).toBe(colors.gray);
  expect(colors.note).not.toBe(colors.heading);
}

test('the tracker section and the tour’s tracker stop say up front that it needs the company network', async ({ page }) => {
  const bridge = await FakeBridge.install(page, { paired: true });
  bridge.network = { needs: ALL, reachable: null };
  await openBoard(page, '');
  await openSettings(page, 'tracker', 'assist');
  const section = settings(page).locator('[data-settings-section="tracker"]');
  await expect(section.getByText('Bridge: Connected')).toBeVisible();
  await expect(section.getByText(NOTE, { exact: true })).toBeVisible();
  await expectGray(page, NOTE);
  await expectNoSeriousA11yViolations(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectGray(page, NOTE);
  await expectNoSeriousA11yViolations(page);
  await page.emulateMedia({ colorScheme: 'light' });

  await openMoreSettings(page);
  await settings(page).getByRole('button', { name: 'Run setup again' }).click();
  await atStop(page, 'welcome');
  await toBridgeStop(page);
  await atStop(page, 'tracker', 'Connect Work tracker');
  await expect(tour(page).getByText(NOTE, { exact: true })).toBeVisible();
  await settle(page, 30);
  await expectNoSeriousA11yViolations(page);
  await tourButton(page, 'Skip tour').click();
  await expect(tour(page)).toHaveCount(0);

  // A bridge that needs no company network: no note.
  bridge.network = { needs: [], reachable: null };
  await openSettings(page, 'tracker', 'assist');
  await settings(page).getByRole('button', { name: 'Sync now' }).click();
  await expect(section.getByText(/Synced/)).toBeVisible();
  await expect(section.getByText(/company network/)).toHaveCount(0);
});

test.describe('first run', () => {
  test.use({ setupSeen: false });

  test('before any bridge answers, the install stop says the tracker may need the company network', async ({ page }) => {
    await openBoard(page, '');
    await expect(welcomeField(page)).toBeFocused();
    await toBridgeStop(page);
    await atStop(page, 'bridge', 'Optional: the bridge');
    await expect(tour(page).getByText('Bridge: Not found on this Mac')).toBeVisible();
    await expect(tour(page).getByText(MAYBE, { exact: true })).toBeVisible();
    await expectGray(page, MAYBE);
    await settle(page, 30);
    await expectNoSeriousA11yViolations(page);
  });
});

test('off the company network, AI, calendar, and chat say so calmly under their switches, then recover', async ({ page }) => {
  const bridge = await FakeBridge.install(page, { paired: true, ai: 'ready', calendar: 'ready' });
  bridge.network = { needs: ALL, reachable: false };
  let down = true;
  const reads = { calendar: 0, chat: 0 };
  bridge.extensions.push({
    capabilities: () => ({ chat: 'ready' }),
    handle: (method, url) => {
      const service = url.pathname === '/calendar/events' ? 'calendar' : url.pathname === '/chat/commitments' ? 'chat' : null;
      if (!service || method !== 'GET') return null;
      reads[service]++;
      if (down) return { status: 503, body: { error: 'needs_network', hint: 'Connect to the office VPN' } };
      return service === 'calendar'
        ? { status: 200, body: { events: [], fetchedAt: new Date().toISOString() } }
        : { status: 200, body: { version: 1, fetchedAt: new Date().toISOString(), commitments: [] } };
    },
  });
  await openBoard(page, '');
  await importBoard(page, boardOf([project('p1', 'Spring launch', [item('i1', 'Draft the checklist')])], { ai: true, calendar: true, chat: true }));
  await openSettings(page, 'tracker', 'assist');
  const toggle = (name: RegExp) => settings(page).locator('label').filter({ has: page.getByRole('checkbox', { name }) });
  const ai = toggle(/^AI capture/);
  const calendar = toggle(/^Work calendar/);
  const chat = toggle(/^Chat to-dos/);
  for (const t of [ai, calendar, chat]) await expect(t).toContainText(OFF);
  for (const t of [ai, calendar, chat]) await expect(t).not.toContainText(/error|didn’t answer|not running/i);
  const hintColor = await calendar.locator('span span').evaluate((el) => getComputedStyle(el).color);
  const gray = await calendar.evaluate((el) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--text-3)';
    el.append(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  });
  expect(hintColor).toBe(gray);
  await expectNoSeriousA11yViolations(page);

  // Back on the network: the next sync clears all three.
  down = false;
  bridge.network = { needs: ALL, reachable: true };
  await settings(page).getByRole('button', { name: 'Sync now' }).click();
  for (const t of [ai, calendar, chat]) await expect(t).not.toContainText(OFF);
  await expect(calendar).toContainText(/Synced/);
  await expect(ai).toContainText('Nothing is added until you approve it.');

  // An older bridge that doesn't report reachability: a needs_network answer is enough to say it.
  down = true;
  bridge.network = { needs: ALL, reachable: null };
  await settings(page).getByRole('button', { name: 'Sync now' }).click();
  for (const t of [ai, calendar]) await expect(t).toContainText(OFF);
  expect(reads.calendar).toBeGreaterThan(1);
});
