import type { Page } from '@playwright/test';
import { boardOf, chooseImportFile, importBoard, item, openSettings, project } from './boards';
import { installBackup } from './backupBridge';
import { FakeBridge } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, settle, test } from './fixtures';
import { startTour, tour, tourButton } from './tour';

/** §2.5 keeping the board safe while sync is off (D-167): the notice, the storage promise, and the backup file. */

const WHY = 'Without it, your board lives only in this browser and can be lost if browser data is cleared.';
const DEBOUNCE_MS = 15_000;
const WEEK_MS = 7 * 86_400_000;

const data = () => boardOf([project('p1', 'Spring launch', [item('i1', 'Finalize pricing page copy')])]);
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const notice = (page: Page) => page.getByRole('banner').getByRole('button', { name: /^Not (backed up|synced)$/ });
const backupLine = (page: Page) => dialog(page).locator('[data-backup]');
/** Puts the caret after the item's text (End doesn't do that in WebKit on macOS). */
async function typeAtEnd(page: Page) {
  await itemField(page).click();
  await itemField(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
}
const itemField = (page: Page) => page.getByRole('article', { name: 'Spring launch' }).getByRole('textbox', { name: 'Checklist item' }).first();

/** `navigator.storage` as a browser would answer: kept after asking (or not), or not there at all. */
async function mockStorage(page: Page, mode: 'grants' | 'refuses' | 'unsupported') {
  await page.addInitScript((m) => {
    const w = window as unknown as { __persistCalls: number };
    w.__persistCalls = 0;
    if (m === 'unsupported') {
      Object.defineProperty(navigator, 'storage', { value: undefined, configurable: true });
      return;
    }
    let kept = false;
    // WebKit's StorageManager methods are read-only, so they're redefined rather than assigned.
    Object.defineProperty(StorageManager.prototype, 'persisted', { configurable: true, value: async () => kept });
    Object.defineProperty(StorageManager.prototype, 'persist', {
      configurable: true,
      value: async () => {
        w.__persistCalls++;
        kept = m === 'grants';
        return kept;
      },
    });
  }, mode);
}

/** A File System Access save picker whose file lives in memory. Its handle can't be stored, like a fresh page. */
async function mockFilePicker(page: Page) {
  await page.addInitScript(() => {
    const fs = { writes: [] as string[], permission: 'granted' as PermissionState, picks: 0 };
    const w = window as unknown as { __fs: typeof fs; showSaveFilePicker: () => Promise<unknown> };
    w.__fs = fs;
    const handle = {
      kind: 'file',
      name: 'board-backup.json',
      queryPermission: async () => fs.permission,
      requestPermission: async () => (fs.permission = 'granted'),
      createWritable: async () => {
        let text = '';
        return {
          write: async (t: string) => void (text = String(t)),
          close: async () => void fs.writes.push(text),
        };
      },
      getFile: async () => new File([fs.writes.at(-1) ?? ''], 'board-backup.json'),
    };
    w.showSaveFilePicker = async () => {
      fs.picks++;
      return handle;
    };
  });
}

/** Safari and Firefox: no save picker. */
async function noFilePicker(page: Page) {
  await page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true }));
}

const fsWrites = (page: Page) => page.evaluate(() => (window as unknown as { __fs: { writes: string[] } }).__fs.writes.length);

