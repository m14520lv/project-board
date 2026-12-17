import type { Page } from '@playwright/test';
import { boardOf, importBoard, item, openMoreSettings, openSettings, project } from './boards';
import { FakeBridge } from './bridge';
import { installChat } from './chatBridge';
import { expect, expectNoSeriousA11yViolations, openBoard, settle, SETUP_KEY, test } from './fixtures';
import { atStop, startTour, tour, tourButton, welcomeField } from './tour';

/** §19 the first-run tour (D-131, D-154). These specs start like a brand-new visitor: nothing done on this device. */
test.use({ setupSeen: false });

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const board = (page: Page) => page.getByRole('main', { name: 'Board' });

test('quick walkthrough keeps the first item editable, skips, and replays without changing setup', async ({ page }) => {
  await openBoard(page, '');
  await welcomeField(page).fill('Launch');
  await welcomeField(page).press('Enter');
  const item = page.getByRole('textbox', {name:'Checklist item'});
  await expect(item).toBeFocused();
  await item.fill('Send the draft');
  await page.getByRole('button', {name:/Quick walkthrough/}).click();
  await atStop(page, 'planning');
  await expectNoSeriousA11yViolations(page);
  await tourButton(page, 'Skip tour').click();
  await expect(tour(page)).toBeHidden();
  await expect(item).toHaveValue('Send the draft');
  await openSettings(page);
  await expect(settings(page).locator('h3 button[aria-expanded="true"]')).toHaveCount(0);
  const sync = settings(page).locator('[data-settings-section="sync"] > h3 button');
  await page.keyboard.press('Tab');
  await expect(sync).toBeFocused();
  await sync.press('Space');
  await expect(sync).toHaveAttribute('aria-expanded','true');
  await sync.press('Enter');
  await expect(sync).toHaveAttribute('aria-expanded','false');
  await openMoreSettings(page);
  await settings(page).getByRole('button', {name:'Quick walkthrough'}).click();
  for (const stop of ['planning', 'capture', 'actions', 'protection']) {
    await atStop(page, stop);
    await tourButton(page, stop === 'protection' ? 'Done' : 'Next').click();
  }
  await expect(tour(page)).toBeHidden();
  expect(await page.evaluate(key => localStorage.getItem(key), SETUP_KEY)).toBeNull();
  await page.reload();
  await expect(page.getByRole('article', {name:'Launch'})).toBeVisible();
  await expect(page.getByRole('button', {name:/Quick walkthrough/})).toHaveCount(0);
});

/** The board as saved in IndexedDB, to know a change is on disk before a reload. */
function stored(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ projects: unknown[]; settings: { setupDone?: boolean; chat?: boolean } } | undefined>((resolve, reject) => {
        const open = indexedDB.open('project-board');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const req = open.result.transaction('kv').objectStore('kv').get('board');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        };
      }),
  );
}

/** The coach mark's box and the spotlight's ring, in viewport pixels. */
async function geometry(page: Page) {
  return page.evaluate(() => {
    const box = document.querySelector('[role="dialog"][data-stop]')!.getBoundingClientRect();
    const ring = document.querySelector('[data-spotlight]')?.getBoundingClientRect() ?? null;
    return { box: { x: box.x, y: box.y, width: box.width, height: box.height }, ring: ring && { x: ring.x, y: ring.y, width: ring.width, height: ring.height } };
  });
}

