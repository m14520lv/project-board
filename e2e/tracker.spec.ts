import type { Page } from '@playwright/test';
import type { Project, StatusEntry } from '../src/logic/schema';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { APP_ORIGIN, BRIDGE, BRIDGE_TOKEN, FakeBridge, ITEMS, TOKEN_KEY } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';

/** §17 linked tracker items, against a fake bridge. Nothing here can reach a real bridge or tracker. */

const TRACKER = { name: 'Work tracker', label: 'WT', autoPost: false as const };

const status = (id: string, text: string, createdAt: string, over: Partial<StatusEntry> = {}): StatusEntry => ({
  id,
  text,
  createdAt,
  updatedAt: createdAt,
  ...over,
});

const link = (id = 2062, over: Partial<NonNullable<Project['tracker']>['cached']> = {}): NonNullable<Project['tracker']> => ({
  id,
  orgId: 7,
  url: `https://tracker.example.com/items/${id}`,
  cached: {
    name: 'Old cached name',
    status: 'unknown',
    statusLabel: '',
    dri: null,
    shipDate: null,
    latestUpdate: null,
    fetchedAt: '2026-11-20T12:00:00.000Z',
    ...over,
  },
});

/** Unlinked, with a stale local status (Overdue) that an imported update will replace. */
const checkout = (over: Partial<Project> = {}) =>
  project('p1', 'Checkout', [item('i1', 'Write the brief')], {
    status: { current: status('s-old', 'Old local status', '2026-11-20T18:00:00.000Z'), history: [] },
    ...over,
  });

/** Linked, with my own status from this morning: newer than every update on the item. */
const linkedCheckout = (over: Partial<Project> = {}) =>
  checkout({ tracker: link(), status: { current: status('s-mine', 'Payment form is done', '2026-12-02T16:00:00.000Z'), history: [] }, ...over });

async function setup(page: Page, projects: Project[], opts: Parameters<typeof FakeBridge.install>[1] = { paired: true }, settings = {}) {
  const bridge = await FakeBridge.install(page, opts);
  await openBoard(page, '');
  await importBoard(page, boardOf(projects, { tracker: TRACKER, ...settings }));
  return bridge;
}

const card = (page: Page, name = 'Checkout') => page.getByRole('article', { name });