test.describe('the not-backed-up notice', () => {
  test('shows on a real board with sync off, opens Sync, and rests a week after Remind me later', async ({ page }) => {
    await noFilePicker(page);
    await openBoard(page, '');
    await expect(notice(page)).toHaveCount(0);
    await importBoard(page, data());
    await expect(notice(page)).toHaveText('Not backed up');
    await notice(page).hover();
    await expect(page.locator('[class*="bubble"]')).toHaveText('Your board lives only in this browser. Set up sync to keep it safe.');

    await notice(page).click();
    const sync = dialog(page).locator('[data-settings-section="sync"]');
    await expect(sync.getByText('Highly recommended')).toBeVisible();
    await expect(sync.getByText(WHY)).toBeVisible();
    await sync.getByRole('button', { name: 'Not now' }).click();
    await expect(sync.getByText('Sync is off', { exact: true })).toBeVisible();
    await expect(sync.getByText('Highly recommended')).toBeVisible();
    await expect(sync.getByRole('button', { name: 'Set up sync' })).toBeVisible();
    await settle(page, 20);
    await expectNoSeriousA11yViolations(page);

    await sync.getByRole('button', { name: 'Remind me in a week' }).click();
    await expect(sync.getByText(/^The reminder in the header is hidden until /)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(notice(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('article', { name: 'Spring launch' })).toBeVisible();
    await expect(notice(page)).toHaveCount(0);

    const now = await page.evaluate(() => Date.now());
    await page.clock.setSystemTime(now + WEEK_MS + 60_000);
    await page.reload();
    await expect(notice(page)).toHaveText('Not backed up');
  });

  test('never shows in the demo', async ({ page }) => {
    await openBoard(page);
    await expect(page.locator('[data-demo-badge]')).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await expect(page.locator('[data-backup-badge]')).toHaveCount(0);
  });

  test('on a phone it is a dot on the Settings button', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await noFilePicker(page);
    await openBoard(page, '');
    await importBoard(page, data());
    await expect(notice(page)).toBeHidden();
    const badge = page.locator('[data-backup-badge]');
    await expect(badge).toBeVisible();
    await expect(page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true })).toHaveAccessibleDescription('Settings · Not backed up');
    // It sits inside the button, so the header keeps its layout.
    const gear = (await page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true }).boundingBox())!;
    const dot = (await badge.boundingBox())!;
    expect(dot.x).toBeGreaterThanOrEqual(gear.x);
    expect(dot.x + dot.width).toBeLessThanOrEqual(gear.x + gear.width);
  });
});

test.describe('first run', () => {
  test.use({ setupSeen: false });

  test('the tour’s Sync stop says it’s highly recommended, and why; finishing asks the browser to keep the data', async ({ page }) => {
    await mockStorage(page, 'grants');
    await openBoard(page, '');
    await startTour(page);
    await expect(tour(page).getByText('Highly recommended')).toBeVisible();
    await expect(tour(page).getByText(WHY)).toBeVisible();
    await settle(page, 30);
    await expectNoSeriousA11yViolations(page);
    await tourButton(page, 'Skip tour').click();
    await expect(tour(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __persistCalls: number }).__persistCalls)).toBe(1);
  });
});

test.describe('browser storage', () => {
  test('the first edit asks the browser to keep the board, and Settings says it’s kept', async ({ page }) => {
    await mockStorage(page, 'grants');
    await openBoard(page, '');
    await openSettings(page, 'data', 'sync');
    await expect(dialog(page).locator('[data-storage]')).toContainText('Browser storage: May be cleared by the browser');
    await page.keyboard.press('Escape');
    await importBoard(page, data());
    await expect.poll(() => page.evaluate(() => (window as unknown as { __persistCalls: number }).__persistCalls)).toBe(1);
    await openSettings(page, 'data', 'sync');
    await expect(dialog(page).locator('[data-storage]')).toContainText('Browser storage: Kept');
  });

  test('a browser that says no', async ({ page }) => {
    await mockStorage(page, 'refuses');
    await openBoard(page, '');
    await importBoard(page, data());
    await expect.poll(() => page.evaluate(() => (window as unknown as { __persistCalls: number }).__persistCalls)).toBe(1);
    await openSettings(page, 'data', 'sync');
    await expect(dialog(page).locator('[data-storage]')).toContainText('May be cleared by the browser');
    // §9.1: a fact, not a second warning. Sync's own sentence, just above, carries the warning while sync is off.
    await expect(dialog(page).locator('[data-storage] [data-tone="warn"]')).toHaveCount(0);
    await expect(dialog(page).locator('[data-storage]')).toContainText('after weeks without a visit in Safari');
    await expect(dialog(page).locator('[data-settings-section="sync"]').getByText(WHY)).toBeVisible();
  });

  test('a browser that doesn’t say', async ({ page }) => {
    await mockStorage(page, 'unsupported');
    await openBoard(page, '');
    await importBoard(page, data());
    await openSettings(page, 'data', 'sync');
    await expect(dialog(page).locator('[data-storage]')).toContainText('Browser storage: Not reported');
  });
});

