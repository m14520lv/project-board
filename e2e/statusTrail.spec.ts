import type { Locator, Page } from '@playwright/test';
import type { Project, StatusEntry } from '../src/logic/schema';
import { boardOf, importBoard, item, project } from './boards';
import { FakeBridge, type FakeBridgeOptions } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';

/** D-151: the status row's trailing marker and its revealed actions; D-159: a long status and the history's current entry. All data is made up. */

const TRACKER = { name: 'Work tracker', label: 'WT', autoPost: false as const };
const LONG =
  'Payment form is done and reviewed; the refund flow is next, then the receipts email, and after that we hand the whole checkout over to QA for a full pass before the freeze.';

const status = (id: string, text: string, createdAt: string, over: Partial<StatusEntry> = {}): StatusEntry => ({ id, text, createdAt, updatedAt: createdAt, ...over });

const link = (): NonNullable<Project['tracker']> => ({
  id: 2062,
  orgId: 7,
  url: 'https://tracker.example.com/items/2062',
  cached: { name: 'Checkout revamp', status: 'unknown', statusLabel: '', dri: null, shipDate: null, latestUpdate: null, fetchedAt: '2026-12-02T12:00:00.000Z' },
});

const checkout = (text = 'Payment form is done', over: Partial<StatusEntry> = {}, extra: Partial<Project> = {}) =>
  project('p1', 'Checkout', [item('i1', 'Write the brief', { due: '2026-12-02' })], {
    tracker: link(),
    status: { current: status('s-mine', text, '2026-12-02T16:00:00.000Z', over), history: [] },
    ...extra,
  });

async function setup(page: Page, projects: Project[], opts: FakeBridgeOptions = { paired: true, ai: 'ready' }) {
  const bridge = await FakeBridge.install(page, opts);
  await openBoard(page, '');
  await importBoard(page, boardOf(projects, { tracker: TRACKER }));
  return bridge;
}

/** WebKit, like Safari's default, moves Tab only between fields; Option-Tab reaches every control. */
const tabKey = (browserName: string) => (browserName === 'webkit' ? 'Alt+Tab' : 'Tab');

const card = (page: Page, name = 'Checkout') => page.getByRole('article', { name });
const row = (page: Page) => card(page).locator('[data-jump="status"]');
const sendArrow = (page: Page) => card(page).getByRole('button', { name: 'Post this status to WT #2062' });
const draftButton = (page: Page) => card(page).getByRole('button', { name: 'Draft a status for Checkout' });
const archiveButton = (page: Page) => card(page).getByRole('button', { name: 'Archive status for Checkout' });
const actions = (page: Page) => row(page).locator('[class*="_actions_"]');
const marker = (page: Page) => row(page).locator('[class*="_marker_"]');

const lead = (page: Page) => row(page).locator('[class*="_lead_"]');

/** The sliding group's horizontal offset, from its computed transform (0 at rest). */
const offsetX = (page: Page) => lead(page).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);

/** Layout boxes once the sliding group has reached `to` (its transform's x), and stays there. */
async function settled(page: Page, target: Locator, to: 'rest' | 'revealed') {
  const shift = await row(page).locator('[class*="_actions_"]').evaluate((el) => (el as HTMLElement).offsetWidth);
  const goal = to === 'rest' ? 0 : -shift;
  await expect.poll(() => offsetX(page)).toBeCloseTo(goal, 1);
  await page.waitForTimeout(50);
  expect(await offsetX(page)).toBeCloseTo(goal, 1);
  return (await target.boundingBox())!;
}

async function expectAtRest(page: Page, target: Locator) {
  const r = (await row(page).boundingBox())!;
  const m = await settled(page, target, 'rest');
  // Flush with the row's right edge (the archive icon's spot), not parked left of hidden buttons.
  expect(Math.abs(r.x + r.width - (m.x + m.width))).toBeLessThanOrEqual(2);
  await expect(actions(page)).toHaveCSS('opacity', '0');
}