async function syncNow(page: Page) {
  await openSettings(page, 'tracker');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByRole('button', { name: 'Sync now' }).click();
  await expect(dialog.getByText(/Bridge: Connected · Synced just now/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

async function openLink(page: Page, name = 'Checkout') {
  await card(page, name).hover();
  await card(page, name).getByRole('button', { name: `Link ${name} to a WT item` }).click();
  const dialog = page.getByRole('dialog', { name: `Link ${name} to a Work tracker item` });
  await expect(dialog).toHaveCSS('opacity', '1');
  return dialog;
}

async function openPreview(page: Page, id = 2062) {
  await card(page).getByRole('button', { name: new RegExp(`^WT ${id}: .*Show Work tracker details$`) }).click();
  const dialog = page.getByRole('dialog', { name: `Work tracker #${id} details` });
  await expect(dialog).toHaveCSS('opacity', '1');
  return dialog;
}

const toast = (page: Page, text: string | RegExp) => page.getByRole('status').locator('> *', { hasText: text });

test.describe('linking', () => {
  test('by name: results show #id, name, status, and DRI; picking links, imports, and resets the overdue clock', async ({ page }) => {
    await setup(page, [checkout()]);
    const c = card(page);
    await expect(c.getByRole('img', { name: 'Overdue' })).toBeVisible();
    const edited = await c.locator('time').first().textContent();

    const dialog = await openLink(page);
    await dialog.getByRole('combobox', { name: 'Search Work tracker' }).fill('checkout');
    const options = dialog.getByRole('option');
    await expect(options).toHaveCount(2);
    await expect(options.first()).toContainText('#2062');
    await expect(options.first()).toContainText('Checkout redesign');
    await expect(options.first()).toContainText('On Track');
    await expect(options.first()).toContainText('Jordan Example');
    await expect(options.nth(1)).toContainText('At Risk');
    await expectNoSeriousA11yViolations(page);
    await options.first().click();

    await expect(dialog).toBeHidden();
    await expect(c.getByRole('button', { name: 'WT 2062: On Track. Show Work tracker details' })).toBeVisible();
    await expect(c.getByRole('button', { name: 'WT 2062: On Track. Show Work tracker details' })).toHaveText('WT 2062');
    // The newest imported update is now the status, and the overdue clock restarts from it.
    await expect(c.getByText('Imported', { exact: true })).toHaveAccessibleDescription('Imported from Work tracker #2062');
    await expect(c.getByRole('button', { name: /^This week:/ })).toBeVisible();
    await expect(c.getByRole('img', { name: 'Overdue' })).toHaveCount(0);
    // Linking and importing are not edits.
    await expect(c.locator('time').first()).toHaveText(edited!);
  });

  test('by name, word by word: any order, matched words in bold', async ({ page }) => {
    await setup(page, [checkout()]);
    const dialog = await openLink(page);
    await dialog.getByRole('combobox').fill('redesign checkout');
    const options = dialog.getByRole('option');
    await expect(options).toHaveCount(1);
    await expect(options.first().locator('mark')).toHaveText(['Checkout', 'redesign']);
    await expect(options.first()).toContainText('Checkout redesign');
  });

  test('typing on keeps the last results up while the next search runs, and only the latest answer lands', async ({ page }) => {
    const bridge = await setup(page, [checkout()]);
    const dialog = await openLink(page);
    const input = dialog.getByRole('combobox');
    await input.fill('checkout');
    await expect(dialog.getByRole('option')).toHaveCount(2);
    bridge.searchDelayMs = 600;
    await input.fill('checkout lat');
    await expect(dialog.getByRole('status')).toHaveText('Searching…');
    await expect(dialog.getByRole('listbox')).toHaveAttribute('aria-busy', 'true');
    await expect(dialog.getByRole('option')).toHaveCount(2);
    await input.fill('checkout late');
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await expect(dialog.getByRole('option').first()).toContainText('Checkout latency');
    await expect(dialog.getByRole('listbox')).toHaveAttribute('aria-busy', 'false');
    expect(bridge.searches.at(-1)).toBe('checkout late');
  });

  test('by number: Enter before results arrive links the match', async ({ page }) => {
    await setup(page, [checkout()]);
    const dialog = await openLink(page);
    const input = dialog.getByRole('combobox');
    await input.fill('#2063');
    await input.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(card(page).getByRole('button', { name: 'WT 2063: At Risk. Show Work tracker details' })).toBeVisible();
  });

  test('by number: Enter in the same moment as the typing still links the match', async ({ page }) => {
    await setup(page, [checkout()]);
    const dialog = await openLink(page);
    // Type and press Enter in one task, before React re-renders with the new search, as a fast typist on a busy machine does.
    await dialog.getByRole('combobox').evaluate((el: HTMLInputElement) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '#2063');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    await expect(dialog).toBeHidden();
    await expect(card(page).getByRole('button', { name: 'WT 2063: At Risk. Show Work tracker details' })).toBeVisible();
  });

  test('by pasted link', async ({ page }) => {
    await setup(page, [checkout()]);
    const dialog = await openLink(page);
    const input = dialog.getByRole('combobox');
    await input.fill('https://tracker.example.com/work-tracker?org=7&view=tracker&highlight=2062');
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(card(page).getByRole('button', { name: /^WT 2062: / })).toBeVisible();
  });

  test('Esc cancels, and nothing matching says so', async ({ page }) => {
    const bridge = await setup(page, [checkout()]);
    const dialog = await openLink(page);
    await dialog.getByRole('combobox').fill('no such thing');
    await expect(dialog.getByText('No matches.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(card(page).getByRole('button', { name: /^WT \d+: / })).toHaveCount(0);
    expect(bridge.log.filter((l) => l.path.startsWith('/items/2')).length).toBe(0);
  });

  test('the + pill shows only on hover or focus while unlinked', async ({ page }) => {
    await setup(page, [checkout()]);
    const add = card(page).getByRole('button', { name: 'Link Checkout to a WT item' });
    await page.mouse.move(5, 5);
    await expect(add).toHaveCSS('opacity', '0');
    await card(page).hover();
    await expect(add).toHaveCSS('opacity', '1');
    await expect(add).toHaveText('WT');
  });
});

test.describe('preview', () => {
  test('shows cached data, refreshes, clamps the latest update, and flags the ship date', async ({ page }) => {
    await setup(page, [linkedCheckout()]);
    let dialog = await openPreview(page);
    await expect(dialog.getByText('Old cached name')).toBeVisible();
    await dialog.getByRole('button', { name: 'Refresh' }).click();
    await expect(dialog.getByText('Checkout redesign')).toBeVisible();
    await expect(dialog.getByText('On Track')).toBeVisible();
    await expect(dialog.getByText('Jordan Example')).toBeVisible();
    // Dec 7 is 3 workdays out: amber, with a word.
    await expect(dialog.getByText('· soon')).toBeVisible();
    await expect(dialog.getByText('Synced just now')).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Open in Work tracker' })).toHaveAttribute('href', ITEMS[0]!.url);
    await expect(dialog.getByRole('link', { name: 'Open in Work tracker' })).toHaveAttribute('target', '_blank');
    const text = dialog.locator('p', { hasText: 'This week:' });
    const clamped = await text.evaluate((el) => el.scrollHeight > el.clientHeight);
    expect(clamped).toBe(true);
    await dialog.getByRole('button', { name: 'Show more' }).click();
    await expect(dialog.getByRole('button', { name: 'Show less' })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press('Escape');

    dialog = await openPreview(page);
    await dialog.getByRole('button', { name: 'Change link' }).click();
    const change = page.getByRole('dialog', { name: 'Link Checkout to a Work tracker item' });
    await expect(change.getByText('Linked to WT #2062. Pick another to change it.')).toBeVisible();
    const input = change.getByRole('combobox');
    await input.fill('#2063');
    await input.press('Enter');
    dialog = await openPreview(page, 2063);
    await expect(dialog.getByText('· past')).toBeVisible();
    await expect(dialog.getByText('No updates yet.')).toBeVisible();
  });

  test('unlink, with undo', async ({ page }) => {
    await setup(page, [linkedCheckout()]);
    const dialog = await openPreview(page);
    await dialog.getByRole('button', { name: 'Unlink' }).click();
    await expect(card(page).getByRole('button', { name: /^WT 2062: / })).toHaveCount(0);
    await toast(page, 'Unlinked WT #2062').getByRole('button', { name: 'Undo' }).click();
    await expect(card(page).getByRole('button', { name: /^WT 2062: / })).toBeVisible();
  });
});

test.describe('import', () => {
  test('de-duplicates across syncs, follows edits, and keeps my newer status current', async ({ page }) => {
    const bridge = await setup(page, [linkedCheckout()]);
    await syncNow(page);
    await syncNow(page);
    const c = card(page);
    await expect(c.getByRole('button', { name: 'Payment form is done' })).toBeVisible();
    await c.getByRole('button', { name: 'Status history for Checkout' }).click();
    const history = page.getByRole('dialog', { name: 'Status history for Checkout' });
    // My status first, as current (D-159), then the three imports.
    await expect(history.getByRole('listitem')).toHaveCount(4);
    await expect(history.locator('li[aria-current="true"]')).toContainText('Payment form is done');
    await expect(history.getByText('Imported', { exact: true })).toHaveCount(3);
    await page.keyboard.press('Escape');

    bridge.updates[2062]![1] = { ...bridge.updates[2062]![1]!, text: 'Design review done, edited', version: 2, updatedAt: '2026-11-25T18:00:00.000Z' };
    await syncNow(page);
    await c.getByRole('button', { name: 'Status history for Checkout' }).click();
    await expect(history).toHaveCSS('opacity', '1');
    await expect(history.getByRole('listitem')).toHaveCount(4);
    await expect(history.getByText('Design review done, edited')).toBeVisible();
    await page.waitForFunction(() => document.getAnimations().length === 0);
    await expectNoSeriousA11yViolations(page);
  });

  test('new updates posted in the tracker arrive on a later sync; deleted ones are kept, marked, and unmarked if they return (D-150)', async ({ page }) => {
    const sent = status('s-sent', 'Posted from this card', '2026-11-28T18:00:00.000Z', {
      archivedAt: '2026-11-29T18:00:00.000Z',
      sentAt: '2026-11-28T18:05:00.000Z',
      sentExternalId: 'u-0',
      externalItemId: 2062,
    });
    const bridge = await setup(page, [linkedCheckout({ status: { current: status('s-mine', 'Payment form is done', '2026-12-02T16:00:00.000Z'), history: [sent] } })]);
    bridge.addUpdate(2062, { id: 'u-0', text: 'Posted from this card', createdAt: '2026-11-28T18:05:00.000Z', updatedAt: '2026-11-28T18:05:00.000Z', version: 1 });
    await syncNow(page);
    const c = card(page);
    const openHistory = async () => {
      await c.getByRole('button', { name: 'Status history for Checkout' }).click();
      const history = page.getByRole('dialog', { name: 'Status history for Checkout' });
      await expect(history).toHaveCSS('opacity', '1');
      return history;
    };
    // The current status (D-159), my earlier post, and three imports.
    let history = await openHistory();
    await expect(history.getByRole('listitem')).toHaveCount(5);
    await expect(history.getByText(/^Deleted in /)).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Deleted in the tracker, but the list stopped at its page cap: nothing is marked.
    bridge.deleteUpdate(2062, 'u-2');
    bridge.deleteUpdate(2062, 'u-0');
    bridge.listComplete = false;
    await syncNow(page);
    history = await openHistory();
    await expect(history.getByText(/^Deleted in /)).toHaveCount(0);
    await page.keyboard.press('Escape');

    // A complete list: the import and my post stay in the history, struck through and marked, in gray.
    bridge.listComplete = true;
    await syncNow(page);
    history = await openHistory();
    await expect(history.getByRole('listitem')).toHaveCount(5);
    const marks = history.getByText('Deleted in Work tracker', { exact: true });
    await expect(marks).toHaveCount(2);
    for (const text of ['Design review done', 'Posted from this card']) {
      const entry = history.getByRole('listitem').filter({ hasText: text });
      await expect(entry.getByText('Deleted in Work tracker', { exact: true })).toBeVisible();
      await expect(entry.getByText(text, { exact: true })).toHaveCSS('text-decoration-line', 'line-through');
    }
    await expect(history.getByRole('listitem').filter({ hasText: 'Kickoff' }).getByText(/^Deleted in /)).toHaveCount(0);
    await marks.first().hover();
    await expect(page.locator('[class*="bubble"]', { hasText: 'Deleted in' })).toHaveText(/^Deleted in Work tracker #2062 · noticed /);
    await page.waitForFunction(() => document.getAnimations().length === 0);
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press('Escape');

    // Someone posts in the tracker, and the deleted update comes back: the next sync shows both.
    bridge.addUpdate(2062, { id: 'u-4', text: 'Shipped to 10%', createdAt: '2026-12-02T17:00:00.000Z', updatedAt: '2026-12-02T17:00:00.000Z', version: 1 });
    bridge.updates[2062]!.push({ id: 'u-2', text: 'Design review done', createdAt: '2026-11-24T18:00:00.000Z', updatedAt: '2026-11-24T18:00:00.000Z', version: 1 });
    await syncNow(page);
    await expect(c.getByRole('button', { name: 'Shipped to 10%' })).toBeVisible();
    history = await openHistory();
    await expect(history.getByRole('listitem')).toHaveCount(6);
    await expect(history.locator('li[aria-current="true"]')).toContainText('Shipped to 10%');
    await expect(history.getByText('Deleted in Work tracker', { exact: true })).toHaveCount(1);
    await expect(history.getByRole('listitem').filter({ hasText: 'Posted from this card' }).getByText('Deleted in Work tracker', { exact: true })).toBeVisible();
  });

  test('the Imported pill explains itself', async ({ page }) => {
    await setup(page, [checkout({ tracker: link() })]);
    await syncNow(page);
    const pill = card(page).getByText('Imported', { exact: true });
    await pill.hover();
    await expect(page.locator('[class*="bubble"]', { hasText: 'Imported' })).toHaveText('Imported from Work tracker #2062');
  });
});

test.describe('sending', () => {
  const sendButton = (page: Page) => card(page).getByRole('button', { name: 'Post this status to WT #2062' });

  test('the arrow asks first: item, exact text, Cancel focused; only Post update posts, once, never re-imported', async ({ page }) => {
    const bridge = await setup(page, [linkedCheckout()]);
    const c = card(page);
    // On the card row the arrow shows without hovering, and works once the bridge answers.
    await expect(sendButton(page)).toBeVisible();
    await expect(sendButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await sendButton(page).click();
    const confirm = page.getByRole('dialog', { name: 'Post update to WT #2062?' });
    await expect(confirm).toHaveCSS('opacity', '1');
    // The linked item's title, as this card last cached it.
    await expect(confirm.getByText('Old cached name')).toBeVisible();
    await expect(confirm.getByText('Payment form is done', { exact: true })).toBeVisible();
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await expectNoSeriousA11yViolations(page);

    // Esc and Cancel both back out without posting.
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await sendButton(page).click();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    await expect(sendButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(confirm).toBeHidden();
    expect(bridge.posts).toHaveLength(0);

    await sendButton(page).click();
    await confirm.getByRole('button', { name: 'Post update' }).click();
    await expect(toast(page, /^Posted to WT #2062$/)).toBeVisible();
    await expect(c.getByText('Sent', { exact: true }).locator('..')).toHaveAccessibleDescription(/^Posted to WT #2062 · /);
    await expect(sendButton(page)).toHaveCount(0);
    expect(bridge.posts).toHaveLength(1);
    expect(bridge.posts[0]).toMatchObject({ id: 2062, text: 'Payment form is done' });
    expect(bridge.posts[0]!.key).toMatch(/^pb-[A-Za-z0-9_-]+-[0-9a-f]{8}$/);

    await syncNow(page);
    await expect(c.getByRole('button', { name: 'Payment form is done' })).toBeVisible();
    await c.getByRole('button', { name: 'Status history for Checkout' }).click();
    const history = page.getByRole('dialog', { name: 'Status history for Checkout' });
    // The sent status is current, shown once (D-159), and never comes back as an import.
    await expect(history.getByRole('listitem')).toHaveCount(4);
    await expect(history.locator('li[aria-current="true"]')).toContainText('Payment form is done');
    await expect(history.getByText('Payment form is done')).toHaveCount(1);
  });

  test('older own entries can be posted from history, through the same confirm', async ({ page }) => {
    const bridge = await setup(page, [
      linkedCheckout({
        status: {
          current: status('s-mine', 'Payment form is done', '2026-12-02T16:00:00.000Z'),
          history: [status('s-older', 'Started the payment form', '2026-11-30T16:00:00.000Z', { archivedAt: '2026-12-02T16:00:00.000Z' })],
        },
      }),
    ]);
    await card(page).getByRole('button', { name: 'Status history for Checkout' }).click();
    const history = page.getByRole('dialog', { name: 'Status history for Checkout' });
    // The current status leads the list (D-159); the older entry is next.
    const older = history.getByRole('listitem').filter({ hasText: 'Started the payment form' });
    await older.hover();
    await older.getByRole('button', { name: 'Post this status to WT #2062' }).click();
    const confirm = history.getByRole('group', { name: 'Post update to WT #2062?' });
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
    // Esc closes only the confirm, not the history.
    await page.keyboard.press('Escape');
    await expect(confirm).toHaveCount(0);
    await expect(history).toBeVisible();
    await older.getByRole('button', { name: 'Post this status to WT #2062' }).click();
    await confirm.getByRole('button', { name: 'Post update' }).click();
    await expect(older.getByText('Sent', { exact: true }).locator('..')).toHaveAccessibleDescription(/^Posted to WT #2062 · /);
    expect(bridge.posts.map((p) => p.text)).toEqual(['Started the payment form']);
  });

  test('the same text again: the confirm flags it, with the last post time', async ({ page }) => {
    const sent = status('s-sent', 'Payment form is done', '2026-12-01T16:00:00.000Z', {
      archivedAt: '2026-12-02T16:00:00.000Z',
      sentAt: '2026-12-01T16:05:00.000Z',
      sentExternalId: 'posted-old',
    });
    await setup(page, [linkedCheckout({ status: { current: status('s-mine', 'Payment form is done', '2026-12-02T16:00:00.000Z'), history: [sent] } })]);
    await sendButton(page).click();
    const confirm = page.getByRole('dialog', { name: 'Post update to WT #2062?' });
    await expect(confirm.getByText(/^Already posted: this exact text went to WT #2062 on Tue, Dec 1, 2026 at 8:05 AM\.$/)).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press('Escape');
  });

  test('a failed post says Not sent with an icon, posts nothing, and trying again confirms again', async ({ page }) => {
    const bridge = await setup(page, [linkedCheckout()]);
    bridge.postError = { status: 502, error: 'upstream' };
    await sendButton(page).click();
    const confirm = page.getByRole('dialog', { name: 'Post update to WT #2062?' });
    await confirm.getByRole('button', { name: 'Post update' }).click();
    await expect(toast(page, 'Not posted to WT #2062. Try again in a moment.')).toBeVisible();
    const failed = card(page).getByRole('button', { name: 'Not sent to WT #2062. Review and post this status again' });
    await expect(failed).toBeVisible();
    await expect(failed).toHaveText('Not sent');
    await expect(failed.locator('svg')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    expect(bridge.posts).toHaveLength(0);

    bridge.postError = null;
    await failed.click();
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
    expect(bridge.posts).toHaveLength(0);
    await confirm.getByRole('button', { name: 'Post update' }).click();
    await expect(toast(page, /^Posted to WT #2062$/)).toBeVisible();
    expect(bridge.posts).toHaveLength(1);
  });

  test('without a connected bridge the arrow stays, disabled, and says why', async ({ page }) => {
    const bridge = await setup(page, [linkedCheckout()], { paired: true, offline: true });
    await expect(page.getByRole('button', { name: /^Sync status: .*Work tracker: bridge not running/ })).toBeVisible();
    await expect(sendButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(sendButton(page)).toHaveAccessibleDescription('Bridge not reachable');
    // aria-disabled keeps it focusable for its tooltip; Playwright won't click it unforced, a user still can.
    await sendButton(page).click({ force: true });
    await expect(page.getByRole('dialog', { name: 'Post update to WT #2062?' })).toHaveCount(0);
    expect(bridge.posts).toHaveLength(0);
  });

  test('auto-post is gone: no setting, and a board that had it on never posts by itself', async ({ page }) => {
    const bridge = await setup(page, [linkedCheckout()], { paired: true }, { tracker: { ...TRACKER, autoPost: true as unknown as false } } /* as an older app saved it */);
    await openSettings(page, 'tracker');
    await expect(page.getByRole('dialog', { name: 'Settings' }).getByText(/Auto-post/)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
    const c = card(page);
    await c.getByRole('button', { name: 'Payment form is done' }).hover();
    await c.getByRole('button', { name: 'Archive status for Checkout' }).click();
    await c.getByRole('textbox', { name: 'New status for Checkout' }).fill('Not auto');
    await c.getByRole('textbox', { name: 'New status for Checkout' }).press('Enter');
    await expect(c.getByRole('button', { name: 'Not auto' })).toBeVisible();
    await expect(toast(page, 'Posting to')).toHaveCount(0);
    await page.clock.runFor(15_000);
    expect(bridge.posts).toHaveLength(0);
    await expect(sendButton(page)).toBeVisible();
  });
});

test.describe('bridge states', () => {
  test('needs sign-in: a banner with the command to copy, and the header dot says why', async ({ page, browserName }) => {
    if (browserName === 'chromium') await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await setup(page, [linkedCheckout()], { paired: true, state: 'needs_login' });
    const banner = page.getByRole('status').filter({ hasText: 'Sign in to the tracker: run tracker login' });
    // One proactive notice at a time (§9.1): an unbacked board outranks the sign-in banner.
    const notice = page.locator('[data-backup-notice]');
    await expect(notice).toHaveText('Not backed up');
    await expect(banner).toHaveCount(0);
    await notice.click();
    const sync = page.getByRole('dialog', { name: 'Settings' }).locator('[data-settings-section="sync"]');
    await sync.getByRole('button', { name: 'Not now' }).click();
    await sync.getByRole('button', { name: 'Remind me in a week' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
    await expect(notice).toHaveCount(0);
    await expect(banner).toBeVisible();
    await expect(page.getByRole('button', { name: /^Sync status: .*Work tracker: sign-in needed/ })).toBeVisible();
    if (browserName === 'chromium') {
      await banner.getByRole('button', { name: 'Copy' }).click();
      await expect(banner.getByRole('button', { name: 'Copied' })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('tracker login');
    }
    await openSettings(page, 'tracker');
    await expect(page.getByText('Bridge: Needs Work tracker sign-in')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });

  test('bridge offline: cached data, quiet notes, nothing breaks', async ({ page }) => {
    await setup(page, [linkedCheckout({ tracker: link(2062, { name: 'Cached name', status: 'at_risk', statusLabel: 'At Risk' }) })], { paired: true, offline: true });
    await expect(card(page).getByRole('button', { name: 'WT 2062: At Risk. Show Work tracker details' })).toBeVisible();
    await openSettings(page, 'tracker');
    await page.getByRole('button', { name: 'Sync now' }).click();
    await expect(page.getByText('Bridge: Not running on this Mac')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /^Sync status: .*Work tracker: bridge not running/ })).toBeVisible();
    const dialog = await openPreview(page);
    await expect(dialog.getByText('Cached name')).toBeVisible();
    await expect(dialog.getByText(/Bridge not reachable/)).toBeVisible();
  });

  test('tracker off its network: the bridge is running, the VPN hint shows, and Sync now recovers', async ({ page }) => {
    const bridge = await setup(page, [linkedCheckout({ tracker: link(2062, { name: 'Cached name', status: 'at_risk', statusLabel: 'At Risk' }) })], { paired: true });
    bridge.itemError = { status: 503, error: 'needs_network' };
    await openSettings(page, 'tracker');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('button', { name: 'Sync now' }).click();
    await expect(settings.getByText('Bridge: Can’t reach Work tracker from this network')).toBeVisible();
    await expect(settings.getByText('The bridge is running. Connect to the office VPN, then Sync now.')).toBeVisible();
    await expect(settings.locator('[data-settings-section="tracker"] p[data-state]')).toHaveAttribute('data-state', 'error');
    expect(await page.evaluate((key) => localStorage.getItem(key), TOKEN_KEY)).toBe(BRIDGE_TOKEN);
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /^Sync status: .*Work tracker: not reachable from this network/ })).toBeVisible();
    const dialog = await openPreview(page);
    await expect(dialog.getByText('Cached name')).toBeVisible();
    await expect(dialog.getByText('Not reachable from this network. Showing saved data')).toBeVisible();
    await page.keyboard.press('Escape');
    bridge.itemError = null;
    await syncNow(page);
  });

  test('a slow tracker call says so, not that the bridge is gone', async ({ page }) => {
    const bridge = await setup(page, [linkedCheckout()], { paired: true });
    bridge.itemError = { status: 504, error: 'timeout' };
    await openSettings(page, 'tracker');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('button', { name: 'Sync now' }).click();
    await expect(settings.getByText('Bridge: Work tracker is slow to answer. Retrying soon.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /^Sync status: .*Work tracker: slow to answer/ })).toBeVisible();
  });

  test('another device without a bridge: cached data only, no + pill, no requests', async ({ page }) => {
    const bridge = await setup(page, [linkedCheckout(), project('p2', 'Hiring', [])], { paired: false });
    await card(page, 'Hiring').hover();
    await expect(card(page, 'Hiring').getByRole('button', { name: /Link Hiring/ })).toHaveCount(0);
    const dialog = await openPreview(page);
    await expect(dialog.getByText(/Live updates need the bridge on your Mac/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Refresh' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Change link' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await card(page).getByRole('button', { name: 'Payment form is done' }).hover();
    await expect(card(page).getByRole('button', { name: /Post this status/ })).toHaveCount(0);
    expect(bridge.itemRequests()).toEqual([]);
  });

  test('a bridge that does not allow this origin answers nothing', async ({ page }) => {
    const bridge = await setup(page, [linkedCheckout()], { paired: true, allowedOrigin: 'https://someone-else.example' });
    await openSettings(page, 'tracker');
    await page.getByRole('button', { name: 'Sync now' }).click();
    await expect(page.getByText(/^Bridge: Work tracker returned an error/)).toBeVisible();
    expect(bridge.log.length).toBeGreaterThan(0);
    expect(bridge.log.every((l) => l.origin === APP_ORIGIN)).toBe(true);
    await page.keyboard.press('Escape');
    const dialog = await openPreview(page);
    await expect(dialog.getByText('Old cached name')).toBeVisible();
  });
});

test.describe('pairing', () => {
  test('Connect opens the Allow page; Allow pairs this browser; Disconnect revokes it', async ({ page, context }) => {
    const bridge = await setup(page, [checkout()], { paired: false });
    await openSettings(page, 'tracker');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect(settings.getByRole('heading', { name: 'Work tracker' })).toBeVisible();
    const popupPromise = context.waitForEvent('page');
    await settings.getByRole('button', { name: 'Connect Work tracker' }).click();
    const popup = await popupPromise;
    await expect(popup.getByRole('heading', { name: 'Allow Project Board to use Work tracker?' })).toBeVisible();
    await popup.getByRole('button', { name: 'Allow' }).click();
    await expect(settings.getByText(/Bridge: Connected/)).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY)).toBe(BRIDGE_TOKEN);
    await expect(settings.getByText(BRIDGE_TOKEN)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await card(page).hover();
    await expect(card(page).getByRole('button', { name: 'Link Checkout to a WT item' })).toBeVisible();

    await openSettings(page, 'tracker');
    await settings.getByRole('button', { name: 'Disconnect' }).click();
    await expect(settings.getByRole('button', { name: 'Connect Work tracker' })).toBeVisible();
    expect(bridge.log.some((l) => l.method === 'DELETE' && l.path === '/pair' && l.authorized)).toBe(true);
    expect(bridge.tokens.size).toBe(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY)).toBeNull();
    await page.keyboard.press('Escape');
    await card(page).hover();
    await expect(card(page).getByRole('button', { name: /Link Checkout/ })).toHaveCount(0);
  });

  test('Cancel on the Allow page leaves this browser unpaired', async ({ page, context }) => {
    await setup(page, [checkout()], { paired: false });
    await openSettings(page, 'tracker');
    const popupPromise = context.waitForEvent('page');
    await page.getByRole('button', { name: 'Connect Work tracker' }).click();
    const popup = await popupPromise;
    await popup.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Not connected.')).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY)).toBeNull();
  });

  test('without an opener (the page opened as a plain tab), Allow still connects on its own', async ({ page, context }) => {
    await setup(page, [checkout()], { paired: false });
    await openSettings(page, 'tracker');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    const popupPromise = context.waitForEvent('page');
    await settings.getByRole('button', { name: 'Connect Work tracker' }).click();
    const popup = await popupPromise;
    await expect(settings.getByText(/Bridge: Waiting for Allow…/)).toBeVisible();
    await expect(settings.getByText(/This connects on its own/)).toBeVisible();
    await popup.evaluate(() => {
      window.opener = null;
      window.close = () => undefined;
    });
    await popup.getByRole('button', { name: 'Allow' }).click();
    await expect(popup.getByText('Connected.')).toBeVisible();
    await expect(popup.getByRole('link', { name: 'Return to Project Board' })).toHaveAttribute('href', `${APP_ORIGIN}/project-board/`);
    await expect(settings.getByText(/Bridge: Connected/)).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY)).toBe(BRIDGE_TOKEN);
    await expect(settings.getByText(/Waiting for Allow|This connects on its own/)).toHaveCount(0);
  });

  test('if the browser shows nothing, the in-app link opens the Allow page, and that connects too', async ({ page, context }) => {
    await setup(page, [checkout()], { paired: false });
    await openSettings(page, 'tracker');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    const first = context.waitForEvent('page');
    await settings.getByRole('button', { name: 'Connect Work tracker' }).click();
    await (await first).close();
    const second = context.waitForEvent('page');
    await settings.getByRole('link', { name: 'Open the Allow page' }).click();
    const tab = await second;
    expect(await tab.evaluate(() => window.opener)).toBeNull();
    await tab.getByRole('button', { name: 'Allow' }).click();
    await expect(settings.getByText(/Bridge: Connected/)).toBeVisible();
  });

  test('Connect opens the Allow window inside the click, so Safari’s popup rule lets it through (D-149)', async ({ page, context }) => {
    const bridge = await setup(page, [checkout()], { paired: false });
    // Like Safari: a window opened anywhere but inside the user's click (say, after an await) is blocked.
    await page.addInitScript(() => {
      const opens: { url: string; during: string | null }[] = [];
      (window as unknown as { __opens: typeof opens }).__opens = opens;
      const real = window.open.bind(window);
      window.open = ((url?: string | URL, target?: string, features?: string) => {
        const during = window.event?.type ?? null;
        opens.push({ url: String(url), during });
        return during === 'click' ? real(url, target, features) : null;
      }) as typeof window.open;
    });
    await page.reload();
    await openSettings(page, 'tracker');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect.poll(() => bridge.log.filter((l) => l.path === '/health').length).toBeGreaterThan(0);
    // Still loading when pairing starts: a window opened on the Allow page reads as about:blank until it commits.
    bridge.pairPageDelayMs = 1000;
    const popupPromise = context.waitForEvent('page');
    await settings.getByRole('button', { name: 'Connect Work tracker' }).click();
    const popup = await popupPromise;
    const opens = await page.evaluate(() => (window as unknown as { __opens: { url: string; during: string | null }[] }).__opens);
    expect(opens.map((o) => o.during)).toEqual(['click']);
    await expect(popup.getByRole('heading', { name: 'Allow Project Board to use Work tracker?' })).toBeVisible();
    expect(popup.url().startsWith(`${BRIDGE}/pair?`)).toBe(true);
    await expect(settings.getByText(/blocked the Allow window/)).toHaveCount(0);
    await popup.getByRole('button', { name: 'Allow' }).click();
    await expect(settings.getByText(/Bridge: Connected/)).toBeVisible();
    // Loaded once: pointing it at the page again reloads it under the user.
    expect(bridge.log.filter((l) => l.method === 'GET' && l.path === '/pair')).toHaveLength(1);
  });

  test('a blocked Allow window: the in-app link opens it, and Allow connects without clicking Connect again (D-149)', async ({ page, context }) => {
    const bridge = await setup(page, [checkout()], { paired: false });
    await page.addInitScript(() => {
      (window as unknown as { __opens: number }).__opens = 0;
      window.open = (() => {
        (window as unknown as { __opens: number }).__opens++;
        return null;
      }) as typeof window.open;
    });
    await page.reload();
    await openSettings(page, 'tracker');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('button', { name: 'Connect Work tracker' }).click();
    await expect(settings.getByText('Bridge: Waiting for Allow…')).toBeVisible();
    await expect(settings.getByText('Your browser blocked the Allow window. Open the Allow page, click Allow, and come back. This connects on its own.')).toBeVisible();
    // The bridge hasn't seen the page yet, so it answers "expired"; the app keeps waiting.
    await expect.poll(() => bridge.claimAnswers, { timeout: 10_000 }).toContain('expired');
    await expect(settings.getByText('Bridge: Waiting for Allow…')).toBeVisible();
    await expect(settings.getByText(/timed out/)).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);

    const link = settings.getByRole('link', { name: 'Open the Allow page' });
    const href = new URL((await link.getAttribute('href'))!);
    expect(href.origin).toBe(BRIDGE);
    expect(href.searchParams.get('return')).toBe(`${APP_ORIGIN}/project-board/`);
    const tabPromise = context.waitForEvent('page');
    await link.click();
    const tab = await tabPromise;
    expect(await tab.evaluate(() => window.opener)).toBeNull();
    const closed = tab.waitForEvent('close');
    await tab.getByRole('button', { name: 'Allow' }).click();
    await closed;
    await page.bringToFront();
    await expect(settings.getByText(/Bridge: Connected/)).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY)).toBe(BRIDGE_TOKEN);
    expect(await page.evaluate(() => (window as unknown as { __opens: number }).__opens)).toBe(1);
  });

  test('where the Allow page can’t close, its way back goes only to the app, which opens connected (D-149)', async ({ page, context }) => {
    const bridge = await setup(page, [checkout()], { paired: false });
    await openSettings(page, 'tracker');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    const popupPromise = context.waitForEvent('page');
    await settings.getByRole('button', { name: 'Connect Work tracker' }).click();
    const popup = await popupPromise;
    await expect(popup.getByRole('heading', { name: 'Allow Project Board to use Work tracker?' })).toBeVisible();
    const allowUrl = new URL(popup.url());
    expect(allowUrl.searchParams.get('return')).toBe(`${APP_ORIGIN}/project-board/`);
    await popup.evaluate(() => {
      window.opener = null;
      window.close = () => undefined;
    });
    await popup.getByRole('button', { name: 'Allow' }).click();
    const back = popup.getByRole('link', { name: 'Return to Project Board' });
    await expect(back).toHaveAttribute('href', `${APP_ORIGIN}/project-board/`);
    await expect(settings.getByText(/Bridge: Connected/)).toBeVisible();
    // Followed in a page of its own: WebKit swaps the opener-less popup's process on the cross-origin navigation.
    const app = await context.newPage();
    await app.goto((await back.getAttribute('href'))!);
    await openSettings(app, 'tracker');
    await expect(app.getByRole('dialog', { name: 'Settings' }).getByText(/Bridge: Connected/)).toBeVisible();

    // A forged way back to another origin falls back to the app's own root.
    for (const forged of ['https://evil.example/project-board/', 'javascript:alert(1)']) {
      allowUrl.searchParams.set('return', forged);
      const other = await context.newPage();
      await other.goto(allowUrl.href);
      await expect(other.locator('#back a')).toHaveAttribute('href', `${APP_ORIGIN}/`);
      await other.close();
    }
    expect(bridge.tokens.size).toBe(1);
  });

  test('a token another tab claimed connects this one too, and its Disconnect disconnects this one', async ({ page, context }) => {
    const bridge = await setup(page, [checkout()], { paired: false });
    await openSettings(page, 'tracker');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    const other = await context.newPage();
    await other.goto(page.url());
    bridge.tokens.add(BRIDGE_TOKEN);
    await expect(other.getByRole('main', { name: 'Board' }).locator('article').first()).toBeVisible();
    await other.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, BRIDGE_TOKEN] as const);
    await expect(settings.getByText(/Bridge: Connected/)).toBeVisible();
    await other.evaluate((k) => localStorage.removeItem(k), TOKEN_KEY);
    await expect(settings.getByRole('button', { name: 'Connect Work tracker' })).toBeVisible();
  });

  test('a pairing claim works once, and only from the app’s origin', async ({ page, context }) => {
    const bridge = await setup(page, [checkout()], { paired: false });
    await openSettings(page, 'tracker');
    const popupPromise = context.waitForEvent('page');
    await page.getByRole('button', { name: 'Connect Work tracker' }).click();
    const popup = await popupPromise;
    await expect.poll(() => bridge.claims.length).toBeGreaterThan(0);
    const verifier = bridge.claims[0];
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(popup.url()).not.toContain(verifier);
    const claimFrom = (p: typeof page) =>
      p.evaluate(
        async ([url, v]) => {
          try {
            const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ verifier: v }) });
            return r.status === 200 ? ((await r.json()) as { status: string }).status : r.status;
          } catch {
            return 'blocked';
          }
        },
        [`${BRIDGE}/pair/claim`, verifier] as const,
      );
    expect(await claimFrom(popup)).toBe(403);

    await popup.getByRole('button', { name: 'Allow' }).click();
    await expect(page.getByText(/Bridge: Connected/)).toBeVisible();
    expect(await claimFrom(page)).toBe('expired');
  });

  test('an Allow page left too long says it expired, and so does the app', async ({ page, context }) => {
    const bridge = await setup(page, [checkout()], { paired: false });
    await openSettings(page, 'tracker');
    const popupPromise = context.waitForEvent('page');
    await page.getByRole('button', { name: 'Connect Work tracker' }).click();
    const popup = await popupPromise;
    // The app counts "expired" only once the bridge has seen the page (D-149).
    await expect.poll(() => bridge.claimAnswers).toContain('waiting');
    bridge.expirePairings();
    await popup.getByRole('button', { name: 'Allow' }).click();
    await expect(popup.getByText('This request expired.')).toBeVisible();
    await expect(page.getByText('Not connected: the Allow page timed out. Click Connect to try again.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Connect Work tracker' })).toBeVisible();
    expect(bridge.tokens.size).toBe(0);
  });

  test('Cancel in Settings stops waiting for Allow', async ({ page, context }) => {
    await setup(page, [checkout()], { paired: false });
    await openSettings(page, 'tracker');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    const popupPromise = context.waitForEvent('page');
    await settings.getByRole('button', { name: 'Connect Work tracker' }).click();
    await popupPromise;
    await expect(settings.getByRole('link', { name: 'Open the Allow page' })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await settings.getByRole('button', { name: 'Cancel' }).click();
    await expect(settings.getByText('Not connected.')).toBeVisible();
    await expect(settings.getByRole('button', { name: 'Connect Work tracker' })).toBeVisible();
  });

  test('a bridge from before claims still pairs through the opener', async ({ page, context }) => {
    await setup(page, [checkout()], { paired: false, legacyPairing: true });
    await openSettings(page, 'tracker');
    const popupPromise = context.waitForEvent('page');
    await page.getByRole('button', { name: 'Connect Work tracker' }).click();
    const popup = await popupPromise;
    await popup.getByRole('button', { name: 'Allow' }).click();
    await expect(page.getByText(/Bridge: Connected/)).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY)).toBe(BRIDGE_TOKEN);
  });

  test('revoked on the bridge: the next sync notices and offers Connect again', async ({ page }) => {
    const bridge = await setup(page, [linkedCheckout()]);
    await syncNow(page);
    bridge.tokens.clear();
    await openSettings(page, 'tracker');
    await page.getByRole('button', { name: 'Sync now' }).click();
    await expect(page.getByRole('button', { name: 'Connect Work tracker' })).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY)).toBeNull();
  });

  test('without a running bridge, Connect explains how to start it', async ({ page }) => {
    await setup(page, [checkout()], { paired: false, offline: true });
    await openSettings(page, 'tracker');
    await page.getByRole('button', { name: 'Connect Work tracker' }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect(settings.getByText('Bridge: Not found on this Mac')).toBeVisible();
    await expect(settings.locator('code')).toHaveText(`npm run bridge:install -- --origin ${APP_ORIGIN}`);
  });
});

test.describe('bridge status line (D-152)', () => {
  /** The line's state, its state word, and whether the dot and the word wear the given tokens. */
  async function readLine(page: Page) {
    const line = page.getByRole('dialog', { name: 'Settings' }).locator('[data-settings-section="tracker"] p[data-state]');
    await expect(line).toBeVisible();
    return line.evaluate((p) => {
      const probe = (v: string) => {
        const el = document.createElement('span');
        el.style.color = `var(${v})`;
        p.append(el);
        const c = getComputedStyle(el).color;
        el.remove();
        return c;
      };
      const dot = p.querySelector('span[aria-hidden="true"]')!;
      const word = p.querySelector('span:not([aria-hidden]) > span')!;
      const box = dot.getBoundingClientRect();
      return {
        state: p.dataset.state,
        word: word.textContent,
        dot: getComputedStyle(dot).backgroundColor,
        wordColor: getComputedStyle(word).color,
        lineColor: getComputedStyle(p).color,
        size: [box.width, box.height],
        tokens: { ok: probe('--ok'), okText: probe('--ok-text'), alert: probe('--alert-text'), text2: probe('--text-2') },
      };
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}: green dot and "Connected" when connected, red dot and "Disconnected" when not, text stays gray`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      const bridge = await setup(page, [checkout()], { paired: true });
      await syncNow(page);
      await openSettings(page, 'tracker');
      let line = await readLine(page);
      expect(line.state).toBe('synced');
      expect(line.word).toBe('Connected');
      expect(line.dot).toBe(line.tokens.ok);
      expect(line.wordColor).toBe(line.tokens.okText);
      expect(line.lineColor).toBe(line.tokens.text2);
      expect(line.size).toEqual([7, 7]);
      await expectNoSeriousA11yViolations(page);

      await page.getByRole('button', { name: 'Disconnect' }).click();
      await expect(page.getByRole('button', { name: 'Connect Work tracker' })).toBeVisible();
      line = await readLine(page);
      expect(line.state).toBe('error');
      expect(line.word).toBe('Disconnected');
      expect(line.dot).toBe(line.tokens.alert);
      expect(line.wordColor).toBe(line.tokens.alert);
      expect(line.lineColor).toBe(line.tokens.text2);
      await expectNoSeriousA11yViolations(page);

      bridge.offline = true;
      await page.getByRole('button', { name: 'Connect Work tracker' }).click();
      await expect(page.getByText('Bridge: Not found on this Mac')).toBeVisible();
      line = await readLine(page);
      expect([line.state, line.dot]).toEqual(['error', line.tokens.alert]);
    });
  }

  test('a paired bridge that stops answering turns the header dot red, with its words in the tooltip', async ({ page }) => {
    await setup(page, [linkedCheckout()], { paired: true, offline: true });
    const dot = page.getByRole('button', { name: /^Sync status: .*Work tracker: bridge not running/ });
    await expect(dot).toHaveAttribute('data-state', 'error');
    await openSettings(page, 'tracker');
    const line = await readLine(page);
    expect([line.state, line.word]).toEqual(['error', 'Not running on this Mac']);
  });
});
