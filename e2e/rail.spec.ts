import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { boardOf, chooseImportFile, importBoard, item, openSettings, project } from './boards';
import { advanceDays, clickRowAction, expect, expectNoSeriousA11yViolations, openBoard, settle, test } from './fixtures';

/** M5: priorities, the Today rail, drag, jump-to, and Settings export/import (SPEC §7, §8). */

const UNDO = 'ControlOrMeta+KeyZ';

const board = (page: Page) => page.getByRole('main', { name: 'Board' });
const card = (page: Page, title: string) => board(page).getByRole('article', { name: title, exact: true });
const rowOf = (page: Page, text: string) => board(page).locator('li[data-item-id]').filter({ hasText: text });
const rail = (page: Page) => page.getByRole('complementary', { name: 'Today' });
const railRow = (page: Page, text: string) => rail(page).locator('[data-item-id]').filter({ hasText: text });

/** Every planned open item as `id:plan:rank`, once from the cards and once from the rail. */
async function planState(page: Page) {
  await settle(page, 12);
  const cards = await board(page)
    .locator('li[data-item-id][data-plan]:not([data-done])')
    .evaluateAll((els) =>
      els
        .map((e) => {
          const el = e as HTMLElement;
          const badge = el.querySelector('button[aria-label^="Priority "]')?.getAttribute('aria-label');
          return `${el.dataset.itemId}:${el.dataset.plan}:${badge ? badge.slice(9) : '-'}`;
        })
        .sort(),
    );
  const inRail = await rail(page)
    .locator('[data-item-id]')
    .evaluateAll((els) =>
      els
        .map((e) => {
          const el = e as HTMLElement;
          const rank = /priority (\d+)/.exec(el.getAttribute('aria-label') ?? '')?.[1];
          return `${el.dataset.itemId}:${el.dataset.plan}:${rank ?? '-'}`;
        })
        .sort(),
    );
  return { cards, rail: inRail };
}

/**
 * Cards and rail agree, and numbers are dense (1..n) across Today and Address (D-11). Polled, because a deleted or
 * checked row still shows its old number while it animates out.
 */
async function expectInSync(page: Page) {
  await expect
    .poll(async () => {
      const s = await planState(page);
      const ranks = s.rail.map((r) => r.split(':')[2]).filter((r) => r !== '-').map(Number).sort((a, b) => a - b);
      const dense = ranks.every((r, i) => r === i + 1);
      return s.cards.join('\n') === s.rail.join('\n') && dense ? 'same' : JSON.stringify(s);
    })
    .toBe('same');
}

/** Ranks in the rail's visual order, e.g. ["Finalize pricing page copy:1", …]. */
const railRanks = (page: Page) =>
  rail(page)
    .locator('[data-item-id]')
    .evaluateAll((els) =>
      els.map((e) => `${e.querySelector('[class*="text"]')?.textContent}:${/priority (\d+)/.exec(e.getAttribute('aria-label') ?? '')?.[1] ?? '-'}`),
    );

/** Everything the drag live region has said since the call, in order. */
async function recordAnnouncements(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { said: string[] };
    w.said = [];
    const region = document.querySelector('[id^="DndLiveRegion"]')!;
    new MutationObserver(() => w.said.push(region.textContent ?? '')).observe(region, { childList: true, characterData: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { said: string[] }).said);
}

/** Keyboard drag in the rail: focus the row, Space to lift, arrows to move, Space to drop (§8). */
async function keyDrag(page: Page, text: string, moves: number) {
  await railRow(page, text).focus();
  await page.keyboard.press('Space');
  await expect(railRow(page, text)).toHaveAttribute('data-dragging', '');
  // dnd-kit starts listening for arrows a tick after the lift.
  await settle(page, 4);
  for (let i = 0; i < Math.abs(moves); i++) {
    await page.keyboard.press(moves > 0 ? 'ArrowDown' : 'ArrowUp');
    await settle(page, 4);
  }
  await page.keyboard.press('Space');
  await settle(page, 12);
}

