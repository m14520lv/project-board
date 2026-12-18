import type { Page } from '@playwright/test';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { FakeBridge } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';
import { NEW, installUpdater } from './updateBridge';

/**
 * §17.7 bridge updates (D-177): one quiet line in Settings when the paired bridge has a newer version, Update now with
 * its progress through the bridge's restart, the command for a bridge that can't update itself, and a header warning
 * only when the bridge is too old for this app.
 */

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const section = (page: Page) => settings(page).locator('[data-settings-section="tracker"]');
const banner = (page: Page) => page.locator('[data-banner="bridge-too-old"]');

async function paired(page: Page, opts: Parameters<typeof installUpdater>[1] = {}) {
  const bridge = await FakeBridge.install(page, { paired: true });
  const updater = installUpdater(bridge, opts);
  await openBoard(page, '');
  await openSettings(page, 'tracker');
  await expect(section(page).getByText('Bridge: Connected')).toBeVisible();
  return { bridge, updater };
}

/** The update line is gray like every hint, never the heading's ink. */
async function expectQuiet(page: Page) {
  const colors = await page.evaluate(() => {
    const line = document.querySelector('[data-update] p')!;
    const probe = document.createElement('span');
    probe.style.color = 'var(--text-3)';
    line.append(probe);
    const gray = getComputedStyle(probe).color;
    probe.remove();
    return { line: getComputedStyle(line).color, gray, background: getComputedStyle(line).backgroundColor };
  });
  expect(colors.line).toBe(colors.gray);
  expect(colors.background).toBe('rgba(0, 0, 0, 0)');
}

test('an update shows one quiet line; Update now follows it through the restart and confirms the new version', async ({ page }) => {
  const { updater } = await paired(page);
  const line = section(page).locator('[data-update="available"]');
  await expect(line).toHaveText('Bridge update available·Update now');
  await expectQuiet(page);
  await expect(banner(page)).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectQuiet(page);
  await expectNoSeriousA11yViolations(page);
  await page.emulateMedia({ colorScheme: 'light' });

  await line.getByRole('button', { name: 'Update now' }).click();
  await expect(section(page).getByRole('status').filter({ hasText: /^Updating the bridge: / })).toBeVisible();
  await expect(section(page).getByText(`Bridge updated to ${NEW.version} (${NEW.commit}).`)).toBeVisible({ timeout: 15_000 });
  expect(updater.posts).toHaveLength(1);
  await expect(section(page).getByText('Bridge update available')).toHaveCount(0);
  // The sync after it reads the new bridge.
  await expect(section(page).getByText('Bridge: Connected')).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});

test('a version that fails is rolled back by the bridge, and Settings says so with a warning icon', async ({ page }) => {
  const { updater } = await paired(page, { outcome: 'rolled_back' });
  await section(page).getByRole('button', { name: 'Update now' }).click();
  const result = section(page).locator('[data-update="rolled_back"]');
  await expect(result).toContainText('went back to the version it had', { timeout: 15_000 });
  await expect(result.locator('svg')).toHaveCount(1);
  expect(updater.commit).toBe('aaaaaaa');
  await expect(section(page).locator('[data-update] code')).toHaveCount(0);
});

test('a failed update gives the command to see why', async ({ page }) => {
  await paired(page, { outcome: 'failed' });
  await section(page).getByRole('button', { name: 'Update now' }).click();
  await expect(section(page).getByText('The bridge couldn’t update. To see why, run this in its folder:')).toBeVisible({ timeout: 15_000 });
  await expect(section(page).locator('[data-update] code')).toHaveText('npm run bridge:update');
});

test('a bridge without POST /update gets the command instead', async ({ page }) => {
  const { updater } = await paired(page, { postAnswer: { status: 404, body: { error: 'not_found' } } });
  await section(page).getByRole('button', { name: 'Update now' }).click();
  await expect(section(page).getByText('This bridge can’t update from here. Run this in its folder:')).toBeVisible();
  await expect(section(page).locator('[data-update] code')).toHaveText('npm run bridge:update');
  expect(updater.posts).toHaveLength(1);
});

test('a bridge that says it can’t update itself shows why and the command, with no button', async ({ page, browserName }) => {
  await paired(page, { update: { available: true, latest: NEW, blocked: 'local_changes', running: null, last: null } });
  const manual = section(page).locator('[data-update="manual"]');
  await expect(manual).toContainText('Bridge update available. It can’t update itself: its folder has local changes.');
  await expect(manual.locator('code')).toHaveText('npm run bridge:update');
  await expect(section(page).getByRole('button', { name: 'Update now' })).toHaveCount(0);
  if (browserName === 'chromium') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await manual.getByRole('button', { name: 'Copy' }).click();
    await expect(manual.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('npm run bridge:update');
  }
});

