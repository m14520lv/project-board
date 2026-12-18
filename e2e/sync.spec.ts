import type { Browser, Page } from '@playwright/test';
import { boardOf, importBoard, item, openMoreSettings, openSettings, project } from './boards';
import { blockRealBridge, expect, expectNoSeriousA11yViolations, FIXED_NOW, openBoard, settle, skipSetup, test } from './fixtures';
import { FakeGitHub, OWNER, REPO, TOKEN } from './github';
import type { BoardData } from '../src/logic/schema';

/**
 * M6 GitHub sync (§2.2, §2.3), entirely against FakeGitHub: an in-memory repo behind page.route. No real token,
 * no real network, and never the real data repo.
 */

const board = (page: Page) => page.getByRole('main', { name: 'Board' });
const card = (page: Page, title: string) => board(page).locator('[data-project-id]').getByRole('article', { name: title, exact: true });
const dot = (page: Page) => page.getByRole('banner').getByRole('button', { name: /^Sync status:/ });
const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const row = (page: Page, title: string, id: string) => card(page, title).locator(`[data-item-id="${id}"] textarea`);

const local = boardOf([
  project('p1', 'Website refresh', [item('a', 'Draft the landing copy'), item('b', 'Pick hero photo'), item('x', 'Old idea')]),
]);

/** The setup cards (D-156), start to finish: repository, token page, paste, test, Done. */
async function connect(page: Page, token = TOKEN) {
  await openSettings(page, 'sync');
  const s = settings(page);
  await s.getByRole('button', { name: 'Set up sync' }).click();
  await s.getByRole('textbox', { name: 'Your repository' }).fill(`${OWNER}/${REPO}`);
  await s.getByRole('button', { name: 'Next' }).click();
  await expect(s.getByRole('heading', { name: 'Make a token for it' })).toBeVisible();
  await s.getByRole('button', { name: 'Next' }).click();
  await s.getByLabel('Token', { exact: true }).fill(token);
  await s.getByRole('button', { name: 'Test & turn on sync' }).click();
  await expect(s.getByRole('heading', { name: 'Sync is on' })).toBeVisible();
  await s.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(s.getByRole('group', { name: 'Sync status' })).toBeVisible();
}

async function closeSettings(page: Page) {
  await page.keyboard.press('Escape');
  await expect(settings(page)).toBeHidden();
}

const synced = (page: Page) => expect(dot(page)).toHaveAccessibleName(/Synced/, { timeout: 10_000 });

async function editItem(page: Page, title: string, id: string, text: string) {
  const t = row(page, title, id);
  await t.click();
  await t.fill(text);
  await page.keyboard.press('Escape');
}

const remoteItem = (b: BoardData, id: string) => b.projects.flatMap((p) => p.items).find((i) => i.id === id);

/** A second "device": its own browser context (own IndexedDB and localStorage), same fake repo. */
async function secondDevice(browser: Browser, gh: FakeGitHub, offsetMs = 60_000) {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1440, height: 900 } });
  await blockRealBridge(context);
  await gh.attach(context);
  await skipSetup(context);
  const page = await context.newPage();
  await openBoard(page, '', new Date(FIXED_NOW.getTime() + offsetMs));
  return { context, page };
}

test.describe('sync off by default (D-47)', () => {
  test('with no token the app never calls api.github.com, and the dot says sync is off', async ({ page }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await editItem(page, 'Website refresh', 'a', 'Edited offline-only');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await settle(page, 150);
    expect(gh.requests).toEqual([]);
    await expect(dot(page)).toHaveAccessibleName('Sync status: Saved on this device · Sync is off');
  });

  test('demo mode never syncs, even with a token saved', async ({ page }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await connect(page);
    await synced(page);
    const before = gh.requests.length;
    await page.goto('./?demo=1');
    await expect(board(page).locator('article').first()).toBeVisible();
    await settle(page, 120);
    expect(gh.requests.length).toBe(before);
    await openSettings(page, 'sync');
    await expect(settings(page).getByText('This is the demo board. It never syncs')).toBeVisible();
  });
});

