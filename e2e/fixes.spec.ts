import type { Locator, Page } from '@playwright/test';
import { expect, openBoard, test } from './fixtures';

/** Fixes from using the app after M5 (D-88 onward), each pinned by a test. */

const board = (page: Page) => page.getByRole('main', { name: 'Board' });
const card = (page: Page, title: string) => board(page).getByRole('article', { name: title, exact: true });
const rowsOf = (c: Locator) => c.locator('ul[aria-label="Items"] > li');

/** From here on only the test moves time, so every delay is exact. */
async function pauseClock(page: Page) {
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
}

const center = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, box: b };
};

test.describe('card header: meta flush right at rest, slides left as ⋯ fades in (fix 2, D-89)', () => {
  /** Where things are, from layout boxes (unaffected by transforms) and the painted rect of the meta text. */
  const measure = (c: Locator) =>
    c.evaluate((el) => {
      const text = el.querySelector<HTMLElement>('[data-meta-text]')!;
      const meta = text.parentElement!;
      const menu = meta.querySelector<HTMLElement>('[data-reveal]')!;
      const title = el.querySelector<HTMLElement>('h2')!;
      return {
        textRight: text.getBoundingClientRect().right,
        metaRight: meta.getBoundingClientRect().right,
        menuLeft: menu.getBoundingClientRect().left,
        menuOpacity: Number(getComputedStyle(menu).opacity),
        layoutLeft: text.offsetLeft,
        metaWidth: meta.offsetWidth,
        titleWidth: title.getBoundingClientRect().width,
      };
    });

  test('at rest the meta sits where the ⋯ is; on hover or keyboard focus it slides left by transform only, and back', async ({ page }) => {
    await openBoard(page);
    const c = card(page, 'Vendor contract renewal');
    const rest = await measure(c);
    expect(rest.menuOpacity).toBe(0);
    expect(Math.abs(rest.textRight - rest.metaRight)).toBeLessThanOrEqual(1);

    // Every frame of the slide: only the transform moves; the layout boxes and the title width never change.
    await c.evaluate((el) => {
      const w = window as unknown as { frames: { left: number; width: number; title: number }[] };
      w.frames = [];
      const text = el.querySelector<HTMLElement>('[data-meta-text]')!;
      const title = el.querySelector<HTMLElement>('h2')!;
      const start = performance.now();
      const tick = () => {
        w.frames.push({ left: text.offsetLeft, width: text.parentElement!.offsetWidth, title: title.getBoundingClientRect().width });
        if (performance.now() - start < 600) requestAnimationFrame(tick);
      };
      tick();
    });
    await c.getByRole('heading').hover();
    await expect.poll(async () => (await measure(c)).menuOpacity).toBe(1);
    await expect.poll(async () => Math.round((await measure(c)).textRight)).toBe(Math.round(rest.menuLeft - 6));
    const frames = await page.evaluate(() => (window as unknown as { frames: { left: number; width: number; title: number }[] }).frames);
    expect(new Set(frames.map((f) => `${f.left}/${f.width}/${f.title}`)).size).toBe(1);
    expect(frames[0]!.title).toBe(rest.titleWidth);
    expect(await c.locator('[data-meta-text]').evaluate((el) => getComputedStyle(el).transitionProperty)).toBe('transform');

    // Pointer away: slides back flush right as the ⋯ fades out.
    await page.mouse.move(5, 300);
    await expect.poll(async () => (await measure(c)).menuOpacity).toBe(0);
    await expect.poll(async () => Math.round((await measure(c)).textRight)).toBe(Math.round(rest.metaRight));

    // Keyboard focus inside the card does the same.
    await c.locator('textarea').first().focus();
    await expect.poll(async () => Math.round((await measure(c)).textRight)).toBe(Math.round(rest.menuLeft - 6));
    expect((await measure(c)).titleWidth).toBe(rest.titleWidth);
  });

  test('a stale pill moves with the time', async ({ page }) => {
    await openBoard(page);
    const c = card(page, 'Hiring: design systems lead');
    const pill = c.getByText('3d', { exact: true });
    await expect(pill).toBeVisible();
    const before = (await pill.boundingBox())!;
    const meta = await measure(c);
    expect(Math.abs(before.x + before.width - meta.metaRight)).toBeLessThanOrEqual(6);
    await c.getByRole('heading').hover();
    await expect.poll(async () => Math.round((await pill.boundingBox())!.x - before.x)).toBe(-24);
  });
});

test.describe('Settings opens from the real header button (fix 3, D-90)', () => {
  // No fake clock here: the app runs on real timers, as it does for you.
  for (const query of ['', '?demo=1']) {
    test(`a real pointer click on the gear opens Settings, with Export and Import working ${query || '(local board)'}`, async ({ page }) => {
      await page.goto(`./${query}`);
      const gear = page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true });
      await expect(gear).toBeVisible();
      const g = await center(gear);
      // Rest long enough for the tooltip, then press with the mouse at the icon's center.
      await page.mouse.move(g.x, g.y, { steps: 4 });
      await expect(page.locator('[data-ready]').filter({ hasText: 'Settings' })).toBeVisible();
      expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('[data-settings-trigger]'), [g.x, g.y])).toBe(true);
      await page.mouse.down();
      await page.mouse.up();
      const dialog = page.getByRole('dialog', { name: 'Settings' });
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveCSS('opacity', '1');
      await expect(dialog.getByRole('button', { name: 'Close settings' })).toBeFocused();

      await dialog.locator('[data-settings-section="data"] > h3 button').click();
      const download = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Download a backup' }).click();
      expect((await download).suggestedFilename()).toMatch(/^project-board-\d{4}-\d{2}-\d{2}\.json$/);
      const chooser = page.waitForEvent('filechooser');
      await dialog.getByRole('button', { name: 'Restore from backup file…' }).click();
      expect((await chooser).isMultiple()).toBe(false);

      await dialog.getByRole('button', { name: 'Close settings' }).click();
      await expect(dialog).toBeHidden();
      await expect(gear).toBeFocused();
    });
  }

  test('the keyboard and the sync dot open it too', async ({ page }) => {
    await page.goto('./?demo=1');
    const gear = page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true });
    await gear.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.getByRole('banner').getByRole('button', { name: /^Sync status/ }).click();
    await expect(dialog).toBeVisible();
  });
});