test.describe('card and rail agree (M5)', () => {
  test('priorities, checks, unplans, and re-plans from either side, checked at every step', async ({ page }) => {
    await openBoard(page);
    await expectInSync(page);

    // Card: ⌥1 numbers an unnumbered Today item, and everything else shifts down.
    await rowOf(page, 'Chase legal for the redlines').locator('textarea').focus();
    await page.keyboard.press('Alt+Digit1');
    await expectInSync(page);
    await expect(railRow(page, 'Chase legal for the redlines')).toHaveAttribute('aria-label', /priority 1,/);
    await expect(rowOf(page, 'Finalize pricing page copy').getByRole('button', { name: 'Priority 2' })).toBeVisible();

    // Card: the badge menu renumbers.
    // Unnumbered Today rows offer "Set priority" in their hover actions (D-117).
    await expect(rowOf(page, 'Fix the crash on cold start').getByRole('button', { name: 'Set priority' })).toBeAttached();
    await clickRowAction(rowOf(page, 'Fix the crash on cold start'), 'priority');
    await page.getByRole('menuitemradio', { name: '2' }).click();
    await expectInSync(page);
    await expect(railRow(page, 'Fix the crash on cold start')).toHaveAttribute('aria-label', /priority 2,/);

    // Rail: drag a numbered item below the divider, which clears its number.
    await keyDrag(page, 'Finalize pricing page copy', 3);
    await expectInSync(page);
    await expect(rowOf(page, 'Finalize pricing page copy').getByRole('button', { name: /^Priority / })).toHaveCount(0);

    // Card: checking a numbered item keeps the numbers dense.
    await rowOf(page, 'Chase legal for the redlines').getByRole('checkbox').click();
    await settle(page, 40);
    await expectInSync(page);
    await expect(rail(page).getByRole('button', { name: /Done today · 2/ })).toBeVisible();

    // Card: the pill opens the date picker; clearing the date unplans, and Today re-plans, unnumbered (D-128).
    const picker = page.getByRole('dialog', { name: 'Due date' });
    await rowOf(page, 'Compare the two renewal quotes').getByRole('button', { name: 'Do today. Change date' }).click();
    await picker.getByRole('button', { name: 'Clear' }).click();
    await expectInSync(page);
    await expect(railRow(page, 'Compare the two renewal quotes')).toHaveCount(0);
    await clickRowAction(rowOf(page, 'Compare the two renewal quotes'), 'due');
    await picker.getByRole('button', { name: /^Today/ }).click();
    await expectInSync(page);
    await expect(railRow(page, 'Compare the two renewal quotes')).toHaveAttribute('aria-label', /^Compare/);

    // Rail: checking an item checks it in the card.
    await railRow(page, 'Review the onboarding emails with Sam').getByRole('checkbox').click();
    await settle(page, 40);
    await expect(rowOf(page, 'Review the onboarding emails with Sam').getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
    await expectInSync(page);

    // Undo brings it back with its number, still dense.
    await page.keyboard.press(UNDO);
    await expectInSync(page);
    await expect(railRow(page, 'Review the onboarding emails with Sam')).toHaveAttribute('aria-label', /priority \d,/);

    // Delete a numbered item from its row menu.
    await rowOf(page, 'Fix the crash on cold start').locator('textarea').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expectInSync(page);
    await expect(railRow(page, 'Fix the crash on cold start')).toHaveCount(0);
    await page.keyboard.press(UNDO);
    await expectInSync(page);
    await expect(railRow(page, 'Fix the crash on cold start')).toHaveCount(1);
  });

  test('at the day boundary, numbered Today items keep their numbers as ADDRESS and Tomorrow items arrive unnumbered', async ({ page }) => {
    await openBoard(page);
    const before = await railRanks(page);
    await advanceDays(page, 1);
    await settle(page);
    await expectInSync(page);
    await expect(railRow(page, 'Finalize pricing page copy')).toHaveAttribute('data-plan', 'address');
    await expect(railRow(page, 'Finalize pricing page copy')).toHaveAttribute('aria-label', /priority 1,/);
    await expect(railRow(page, 'Review the onboarding emails with Sam')).toHaveAttribute('aria-label', /priority 2,/);
    await expect(railRow(page, 'Send the beta invite list to support')).toHaveAttribute('data-plan', 'today');
    await expect(railRow(page, 'Send the beta invite list to support')).not.toHaveAttribute('aria-label', /priority/);
    expect(before.filter((r) => !r.endsWith(':-')).length).toBe((await railRanks(page)).filter((r) => !r.endsWith(':-')).length);
  });
});

test.describe('rail drag (M5, §8)', () => {
  test.beforeEach(async ({ page }) => {
    await openBoard(page);
  });

  test('keyboard: Space lifts, arrows move, Space drops, Esc cancels, and each move is announced', async ({ page }) => {
    const said = await recordAnnouncements(page);
    const rowEl = railRow(page, 'Fix the crash on cold start');
    await rowEl.focus();
    await page.keyboard.press('Space');
    await expect.poll(said).toContain('Picked up Fix the crash on cold start (Android 15). Arrow keys move it, Space drops it, Escape cancels.');
    await settle(page, 4);
    await page.keyboard.press('ArrowUp');
    await settle(page, 4);
    await expect.poll(async () => (await said()).at(-1)).toMatch(/^Fix the crash on cold start \(Android 15\) is over Today/);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await said()).at(-1)).toBe('Cancelled. Fix the crash on cold start (Android 15) is back where it was.');
    await settle(page);
    await expectInSync(page);
    await expect(rowEl).not.toHaveAttribute('aria-label', /priority/);

    // Up past the divider into the numbered zone: it gets the number of where it lands.
    await keyDrag(page, 'Fix the crash on cold start', -3);
    await expect.poll(async () => (await said()).at(-1)).toMatch(/^Dropped Fix the crash on cold start \(Android 15\) in Today, numbered, as number \d/);
    await expectInSync(page);
    await expect(railRow(page, 'Fix the crash on cold start')).toHaveAttribute('aria-label', /priority \d,/);
    await expect(rowOf(page, 'Fix the crash on cold start').getByRole('button', { name: /^Priority \d/ })).toBeVisible();
  });

  test('between Today and Tomorrow re-plans the item', async ({ page }) => {
    // Tomorrow → Today (unnumbered zone, just above the Tomorrow label).
    await keyDrag(page, 'Send the beta invite list to support', -1);
    await expectInSync(page);
    await expect(railRow(page, 'Send the beta invite list to support')).toHaveAttribute('data-plan', 'today');
    await expect(rowOf(page, 'Send the beta invite list to support').getByRole('button', { name: 'Do today. Change date' })).toBeVisible();

    // Today → Tomorrow.
    await keyDrag(page, 'Chase legal for the redlines', 4);
    await expectInSync(page);
    await expect(railRow(page, 'Chase legal for the redlines')).toHaveAttribute('data-plan', 'tomorrow');
    await expect(rowOf(page, 'Chase legal for the redlines').getByRole('button', { name: 'Do tmrw. Change date' })).toBeVisible();
  });

  test('dropping back in the same place changes nothing and adds no undo step', async ({ page }) => {
    await rowOf(page, 'Chase legal for the redlines').locator('textarea').focus();
    await page.keyboard.press('Alt+Digit3');
    await expectInSync(page);
    const before = await planState(page);

    // Lift and drop in place, twice: nothing changes, and the next undo is still the ⌥3.
    await keyDrag(page, 'Fix the crash on cold start', 0);
    await keyDrag(page, 'Finalize pricing page copy', 0);
    expect(await planState(page)).toEqual(before);
    await rowOf(page, 'Upload the conference receipts').locator('textarea').focus();
    await page.keyboard.press(UNDO);
    await expectInSync(page);
    await expect(railRow(page, 'Chase legal for the redlines')).not.toHaveAttribute('aria-label', /priority/);
  });

  test('mouse drag: into the numbered zone numbers the item', async ({ page }) => {
    const from = (await railRow(page, 'Compare the two renewal quotes').boundingBox())!;
    const to = (await railRow(page, 'Finalize pricing page copy').boundingBox())!;
    await page.mouse.move(from.x + 120, from.y + from.height / 2);
    await page.mouse.down();
    await settle(page, 2);
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(from.x + 120, from.y + from.height / 2 + ((to.y - from.y) * i) / 12 - 4);
      await settle(page, 2);
    }
    // Release only once collision detection has caught up with the last move; a busy runner can lag it by frames.
    await expect(page.locator('[id^="DndLiveRegion"]')).toHaveText(/^Compare the two renewal quotes is over Today, numbered, as number 1\.$/);
    await page.mouse.up();
    await settle(page);
    await expectInSync(page);
    await expect(railRow(page, 'Compare the two renewal quotes')).toHaveAttribute('aria-label', /priority 1,/);
    await expect(railRow(page, 'Finalize pricing page copy')).toHaveAttribute('aria-label', /priority 2,/);
  });

  test('a press without movement is a click: it jumps instead of dragging', async ({ page }) => {
    await railRow(page, 'Fix the crash on cold start').click();
    await settle(page, 60);
    await expect(rowOf(page, 'Fix the crash on cold start')).toBeInViewport();
    await expectInSync(page);
  });
});