test.describe('first run and push/pull (§2.1, §2.2)', () => {
  test('initializes an empty data.json ({}) with this device’s board', async ({ page }) => {
    const gh = new FakeGitHub('{}');
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    expect(gh.puts()).toHaveLength(1);
    expect(JSON.parse(gh.puts()[0]!.body!).sha).toBe(gh.versions[0]!.sha);
    expect(gh.current!.message).toMatch(/^sync: .+ \d{4}-\d{2}-\d{2}T/);
    expect(gh.board().projects.map((p) => p.title)).toEqual(['Website refresh']);
    await expect(settings(page).getByText('••••wxyz')).toBeVisible();
    await expect(settings(page).getByLabel('Token', { exact: true })).toHaveCount(0);
  });

  test('creates data.json when the repo has none yet (404), and reports a missing repo', async ({ page }) => {
    const gh = new FakeGitHub(null);
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    expect(JSON.parse(gh.puts()[0]!.body!).sha).toBeUndefined();
    expect(gh.board().projects).toHaveLength(1);

    gh.repoExists = false;
    await settings(page).getByRole('button', { name: 'Sync now' }).click();
    await expect(settings(page).getByRole('alert')).toContainText('Couldn’t find that repository');
  });

  test('UTF-8 text survives the round trip', async ({ page }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await closeSettings(page);
    await editItem(page, 'Website refresh', 'a', 'Café → 日本 🌱');
    await expect.poll(() => remoteItem(gh.board(), 'a')?.text, { timeout: 10_000 }).toBe('Café → 日本 🌱');
  });

  test('pushes edits after a pause, and pulls another device’s edits on focus', async ({ page }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await closeSettings(page);

    const putsBefore = gh.puts().length;
    await editItem(page, 'Website refresh', 'a', 'Landing copy v2');
    await expect.poll(() => remoteItem(gh.board(), 'a')?.text, { timeout: 10_000 }).toBe('Landing copy v2');
    await synced(page);
    expect(gh.puts().length).toBe(putsBefore + 1);

    gh.edit((b) => {
      const it = b.projects[0]!.items.find((i) => i.id === 'b')!;
      it.text = 'Hero photo from phone';
      it.updatedAt = new Date(FIXED_NOW.getTime() + 3_600_000).toISOString();
      return b;
    });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(row(page, 'Website refresh', 'b')).toHaveValue('Hero photo from phone');
  });
});

test.describe('conflicts and tombstones (§2.2, D-08)', () => {
  test('409: another device wrote first; both edits to the same card survive', async ({ page }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await closeSettings(page);

    gh.onNextPut(() =>
      gh.edit((b) => {
        const it = b.projects[0]!.items.find((i) => i.id === 'b')!;
        it.text = 'Phone edit';
        it.updatedAt = new Date(FIXED_NOW.getTime() + 60_000).toISOString();
        return b;
      }),
    );
    await editItem(page, 'Website refresh', 'a', 'Laptop edit');
    await expect.poll(() => remoteItem(gh.board(), 'a')?.text, { timeout: 15_000 }).toBe('Laptop edit');
    expect(remoteItem(gh.board(), 'b')?.text).toBe('Phone edit');
    expect(gh.requests.some((r) => r.method === 'PUT')).toBe(true);
    expect(gh.puts().length).toBeGreaterThanOrEqual(3); // init, the 409, the merged retry
    await expect(row(page, 'Website refresh', 'b')).toHaveValue('Phone edit');
    await synced(page);
  });

  test('two real devices edit the same card at once; both converge', async ({ page, browser }) => {
    // Two devices each walk the five setup cards before the race starts.
    test.slow();
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await closeSettings(page);

    const b = await secondDevice(browser, gh);
    await connect(b.page);
    await synced(b.page);
    await closeSettings(b.page);
    await expect(row(b.page, 'Website refresh', 'a')).toHaveValue('Draft the landing copy');

    await editItem(page, 'Website refresh', 'a', 'From laptop');
    await editItem(b.page, 'Website refresh', 'b', 'From phone');
    await expect.poll(() => [remoteItem(gh.board(), 'a')?.text, remoteItem(gh.board(), 'b')?.text], { timeout: 15_000 }).toEqual([
      'From laptop',
      'From phone',
    ]);
    for (const p of [page, b.page]) {
      await p.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(row(p, 'Website refresh', 'a')).toHaveValue('From laptop');
      await expect(row(p, 'Website refresh', 'b')).toHaveValue('From phone');
    }
    await b.context.close();
  });

  test('a deleted item never comes back from a device that still has it', async ({ page }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await closeSettings(page);
    const stale = gh.current!.text;

    const x = row(page, 'Website refresh', 'x');
    await x.click();
    await x.fill('');
    await page.keyboard.press('Backspace');
    await expect(card(page, 'Website refresh').locator('[data-item-id="x"]')).toHaveCount(0);
    await expect.poll(() => remoteItem(gh.board(), 'x')?.deletedAt, { timeout: 10_000 }).toBeTruthy();

    // A stale device that never saw the delete writes its older copy back, with another edit.
    const old = JSON.parse(stale) as BoardData;
    old.projects[0]!.items.find((i) => i.id === 'b')!.text = 'Stale device edit';
    old.projects[0]!.items.find((i) => i.id === 'b')!.updatedAt = new Date(FIXED_NOW.getTime() + 7_200_000).toISOString();
    gh.write(JSON.stringify(old));

    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(row(page, 'Website refresh', 'b')).toHaveValue('Stale device edit');
    await expect(card(page, 'Website refresh').locator('[data-item-id="x"]')).toHaveCount(0);
    await expect.poll(() => remoteItem(gh.board(), 'x')?.deletedAt, { timeout: 10_000 }).toBeTruthy();
  });
});