test.describe('backup file through the bridge', () => {
  test('saves after a pause, skips an unchanged board, shows when, and shows it in Finder', async ({ page }) => {
    const bridge = await FakeBridge.install(page, { paired: true });
    const backup = installBackup(bridge);
    await openBoard(page, '');
    await importBoard(page, data());
    expect(backup.saves).toHaveLength(0);
    await page.clock.runFor(DEBOUNCE_MS + 1000);
    await expect.poll(() => backup.saves.length).toBe(1);
    const saved = JSON.parse(backup.saves[0]!) as { projects: { title: string }[] };
    expect(saved.projects.map((p) => p.title)).toContain('Spring launch');
    // A backup file softens the words, not the advice.
    await expect(notice(page)).toHaveText('Not synced');

    await openSettings(page, 'data', 'sync');
    await expect(backupLine(page)).toHaveAttribute('data-backup', 'bridge');
    await expect(backupLine(page)).toContainText('Backup file: saved just now');
    await expect(backupLine(page)).toContainText('Documents → Project Board');
    await dialog(page).getByRole('button', { name: 'Show in Finder' }).click();
    await expect.poll(() => backup.reveals).toBe(1);
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press('Escape');

    // Nothing changed: nothing more is sent.
    await page.clock.runFor(DEBOUNCE_MS * 2);
    expect(backup.saves).toHaveLength(1);
    await typeAtEnd(page);
    await page.keyboard.type(' today');
    await page.clock.runFor(DEBOUNCE_MS + 1000);
    await expect.poll(() => backup.saves.length).toBe(2);
    expect(backup.saves[1]).toContain('Finalize pricing page copy today');
  });

  test('sends the latest board when the tab hides', async ({ page }) => {
    const bridge = await FakeBridge.install(page, { paired: true });
    const backup = installBackup(bridge, { savedAt: '2026-12-01T17:00:00.000Z' });
    await openBoard(page, '');
    await importBoard(page, data());
    await page.clock.runFor(DEBOUNCE_MS + 1000);
    await expect.poll(() => backup.saves.length).toBe(1);
    await typeAtEnd(page);
    await page.keyboard.type(' now');
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(() => backup.saves.length).toBe(2);
    expect(backup.saves[1]).toContain('Finalize pricing page copy now');
  });

  test('says when macOS blocks the Documents folder', async ({ page }) => {
    const bridge = await FakeBridge.install(page, { paired: true });
    const backup = installBackup(bridge);
    backup.fail = 'no_access';
    await openBoard(page, '');
    await importBoard(page, data());
    await page.clock.runFor(DEBOUNCE_MS + 1000);
    await openSettings(page, 'data', 'sync');
    await expect(backupLine(page)).toContainText('macOS blocked the Documents folder');
    await expect(backupLine(page)).toContainText('Privacy & Security → Files and Folders');
    await expect(backupLine(page).locator('svg').first()).toHaveAttribute('data-tone', 'warn');
    await expect(notice(page)).toHaveText('Not backed up');
  });

  test('a bridge without backups falls back to the browser’s own options', async ({ page }) => {
    await noFilePicker(page);
    const bridge = await FakeBridge.install(page, { paired: true });
    const backup = installBackup(bridge, { capability: 'absent' });
    await openBoard(page, '');
    await importBoard(page, data());
    await page.clock.runFor(DEBOUNCE_MS + 1000);
    expect(backup.saves).toHaveLength(0);
    expect(bridge.log.filter((l) => l.path.startsWith('/backup'))).toEqual([]);
    await openSettings(page, 'data', 'sync');
    await expect(backupLine(page)).toHaveAttribute('data-backup', 'download');
  });
});

