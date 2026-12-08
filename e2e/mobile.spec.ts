import type { Locator, Page } from '@playwright/test';
import { expect, expectNoSeriousA11yViolations, openBoard, settle, test } from './fixtures';

/** M8, SPEC §10: below 900 px, one column, Board/Today tabs, tap shows row actions, long-press menu, 40 px targets. */

const board = (page: Page) => page.getByRole('main', { name: 'Board' });
const tabs = (page: Page) => page.getByRole('tablist');
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

/** Points 18 px out from the center in each direction must still land on the control: a 40 × 40 hit area, less sub-pixel rounding. */
async function hitArea(control: Locator): Promise<{ name: string; misses: string[] }> {
  return control.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const misses: string[] = [];
    for (const [dx, dy] of [[-18, 0], [18, 0], [0, -18], [0, 18]] as const) {
      const hit = document.elementFromPoint(cx + dx, cy + dy);
      if (!hit || !(el === hit || el.contains(hit))) misses.push(`${dx},${dy}→${hit?.getAttribute('aria-label') ?? hit?.className ?? 'none'}`);
    }
    return { name: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName, misses };
  });
}

async function expectTouchTargets(controls: Locator) {
  const n = await controls.count();
  expect(n).toBeGreaterThan(0);
  const bad: string[] = [];
  for (let i = 0; i < n; i++) {
    const c = controls.nth(i);
    if (!(await c.isVisible())) continue;
    await c.scrollIntoViewIfNeeded();
    const { name, misses } = await hitArea(c);
    if (misses.length) bad.push(`${name}: ${misses.join(' ')}`);
  }
  expect(bad, 'controls with a hit area under 40 px').toEqual([]);
}

async function longPress(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  const x = box.x + Math.min(40, box.width / 2);
  const y = box.y + box.height / 2;
  const init = { bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true, pointerId: 7, clientX: x, clientY: y, button: 0 };
  await target.dispatchEvent('pointerdown', init);
  await page.waitForTimeout(650);
  await page.evaluate((i) => window.dispatchEvent(new PointerEvent('pointerup', i)), init);
}