test.describe('offline, auth, rate limits (§2.2)', () => {
  test('offline edits queue in IndexedDB and push when the browser reconnects', async ({ page, context }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await closeSettings(page);

    await context.setOffline(true);
    await editItem(page, 'Website refresh', 'a', 'Written on a plane');
    await editItem(page, 'Website refresh', 'b', 'Also on the plane');
    await expect(dot(page)).toHaveAccessibleName('Sync status: Offline · 2 changes waiting');
    const queued = await page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const open = indexedDB.open('project-board');
          open.onsuccess = () => {
            const req = open.result.transaction('kv').objectStore('kv').get('sync');
            req.onsuccess = () => resolve((req.result as { pending: string[] }).pending);
          };
        }),
    );
    expect(queued.sort()).toEqual(['item:a', 'item:b']);
    const putsBefore = gh.puts().length;

    await context.setOffline(false);
    await expect.poll(() => remoteItem(gh.board(), 'a')?.text, { timeout: 10_000 }).toBe('Written on a plane');
    expect(remoteItem(gh.board(), 'b')?.text).toBe('Also on the plane');
    expect(gh.puts().length).toBe(putsBefore + 1);
    await synced(page);
  });

  test('the queue survives a reload while GitHub is unreachable', async ({ page }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await closeSettings(page);

    gh.down = true;
    await editItem(page, 'Website refresh', 'a', 'Queued across a reload');
    await expect(dot(page)).toHaveAccessibleName('Sync status: 1 change waiting', { timeout: 10_000 });
    await settle(page, 40);
    await page.reload();
    await expect(row(page, 'Website refresh', 'a')).toHaveValue('Queued across a reload');
    await expect(dot(page)).toHaveAccessibleName('Sync status: 1 change waiting', { timeout: 10_000 });
    expect(remoteItem(gh.board(), 'a')?.text).toBe('Draft the landing copy');

    gh.down = false;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => remoteItem(gh.board(), 'a')?.text, { timeout: 10_000 }).toBe('Queued across a reload');
    await synced(page);
  });

  test('an expired or revoked token: a clear message, nothing lost, and a new token resumes', async ({ page }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await closeSettings(page);

    gh.token = 'revoked';
    await editItem(page, 'Website refresh', 'a', 'Edit after revoke');
    await expect(dot(page)).toHaveAccessibleName('Sync status: Sync error · open Settings', { timeout: 10_000 });
    await editItem(page, 'Website refresh', 'b', 'Another edit, still local');
    await dot(page).click();
    await expect(settings(page).locator('[data-settings-section="sync"] > h3 button')).toContainText('Sync error');
    await expect(settings(page).getByRole('group', { name: 'Sync status' }).getByText('Sync error', { exact: true })).toBeVisible();
    await expect(settings(page).getByText(/open Settings/)).toHaveCount(0);
    await expect(settings(page).getByRole('alert')).toContainText('expired or been revoked');
    await expect(settings(page).getByRole('alert')).toContainText('Your changes are safe on this device');
    await settle(page, 40); // the local save debounce (D-69), so the reload reads both edits back
    await page.reload();
    await expect(row(page, 'Website refresh', 'a')).toHaveValue('Edit after revoke');
    await expect(row(page, 'Website refresh', 'b')).toHaveValue('Another edit, still local');

    const NEW = 'fake-e2e-second-token-not-real-1111-abcd';
    gh.token = NEW;
    await dot(page).click();
    await settings(page).getByRole('button', { name: 'Paste a new token' }).click();
    await settings(page).getByLabel('Token', { exact: true }).fill(NEW);
    await settings(page).getByRole('button', { name: 'Test & turn on sync' }).click();
    await settings(page).getByRole('button', { name: 'Done', exact: true }).click();
    await expect.poll(() => [remoteItem(gh.board(), 'a')?.text, remoteItem(gh.board(), 'b')?.text], { timeout: 10_000 }).toEqual([
      'Edit after revoke',
      'Another edit, still local',
    ]);
    await expect(settings(page).getByText('••••abcd')).toBeVisible();
    await expect(settings(page).getByRole('alert')).toHaveCount(0);
  });

  test('a rate limit backs off quietly, then syncs when the window resets', async ({ page }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await closeSettings(page);

    const now = await page.evaluate(() => Date.now());
    gh.fail(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.ceil((now + 120_000) / 1000)) });
    await editItem(page, 'Website refresh', 'a', 'Rate limited edit');
    await expect.poll(() => gh.failed.length, { timeout: 10_000 }).toBe(1);
    await expect(dot(page)).toHaveAccessibleName('Sync status: 1 change waiting');
    const attempts = gh.requests.length;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await editItem(page, 'Website refresh', 'b', 'Edit during the back-off');
    await settle(page, 150);
    expect(gh.requests.length).toBe(attempts);
    await expect(dot(page)).toHaveAccessibleName('Sync status: 2 changes waiting');
    await dot(page).click();
    await expect(settings(page).getByRole('alert')).toHaveCount(0);
    await closeSettings(page);

    await page.clock.fastForward(121_000);
    await expect.poll(() => remoteItem(gh.board(), 'a')?.text, { timeout: 10_000 }).toBe('Rate limited edit');
    expect(remoteItem(gh.board(), 'b')?.text).toBe('Edit during the back-off');
    await synced(page);
  });

  test('a data.json that isn’t a board is never overwritten', async ({ page }) => {
    const gh = new FakeGitHub(null);
    gh.write('{"notes": "hand-edited"}');
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await expect(settings(page).getByRole('alert')).toContainText('won’t be overwritten');
    expect(gh.puts()).toEqual([]);
    expect(gh.current!.text).toBe('{"notes": "hand-edited"}');
  });
});

