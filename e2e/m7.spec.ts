import type { Page } from '@playwright/test';
import { boardOf, importBoard, item, project } from './boards';
import { expect, expectNoSeriousA11yViolations, openBoard, settle, test } from './fixtures';

const board = (page: Page) => page.getByRole('main', { name: 'Board' });
const card = (page: Page, title: string) => board(page).locator('[data-project-id]').getByRole('article', { name: title, exact: true });
/** The live palette; one that is still fading out is inert and doesn't count. */
const palette = (page: Page) => page.locator('[role="dialog"][aria-label="Search"]:not([inert])');
const searchInput = (page: Page) => palette(page).getByRole('combobox', { name: 'Search projects, items, and commands' });
const drawer = (page: Page) => page.getByRole('region', { name: 'Archived projects' });
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

/** Titles in on-screen reading order: by row, then column, the way masonry places them. */
async function visualOrder(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const cards = [...document.querySelectorAll<HTMLElement>('main [data-project-id] > article')];
    return cards
      .map((a) => ({ title: a.getAttribute('aria-label') ?? '', box: a.getBoundingClientRect() }))
      .sort((a, b) => (Math.abs(a.box.top - b.box.top) > 24 ? a.box.top - b.box.top : a.box.left - b.box.left))
      .map((c) => c.title);
  });
}

async function domOrder(page: Page): Promise<string[]> {
  return board(page).locator('[data-project-id] > article').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
}

const local = boardOf([
  project('p1', 'Website refresh', [item('i1', 'Draft the landing copy'), item('i2', 'Pick hero photo')], {
    status: { current: { id: 's1', text: 'Waiting on brand review', createdAt: '2026-11-30T17:00:00.000Z', updatedAt: '2026-11-30T17:00:00.000Z' }, history: [] },
  }),
  project('p2', 'Garden shed', [
    item('i3', 'Order cedar boards'),
    item('i4', 'Pour the gravel base', { done: true, doneAt: '2026-11-20T12:00:00.000Z' }),
  ]),
  project('p3', 'Tax prep', [item('i5', 'Collect receipts')]),
]);