test.describe('jump to item (M5, §8)', () => {
  test('scrolls to the row and flashes it, and nothing else on the board moves', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 500 });
    await openBoard(page);
    const target = rowOf(page, 'Fix the crash on cold start');
    await expect(target).not.toBeInViewport();
    const layout = () =>
      board(page)
        .locator('[data-project-id]')
        .evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset.projectId}:${(e as HTMLElement).offsetLeft}:${(e as HTMLElement).offsetTop}`));
    const before = await layout();
    await railRow(page, 'Fix the crash on cold start').click();
    await expect.poll(async () => (await settle(page, 4), target.getAttribute('data-flash'))).toBe('');
    await expect(target).toBeInViewport();
    expect(await layout()).toEqual(before);
  });

  test('expands a collapsed card first, without an undo step', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(
      page,
      boardOf([
        project('p1', 'Garden', [item('g1', 'Order the seed potatoes', { due: '2026-12-02' })], { collapsed: true }),
        project('p2', 'House', [item('h1', 'Fix the gate'), item('h2', 'Clean the gutters')]),
      ]),
    );
    await expect(rowOf(page, 'Order the seed potatoes')).toHaveCount(0);
    await railRow(page, 'Order the seed potatoes').click();
    await expect(rowOf(page, 'Order the seed potatoes')).toBeVisible();
    await expect.poll(async () => (await settle(page, 4), rowOf(page, 'Order the seed potatoes').getAttribute('data-flash'))).toBe('');
    // Undo goes past the expand to the import.
    await page.getByRole('heading', { name: 'Projects' }).click();
    await page.keyboard.press(UNDO);
    await expect(card(page, 'Garden')).toHaveCount(0);
  });

  test('a row in Done today jumps to the checked item', async ({ page }) => {
    await openBoard(page);
    await rail(page).getByRole('button', { name: /Done today/ }).click();
    await rail(page).getByRole('button', { name: 'Lock the launch date' }).click();
    await expect.poll(async () => (await settle(page, 4), rowOf(page, 'Lock the launch date').getAttribute('data-flash'))).toBe('');
  });

  test('below 900 px it switches to the Board tab first', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openBoard(page);
    await page.getByRole('tab', { name: 'Today' }).click();
    await expect(board(page)).toBeHidden();
    await railRow(page, 'Fix the crash on cold start').click();
    await expect(board(page)).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Board' })).toHaveAttribute('aria-selected', 'true');
    const target = rowOf(page, 'Fix the crash on cold start');
    await expect.poll(async () => (await settle(page, 4), target.getAttribute('data-flash'))).toBe('');
    await expect(target).toBeInViewport();
  });
});

test.describe('a long rail (M5, §8)', () => {
  test('with 25+ Today items the rail scrolls on its own, the header stays, and long text wraps or truncates', async ({ page }) => {
    await openBoard(page, '');
    const long = 'A very long project name that keeps going well past the width of the rail';
    const items = Array.from({ length: 28 }, (_, i) =>
      item(`t${i}`, i === 3 ? 'An item whose text is long enough to need three lines in the rail, and maybe even four of them' : `Task number ${i + 1}`, {
        due: '2026-12-02',
        priority: i < 5 ? i + 1 : null,
      }),
    );
    await importBoard(page, boardOf([project('p1', long, items)]));
    const aside = rail(page);
    await expect(rail(page).getByRole('group', { name: `Task number 28, ${long}` })).toBeAttached();
    const sizes = await aside.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight, page: document.documentElement.scrollHeight }));
    expect(sizes.scroll).toBeGreaterThan(sizes.client);

    const header = aside.getByRole('heading', { name: 'Today' });
    const headerTop = (await header.boundingBox())!.y;
    const pageScroll = await page.evaluate(() => scrollY);
    await aside.hover();
    await page.mouse.wheel(0, 600);
    await expect.poll(() => aside.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
    expect((await header.boundingBox())!.y).toBe(headerTop);
    expect(await page.evaluate(() => scrollY)).toBe(pageScroll);

    // The divider between numbered and unnumbered rows is a visible hairline.
    const divider = aside.locator('li[aria-hidden="true"]:not([data-hidden])').filter({ hasNotText: /./ });
    const line = await divider.first().evaluate((el) => ({ h: el.getBoundingClientRect().height, bg: getComputedStyle(el).backgroundImage, o: getComputedStyle(el).opacity }));
    expect(line.h).toBeGreaterThan(0);
    expect(line.bg).not.toBe('none');
    expect(Number(line.o)).toBeGreaterThanOrEqual(0.5);

    // Long text stops at 2 lines; the long project name truncates on one.
    const text = railRow(page, 'An item whose text').locator('[class*="_text_"]');
    const t = await text.evaluate((el) => ({ h: el.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(el).lineHeight), full: el.scrollHeight }));
    expect(Math.round(t.h / t.lh)).toBe(2);
    expect(t.full).toBeGreaterThan(t.h);
    const name = rail(page).getByRole('group', { name: `priority 1, Task number 1, ${long}` }).getByText(long);
    const n = await name.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, ov: getComputedStyle(el).textOverflow, h: el.getBoundingClientRect().height }));
    expect(n.sw).toBeGreaterThan(n.cw);
    expect(n.ov).toBe('ellipsis');
    // The import's Undo toast goes first: one that times out mid-scan makes the scan run again (D-136), and on a busy
    // WebKit runner one scan of a board this size takes ~10 s.
    await expect(page.getByRole('status').locator('> *')).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });

  test('dragging near the bottom edge auto-scrolls the rail', async ({ page }) => {
    await openBoard(page, '');
    const items = Array.from({ length: 30 }, (_, i) => item(`t${i}`, `Task number ${i + 1}`, { due: '2026-12-02' }));
    await importBoard(page, boardOf([project('p1', 'Big list', items)]));
    const aside = rail(page);
    const box = (await aside.boundingBox())!;
    const from = (await rail(page).getByRole('group', { name: 'Task number 2, Big list' }).boundingBox())!;
    await page.mouse.move(from.x + 120, from.y + from.height / 2);
    await page.mouse.down();
    const bottom = Math.min(box.y + box.height, page.viewportSize()!.height) - 8;
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(from.x + 120, from.y + ((bottom - from.y) * i) / 10);
      await settle(page, 2);
    }
    let nudge = 0;
    await expect
      .poll(
        async () => {
          await page.mouse.move(from.x + 120 + (nudge++ % 2), bottom);
          await settle(page, 4);
          return aside.evaluate((el) => el.scrollTop);
        },
        { timeout: 10_000 },
      )
      .toBeGreaterThan(50);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await settle(page);
  });
});

test.describe('Settings: export and import JSON (M5, pulled from M6)', () => {
  test('export downloads the whole board as JSON', async ({ page }) => {
    await openBoard(page);
    await openSettings(page, 'data');
    await expectNoSeriousA11yViolations(page);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download a backup' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('project-board-2026-12-02.json');
    const data = JSON.parse(await readFile((await file.path())!, 'utf8'));
    expect(data.schemaVersion).toBe(6);
    expect(data.projects.map((p: { title: string }) => p.title)).toContain('Spring launch');
  });

  test('import shows a summary and asks before replacing anything; Undo brings the old board back', async ({ page }) => {
    await openBoard(page);
    const incoming = boardOf([
      project('p1', 'Imported one', [item('a', 'First thing'), item('b', 'Second thing', { done: true, doneAt: '2026-12-01T10:00:00.000Z' })]),
      project('p2', 'Imported two', [item('c', 'Third thing')]),
      project('p3', 'Old stuff', [], { archivedAt: '2026-11-01T10:00:00.000Z' }),
    ]);
    await openSettings(page, 'data');
    await chooseImportFile(page, JSON.stringify(incoming), 'backup.json');
    const confirm = page.getByRole('group', { name: /Replace your board with “backup.json”/ });
    await expect(confirm).toContainText('2 projects (plus 1 archived) and 3 items, 2 open.');
    await expectNoSeriousA11yViolations(page);
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(card(page, 'Spring launch')).toBeVisible();

    // Not JSON: an inline error, nothing replaced.
    await openSettings(page, 'data');
    await chooseImportFile(page, '{ nope');
    await expect(page.getByRole('alert')).toContainText('Couldn’t restore that file.');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
    await expect(card(page, 'Spring launch')).toBeVisible();

    await importBoard(page, incoming);
    await expect(card(page, 'Imported one')).toBeVisible();
    await expect(card(page, 'Spring launch')).toHaveCount(0);
    await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
    await expect(card(page, 'Spring launch')).toBeVisible();
    await expect(card(page, 'Imported one')).toHaveCount(0);
  });

  test('the panel traps focus and Esc returns it to the Settings button', async ({ page }) => {
    await openBoard(page);
    await openSettings(page);
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    await expect(dialog.getByRole('button', { name: 'Close settings' })).toBeFocused();
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true })).toBeFocused();
  });
});