test('a first run opens on the welcome board, not a tour; the tour is one click away, and Done sticks across reloads', async ({ page }) => {
  await openBoard(page, '');
  // §19.1: nothing modal over the board, and the caret is already in the first-project field.
  await expect(board(page).getByRole('heading', { name: 'Welcome to your board' })).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
  await expect(welcomeField(page)).toBeFocused();
  await expect(board(page).getByRole('button', { name: 'Take the tour' })).toBeVisible();
  await expect(board(page).getByRole('link', { name: 'Try the demo' })).toBeVisible();
  // No proactive notice on an empty board (§9.1).
  await expect(page.locator('[data-backup-notice]')).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);

  // Opened from the board, the tour starts at Sync: the board already said welcome.
  await startTour(page);
  await expect(tour(page)).toHaveAttribute('aria-modal', 'true');
  await expect(tour(page).getByText('1 of 4', { exact: true })).toBeVisible();
  await expect(page.getByText('Step 1 of 4: Sync to your own GitHub')).toBeAttached();
  await expect(tourButton(page, 'Next')).toBeFocused();
  await expect(tour(page).getByRole('button', { name: 'Back', exact: true })).toHaveCount(0);
  await expect(tour(page).getByRole('button', { name: 'Set up sync' })).toBeVisible();
  // The spotlight sits over the header's sync dot, and the box sits below it.
  await settle(page, 30);
  const dot = (await page.getByRole('banner').getByRole('button', { name: /^Sync status:/ }).boundingBox())!;
  const g = await geometry(page);
  expect(g.ring!.x).toBeLessThanOrEqual(dot.x);
  expect(g.ring!.x + g.ring!.width).toBeGreaterThanOrEqual(dot.x + dot.width);
  expect(g.box.y).toBeGreaterThan(dot.y + dot.height);
  await expectNoSeriousA11yViolations(page);

  await tourButton(page, 'Next').click();
  // The fixture refuses every request to the bridge port, so this is "not installed": one install stop instead of four.
  await atStop(page, 'bridge', 'Optional: the bridge');
  await expect(tour(page).getByText('Bridge: Not found on this Mac')).toBeVisible();
  // D-152: a red dot beside the reason.
  await expect(tour(page).locator('p[data-state]').filter({ hasText: /^Bridge: / })).toHaveAttribute('data-state', 'error');
  const origin = new URL(page.url()).origin;
  await expect(tour(page).locator('code')).toHaveText(`npm run bridge:install -- --origin ${origin}`);
  await expectNoSeriousA11yViolations(page);

  // Arrow keys move too.
  await page.keyboard.press('ArrowLeft');
  await atStop(page, 'sync');
  await page.keyboard.press('ArrowRight');
  await atStop(page, 'bridge');
  await tourButton(page, 'Next').click();
  await atStop(page, 'suggestions', 'Quiet suggestions');
  await tour(page).getByRole('checkbox', { name: /^Suggestions/ }).uncheck();
  await tourButton(page, 'Next').click();
  await atStop(page, 'done', 'You’re all set');
  await expect(tour(page).getByRole('button', { name: 'Skip tour', exact: true })).toHaveCount(0);
  await tourButton(page, 'Done').click();
  await expect(tour(page)).toHaveCount(0);
  // The welcome stays for this visit, with focus back where the tour started.
  await expect(board(page).getByRole('heading', { name: 'Welcome to your board' })).toBeVisible();
  await expect(board(page).getByRole('button', { name: 'Take the tour' })).toBeFocused();

  // The synced flag alone marks it done: clear this device's flag, and the saved board still says so.
  await expect.poll(async () => (await stored(page))?.settings.setupDone).toBe(true);
  await page.evaluate((key) => localStorage.removeItem(key), SETUP_KEY);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible();
  await expect(welcomeField(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(tour(page)).toHaveCount(0);

  // The choice made during the tour was kept.
  await openSettings(page, 'assist');
  await expect(settings(page).getByRole('checkbox', { name: /^Suggestions/ })).not.toBeChecked();
});

test('a new person types a first item without a click: a project name, Enter, then the item (§19.1)', async ({ page }) => {
  await openBoard(page, '');
  await expect(welcomeField(page)).toBeFocused();
  await page.keyboard.type('Spring launch');
  await page.keyboard.press('Enter');
  const card = page.getByRole('article', { name: 'Spring launch', exact: true });
  await expect(card).toBeVisible();
  // The caret is in the card's first row.
  await expect(card.locator('[data-item-id] textarea')).toBeFocused();
  await page.keyboard.type('Draft the launch checklist');
  await expect(card.getByRole('textbox', { name: 'Checklist item' })).toHaveValue('Draft the launch checklist');
  await expect
    .poll(async () => (await stored(page))?.projects.flatMap((p) => (p as { items: { text: string }[] }).items.map((i) => i.text)))
    .toEqual(['Draft the launch checklist']);
  // Now there's something to lose: the one proactive notice is sync's, and nothing else asks for attention.
  await expect(page.locator('[data-backup-notice]')).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
});

test('Start with an empty field keeps the caret there and adds nothing', async ({ page }) => {
  await openBoard(page, '');
  await board(page).getByRole('button', { name: 'Start' }).click();
  await expect(welcomeField(page)).toBeFocused();
  await expect(page.getByRole('article')).toHaveCount(0);
});

test('with a bridge that offers chat, every stop shows, and Chat to-dos comes pre-switched on', async ({ page }) => {
  const bridge = await FakeBridge.install(page, { paired: true });
  const chat = installChat(bridge);
  await openBoard(page, '');
  // A paired bridge counts as set up, so this run comes from Settings.
  await openSettings(page);
  await openMoreSettings(page);
  await settings(page).getByRole('button', { name: 'Run setup again' }).click();
  await atStop(page, 'welcome');
  await expect(tour(page).getByText('1 of 8', { exact: true })).toBeVisible();
  await tourButton(page, 'Start').click();
  await tourButton(page, 'Next').click();
  await atStop(page, 'tracker', 'Connect Work tracker');
  await expect(tour(page).getByRole('button', { name: 'Sync now' })).toBeVisible();
  await tourButton(page, 'Next').click();
  await atStop(page, 'ai', 'AI capture and plans');
  await expect(tour(page).getByRole('checkbox', { name: /^AI capture/ })).toBeChecked();
  await tourButton(page, 'Next').click();
  await atStop(page, 'calendar', 'Your work calendar');
  await tourButton(page, 'Next').click();
  await atStop(page, 'suggestions');
  await tourButton(page, 'Next').click();
  await atStop(page, 'chat', 'Chat to-dos');
  await expect(tour(page).getByRole('checkbox', { name: /^Chat to-dos/ })).toBeChecked();
  await settle(page, 30);
  await expectNoSeriousA11yViolations(page);
  // Nothing is read until the tour ends with it on.
  expect(chat.reads).toEqual([]);
  expect((await stored(page))?.settings.chat).toBe(false);
  await tourButton(page, 'Next').click();
  await tourButton(page, 'Done').click();
  await expect(tour(page)).toHaveCount(0);
  await expect.poll(async () => (await stored(page))?.settings.chat).toBe(true);
  await expect.poll(() => chat.reads.length).toBeGreaterThan(0);
  await openSettings(page, 'assist');
  await expect(settings(page).getByRole('checkbox', { name: /^Chat to-dos/ })).toBeChecked();
});

test('switching Chat to-dos off in the tour keeps it off', async ({ page }) => {
  const bridge = await FakeBridge.install(page);
  const chat = installChat(bridge);
  await openBoard(page, '');
  await startTour(page);
  await tourButton(page, 'Next').click();
  // D-152: running but not yet connected says Disconnected in red at the tracker stop.
  await atStop(page, 'tracker');
  const line = tour(page).locator('p[data-state]').filter({ hasText: /^Bridge: / });
  await expect(line).toHaveText('Bridge: Disconnected');
  await expect(line).toHaveAttribute('data-state', 'error');
  await tourButton(page, 'Back').click();
  for (const stop of ['sync', 'tracker', 'ai', 'calendar', 'suggestions']) {
    await atStop(page, stop);
    await tourButton(page, 'Next').click();
  }
  await atStop(page, 'chat');
  await tour(page).getByRole('checkbox', { name: /^Chat to-dos/ }).uncheck();
  await page.keyboard.press('Escape');
  await expect(tour(page)).toHaveCount(0);
  await expect.poll(async () => (await stored(page))?.settings.setupDone).toBe(true);
  expect((await stored(page))?.settings.chat).toBe(false);
  expect(chat.reads).toEqual([]);
});

test('Skip tour closes it for good on this device, and Settings can run it again', async ({ page }) => {
  await openBoard(page, '');
  await startTour(page);
  await tourButton(page, 'Skip tour').click();
  await expect(tour(page)).toHaveCount(0);
  await expect(board(page).getByRole('button', { name: 'Take the tour' })).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(tour(page)).toHaveCount(0);

  await openSettings(page);
  await openMoreSettings(page);
  await settings(page).getByRole('button', { name: 'Run setup again' }).click();
  await expect(settings(page)).toBeHidden();
  await atStop(page, 'welcome');
  await expect(tourButton(page, 'Start')).toBeFocused();

  // Focus stays in the coach mark.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"][data-stop]'))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(tour(page)).toHaveCount(0);
  // Focus goes back to the header's Settings button, where the run started.
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
});

test('Run setup again with the tour already loaded: Settings is gone before it opens, and Esc closes it back to Settings', async ({ page }) => {
  await openBoard(page, '');
  await startTour(page);
  await tourButton(page, 'Skip tour').click();
  await expect(tour(page)).toHaveCount(0);
  // No reload: the tour's chunk is loaded, so nothing but Settings' exit stands between the click and the tour.
  await openSettings(page);
  await openMoreSettings(page);
  await settings(page).getByRole('button', { name: 'Run setup again' }).click();
  await atStop(page, 'welcome');
  await expect(settings(page)).toHaveCount(0);
  await expect(tourButton(page, 'Start')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(tour(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
});

test('the demo never shows the tour, and has no Run setup again', async ({ page }) => {
  await openBoard(page, '?demo=1');
  await page.waitForTimeout(500);
  await expect(tour(page)).toHaveCount(0);
  await openSettings(page);
  await expect(page.getByRole('button', { name: 'Run setup again' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Advanced' })).toHaveCount(0);
});

test('Try the demo opens the demo board', async ({ page }) => {
  await openBoard(page, '');
  await board(page).getByRole('link', { name: 'Try the demo' }).click();
  await expect(page).toHaveURL(/\?demo=1$/);
  await expect(page.getByRole('main', { name: 'Board' }).locator('article').first()).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
});

test('an existing board with projects never sees the tour, even saved before the flag existed', async ({ page }) => {
  await openBoard(page, '');
  // boardOf uses the default settings, so setupDone is false, like a board from before §19.
  await importBoard(page, boardOf([project('p1', 'Website refresh', [item('a', 'Draft the landing copy')])], { setupDone: false }));
  await expect.poll(async () => (await stored(page))?.projects.length).toBe(1);
  await page.evaluate((key) => localStorage.removeItem(key), SETUP_KEY);
  await page.reload();
  await expect(page.getByRole('article', { name: 'Website refresh', exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(tour(page)).toHaveCount(0);
  await expect(welcomeField(page)).toHaveCount(0);
});

test('with reduced motion the box jumps between stops, and only short fades run', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openBoard(page, '');
  await startTour(page);
  await settle(page, 20);
  const before = await geometry(page);
  await tourButton(page, 'Next').click();
  await atStop(page, 'bridge');
  const durations = await page.evaluate(() => document.getAnimations().map((a) => Number(a.effect?.getTiming().duration ?? 0)));
  expect(durations.every((d) => d <= 120)).toBe(true);
  const early = await page.evaluate(() => new Promise<number>((r) => requestAnimationFrame(() => r(document.querySelector('[role="dialog"][data-stop]')!.getBoundingClientRect().x))));
  await settle(page, 20);
  const after = await geometry(page);
  expect(after.box.x).not.toBe(before.box.x);
  expect(early).toBe(after.box.x);
});

test('the Sync stop holds the same step cards as Settings, and the tour’s own buttons step aside while they are open', async ({ page }) => {
  await openBoard(page, '');
  await startTour(page);
  await tour(page).getByRole('button', { name: 'Set up sync' }).click();
  await expect(tour(page).getByText('Step 2 of 5').first()).toBeVisible();
  await expect(tourButton(page, 'Next')).toHaveCount(1);
  await expect(tour(page).getByRole('button', { name: 'Back', exact: true })).toHaveCount(0);
  await tour(page).getByRole('textbox', { name: 'Your repository' }).fill('git@github.com:octo-example/board-data.git');
  await expect(tour(page).getByText('Owner octo-example · Name board-data')).toBeVisible();
  // Arrow keys type in the field instead of moving the tour.
  await page.keyboard.press('ArrowLeft');
  await atStop(page, 'sync');
  await tour(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(tour(page).getByRole('button', { name: 'Set up sync' })).toBeVisible();
  await expect(tourButton(page, 'Next')).toBeVisible();
  // From the board the tour starts at Sync, so there is nothing to go back to.
  await expect(tourButton(page, 'Back')).toHaveCount(0);
  await expect(tour(page).getByText('1 of 4', { exact: true })).toBeVisible();
});

test('the spotlight and the box follow their target when the window resizes', async ({ page }) => {
  await openBoard(page, '');
  await startTour(page);
  await page.setViewportSize({ width: 1000, height: 760 });
  await settle(page, 40);
  const dot = (await page.getByRole('banner').getByRole('button', { name: /^Sync status:/ }).boundingBox())!;
  const g = await geometry(page);
  expect(g.ring!.x).toBeLessThanOrEqual(dot.x);
  expect(g.ring!.x + g.ring!.width).toBeGreaterThanOrEqual(dot.x + dot.width);
  expect(g.box.x + g.box.width).toBeLessThanOrEqual(1000 - 8);
});

test('at 390 px the coach mark is a full-width card docked at the bottom, pointing up', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBoard(page, '');
  await startTour(page);
  await settle(page, 30);
  const g = await geometry(page);
  expect(g.box.width).toBeGreaterThan(360);
  expect(g.box.x).toBeGreaterThanOrEqual(8);
  expect(Math.round(g.box.y + g.box.height)).toBeLessThanOrEqual(844 - 8);
  expect(g.box.y).toBeGreaterThan(844 / 2);
  expect(g.ring!.y + g.ring!.height).toBeLessThan(g.box.y);
  await expectNoSeriousA11yViolations(page);
  await tourButton(page, 'Next').click();
  await atStop(page, 'bridge');
  await tourButton(page, 'Next').click();
  // The rail is a tab here, so Suggestions points at the Today tab and the box sits above it.
  await atStop(page, 'suggestions');
  await settle(page, 30);
  const tab = (await page.getByRole('tab', { name: 'Today' }).boundingBox())!;
  expect((await geometry(page)).box.y + (await geometry(page)).box.height).toBeLessThan(tab.y);
});