async function expectRevealed(page: Page, target: Locator) {
  await expect(actions(page)).toHaveCSS('opacity', '1');
  const m = await settled(page, target, (await page.evaluate(() => matchMedia('(hover: none)').matches)) ? 'rest' : 'revealed');
  const ai = (await draftButton(page).boundingBox())!;
  const archive = (await archiveButton(page).boundingBox())!;
  // Visual order matches tab order: marker, then AI, then archive at the far right. Centers, since touch hit areas overlap.
  const mid = (b: { x: number; width: number }) => b.x + b.width / 2;
  expect(mid(ai) - mid(m)).toBeGreaterThanOrEqual(18);
  expect(mid(archive) - mid(ai)).toBeGreaterThanOrEqual(18);
}

test.describe('trailing marker', () => {
  test('the send arrow rests at the far right; hover slides it left and shows AI and archive', async ({ page }) => {
    await setup(page, [checkout()]);
    await expect(sendArrow(page)).toBeVisible();
    await expect(draftButton(page)).toBeAttached();
    const textBefore = (await card(page).getByRole('button', { name: 'Payment form is done' }).boundingBox())!;
    await expectAtRest(page, sendArrow(page));

    await row(page).hover({ position: { x: 4, y: 8 } });
    await expectRevealed(page, sendArrow(page));
    // The status text never reflows while the actions come and go.
    const textAfter = (await card(page).getByRole('button', { name: 'Payment form is done' }).boundingBox())!;
    expect(textAfter.width).toBe(textBefore.width);
    // Tooltips stay on each control.
    await expect(draftButton(page)).toHaveAccessibleDescription('Draft a status with AI');
    await expect(archiveButton(page)).toHaveAccessibleDescription('Archive and write a new status');

    await page.mouse.move(2, 2);
    await expectAtRest(page, sendArrow(page));
  });

  test('keyboard focus reveals it too, in visual order: marker, AI, archive', async ({ page, browserName }) => {
    const tab = tabKey(browserName);
    await setup(page, [checkout()]);
    await expectAtRest(page, sendArrow(page));
    await card(page).getByRole('button', { name: 'Payment form is done' }).focus();
    await page.keyboard.press(tab);
    await expect(sendArrow(page)).toBeFocused();
    await expectRevealed(page, sendArrow(page));
    await page.keyboard.press(tab);
    await expect(draftButton(page)).toBeFocused();
    await page.keyboard.press(tab);
    await expect(archiveButton(page)).toBeFocused();
    await expectNoSeriousA11yViolations(page);
  });

  test('the send confirm keeps the marker in its revealed place while it is open', async ({ page }) => {
    await setup(page, [checkout()]);
    await row(page).hover({ position: { x: 4, y: 8 } });
    await sendArrow(page).click();
    const confirm = page.getByRole('dialog', { name: 'Post update to WT #2062?' });
    await expect(confirm).toHaveCSS('opacity', '1');
    await page.mouse.move(2, 2);
    await expectRevealed(page, sendArrow(page));
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
  });

  test('clicking the arrow at rest: the archive icon that slides under the still pointer shows no tooltip over the confirm', async ({ page }) => {
    await setup(page, [checkout()]);
    await expect(draftButton(page)).toBeAttached();
    await expect(sendArrow(page)).not.toHaveAttribute('aria-disabled', 'true');
    await expectAtRest(page, sendArrow(page));
    const spot = (await sendArrow(page).boundingBox())!;
    // Clicks the arrow's center straight away, before the row's reveal delay, then leaves the pointer there.
    await sendArrow(page).click();
    const confirm = page.getByRole('dialog', { name: 'Post update to WT #2062?' });
    await expect(confirm).toHaveCSS('opacity', '1');
    // The open confirm keeps the actions revealed, so the archive icon now sits where the arrow was, under the pointer.
    await expectRevealed(page, sendArrow(page));
    const archive = (await archiveButton(page).boundingBox())!;
    expect(spot.x + spot.width / 2).toBeGreaterThan(archive.x);
    expect(spot.x + spot.width / 2).toBeLessThan(archive.x + archive.width);
    await page.waitForTimeout(600); // longer than the 400 ms tooltip delay
    await expect(page.locator('[class*="bubble"]')).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);

    // Moving the pointer onto it is a real hover, and the tooltip shows as usual.
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await page.mouse.move(archive.x + 2, archive.y + archive.height / 2);
    await expect(page.locator('[class*="bubble"]', { hasText: 'Archive and write a new status' })).toBeVisible();
  });

  test('the Sent check rests at the far right, and slides left on hover', async ({ page }) => {
    await setup(page, [checkout('Payment form is done', { sentAt: '2026-12-02T16:05:00.000Z', sentExternalId: 'u-1' })]);
    const sent = card(page).getByText('Sent', { exact: true }).locator('..');
    await expect(sent).toBeVisible();
    await expect(sent).toHaveAccessibleDescription(/^Posted to WT #2062 · /);
    await expectAtRest(page, marker(page));
    await row(page).hover({ position: { x: 4, y: 8 } });
    await expectRevealed(page, marker(page));
  });

  test('Not sent rests at the far right with its word and icon, and slides left on hover', async ({ page }) => {
    const bridge = await setup(page, [checkout()]);
    bridge.postError = { status: 502, error: 'upstream' };
    await sendArrow(page).click();
    await page.getByRole('dialog', { name: 'Post update to WT #2062?' }).getByRole('button', { name: 'Post update' }).click();
    const failed = card(page).getByRole('button', { name: 'Not sent to WT #2062. Review and post this status again' });
    await expect(failed).toHaveText('Not sent');
    await page.mouse.move(2, 2);
    await expectAtRest(page, failed);
    await row(page).hover({ position: { x: 4, y: 8 } });
    await expectRevealed(page, failed);
  });

  test('a card without a marker keeps the archive icon hover-revealed at the far right', async ({ page }) => {
    await setup(page, [checkout('Payment form is done', {}, { tracker: null })], { paired: true });
    await expect(marker(page)).toBeHidden();
    await expect(actions(page)).toHaveCSS('opacity', '0');
    await row(page).hover({ position: { x: 4, y: 8 } });
    await expect(actions(page)).toHaveCSS('opacity', '1');
    const r = (await row(page).boundingBox())!;
    const a = (await archiveButton(page).boundingBox())!;
    expect(Math.abs(r.x + r.width - (a.x + a.width - 4))).toBeLessThanOrEqual(2);
  });
});