test.describe('connect choice (both sides have a board)', () => {
  const remote = boardOf([project('r1', 'Garden shed', [item('g1', 'Order cedar'), item('g2', 'Pour gravel')]), project('r2', 'Tax prep', [])]);

  async function start(page: Page) {
    const gh = new FakeGitHub(remote);
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    const choice = settings(page).getByRole('group', { name: 'This device and GitHub both have a board' });
    await expect(choice).toContainText('This device: 1 project, 3 items. GitHub: 2 projects, 2 items.');
    await expect(choice.getByRole('button', { name: /Merge both/ })).toBeFocused();
    await expect(dot(page)).toHaveAccessibleName(/needs a choice/);
    await settle(page, 60);
    expect(gh.puts()).toEqual([]);
    return { gh, choice };
  }

  const titles = async (page: Page) =>
    (await board(page).locator('[data-project-id] > article').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).sort();
  const remoteTitles = (gh: FakeGitHub) => gh.board().projects.filter((p) => !p.deletedAt).map((p) => p.title).sort();

  test('merge both', async ({ page }) => {
    const { gh, choice } = await start(page);
    await choice.getByRole('button', { name: /Merge both/ }).click();
    await expect.poll(() => remoteTitles(gh), { timeout: 10_000 }).toEqual(['Garden shed', 'Tax prep', 'Website refresh']);
    expect(await titles(page)).toEqual(['Garden shed', 'Tax prep', 'Website refresh']);
  });

  test('keep this device', async ({ page }) => {
    const { gh, choice } = await start(page);
    await choice.getByRole('button', { name: /Keep this device/ }).click();
    await expect.poll(() => remoteTitles(gh), { timeout: 10_000 }).toEqual(['Website refresh']);
    expect(await titles(page)).toEqual(['Website refresh']);
  });

  test('keep GitHub', async ({ page }) => {
    const { gh, choice } = await start(page);
    await choice.getByRole('button', { name: /Keep GitHub/ }).click();
    await expect.poll(() => titles(page)).toEqual(['Garden shed', 'Tax prep']);
    await synced(page);
    expect(gh.puts()).toEqual([]);
  });

  test('cancel turns sync off and changes nothing', async ({ page }) => {
    const { gh, choice } = await start(page);
    await choice.getByRole('button', { name: 'Cancel and turn sync off' }).click();
    await expect(dot(page)).toHaveAccessibleName(/Sync is off/);
    expect(await titles(page)).toEqual(['Website refresh']);
    expect(gh.puts()).toEqual([]);
  });
});