test('a bridge that offers an update but has no updater shows its command; one without a command, the generic one', async ({ page }) => {
  const { bridge, updater } = await paired(page, { updater: false });
  await expect(section(page).locator('[data-update="manual"] code')).toHaveText('npm run bridge:update');
  await expect(section(page).getByRole('button', { name: 'Update now' })).toHaveCount(0);
  updater.updateCommand = null;
  await settings(page).getByRole('button', { name: 'Sync now' }).click();
  await expect(section(page).locator('[data-update="manual"] code')).toHaveText('git pull --ff-only && npm run bridge:install');
  expect(bridge.log.some((l) => l.path === '/update')).toBe(false);
});

test('too many tries in a row say to wait', async ({ page }) => {
  const { updater } = await paired(page, { postAnswer: { status: 429, body: { error: 'rate_limited' } } });
  await section(page).getByRole('button', { name: 'Update now' }).click();
  await expect(section(page).getByText('Tried a few times already. Try again in a few minutes.')).toBeVisible();
  expect(updater.posts).toHaveLength(1);
});

test('an update already running (another tab’s) is followed to its end, not started again', async ({ page }) => {
  const { updater } = await paired(page, { busy: true });
  await section(page).getByRole('button', { name: 'Update now' }).click();
  await expect(section(page).getByText(`Bridge updated to ${NEW.version} (${NEW.commit}).`)).toBeVisible({ timeout: 15_000 });
  expect(updater.posts).toHaveLength(1);
});

test('up to date, or a bridge from before updates: no line and no banner', async ({ page }) => {
  const { updater } = await paired(page, { update: { available: false, latest: null, blocked: null, running: null, last: null } });
  await expect(section(page).locator('[data-update]')).toHaveCount(0);
  await expect(banner(page)).toHaveCount(0);
  Object.assign(updater, { update: null, contract: null, updater: false, updateCommand: null });
  await settings(page).getByRole('button', { name: 'Sync now' }).click();
  await expect(section(page).getByText(/Synced/)).toBeVisible();
  await expect(section(page).locator('[data-update]')).toHaveCount(0);
  await expect(banner(page)).toHaveCount(0);
});

test('a bridge too old for this app gets the one header warning, saying what breaks, with Update now', async ({ page }) => {
  const bridge = await FakeBridge.install(page, { paired: true });
  installUpdater(bridge, { contract: 0 });
  await openBoard(page, '');
  await expect(banner(page)).toContainText('The bridge on this Mac is too old for this version of Project Board: linked cards won’t sync or post.');
  await expect(banner(page).locator('svg').first()).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectNoSeriousA11yViolations(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await banner(page).getByRole('button', { name: 'Update now' }).click();
  // The updated bridge is contract 2 by then, so the warning goes away once it's back.
  await expect(banner(page)).toHaveCount(0, { timeout: 15_000 });
});

test('the too-old warning is one notice in the budget: after Not backed up, before the sign-in banner', async ({ page }) => {
  const bridge = await FakeBridge.install(page, { paired: true, state: 'needs_login' });
  installUpdater(bridge, { contract: 0 });
  await openBoard(page, '');
  await importBoard(page, boardOf([project('p1', 'Launch', [item('i1', 'Write the brief')])]));
  const notice = page.locator('[data-backup-notice]');
  const login = page.getByRole('status').filter({ hasText: 'Sign in to the tracker' });
  await expect(notice).toHaveText('Not backed up');
  await expect(banner(page)).toHaveCount(0);
  await expect(login).toHaveCount(0);
  await notice.click();
  const sync = settings(page).locator('[data-settings-section="sync"]');
  await sync.getByRole('button', { name: 'Not now' }).click();
  await sync.getByRole('button', { name: 'Remind me in a week' }).click();
  await page.keyboard.press('Escape');
  await expect(notice).toHaveCount(0);
  await expect(banner(page)).toBeVisible();
  await expect(login).toHaveCount(0);
});

test('a too-old bridge without an updater: the warning gives the command to copy', async ({ page, browserName }) => {
  const bridge = await FakeBridge.install(page, { paired: true });
  installUpdater(bridge, { contract: 0, updater: false, updateCommand: null, update: null });
  await openBoard(page, '');
  await expect(banner(page)).toContainText('Run git pull --ff-only && npm run bridge:install in its folder.');
  if (browserName === 'chromium') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await banner(page).getByRole('button', { name: 'Copy' }).click();
    await expect(banner(page).getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('git pull --ff-only && npm run bridge:install');
  }
});