test.describe('trailing marker, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('no slide: the marker changes place without a transition, and only fades', async ({ page }) => {
    await setup(page, [checkout()]);
    await expect(lead(page)).toHaveCSS('transition-duration', /^0s/);
    await expectAtRest(page, sendArrow(page));
    await row(page).hover({ position: { x: 4, y: 8 } });
    await expectRevealed(page, sendArrow(page));
    const fades = await row(page).evaluate((el) =>
      el
        .getAnimations({ subtree: true })
        .map((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p)))),
    );
    for (const props of fades) expect(props.every((p) => p === 'opacity')).toBe(true);
    const longest = await row(page).evaluate((el) =>
      Math.max(0, ...el.getAnimations({ subtree: true }).map((a) => Number((a.effect as KeyframeEffect).getComputedTiming().duration))),
    );
    expect(longest).toBeLessThanOrEqual(120);
  });
});

test.describe('trailing marker on touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('no hover on touch: the actions stay shown beside the marker, all 40 px targets', async ({ page }) => {
    await setup(page, [checkout()]);
    await expect(sendArrow(page)).toBeVisible();
    await expectRevealed(page, sendArrow(page));
  });
});

test.describe('long status', () => {
  const text = (page: Page) => card(page).getByRole('button', { name: LONG });
  const history = (page: Page) => page.getByRole('dialog', { name: 'Status history for Checkout' });
  const openHistory = async (page: Page) => {
    await card(page).getByRole('button', { name: 'Status history for Checkout' }).click();
    await expect(history(page)).toHaveCSS('opacity', '1');
  };
  const currentEntry = (page: Page) => history(page).locator('li[aria-current="true"]');

  test('stays one line with an ellipsis and no More button; the full text is in its name and tooltip (D-159)', async ({ page }) => {
    await setup(page, [checkout(LONG)]);
    await expect(text(page)).toBeVisible();
    // The card's own menu is "More for Checkout"; the status row has no More or Less of its own.
    await expect(row(page).getByRole('button', { name: /^(More|Less)\b/ })).toHaveCount(0);
    await expect(row(page).getByText(/^(More|Less)$/)).toHaveCount(0);
    const inner = text(page).locator('[class*="_textInner_"]');
    expect(await inner.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect(inner).toHaveCSS('text-overflow', 'ellipsis');
    await expect(inner).toHaveCSS('white-space', 'nowrap');
    const lh = await inner.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    expect((await inner.boundingBox())!.height).toBeLessThanOrEqual(lh + 1);
    await expect(text(page)).toHaveAccessibleName(LONG);
    await expect(text(page)).toHaveAccessibleDescription(LONG);
    // At rest nothing is painted over the end of the text: the marker's backdrop only shows while revealed.
    await expect(lead(page)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}: the history popover opens with the whole current status, marked by a green Current pill`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await setup(page, [checkout(LONG, {}, { status: { current: status('s-mine', LONG, '2026-12-02T16:00:00.000Z'), history: [status('s-old', 'Kickoff done', '2026-11-20T16:00:00.000Z', { archivedAt: '2026-12-02T16:00:00.000Z' })] } })]);
      await openHistory(page);
      const items = history(page).getByRole('listitem');
      await expect(items).toHaveCount(2);
      await expect(items.first()).toHaveAttribute('aria-current', 'true');
      await expect(items.first()).toContainText(LONG);
      await expect(items.nth(1)).not.toHaveAttribute('aria-current');
      await expect(items.nth(1)).toContainText('Kickoff done');
      const pill = currentEntry(page).getByText('Current', { exact: true });
      await expect(pill).toBeVisible();
      const ok = await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--ok-text)';
        document.body.append(probe);
        const c = getComputedStyle(probe).color;
        probe.remove();
        return c;
      });
      await expect(pill).toHaveCSS('color', ok);
      // The full text wraps in the popover rather than truncating.
      const p = currentEntry(page).locator('p');
      expect(await p.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height > parseFloat(getComputedStyle(el).lineHeight) * 1.5)).toBe(true);
      await expectNoSeriousA11yViolations(page);
    });
  }

  test('the current entry shows what was just typed: an edit, then a new status after archiving', async ({ page }) => {
    await setup(page, [checkout('Payment form is done')]);
    await card(page).getByRole('button', { name: 'Payment form is done' }).click();
    const field = card(page).getByRole('textbox', { name: 'Status for Checkout' });
    await field.press('End');
    await field.pressSequentially(' and the refund flow is in review');
    // Straight to the history: leaving the field saves what was typed, so the popover shows it.
    await openHistory(page);
    await expect(currentEntry(page)).toContainText('Payment form is done and the refund flow is in review');
    await expect(history(page).getByRole('listitem')).toHaveCount(1);
    await expect(history(page)).toContainText('No past updates yet.');
    await page.keyboard.press('Escape');

    await row(page).hover({ position: { x: 4, y: 8 } });
    await archiveButton(page).click();
    await card(page).getByRole('textbox', { name: 'New status for Checkout' }).fill('Receipts email is next');
    await openHistory(page);
    await expect(currentEntry(page)).toContainText('Receipts email is next');
    await expect(history(page).getByRole('listitem').nth(1)).toContainText('Payment form is done and the refund flow is in review');
    await expect(history(page)).not.toContainText('No past updates yet.');
  });

  test('an imported current update keeps its line breaks in the popover', async ({ page }) => {
    const imported = 'Week of Nov 30\nShipped the payment form behind a flag.\nRefunds start Monday; receipts email after that.';
    await setup(page, [checkout(imported, { source: 'tracker', externalId: 'u-9', externalVersion: 1 })]);
    await openHistory(page);
    const p = currentEntry(page).locator('p');
    const lines = await p.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    expect(lines).toBeGreaterThanOrEqual(3);
    await expect(currentEntry(page).getByText('Imported', { exact: true })).toBeVisible();
  });

  test('no status: no current entry, just the empty line', async ({ page }) => {
    await setup(page, [checkout('x', {}, { status: { current: null, history: [] } })]);
    await openHistory(page);
    await expect(currentEntry(page)).toHaveCount(0);
    await expect(history(page)).toHaveText('No past updates yet.');
  });
});

/**
 * Pixels across the middle of a focused status field that differ from its own fill, with its text and caret made
 * transparent: anything painted over the field (a fade, a backdrop, a slid-in button) shows up here.
 */
async function paintOverField(page: Page, field: Locator) {
  const bg = await field.evaluate((el) => {
    el.style.color = 'transparent';
    el.style.caretColor = 'transparent';
    return getComputedStyle(el).backgroundColor;
  });
  await page.waitForTimeout(150); // past the reveal delay, so a reveal would have started
  await row(page).evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  const b = (await field.boundingBox())!;
  const shot = await page.screenshot({ clip: { x: b.x + 1, y: b.y + b.height / 2 - 3, width: b.width - 2, height: 6 }, animations: 'disabled', caret: 'hide' });
  return page.evaluate(
    async ([png, fill]) => {
      const bytes = Uint8Array.from(atob(png!), (ch) => ch.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      const want = fill!.match(/\d+/g)!.slice(0, 3).map(Number);
      let off = 0;
      for (let i = 0; i < data.length; i += 4) if (want.some((v, c) => Math.abs(data[i + c]! - v) > 6)) off++;
      return { off, fill };
    },
    [shot.toString('base64'), bg] as const,
  );
}

test.describe('editing the status: nothing covers the field', () => {
  const variants: Array<[string, Project]> = [
    ['linked, unsent', checkout(LONG)],
    ['linked, sent', checkout(LONG, { sentAt: '2026-12-02T16:05:00.000Z', sentExternalId: 'u-1' })],
    ['not linked', checkout(LONG, {}, { tracker: null })],
    ['short status made long while typing', checkout('Payment form is done')],
  ];
  for (const scheme of ['light', 'dark'] as const) {
    for (const [name, p] of variants) {
      test(`${scheme}, ${name}: the end of the field stays the field's own fill, pointer on the row or away`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await setup(page, [p]);
        await card(page).getByRole('button', { name: p.status.current!.text }).click();
        const field = card(page).getByRole('textbox', { name: 'Status for Checkout' });
        await expect(field).toBeFocused();
        await field.press('End');
        await field.pressSequentially(' and more words typed at the end');
        await field.hover();
        expect(await paintOverField(page, field)).toMatchObject({ off: 0 });
        await page.mouse.move(2, 2);
        expect(await paintOverField(page, field)).toMatchObject({ off: 0 });
        // The hidden archive button doesn't catch clicks meant for the end of the field.
        const b = (await field.boundingBox())!;
        expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.tagName, [b.x + b.width - 3, b.y + b.height / 2])).toBe('INPUT');
      });
    }
  }

  test('writing a new status after archiving: nothing covers the field either', async ({ page }) => {
    await setup(page, [checkout(LONG)]);
    await row(page).hover({ position: { x: 4, y: 8 } });
    await archiveButton(page).click();
    const field = card(page).getByRole('textbox', { name: 'New status for Checkout' });
    await expect(field).toBeFocused();
    await field.pressSequentially(LONG);
    await field.hover();
    expect(await paintOverField(page, field)).toMatchObject({ off: 0 });
  });
});

test.describe('editing the status on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}: nothing covers the field`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await setup(page, [checkout(LONG)]);
      await card(page).getByRole('button', { name: LONG }).tap();
      const field = card(page).getByRole('textbox', { name: 'Status for Checkout' });
      await expect(field).toBeFocused();
      expect(await paintOverField(page, field)).toMatchObject({ off: 0 });
    });
  }
});

test.describe('long status on touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('one line and no More button; the history shows the whole status as current', async ({ page }) => {
    await setup(page, [checkout(LONG)]);
    await expect(row(page).getByText(/^(More|Less)$/)).toHaveCount(0);
    await card(page).getByRole('button', { name: 'Status history for Checkout' }).tap();
    const history = page.getByRole('dialog', { name: 'Status history for Checkout' });
    await expect(history.locator('li[aria-current="true"]')).toContainText(LONG);
    await expect(history.getByText('Current', { exact: true })).toBeVisible();
  });
});