test.describe('history and restore (§2.2, D-09)', () => {
  test('restoring an older version wins on every device', async ({ page, browser }) => {
    // Two devices each walk the five setup cards (D-156).
    test.slow();
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await closeSettings(page);
    await editItem(page, 'Website refresh', 'a', 'Newer text');
    await expect.poll(() => remoteItem(gh.board(), 'a')?.text, { timeout: 10_000 }).toBe('Newer text');

    const b = await secondDevice(browser, gh);
    await connect(b.page);
    await synced(b.page);
    await closeSettings(b.page);
    await expect(row(b.page, 'Website refresh', 'a')).toHaveValue('Newer text');

    await openSettings(page, 'sync');
    await openMoreSettings(page);
    await settings(page).getByRole('button', { name: 'Show versions' }).click();
    const versions = settings(page).getByRole('list', { name: 'Versions' }).getByRole('button');
    await expect(versions).toHaveCount(gh.versions.length);
    await expect(versions.first()).toContainText('Current');
    // Oldest is the `{}` the repo started with; the one above it is this device's first push.
    await versions.nth(gh.versions.length - 2).click();
    await expect(settings(page).getByRole('list', { name: 'Projects in this version' })).toContainText('Website refresh');
    await settings(page).getByRole('button', { name: 'Restore this version' }).click();
    await expect(row(page, 'Website refresh', 'a')).toHaveValue('Draft the landing copy');
    await expect.poll(() => remoteItem(gh.board(), 'a')?.text, { timeout: 10_000 }).toBe('Draft the landing copy');

    await b.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(row(b.page, 'Website refresh', 'a')).toHaveValue('Draft the landing copy');
    await b.context.close();
  });
});

