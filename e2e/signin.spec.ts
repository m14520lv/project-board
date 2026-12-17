import type { Page } from '@playwright/test';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { BRIDGE, FakeBridge } from './bridge';
import { expect, expectNoSeriousA11yViolations, FIXED_NOW, openBoard, test } from './fixtures';
import { FakeGitHub, OWNER, REPO } from './github';
import { APP_SLUG, installSignIn, RENEWED_REFRESH, RENEWED_TOKEN, SIGNED_IN_REFRESH, SIGNED_IN_TOKEN, USER_CODE, type FakeSignIn } from './githubBridge';

/**
 * §2.6 Sign in with GitHub (D-168): the bridge runs GitHub's device flow, the app shows the code, then creates or picks
 * the board repo. Entirely against FakeBridge and FakeGitHub: no real GitHub, no real token.
 */

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const dot = (page: Page) => page.getByRole('banner').getByRole('button', { name: /^Sync status:/ });

const local = boardOf([project('p1', 'Website refresh', [item('a', 'Draft the landing copy'), item('b', 'Pick hero photo')])]);

interface Setup {
  bridge: FakeBridge;
  gh: FakeGitHub;
  s: FakeSignIn;
}

/** A paired bridge with sign-in, and a fake GitHub where the app is installed on the account with these repos. */
async function setup(
  page: Page,
  opts: { repos?: { name: string; private: boolean; pushedAt?: string }[] | null; repoExists?: boolean; paired?: boolean; capability?: FakeSignIn['capability'] } = {},
): Promise<Setup> {
  const bridge = await FakeBridge.install(page, { paired: opts.paired ?? true });
  const s = installSignIn(bridge, { capability: opts.capability ?? 'ready' });
  const gh = new FakeGitHub();
  gh.token = SIGNED_IN_TOKEN;
  gh.repoExists = opts.repoExists ?? false;
  const repos = opts.repos === undefined ? [] : opts.repos;
  gh.installations = repos === null ? [] : [{ id: 11, account: OWNER, selection: 'selected', repos }];
  await gh.attach(page);
  await openBoard(page, '');
  await importBoard(page, local);
  return { bridge, gh, s };
}

/** Settings → Sign in with GitHub, until the code shows. */
async function startSignIn(page: Page) {
  await openSettings(page, 'sync');
  await settings(page).getByRole('button', { name: 'Sign in with GitHub' }).click();
  await expect(settings(page).getByTestId('device-code')).toHaveText(USER_CODE);
}

