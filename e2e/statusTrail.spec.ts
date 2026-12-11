import type { Locator, Page } from '@playwright/test';
import type { Project, StatusEntry } from '../src/logic/schema';
import { boardOf, importBoard, item, project } from './boards';
import { FakeBridge, type FakeBridgeOptions } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';

/** D-151: the status row's trailing marker and its revealed actions, and unfolding a long status. All data is made up. */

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
  const more = (page: Page) => card(page).getByRole('button', { name: /^(More|Less) of the status for Checkout$/ });
  const text = (page: Page) => card(page).getByRole('button', { name: LONG });

  test('More unfolds the full text inline and Less folds it; the card grows and shrinks', async ({ page }) => {
    await setup(page, [checkout(LONG)]);
    await expect(more(page)).toHaveText('More of the status for Checkout');
    await expect(more(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(more(page)).toHaveAttribute('aria-controls', (await text(page).getAttribute('id'))!);
    const folded = (await text(page).boundingBox())!;
    const cardFolded = (await card(page).boundingBox())!;
    // Screen readers already get the whole status from the text button's name.
    await expect(text(page)).toHaveAccessibleName(LONG);

    await more(page).click();
    await expect(more(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(more(page)).toHaveText('Less of the status for Checkout');
    const open = (await text(page).boundingBox())!;
    expect(open.height).toBeGreaterThan(folded.height * 2);
    expect((await card(page).boundingBox())!.height).toBeGreaterThan(cardFolded.height);
    // No ellipsis or tooltip while the whole text shows.
    await expect(text(page)).not.toHaveAttribute('aria-describedby');
    await expectNoSeriousA11yViolations(page);

    await more(page).click();
    await expect(more(page)).toHaveAttribute('aria-expanded', 'false');
    expect((await text(page).boundingBox())!.height).toBe(folded.height);
  });

  test('by keyboard: Enter unfolds, Esc folds, and clicking the text still quick-fixes it', async ({ page, browserName }) => {
    await setup(page, [checkout(LONG)]);
    await more(page).focus();
    await page.keyboard.press('Enter');
    await expect(more(page)).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(more(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(more(page)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(more(page)).toHaveAttribute('aria-expanded', 'true');
    // Esc from the text folds it too.
    await page.keyboard.press(`Shift+${tabKey(browserName)}`);
    await expect(text(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(more(page)).toHaveAttribute('aria-expanded', 'false');

    await text(page).click();
    const field = card(page).getByRole('textbox', { name: 'Status for Checkout' });
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(LONG);
    await field.press('Escape');
    await expect(more(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('an imported update unfolds with its line breaks', async ({ page }) => {
    const imported = 'Week of Nov 30\nShipped the payment form behind a flag.\nRefunds start Monday; receipts email after that.';
    await setup(page, [checkout(imported, { source: 'tracker', externalId: 'u-9', externalVersion: 1 })]);
    await more(page).click();
    const lines = await card(page).locator('[class*="_textInner_"]').evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    expect(lines).toBeGreaterThanOrEqual(3);
  });

  test('the toggle is not there when the status fits', async ({ page }) => {
    await setup(page, [checkout('Done')]);
    await expect(card(page).getByRole('button', { name: 'Done', exact: true })).toBeVisible();
    await expect(more(page)).toHaveCount(0);
  });

  test('the collapsed card unfolds its status too', async ({ page }) => {
    await setup(page, [checkout(LONG, {}, { collapsed: true })]);
    await more(page).click();
    await expect(more(page)).toHaveAttribute('aria-expanded', 'true');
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

  test('a tap unfolds it, and the toggle has a 40 px hit area', async ({ page }) => {
    await setup(page, [checkout(LONG)]);
    const more = card(page).getByRole('button', { name: /^(More|Less) of the status for Checkout$/ });
    const hits = await more.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      return [[-18, 0], [18, 0], [0, -18], [0, 18]].map(([dx, dy]) => {
        const hit = document.elementFromPoint(cx + dx!, cy + dy!);
        return !!hit && (hit === el || el.contains(hit));
      });
    });
    expect(hits).toEqual([true, true, true, true]);
    await more.tap();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await more.tap();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
  });
});