test.describe('backup file in the browser', () => {
  test('Keep a backup file… writes it now and after each pause, and asks again when the browser forgets', async ({ page }) => {
    await mockFilePicker(page);
    await openBoard(page, '');
    await importBoard(page, data());
    await openSettings(page, 'data', 'sync');
    await expect(backupLine(page)).toHaveAttribute('data-backup', 'file');
    await expect(backupLine(page)).toContainText('Backup file: not set up');
    await dialog(page).getByRole('button', { name: 'Keep a backup file…' }).click();
    await expect.poll(() => fsWrites(page)).toBe(1);
    await expect(backupLine(page)).toContainText('board-backup.json · saved just now');
    await expect(notice(page)).toHaveText('Not synced');
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press('Escape');

    await typeAtEnd(page);
    await page.keyboard.type('!');
    await page.clock.runFor(DEBOUNCE_MS + 1000);
    await expect.poll(() => fsWrites(page)).toBe(2);

    // After a restart the browser asks before writing again.
    await page.evaluate(() => ((window as unknown as { __fs: { permission: string } }).__fs.permission = 'prompt'));
    await page.keyboard.type('!');
    await page.clock.runFor(DEBOUNCE_MS + 1000);
    await openSettings(page, 'data', 'sync');
    await expect(backupLine(page)).toContainText('needs your OK to keep saving');
    expect(await fsWrites(page)).toBe(2);
    await dialog(page).getByRole('button', { name: 'Allow saving' }).click();
    await expect.poll(() => fsWrites(page)).toBe(3);
    await expect(backupLine(page)).toContainText('saved just now');

    await dialog(page).getByRole('button', { name: 'Stop' }).click();
    await expect(backupLine(page)).toContainText('Backup file: not set up');
  });

  test('without a save picker: Download a backup, which rests the reminder for a week', async ({ page }) => {
    await noFilePicker(page);
    await openBoard(page, '');
    await importBoard(page, data());
    await expect(notice(page)).toBeVisible();
    await openSettings(page, 'data', 'sync');
    await expect(backupLine(page)).toHaveAttribute('data-backup', 'download');
    await expect(backupLine(page)).toContainText('download one now and then');
    const download = page.waitForEvent('download');
    await dialog(page).getByRole('button', { name: 'Download a backup' }).click();
    expect((await download).suggestedFilename()).toMatch(/^project-board-\d{4}-\d{2}-\d{2}\.json$/);
    await page.keyboard.press('Escape');
    await expect(notice(page)).toHaveCount(0);
  });
});

test.describe('restore from a backup file', () => {
  test('checks the file, asks first, and replaces the board with Undo', async ({ page }) => {
    const bridge = await FakeBridge.install(page, { paired: true });
    const backup = installBackup(bridge);
    await openBoard(page, '');
    await importBoard(page, data());
    await page.clock.runFor(DEBOUNCE_MS + 1000);
    await expect.poll(() => backup.saves.length).toBe(1);
    const file = backup.saves[0]!;

    await importBoard(page, boardOf([project('p9', 'Something else', [item('x1', 'Other')])]));
    await expect(page.getByRole('article', { name: 'Spring launch' })).toHaveCount(0);

    await openSettings(page, 'data', 'sync');
    await chooseImportFile(page, '{"schemaVersion": 1, "projects": "nope"}', 'board-backup.json');
    await expect(dialog(page).getByRole('alert')).toContainText('Couldn’t restore that file.');
    await chooseImportFile(page, file, 'board-backup.json');
    await expect(dialog(page).getByText('Replace your board with “board-backup.json”?')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await dialog(page).getByRole('button', { name: 'Replace board' }).click();
    await expect(page.getByRole('article', { name: 'Spring launch' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Something else' })).toHaveCount(0);
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the Backup section and the notice pass axe, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await mockStorage(page, 'refuses');
    const bridge = await FakeBridge.install(page, { paired: true });
    installBackup(bridge);
    await openBoard(page, '');
    await importBoard(page, data());
    await page.clock.runFor(DEBOUNCE_MS + 1000);
    await expect(notice(page)).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await openSettings(page, 'data', 'sync');
    await dialog(page).locator('[data-settings-section="data"]').scrollIntoViewIfNeeded();
    await expect(backupLine(page)).toContainText('saved');
    await expectNoSeriousA11yViolations(page);
  });
}