/** GitHub said yes; coming back to the window checks at once rather than at the next 5 s tick. */
async function authorize(page: Page, s: FakeSignIn) {
  s.authorize();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

test.describe('Sign in with GitHub (D-168)', () => {
  test('the code card: big code, Copy, GitHub’s page, calm waiting; then create a private repo and sync', async ({ page }) => {
    const { gh, s } = await setup(page, { repos: [] });
    await startSignIn(page);
    const card = settings(page);
    await expect(card.getByRole('heading', { name: 'Enter this code on GitHub' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Copy', exact: true })).toBeVisible();
    const open = card.getByRole('link', { name: 'Copy code and open GitHub' });
    await expect(open).toHaveAttribute('href', 'https://github.com/login/device');
    await expect(open).toHaveAttribute('target', '_blank');
    await expect(card.getByRole('status').filter({ hasText: 'Waiting for GitHub' })).toBeVisible();
    await expectNoSeriousA11yViolations(page);

    // Still waiting: a poll changes nothing.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => s.polls).toBeGreaterThan(0);
    await expect(card.getByTestId('device-code')).toBeVisible();

    await authorize(page, s);
    await expect(card.getByRole('heading', { name: 'Where should your board live?' })).toBeVisible();
    const create = card.getByRole('radio', { name: /Create my private board repo/ });
    await expect(create).toBeChecked();
    await expect(card.getByRole('textbox', { name: 'Repository name' })).toHaveValue(REPO);
    await expectNoSeriousA11yViolations(page);
    await card.getByRole('button', { name: 'Create & turn on sync' }).click();
    await expect(card.getByRole('heading', { name: 'Sync is on' })).toBeVisible();
    expect(gh.created).toEqual([REPO]);
    const made = gh.requests.find((r) => r.method === 'POST' && r.url.endsWith('/user/repos'));
    expect(JSON.parse(made!.body!)).toMatchObject({ name: REPO, private: true, auto_init: false });
    await card.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(card.getByText(`Signed in as ${OWNER}`)).toBeVisible();
    await expect(dot(page)).toHaveAccessibleName(/Synced/, { timeout: 10_000 });
    expect(gh.puts().length).toBeGreaterThan(0);
    expect(gh.puts().every((p) => p.auth === `Bearer ${SIGNED_IN_TOKEN}`)).toBe(true);

    // The token is stored where a pasted one is, and shown nowhere.
    const html = await page.content();
    expect(html).not.toContain(SIGNED_IN_TOKEN);
    expect(html).not.toContain(SIGNED_IN_REFRESH);
    expect(await page.evaluate(() => localStorage.getItem('project-board:sync-token'))).toBe(SIGNED_IN_TOKEN);
  });

  test('use an existing repo: the board repo is preselected, a public one is flagged in words', async ({ page }) => {
    const { gh, s } = await setup(page, {
      repoExists: true,
      repos: [
        { name: 'notes', private: false, pushedAt: '2026-11-30T00:00:00Z' },
        { name: REPO, private: true, pushedAt: '2026-10-01T00:00:00Z' },
      ],
    });
    await startSignIn(page);
    await authorize(page, s);
    const card = settings(page);
    await expect(card.getByRole('radio', { name: new RegExp(`${OWNER}/${REPO}`) })).toBeChecked();
    await expect(card.getByText('Public: anyone could read your board')).toBeVisible();
    await card.getByRole('button', { name: 'Turn on sync', exact: true }).click();
    await expect(card.getByRole('heading', { name: 'Sync is on' })).toBeVisible();
    expect(gh.created).toEqual([]);
  });

  test('a taken name says so plainly, and picking it from the list works', async ({ page }) => {
    const { s } = await setup(page, { repoExists: true, repos: [{ name: 'notes', private: true }] });
    await startSignIn(page);
    await authorize(page, s);
    const card = settings(page);
    await card.getByRole('radio', { name: /Create my private board repo/ }).check();
    await card.getByRole('textbox', { name: 'Repository name' }).fill('notes');
    await card.getByRole('button', { name: 'Create & turn on sync' }).click();
    await expect(card.getByRole('alert')).toContainText('You already have a repository with that name.');
    await card.getByRole('textbox', { name: 'Repository name' }).fill('not a name!');
    await card.getByRole('button', { name: 'Create & turn on sync' }).click();
    await expect(card.getByRole('alert')).toContainText('That isn’t a repository name GitHub accepts.');
  });

  test('installed nowhere yet: the install step links GitHub, and checks again on its own', async ({ page }) => {
    const { gh, s } = await setup(page, { repos: null });
    await startSignIn(page);
    await authorize(page, s);
    const card = settings(page);
    await expect(card.getByRole('heading', { name: 'Let Project Board use your board repository' })).toBeVisible();
    await expect(card.getByRole('link', { name: 'Install on GitHub' })).toHaveAttribute('href', `https://github.com/apps/${APP_SLUG}/installations/new`);
    await expect(card.getByRole('link', { name: 'Create one on GitHub' })).toHaveAttribute('href', /github\.com\/new/);
    await expectNoSeriousA11yViolations(page);
    gh.installations = [{ id: 12, account: OWNER, selection: 'selected', repos: [{ name: REPO, private: true }] }];
    gh.repoExists = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(card.getByRole('radio', { name: new RegExp(`${OWNER}/${REPO}`) })).toBeChecked();
  });

  test('cancelled on GitHub: plain words, and the token cards are one click away', async ({ page }) => {
    const { s } = await setup(page);
    await startSignIn(page);
    s.status = 'denied';
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const card = settings(page);
    await expect(card.getByRole('alert')).toContainText('GitHub sign-in was cancelled.');
    await card.getByRole('button', { name: 'Use a token instead' }).click();
    await expect(card.getByRole('textbox', { name: 'Your repository' })).toBeVisible();
  });

  test('a bridge whose GitHub App isn’t set up says who can fix it, with no retry loop', async ({ page }) => {
    const { s } = await setup(page);
    s.setupBroken = true;
    await openSettings(page, 'sync');
    await settings(page).getByRole('button', { name: 'Sign in with GitHub' }).click();
    await expect(settings(page).getByRole('alert')).toContainText('Sign-in isn’t set up on this bridge yet.');
    await expect(settings(page).getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(settings(page).getByRole('button', { name: 'Use a token instead' })).toBeVisible();
  });

  test('not paired yet: Sign in opens the Allow page inside the click, then shows the code', async ({ page, context }) => {
    const { bridge } = await setup(page, { paired: false });
    await openSettings(page, 'sync');
    await expect.poll(() => bridge.log.some((l) => l.path === '/health')).toBe(true);
    const popupPromise = context.waitForEvent('page');
    await settings(page).getByRole('button', { name: 'Sign in with GitHub' }).click();
    const popup = await popupPromise;
    await expect(settings(page).getByRole('heading', { name: 'Allow this browser on your Mac' })).toBeVisible();
    await popup.getByRole('button', { name: 'Allow' }).click();
    await expect(settings(page).getByTestId('device-code')).toHaveText(USER_CODE);
  });

  test('Sign out of GitHub forgets the sign-in on this device and points at GitHub to revoke', async ({ page }) => {
    const { s } = await setup(page, { repoExists: true, repos: [{ name: REPO, private: true }] });
    await startSignIn(page);
    await authorize(page, s);
    const card = settings(page);
    await card.getByRole('button', { name: 'Turn on sync', exact: true }).click();
    await card.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(card.getByRole('link', { name: 'GitHub’s Applications page' })).toHaveAttribute('href', 'https://github.com/settings/apps/authorizations');
    await card.getByRole('button', { name: 'Sign out of GitHub' }).click();
    await expect(card.getByRole('button', { name: 'Sign in with GitHub' })).toBeVisible();
    const kept = await page.evaluate(() => ['project-board:sync-token', 'project-board:sync-refresh-token', 'project-board:sync-auth'].map((k) => localStorage.getItem(k)));
    expect(kept).toEqual([null, null, null]);
  });
});

test.describe('renewing a sign-in (D-168)', () => {
  /**
   * Signed in already. `expiresInMs`: when the access token runs out, or null for a token from an app with expiry off
   * (no refresh token). `refreshExpiresInMs`: when the refresh token does, counted from now.
   */
  async function signedIn(page: Page, expiresInMs: number | null, refreshExpiresInMs = 15_000_000_000) {
    const now = FIXED_NOW.getTime();
    const auth = JSON.stringify({
      login: OWNER,
      expiresAt: expiresInMs === null ? null : now + expiresInMs,
      refreshExpiresAt: expiresInMs === null ? null : now + refreshExpiresInMs,
    });
    await page.addInitScript(
      ([token, refresh, who, owner, repo]) => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('project-board:sync-owner', owner);
        localStorage.setItem('project-board:sync-repo', repo);
        localStorage.setItem('project-board:sync-token', token);
        if (refresh) localStorage.setItem('project-board:sync-refresh-token', refresh);
        localStorage.setItem('project-board:sync-auth', who);
      },
      [SIGNED_IN_TOKEN, expiresInMs === null ? '' : SIGNED_IN_REFRESH, auth, OWNER, REPO] as const,
    );
  }

  /** A paired bridge with sign-in, and a fake GitHub that takes only `accepts`. */
  async function renewing(page: Page, accepts: string) {
    const bridge = await FakeBridge.install(page, { paired: true });
    const s = installSignIn(bridge);
    const gh = new FakeGitHub();
    gh.token = accepts;
    await gh.attach(page);
    return { bridge, s, gh };
  }

  const askedToSignIn = async (page: Page) => {
    await expect(dot(page)).toHaveAccessibleName(/Sync error/, { timeout: 10_000 });
    await openSettings(page, 'sync');
    await expect(settings(page).getByText('Your GitHub sign-in ended. Sign in again to keep syncing.', { exact: false })).toBeVisible();
    await expect(settings(page).getByRole('button', { name: 'Sign in again' })).toBeVisible();
  };

  test('a token close to expiry is renewed through the bridge before syncing', async ({ page }) => {
    const bridge = await FakeBridge.install(page, { paired: true });
    const s = installSignIn(bridge);
    const gh = new FakeGitHub();
    gh.token = RENEWED_TOKEN;
    await gh.attach(page);
    await signedIn(page, 60_000);
    await openBoard(page, '');
    await expect(dot(page)).toHaveAccessibleName(/Synced/, { timeout: 10_000 });
    expect(s.refreshes).toEqual([SIGNED_IN_REFRESH]);
    expect(gh.requests.every((r) => r.auth === `Bearer ${RENEWED_TOKEN}`)).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem('project-board:sync-refresh-token'))).toBe(RENEWED_REFRESH);
    expect(bridge.log.filter((l) => l.path === '/github/refresh').every((l) => l.authorized)).toBe(true);
  });

  test('a bridge that doesn’t answer: a quiet wait, not an error; GitHub refusing the refresh asks to sign in again', async ({ page }) => {
    const bridge = await FakeBridge.install(page, { paired: true });
    const s = installSignIn(bridge);
    const gh = new FakeGitHub();
    gh.token = RENEWED_TOKEN;
    await gh.attach(page);
    await signedIn(page, 60_000);
    bridge.offline = true;
    await openBoard(page, '');
    await expect(dot(page)).toHaveAccessibleName(/sign-in needs the bridge|Sign-in needs the bridge/, { timeout: 10_000 });
    expect(gh.requests).toEqual([]);

    bridge.offline = false;
    s.refreshSignedOut = true;
    await openSettings(page, 'sync');
    await settings(page).getByRole('group', { name: 'Sync status' }).getByRole('button', { name: 'Sync now' }).click();
    await expect(settings(page).getByText('Your GitHub sign-in ended. Sign in again to keep syncing.', { exact: false })).toBeVisible();
    await expect(settings(page).getByRole('button', { name: 'Sign in again' })).toBeVisible();
    await expect(dot(page)).toHaveAccessibleName(/Sync error/);
  });
  test('GitHub rejects a token that isn’t due yet: renewed once through the bridge, and the sync goes through', async ({ page }) => {
    const { s, gh } = await renewing(page, RENEWED_TOKEN);
    await signedIn(page, 4 * 3_600_000);
    await openBoard(page, '');
    await expect(dot(page)).toHaveAccessibleName(/Synced/, { timeout: 10_000 });
    expect(s.refreshes).toEqual([SIGNED_IN_REFRESH]);
    expect(gh.requests[0]!.auth).toBe(`Bearer ${SIGNED_IN_TOKEN}`);
    expect(gh.requests.slice(1).every((r) => r.auth === `Bearer ${RENEWED_TOKEN}`)).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem('project-board:sync-token'))).toBe(RENEWED_TOKEN);
  });

  test('revoked on GitHub: one renewal, then Sign in again is one click to a new code, and sync resumes', async ({ page }) => {
    const { s, gh } = await renewing(page, 'fake_revoked_nothing_works_e2e');
    s.refreshSignedOut = true;
    gh.repoExists = true;
    gh.installations = [{ id: 11, account: OWNER, selection: 'selected', repos: [{ name: REPO, private: true }] }];
    await signedIn(page, 4 * 3_600_000);
    await openBoard(page, '');
    await askedToSignIn(page);
    expect(s.refreshes).toEqual([SIGNED_IN_REFRESH]);
    await expectNoSeriousA11yViolations(page);

    const card = settings(page);
    await card.getByRole('button', { name: 'Sign in again' }).click();
    await expect(card.getByTestId('device-code')).toHaveText(USER_CODE);
    gh.token = SIGNED_IN_TOKEN;
    await authorize(page, s);
    await card.getByRole('button', { name: 'Turn on sync', exact: true }).click();
    await expect(card.getByRole('heading', { name: 'Sync is on' })).toBeVisible();
    await card.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(dot(page)).toHaveAccessibleName(/Synced/, { timeout: 10_000 });
    expect(await page.content()).not.toContain(SIGNED_IN_REFRESH);
  });

  for (const [why, error] of [
    ['sign-in was turned off on the bridge', { status: 404, error: 'not_found' }],
    ['GitHub refuses the bridge’s app', { status: 503, error: 'github_setup' }],
  ] as const) {
    test(`a refresh that can’t work on its own (${why}) asks to sign in again instead of waiting`, async ({ page }) => {
      const { s, gh } = await renewing(page, RENEWED_TOKEN);
      s.refreshError = error;
      await signedIn(page, 60_000);
      await openBoard(page, '');
      await askedToSignIn(page);
      await expect(settings(page).getByText(/needs the bridge/)).toHaveCount(0);
      expect(s.refreshes.length).toBeGreaterThan(0);
      expect(s.refreshes.every((r) => r === SIGNED_IN_REFRESH)).toBe(true);
      expect(gh.requests).toEqual([]);
    });
  }

  test('a bridge reinstalled since (it forgot this browser): Sign in again pairs inside the click, then shows a new code', async ({ page, context }) => {
    const { bridge, s } = await renewing(page, RENEWED_TOKEN);
    bridge.tokens.clear();
    await signedIn(page, 60_000);
    await openBoard(page, '');
    await askedToSignIn(page);
    expect(bridge.log.some((l) => l.path === '/github/refresh' && !l.authorized)).toBe(true);
    expect(s.refreshes).toEqual([]);
    const popupPromise = context.waitForEvent('page');
    await settings(page).getByRole('button', { name: 'Sign in again' }).click();
    const popup = await popupPromise;
    await popup.getByRole('button', { name: 'Allow' }).click();
    await expect(settings(page).getByTestId('device-code')).toHaveText(USER_CODE);
  });

  test('a refresh token past its 6 months: Sign in again, without asking the bridge or GitHub', async ({ page }) => {
    const { s, gh } = await renewing(page, RENEWED_TOKEN);
    await signedIn(page, -60_000, -1);
    await openBoard(page, '');
    await askedToSignIn(page);
    expect(s.refreshes).toEqual([]);
    expect(gh.requests).toEqual([]);
  });

  test('a non-expiring token (expiry off in the GitHub App) that GitHub rejects: Sign in again, no refresh tried', async ({ page }) => {
    const { s } = await renewing(page, 'fake_revoked_nothing_works_e2e');
    await signedIn(page, null);
    await openBoard(page, '');
    await askedToSignIn(page);
    expect(s.refreshes).toEqual([]);
  });
});

test.describe('without sign-in on the bridge, the token cards stay (D-168)', () => {
  test('a bridge from before sign-in: Set up sync, and no Sign in button', async ({ page }) => {
    await setup(page, { capability: 'absent' });
    await openSettings(page, 'sync');
    await expect(settings(page).getByRole('button', { name: 'Set up sync' })).toBeVisible();
    await expect(settings(page).getByRole('button', { name: 'Sign in with GitHub' })).toHaveCount(0);
  });

  test('no bridge at all: the token cards, and nothing calls the bridge’s GitHub endpoints', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (r) => {
      if (r.url().startsWith(`${BRIDGE}/github`)) requests.push(r.url());
    });
    await openBoard(page, '');
    await importBoard(page, local);
    await openSettings(page, 'sync');
    await expect(settings(page).getByRole('button', { name: 'Set up sync' })).toBeVisible();
    await expect(settings(page).getByRole('button', { name: 'Sign in with GitHub' })).toHaveCount(0);
    expect(requests).toEqual([]);
  });
});
