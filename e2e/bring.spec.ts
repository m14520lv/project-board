import type { Page } from '@playwright/test';
import { boardOf, item, project } from './boards';
import { FakeBridge } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';
import { FakeGitHub, OWNER, REPO, TOKEN } from './github';
import { installSignIn, SIGNED_IN_TOKEN, USER_CODE } from './githubBridge';

/**
 * §19.1 Bring your board: someone who already uses the board elsewhere opens it on a new device, or in the Mac app, and
 * the welcome board points them at their sync repository (or a backup file) instead of leaving them on an empty board.
 */
test.use({ setupSeen: false });

const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const welcome = (page: Page) => page.locator('[data-welcome]');
const theirs = boardOf([project('p1', 'Website refresh', [item('a', 'Draft the landing copy')])]);

test('without the bridge, Bring your board opens the token cards at an existing repository and the board comes over', async ({ page }) => {
  const gh = new FakeGitHub(theirs);
  await gh.attach(page);
  await openBoard(page, '');
  const line = welcome(page).locator('[data-bring-board]');
  await expect(line).toHaveText('Already use Project Board? Bring your board: sign in to sync.');
  await expect(welcome(page).getByRole('button', { name: 'Restore from a backup file…' })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  // Gray by default: the line steps down the ramp and stays quieter than the welcome's own text.
  const tone = await line.evaluate((el) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--text-3)';
    el.append(probe);
    const text3 = getComputedStyle(probe).color;
    probe.remove();
    return { line: getComputedStyle(el).color, text3 };
  });
  expect(tone.line).toBe(tone.text3);

  await line.getByRole('button', { name: 'Bring your board' }).click();
  const s = settings(page);
  await expect(s.getByRole('heading', { name: 'Your board’s repository' })).toBeVisible();
  // Not the create-a-repository card: no GitHub new-repo link to follow.
  await expect(s.getByRole('link', { name: 'Open GitHub' })).toHaveCount(0);
  const field = s.getByRole('textbox', { name: 'Your repository' });
  await expect(field).toBeFocused();
  await expectNoSeriousA11yViolations(page);

  await field.fill(`https://github.com/${OWNER}/${REPO}`);
  await s.getByRole('button', { name: 'Next' }).click();
  await expect(s.getByRole('heading', { name: 'Make a token for it' })).toBeVisible();
  await s.getByRole('button', { name: 'Next' }).click();
  await s.getByLabel('Token', { exact: true }).fill(TOKEN);
  await s.getByRole('button', { name: 'Test & turn on sync' }).click();
  await expect(s.getByRole('heading', { name: 'Sync is on' })).toBeVisible();
  await s.getByRole('button', { name: 'Done', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('main', { name: 'Board' }).getByRole('article', { name: 'Website refresh', exact: true })).toBeVisible();
  await expect(welcome(page)).toHaveCount(0);
});

test('Back from the existing-repository card goes to the usual sync intro, and Not now leaves it', async ({ page }) => {
  await openBoard(page, '');
  await welcome(page).getByRole('button', { name: 'Bring your board' }).click();
  const s = settings(page);
  await expect(s.getByRole('heading', { name: 'Your board’s repository' })).toBeVisible();
  await s.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(s.getByRole('heading', { name: 'Use your board on every device' })).toBeVisible();
  await s.getByRole('button', { name: 'Not now' }).click();
  await expect(s.getByText('Sync is off', { exact: true })).toBeVisible();
});

test('with the bridge’s sign-in, Bring your board signs in and preselects an existing repository, not Create', async ({ page, context }) => {
  const bridge = await FakeBridge.install(page, { paired: false });
  const s = installSignIn(bridge, { capability: 'ready' });
  const gh = new FakeGitHub(theirs);
  gh.token = SIGNED_IN_TOKEN;
  gh.installations = [
    {
      id: 11,
      account: OWNER,
      selection: 'selected',
      repos: [
        { name: 'notes', private: true, pushedAt: '2026-11-01T00:00:00Z' },
        { name: 'team-board', private: true, pushedAt: '2026-10-01T00:00:00Z' },
      ],
    },
  ];
  await gh.attach(page);
  await openBoard(page, '');
  await welcome(page).getByRole('button', { name: 'Bring your board' }).click();
  const card = settings(page);
  await expect(card.getByRole('heading', { name: 'Sign in to bring your board' })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  // Pairing opens from this click (D-149), then sign-in carries on by itself.
  const popupPromise = context.waitForEvent('page');
  await card.getByRole('button', { name: 'Sign in with GitHub' }).click();
  const popup = await popupPromise;
  await popup.getByRole('button', { name: 'Allow' }).click();
  await expect(card.getByTestId('device-code')).toHaveText(USER_CODE);
  s.authorize();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));

  await expect(card.getByRole('heading', { name: 'Where should your board live?' })).toBeVisible();
  await expect(card.getByRole('radio', { name: new RegExp(`${OWNER}/team-board`) })).toBeChecked();
  await expect(card.getByRole('radio', { name: /Create my private board repo/ })).not.toBeChecked();
  await expect(card.getByRole('button', { name: 'Turn on sync', exact: true })).toBeVisible();
});

test('Restore from a backup file on the welcome board checks the file and asks first, like Settings → Backup', async ({ page }) => {
  await openBoard(page, '');
  await welcome(page).locator('input[type="file"]').setInputFiles({ name: 'board-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(theirs)) });
  const s = settings(page);
  await expect(s.getByText('Replace your board with “board-backup.json”?')).toBeVisible();
  await expect(s.getByRole('button', { name: 'Replace board' })).toBeFocused();
  await s.getByRole('button', { name: 'Replace board' }).click();
  await expect(s).toBeHidden();
  await expect(page.getByRole('main', { name: 'Board' }).getByRole('article', { name: 'Website refresh', exact: true })).toBeVisible();
});

test('a file that isn’t a board says why in Settings and changes nothing', async ({ page }) => {
  await openBoard(page, '');
  await welcome(page).locator('input[type="file"]').setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(settings(page).getByRole('alert')).toContainText('Couldn’t restore that file.');
  await page.keyboard.press('Escape');
  await expect(welcome(page)).toBeVisible();
});

test.describe('in a Mac browser', () => {
  test.use({ userAgent: SAFARI });

  test('asks whether you already use it', async ({ page }) => {
    await openBoard(page, '');
    await expect(welcome(page).locator('[data-bring-board]')).toHaveText('Already use Project Board? Bring your board: sign in to sync.');
  });
});

test.describe('inside the Mac app (D-172)', () => {
  test.use({ userAgent: `${SAFARI} ProjectBoardMac/1.0.1` });

  test('says the app keeps its own copy, and Bring your board still goes to Sync', async ({ page }) => {
    await openBoard(page, '');
    const line = welcome(page).locator('[data-bring-board]');
    await expect(line).toHaveText('This app keeps its own copy. Bring your board: sign in to sync.');
    await expectNoSeriousA11yViolations(page);
    await line.getByRole('button', { name: 'Bring your board' }).click();
    await expect(settings(page).getByRole('heading', { name: 'Your board’s repository' })).toBeVisible();
  });

  test.describe('at 390 px', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('the line keeps “Bring your board: sign in to sync.” together', async ({ page }) => {
      await openBoard(page, '');
      const tail = welcome(page).locator('[data-bring-board] > span');
      await expect(tail).toHaveText('Bring your board: sign in to sync.');
      const lines = await tail.evaluate((el) => el.getClientRects().length);
      expect(lines).toBe(1);
    });
  });
});