test.describe('the token never leaks (§2.3)', () => {
  test('not in the DOM, console, IndexedDB, exports, request URLs, or request bodies', async ({ page }) => {
    const consoleText: string[] = [];
    page.on('console', (m) => consoleText.push(m.text()));
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await closeSettings(page);
    await editItem(page, 'Website refresh', 'a', 'Leak check');
    await expect.poll(() => remoteItem(gh.board(), 'a')?.text, { timeout: 10_000 }).toBe('Leak check');
    gh.token = 'revoked';
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(dot(page)).toHaveAccessibleName(/Sync error/, { timeout: 10_000 });
    await dot(page).click();
    await openMoreSettings(page);
    await settings(page).getByRole('button', { name: 'Show versions' }).click();
    await expect(settings(page).getByRole('alert').first()).toBeVisible();

    const domAndValues = await page.evaluate(() => {
      const values = [...document.querySelectorAll('input, textarea')].map((el) => (el as HTMLInputElement).value);
      return document.documentElement.outerHTML + values.join('\n');
    });
    expect(domAndValues).not.toContain(TOKEN);
    expect(domAndValues).not.toContain(TOKEN.slice(0, -4));

    const idb = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const open = indexedDB.open('project-board');
          open.onsuccess = () => {
            const store = open.result.transaction('kv').objectStore('kv');
            const all = store.getAll();
            const keys = store.getAllKeys();
            all.onsuccess = () => (keys.onsuccess = () => resolve(JSON.stringify([keys.result, all.result])));
          };
        }),
    );
    expect(idb).not.toContain(TOKEN);

    await settings(page).locator('[data-settings-section="data"] > h3 button').click();
    const download = page.waitForEvent('download');
    await settings(page).getByRole('button', { name: 'Download a backup' }).click();
    const file = await (await download).path();
    const { readFile } = await import('node:fs/promises');
    expect(await readFile(file, 'utf8')).not.toContain(TOKEN);

    expect(consoleText.join('\n')).not.toContain(TOKEN);
    expect(gh.requests.length).toBeGreaterThan(3);
    for (const r of gh.requests) {
      expect(r.url).not.toContain(TOKEN);
      expect(r.body ?? '').not.toContain(TOKEN);
      if (r.body) expect(Buffer.from(JSON.parse(r.body).content, 'base64').toString('utf8')).not.toContain(TOKEN);
    }
    // The one place it goes: the Authorization header, to api.github.com only.
    expect(gh.requests.filter((r) => r.auth === `Bearer ${TOKEN}`).length).toBeGreaterThan(0);
    const otherKeys = await page.evaluate(
      (t) => Object.keys(localStorage).filter((k) => localStorage.getItem(k)?.includes(t)),
      TOKEN,
    );
    expect(otherKeys).toEqual(['project-board:sync-token']);
  });

  test('Turn off forgets the token and stops syncing', async ({ page }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await importBoard(page, local);
    await connect(page);
    await synced(page);
    await settings(page).getByRole('button', { name: 'Turn off' }).click();
    await expect(dot(page)).toHaveAccessibleName(/Sync is off/);
    await expect(settings(page).getByRole('heading', { name: 'Use your board on every device' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('project-board:sync-token'))).toBeNull();
    const before = gh.requests.length;
    await closeSettings(page);
    await editItem(page, 'Website refresh', 'a', 'After forgetting');
    await settle(page, 150);
    expect(gh.requests.length).toBe(before);
  });
});