test.describe('kind control: rest to open, safe triangle, grace (fix 1, D-88)', () => {
  const markerOf = (row: Locator) => row.locator('[data-kinds]').locator('..');
  const opened = (page: Page) => page.locator('[data-kinds-open]');

  test.beforeEach(async ({ page }) => {
    await openBoard(page);
    await pauseClock(page);
  });

  test('opens only after the pointer rests on the marker for about a second; passing over markers never opens it', async ({ page }) => {
    const rows = rowsOf(card(page, 'Spring launch'));
    const first = await center(markerOf(rows.nth(0)));
    await page.mouse.move(first.x, first.y);
    await page.clock.runFor(900);
    await expect(opened(page)).toHaveCount(0);
    await page.clock.runFor(150);
    await expect(markerOf(rows.nth(0))).toHaveAttribute('data-kinds-open', '');
    await expect(rows.nth(0).getByRole('group', { name: 'Kind' })).toHaveCSS('opacity', '1');
    await page.keyboard.press('Escape');
    await expect(opened(page)).toHaveCount(0);

    // Moving down the card across five markers, a realistic 150 ms over each, then off the card.
    await page.mouse.move(first.x + 200, first.y);
    for (let i = 0; i < 5; i++) {
      const m = await center(markerOf(rows.nth(i)));
      await page.mouse.move(m.x, m.y, { steps: 3 });
      await page.clock.runFor(150);
      await expect(opened(page)).toHaveCount(0);
    }
    await page.mouse.move(first.x + 200, first.y);
    await page.clock.runFor(1500);
    await expect(opened(page)).toHaveCount(0);
  });

  test('a diagonal toward the far end of the menu, even slightly outside it, keeps it open; leaving both closes it after 300 ms', async ({ page }) => {
    const rows = rowsOf(card(page, 'Spring launch'));
    const row = rows.nth(0);
    const m = await center(markerOf(row));
    await page.mouse.move(m.x, m.y);
    await page.clock.runFor(1100);
    const textKind = row.getByRole('button', { name: 'Text', exact: true });
    const menu = (await row.getByRole('group', { name: 'Kind' }).boundingBox())!;

    // A slow diagonal out of the marker's right side, across this row's text, to just past the menu's right end.
    const target = { x: menu.x + menu.width + 4, y: menu.y + menu.height / 2 };
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(m.x + ((target.x - m.x) * i) / 10, m.y + ((target.y - m.y) * i) / 10);
      await page.clock.runFor(60);
      await expect(markerOf(row)).toHaveAttribute('data-kinds-open', '');
    }
    await page.clock.runFor(600);
    await expect(markerOf(row)).toHaveAttribute('data-kinds-open', '');
    const t = await center(textKind);
    await page.mouse.move(t.x, t.y, { steps: 3 });
    await textKind.click();
    await expect(row).toHaveAttribute('data-kind', 'text');
    await expect(opened(page)).toHaveCount(0);

    // Leaving both: still open within the grace, closed after it; coming back inside the grace keeps it.
    const second = rows.nth(1);
    const m2 = await center(markerOf(second));
    await page.mouse.move(m2.x, m2.y);
    await page.clock.runFor(1100);
    await expect(markerOf(second)).toHaveAttribute('data-kinds-open', '');
    await page.mouse.move(m2.x - 60, m2.y - 60, { steps: 2 });
    await page.clock.runFor(200);
    await page.mouse.move(m2.x, m2.y, { steps: 2 });
    await page.clock.runFor(400);
    await expect(markerOf(second)).toHaveAttribute('data-kinds-open', '');
    await page.mouse.move(m2.x - 60, m2.y - 60, { steps: 2 });
    await page.clock.runFor(250);
    await expect(markerOf(second)).toHaveAttribute('data-kinds-open', '');
    await page.clock.runFor(100);
    await expect(opened(page)).toHaveCount(0);
  });

  test('closes at once on Esc, on a click elsewhere, and when typing starts', async ({ page }) => {
    const rows = rowsOf(card(page, 'Spring launch'));
    const row = rows.nth(1);
    const m = await center(markerOf(row));
    const openIt = async () => {
      await page.mouse.move(m.x + 300, m.y);
      await page.mouse.move(m.x, m.y);
      await page.clock.runFor(1100);
      await expect(markerOf(row)).toHaveAttribute('data-kinds-open', '');
    };

    await openIt();
    await page.keyboard.press('Escape');
    await expect(opened(page)).toHaveCount(0);

    await openIt();
    await page.mouse.click(m.x, m.y - 200);
    await expect(opened(page)).toHaveCount(0);

    await row.locator('textarea').focus();
    await openIt();
    await page.keyboard.type('x');
    await expect(opened(page)).toHaveCount(0);
    // Resting on the marker while still typing doesn't open it.
    await page.mouse.move(m.x + 300, m.y);
    await page.mouse.move(m.x, m.y);
    for (let i = 0; i < 4; i++) {
      await page.clock.runFor(300);
      await page.keyboard.type('y');
    }
    await expect(opened(page)).toHaveCount(0);
  });
});