test.describe('⌘K search (§9, fix 4)', () => {
  test('the header search pill opens it, and Esc closes it and returns focus', async ({ page }) => {
    await openBoard(page);
    const pill = page.getByRole('banner').getByRole('button', { name: /Search/ });
    await pill.click();
    await expect(palette(page)).toBeVisible();
    await expect(searchInput(page)).toBeFocused();
    await expect(palette(page).getByRole('option', { name: 'Toggle theme' })).toBeVisible();
    await expect(palette(page)).toHaveCSS('opacity', '1');
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press('Escape');
    await expect(palette(page)).toBeHidden();
    await expect(pill).toBeFocused();
  });

  test('keys pressed while the palette’s chunk is still loading never edit the board (M9)', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/CommandPalette-[^/]+\.js$/, async (route) => {
      await held;
      await route.continue();
    });
    await openBoard(page, '?demo=1');
    const before = await board(page).locator('[data-project-id]').count();
    await page.getByRole('banner').getByRole('button', { name: /^Search/ }).click();
    await page.keyboard.press('n');
    await settle(page, 5);
    await expect(board(page).locator('[data-project-id]')).toHaveCount(before);
    release();
    await expect(searchInput(page)).toBeFocused();
  });

  test('⌘K opens it from anywhere, even while typing in a card, and toggles it shut', async ({ page }) => {
    await openBoard(page);
    await page.locator('body').click({ position: { x: 4, y: 300 } });
    await page.keyboard.press(`${mod}+KeyK`);
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press(`${mod}+KeyK`);
    await expect(palette(page)).toBeHidden();

    await board(page).locator('[data-item-id] textarea').first().click();
    await page.keyboard.press(`${mod}+KeyK`);
    await expect(searchInput(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(palette(page)).toBeHidden();
  });

  test('a click outside closes it', async ({ page }) => {
    await openBoard(page);
    await page.keyboard.press(`${mod}+KeyK`);
    await expect(palette(page)).toBeVisible();
    await page.mouse.click(20, 700);
    await expect(palette(page)).toBeHidden();
  });

  test('finds an item fuzzily, highlights the match, and Enter jumps to it with a flash', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, local);
    await page.keyboard.press(`${mod}+KeyK`);
    await searchInput(page).fill('hero');
    const option = palette(page).getByRole('option', { name: 'Pick hero photo' });
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await expect(option.locator('mark')).toHaveText('hero');
    await expect(palette(page).getByRole('group', { name: 'Website refresh' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(palette(page)).toBeHidden();
    const row = card(page, 'Website refresh').locator('[data-item-id="i2"]');
    await expect(row).toHaveAttribute('data-flash', '');
  });

  test('finds an archived item and jumps to it, opening the Archived section (M5 gap)', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, local);
    const shed = card(page, 'Garden shed');
    await expect(shed.locator('[data-item-id="i4"]')).toHaveCount(0);
    await page.keyboard.press(`${mod}+KeyK`);
    await searchInput(page).fill('gravel');
    const option = palette(page).getByRole('option', { name: /Pour the gravel base/ });
    await expect(option).toContainText('Archived');
    await option.click();
    const row = shed.locator('[data-item-id="i4"]');
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute('data-flash', '');
  });

  test('jumps to a project title and a status, and arrows move through results', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, local);
    await page.keyboard.press(`${mod}+KeyK`);
    await searchInput(page).fill('brand review');
    await expect(palette(page).getByRole('option', { name: /Waiting on brand review/ })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(card(page, 'Website refresh').locator('[data-jump="status"]')).toHaveAttribute('data-flash', '');

    await page.keyboard.press(`${mod}+KeyK`);
    await searchInput(page).fill('tax');
    await expect(palette(page).getByRole('option').first()).toHaveAccessibleName(/Tax prep/);
    await page.keyboard.press('Enter');
    await expect(card(page, 'Tax prep').locator('[data-jump="title"]')).toHaveAttribute('data-flash', '');

    await page.keyboard.press(`${mod}+KeyK`);
    const options = palette(page).getByRole('option');
    await expect(options).toHaveCount(12);
    await expect(options.first()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(searchInput(page)).toHaveAttribute('aria-activedescendant', (await options.nth(1).getAttribute('id'))!);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(options.last()).toHaveAttribute('aria-selected', 'true');
  });

  test('says so when nothing matches', async ({ page }) => {
    await openBoard(page);
    await page.keyboard.press(`${mod}+KeyK`);
    await searchInput(page).fill('zzqx');
    await expect(palette(page).getByText('Nothing matches “zzqx”.')).toBeVisible();
  });

  test('commands: toggle theme, settings, new project, export', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, local);
    const run = async (label: string) => {
      await page.keyboard.press(`${mod}+KeyK`);
      await searchInput(page).fill(label);
      await expect(palette(page).getByRole('option', { name: label })).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('Enter');
      await expect(palette(page)).toBeHidden();
    };

    const before = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
    await run('Toggle theme');
    await expect(page.locator('html')).toHaveAttribute('data-theme', before ? 'light' : 'dark');
    await run('Toggle theme');
    await expect(page.locator('html')).toHaveAttribute('data-theme', before ? 'dark' : 'light');

    await run('Settings');
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();

    const download = page.waitForEvent('download');
    await run('Export JSON');
    expect((await download).suggestedFilename()).toMatch(/^project-board-\d{4}-\d{2}-\d{2}\.json$/);

    await run('New project');
    await expect(page.getByRole('textbox', { name: 'Project title' })).toBeFocused();
  });
});