test.describe('setup cards (D-156)', () => {
  test('walk through in plain steps, with GitHub links filled in and no raw form', async ({ page }) => {
    // Every card and every error state in one walk (D-156).
    test.slow();
    const gh = new FakeGitHub(null);
    await gh.attach(page);
    await openBoard(page, '');
    await openSettings(page, 'sync');
    const s = settings(page);
    await expect(s.getByRole('heading', { name: 'Use your board on every device' })).toBeVisible();
    await expect(s.getByText('Sync is off')).toBeVisible();
    await expect(s.getByRole('textbox')).toHaveCount(0);
    await s.getByRole('button', { name: 'Not now' }).click();
    await expect(s.getByText('Without it, your board lives only in this browser and can be lost if browser data is cleared.')).toBeVisible();
    await expect(s.getByText('Highly recommended')).toBeVisible();
    await s.getByRole('button', { name: 'Set up sync' }).click();

    await expect(s.getByText('Step 2 of 5').first()).toBeVisible();
    const repoLink = s.getByRole('link', { name: 'Open GitHub' });
    await expect(repoLink).toHaveAttribute('href', 'https://github.com/new?name=project-board-data&visibility=private');
    await expect(repoLink).toHaveAttribute('target', '_blank');
    await expect(repoLink).toHaveAttribute('rel', 'noopener noreferrer');
    const field = s.getByRole('textbox', { name: 'Your repository' });
    await field.fill('not a repo');
    await s.getByRole('button', { name: 'Next' }).click();
    await expect(s.getByText('That isn’t a repository address.')).toBeVisible();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await field.fill(`https://github.com/${OWNER}/${REPO}.git`);
    await expect(s.getByText(`Owner ${OWNER} · Name ${REPO}`)).toBeVisible();
    await s.getByRole('button', { name: 'Next' }).click();

    await expect(s.getByText('Step 3 of 5').first()).toBeVisible();
    const tokenUrl = new URL((await s.getByRole('link', { name: 'Open the token page' }).getAttribute('href'))!);
    expect(tokenUrl.origin + tokenUrl.pathname).toBe('https://github.com/settings/personal-access-tokens/new');
    expect(tokenUrl.searchParams.get('target_name')).toBe(OWNER);
    expect(tokenUrl.searchParams.get('contents')).toBe('write');
    await expect(s.getByText('Only select repositories')).toBeVisible();
    await expect(s.getByText(/Fine-grained tokens/)).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await s.getByRole('button', { name: 'Next' }).click();

    // A wrong token says so in plain words, with the fix, and nothing is saved.
    await s.getByLabel('Token', { exact: true }).fill('not-the-token');
    await s.getByRole('button', { name: 'Test & turn on sync' }).click();
    await expect(s.getByRole('alert')).toContainText('GitHub didn’t accept this token.');
    await expect(s.getByRole('alert')).toContainText('Make a new one in step 3');
    expect(await page.evaluate(() => localStorage.getItem('project-board:sync-token'))).toBeNull();
    await expect(dot(page)).toHaveAccessibleName(/Sync is off/);

    // A token without this repo reads like a missing repo.
    gh.repoExists = false;
    await s.getByLabel('Token', { exact: true }).fill(TOKEN);
    await s.getByRole('button', { name: 'Test & turn on sync' }).click();
    await expect(s.getByRole('alert')).toContainText('Only select repositories');

    // The repo answers but its files don't: the Contents permission is missing.
    gh.repoExists = true;
    gh.fail(403, {}, (_m, path) => path.endsWith('/contents/data.json'));
    await s.getByRole('button', { name: 'Test & turn on sync' }).click();
    await expect(s.getByRole('alert')).toContainText('Contents to Read and write');

    gh.down = true;
    await s.getByRole('button', { name: 'Test & turn on sync' }).click();
    await expect(s.getByRole('alert')).toContainText('Couldn’t reach GitHub.');
    gh.down = false;
    expect(await page.evaluate(() => localStorage.getItem('project-board:sync-token'))).toBeNull();

    gh.isPrivate = false;
    await s.getByRole('button', { name: 'Test & turn on sync' }).click();
    await expect(s.getByRole('heading', { name: 'Sync is on' })).toBeVisible();
    await expect(s.getByRole('status').filter({ hasText: 'This repository is public' })).toBeVisible();
    await expect(s.getByText(/On another device, open this board/)).toBeVisible();
    await synced(page);
    await expect(s.getByText('••••wxyz')).toBeVisible();
    await expect(s.getByLabel('Token', { exact: true })).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
    await s.getByRole('button', { name: 'Done', exact: true }).click();
    const status = s.getByRole('group', { name: 'Sync status' });
    await expect(status.getByRole('link', { name: `${OWNER}/${REPO}` })).toHaveAttribute('href', `https://github.com/${OWNER}/${REPO}`);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[aria-label="Sync status"]'))).toBe(true);
  });

  test('Change keeps the saved token unless a new one is pasted, and Cancel goes back', async ({ page }) => {
    const gh = new FakeGitHub();
    await gh.attach(page);
    await openBoard(page, '');
    await connect(page);
    await synced(page);
    const s = settings(page);
    await s.getByRole('button', { name: 'Change' }).click();
    await expect(s.getByRole('textbox', { name: 'Your repository' })).toHaveValue(`${OWNER}/${REPO}`);
    await s.getByRole('button', { name: 'Cancel' }).click();
    await expect(s.getByRole('group', { name: 'Sync status' })).toBeVisible();

    await s.getByRole('button', { name: 'Change' }).click();
    await s.getByRole('button', { name: 'Next' }).click();
    await expect(s.getByRole('heading', { name: 'Make a token for it' })).toBeVisible();
    await s.getByRole('button', { name: 'Next' }).click();
    await expect(s.getByLabel('Token', { exact: true })).toHaveAttribute('placeholder', 'Keep ••••wxyz, or paste a new one');
    await s.getByRole('button', { name: 'Test & turn on sync' }).click();
    await expect(s.getByRole('heading', { name: 'Sync is on' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('project-board:sync-token'))).toBe(TOKEN);
  });

  test('with reduced motion the cards only fade', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openBoard(page, '');
    await openSettings(page, 'sync');
    await settings(page).getByRole('button', { name: 'Set up sync' }).click();
    const transforms = await page.evaluate(() =>
      document.getAnimations().flatMap((a) => ((a.effect as KeyframeEffect | null)?.getKeyframes() ?? []).map((k) => String(k.transform ?? 'none'))),
    );
    expect(transforms.filter((t) => t !== 'none' && !/^(translateX\(0(px)?\)|none)$/.test(t))).toEqual([]);
    await expect(settings(page).getByText('Step 2 of 5').first()).toBeVisible();
  });
});