for (const vp of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
]) {
  test.describe(`touch at ${vp.width}×${vp.height}`, () => {
    test.use({ viewport: vp, hasTouch: true });

    test('one column, no sideways scroll, and Board/Today tabs switch views', async ({ page }) => {
      await openBoard(page);
      const lefts = await board(page).locator('[data-project-id]').evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().left)))]);
      expect(lefts).toHaveLength(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      await expect(tabs(page)).toBeVisible();
      await tabs(page).getByRole('tab', { name: 'Today' }).tap();
      await expect(board(page)).toBeHidden();
      await expect(page.getByRole('complementary', { name: /Today/ })).toBeVisible();
      await tabs(page).getByRole('tab', { name: 'Board' }).tap();
      await expect(board(page)).toBeVisible();
      await expectNoSeriousA11yViolations(page);
    });

    test('tapping a row shows its action bar, and an action works', async ({ page }) => {
      await openBoard(page);
      const row = board(page).getByRole('article', { name: 'Spring launch' }).locator('[data-item-id]').filter({ hasText: 'Draft the launch-day checklist' });
      const actions = row.getByRole('button', { name: 'Due date', exact: true });
      /** What you actually see: the product of every ancestor's opacity. */
      const seen = () =>
        actions.evaluate((el) => {
          let o = 1;
          for (let n: Element | null = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
          return o;
        });
      expect(await seen()).toBe(0);
      await row.locator('textarea').tap();
      await expect.poll(seen).toBe(1);
      await actions.tap();
      await expect(page.getByRole('dialog', { name: 'Due date' })).toBeVisible();
    });

    test('a long-press on a row opens its menu, and doesn’t start editing', async ({ page }) => {
      await openBoard(page);
      const row = board(page).getByRole('article', { name: 'Spring launch' }).locator('[data-item-id]').filter({ hasText: 'Draft the launch-day checklist' });
      await longPress(page, row.locator('textarea'));
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('menuitem').first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    });

    test('a quick tap or a scroll-like move never opens the menu', async ({ page }) => {
      await openBoard(page);
      const ta = board(page).locator('[data-item-id] textarea').first();
      const box = (await ta.boundingBox())!;
      const init = { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 9, clientX: box.x + 30, clientY: box.y + 8 };
      await ta.dispatchEvent('pointerdown', init);
      await page.evaluate((i) => window.dispatchEvent(new PointerEvent('pointermove', { ...i, clientY: i.clientY + 30 })), init);
      await page.waitForTimeout(650);
      await expect(page.getByRole('menu')).toHaveCount(0);
      await page.evaluate((i) => window.dispatchEvent(new PointerEvent('pointerup', i)), init);
    });

    test('touch targets are at least 40 px: header, tabs, cards, rows', async ({ page }) => {
      await openBoard(page);
      await expectTouchTargets(page.getByRole('banner').getByRole('button'));
      await expectTouchTargets(tabs(page).getByRole('tab'));
      const card = board(page).getByRole('article', { name: 'Spring launch' });
      await expectTouchTargets(card.getByRole('button', { name: /^(More for|Status history for|Archive status for|Add item)/ }));
      await expectTouchTargets(card.getByRole('checkbox'));
      await card.locator('[data-item-id] textarea').first().tap();
      await expectTouchTargets(card.locator('[data-item-id]').first().getByRole('button', { name: /^(Do |Address|Due )/ }));
    });

    test('⌘K and Settings fit the screen', async ({ page }) => {
      await openBoard(page);
      await page.getByRole('banner').getByRole('button', { name: /Search/ }).tap();
      const panel = page.locator('[role="dialog"][aria-label="Search"]:not([inert])');
      await expect(panel).toHaveCSS('opacity', '1');
      const p = (await panel.boundingBox())!;
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x + p.width).toBeLessThanOrEqual(vp.width);
      await page.keyboard.press('Escape');

      await page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true }).tap();
      const s = page.getByRole('dialog', { name: 'Settings' });
      await expect(s).toHaveCSS('opacity', '1');
      const b = (await s.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
      await expectNoSeriousA11yViolations(page);
    });
  });
}

test.describe('reduced motion (CLAUDE.md, §12)', () => {
  test.use({ reducedMotion: 'reduce' });

  test('no transforms: palette, card hover, header meta, and keyboard reorder jump straight to the end state', async ({ page }) => {
    await openBoard(page);
    await page.keyboard.press(`${mod}+KeyK`);
    const panel = page.locator('[role="dialog"][aria-label="Search"]:not([inert])');
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((el) => getComputedStyle(el).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
    await page.keyboard.press('Escape');

    const card = board(page).getByRole('article', { name: 'Spring launch' });
    await card.hover();
    await settle(page, 20);
    const identity = /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/;
    expect(await card.evaluate((el) => getComputedStyle(el).transform)).toMatch(identity);
    expect(await card.locator('[data-meta-text]').evaluate((el) => getComputedStyle(el).transform)).toMatch(identity);

    const slot = page.locator('[data-project-id]', { has: page.locator('article[aria-label="Spring launch"]') });
    const before = (await slot.boundingBox())!;
    await card.getByRole('button', { name: 'Reorder Spring launch' }).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowRight');
    // One frame later it's already in its new place: no spring.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const mid = (await slot.boundingBox())!;
    await settle(page, 30);
    const end = (await slot.boundingBox())!;
    expect(Math.abs(mid.x - end.x) + Math.abs(mid.y - end.y)).toBeLessThan(1);
    expect(Math.abs(before.x - end.x) + Math.abs(before.y - end.y)).toBeGreaterThan(10);
    await page.keyboard.press('Escape');
  });
});