test.describe('collapse, archive, restore (§5.6, §9)', () => {
  test('collapse from the ⋯ menu shows a summary; clicking it expands again', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, local);
    const c = card(page, 'Website refresh');
    await c.hover();
    await c.getByRole('button', { name: 'More for Website refresh' }).click();
    await page.getByRole('menuitem', { name: 'Collapse' }).click();
    const summary = c.getByRole('button', { name: /^Expand Website refresh/ });
    await expect(summary).toHaveText('2 open');
    await expect(c.locator('[data-item-id]')).toHaveCount(0);
    await summary.click();
    await expect(c.locator('[data-item-id]')).toHaveCount(2);

    await c.hover();
    await c.getByRole('button', { name: 'More for Website refresh' }).click();
    await page.getByRole('menuitem', { name: 'Collapse' }).click();
    await c.hover();
    await c.getByRole('button', { name: 'More for Website refresh' }).click();
    await page.getByRole('menuitem', { name: 'Expand' }).click();
    await expect(c.locator('[data-item-id]')).toHaveCount(2);
  });

  test('a jump into a collapsed card expands it', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, boardOf([project('p1', 'Website refresh', [item('i1', 'Draft the landing copy')], { collapsed: true })]));
    await page.keyboard.press(`${mod}+KeyK`);
    await searchInput(page).fill('landing');
    await page.keyboard.press('Enter');
    await expect(card(page, 'Website refresh').locator('[data-item-id="i1"]')).toHaveAttribute('data-flash', '');
  });

  test('archive moves a card into the drawer; undo and Restore bring it back', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, local);
    await expect(drawer(page)).toHaveCount(0);
    const c = card(page, 'Tax prep');
    await c.hover();
    await c.getByRole('button', { name: 'More for Tax prep' }).click();
    await page.getByRole('menuitem', { name: 'Archive project' }).click();
    await expect(c).toHaveCount(0);
    await expect(drawer(page).getByRole('button', { name: 'Archived projects · 1' })).toHaveAttribute('aria-expanded', 'false');

    await page.getByRole('status').locator('> *', { hasText: 'Archived “Tax prep”' }).getByRole('button', { name: 'Undo' }).click();
    await expect(c).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);

    await c.hover();
    await c.getByRole('button', { name: 'More for Tax prep' }).click();
    await page.getByRole('menuitem', { name: 'Archive project' }).click();
    const toggle = drawer(page).getByRole('button', { name: 'Archived projects · 1' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const compact = drawer(page).getByRole('article', { name: 'Tax prep' });
    await expect(compact).toContainText('1 open');
    await expect(compact.locator('[contenteditable], input, textarea')).toHaveCount(0);
    await expect(c).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
    await compact.getByRole('button', { name: 'Restore Tax prep' }).click();
    await expect(c).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);
    expect(await domOrder(page)).toEqual(['Website refresh', 'Garden shed', 'Tax prep']);
  });

  test('⌘K finds items in an archived project and opens the drawer on its card', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, boardOf([...local.projects, project('p9', 'Old move', [item('i9', 'Return the van')], { archivedAt: '2026-11-25T12:00:00.000Z' })]));
    await expect(drawer(page).getByRole('button', { name: 'Archived projects · 1' })).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press(`${mod}+KeyK`);
    await searchInput(page).fill('van');
    await expect(palette(page).getByRole('group', { name: 'Old move · Archived' })).toBeVisible();
    await page.keyboard.press('Enter');
    const compact = drawer(page).getByRole('article', { name: 'Old move' });
    await expect(compact).toBeInViewport();
    await expect(compact.locator('[data-jump="title"]')).toHaveAttribute('data-flash', '');
  });

  test('Show archived opens the drawer', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, boardOf([...local.projects, project('p9', 'Old move', [], { archivedAt: '2026-11-25T12:00:00.000Z' })]));
    await page.keyboard.press(`${mod}+KeyK`);
    await searchInput(page).fill('show arch');
    await page.keyboard.press('Enter');
    await expect(drawer(page).getByRole('article', { name: 'Old move' })).toBeInViewport();
  });
});

test.describe('card reorder (§9)', () => {
  test('drag the grip onto another card to reorder; it persists', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, local);
    await settle(page);
    expect(await domOrder(page)).toEqual(['Website refresh', 'Garden shed', 'Tax prep']);

    const src = card(page, 'Website refresh');
    await src.hover();
    const grip = src.getByRole('button', { name: 'Reorder Website refresh' });
    await expect(grip).toHaveCSS('opacity', '1');
    // Hit-test the grip after the import reflow, before measuring the drag path.
    await grip.hover();
    const g = (await grip.boundingBox())!;
    const target = (await card(page, 'Tax prep').boundingBox())!;
    await page.mouse.down();
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await page.mouse.move(g.x + g.width / 2 + (target.x + target.width / 2 - g.x - g.width / 2) * t, g.y + (target.y + 30 - g.y) * t);
    }
    await expect(page.locator('html')).toHaveAttribute('data-card-drag', '');
    await expect(page.locator('[data-lifted] > article')).toHaveAttribute('aria-label', 'Website refresh');
    await page.mouse.up();
    await expect.poll(() => domOrder(page)).toEqual(['Garden shed', 'Tax prep', 'Website refresh']);
    await expect(page.locator('html')).not.toHaveAttribute('data-card-drag', '');

    await settle(page, 40);
    await page.reload();
    await expect(card(page, 'Website refresh')).toBeVisible();
    expect(await domOrder(page)).toEqual(['Garden shed', 'Tax prep', 'Website refresh']);
  });

  test('a release in the same moment as the last move drops on that card (no render in between)', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, local);
    await settle(page);
    const src = card(page, 'Website refresh');
    await src.hover({ position: { x: 30, y: 24 } });
    const grip = src.getByRole('button', { name: 'Reorder Website refresh' });
    await expect(grip).toHaveCSS('opacity', '1');
    await grip.hover();
    const g = (await grip.boundingBox())!;
    const over = (await card(page, 'Tax prep').boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(g.x + g.width / 2 + 10, g.y + g.height / 2 + 10);
    await expect(page.locator('html')).toHaveAttribute('data-card-drag', '');
    // A slow device can deliver the last move and the release before React renders; one task reproduces that exactly.
    await grip.evaluate((el, [x, y]) => {
      const init = { bubbles: true, pointerId: 1, isPrimary: true, clientX: x, clientY: y };
      el.dispatchEvent(new PointerEvent('pointermove', init));
      el.dispatchEvent(new PointerEvent('pointerup', init));
    }, [over.x + over.width / 2, over.y + 30]);
    await page.mouse.up();
    await expect.poll(() => domOrder(page)).toEqual(['Garden shed', 'Tax prep', 'Website refresh']);
  });

  test('a click on the grip without moving keeps the order and explains how to move the card', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, local);
    const src = card(page, 'Garden shed');
    await src.hover();
    const grip = src.getByRole('button', { name: 'Reorder Garden shed' });
    await grip.click();
    const hint = page.getByRole('status').locator('> *', { hasText: 'Drag to move “Garden shed”' });
    await expect(hint).toBeVisible();
    await grip.click();
    await expect(page.getByRole('status').locator('> *', { hasText: 'Drag to move' })).toHaveCount(1);
    await settle(page, 10);
    expect(await domOrder(page)).toEqual(['Website refresh', 'Garden shed', 'Tax prep']);
  });

  test('keyboard: Space picks up, arrows move, Space drops; Esc cancels', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, local);
    const grip = card(page, 'Website refresh').getByRole('button', { name: 'Reorder Website refresh' });
    await grip.focus();
    await page.keyboard.press('Space');
    await expect(board(page).locator('[aria-live="assertive"]')).toContainText('Picked up Website refresh, position 1 of 3');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(board(page).locator('[aria-live="assertive"]')).toContainText('position 3 of 3');
    await expect.poll(() => visualOrder(page)).toEqual(['Garden shed', 'Tax prep', 'Website refresh']);
    expect(await domOrder(page)).toEqual(['Website refresh', 'Garden shed', 'Tax prep']);
    await page.keyboard.press('Space');
    await expect.poll(() => domOrder(page)).toEqual(['Garden shed', 'Tax prep', 'Website refresh']);
    await expect(card(page, 'Website refresh').getByRole('button', { name: 'Reorder Website refresh' })).toBeFocused();

    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => visualOrder(page)).toEqual(['Garden shed', 'Website refresh', 'Tax prep']);
    await page.keyboard.press('Escape');
    await expect(board(page).locator('[aria-live="assertive"]')).toContainText('Reorder canceled');
    await expect.poll(() => visualOrder(page)).toEqual(['Garden shed', 'Tax prep', 'Website refresh']);
    expect(await domOrder(page)).toEqual(['Garden shed', 'Tax prep', 'Website refresh']);
  });

  test('undo puts a reordered card back', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, local);
    const grip = card(page, 'Tax prep').getByRole('button', { name: 'Reorder Tax prep' });
    await grip.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Space');
    await expect.poll(() => domOrder(page)).toEqual(['Tax prep', 'Website refresh', 'Garden shed']);
    await page.locator('body').click({ position: { x: 4, y: 600 } });
    await page.keyboard.press(`${mod}+KeyZ`);
    await expect.poll(() => domOrder(page)).toEqual(['Website refresh', 'Garden shed', 'Tax prep']);
  });
});
