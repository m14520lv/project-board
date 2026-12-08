import type { Page } from '@playwright/test';
import { advanceDays, expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';

/** The board as saved in IndexedDB, read the way the app writes it (idb-keyval: db "project-board", store "kv"). */
function storedBoard(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ projects: { title: string; color: string | null }[] } | undefined>((resolve, reject) => {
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

const board = (page: Page) => page.getByRole('main', { name: 'Board' });
const card = (page: Page, title: string) => board(page).getByRole('article', { name: title, exact: true });
const titleButton = (page: Page, title: string) => card(page, title).getByRole('button', { name: title, exact: true });

async function newProject(page: Page, title: string) {
  await page.getByRole('banner').getByRole('button', { name: 'New project' }).click();
  const input = page.getByRole('textbox', { name: 'Project title' });
  await expect(input).toBeFocused();
  await input.fill(title);
  await input.press('Enter');
  await expect(card(page, title).getByRole('heading', { name: title })).toBeVisible();
}

test.describe('cards (M1, local board)', () => {
  test('creates a project, renames it, and shows "Edited just now" (§14.2 #1)', async ({ page }) => {
    await openBoard(page, '');
    await expect(board(page).getByText('No projects yet')).toBeVisible();

    await newProject(page, 'Quarterly review');
    await expect(card(page, 'Quarterly review').getByText('Edited just now')).toBeVisible();

    await titleButton(page, 'Quarterly review').click();
    const input = page.getByRole('textbox', { name: 'Project title' });
    await input.fill('Quarterly business review');
    await input.press('Enter');
    await expect(card(page, 'Quarterly business review')).toBeVisible();
    await expect(titleButton(page, 'Quarterly business review')).toBeFocused();
  });

  test('shows the orange then red stale pill, and an edit clears it (§14.2 #2)', async ({ page }) => {
    await openBoard(page, '');
    await newProject(page, 'Launch plan');
    const c = card(page, 'Launch plan');
    await expect(c.getByText(/No edits for/)).toHaveCount(0);

    await advanceDays(page, 1); // Thursday
    const pill = c.locator('[data-level]');
    await expect(pill).toHaveAttribute('data-level', 'warn');
    await expect(pill).toContainText('1d');
    await expect(pill).toHaveAccessibleDescription('No edits for 1 workday.');

    await advanceDays(page, 1); // Friday
    await expect(pill).toHaveAttribute('data-level', 'alert');
    await expect(pill).toContainText('2d');

    await titleButton(page, 'Launch plan').click();
    await page.getByRole('textbox', { name: 'Project title' }).fill('Launch plan v2');
    await page.keyboard.press('Enter');
    await expect(card(page, 'Launch plan v2').locator('[data-level]')).toHaveCount(0);
    await expect(card(page, 'Launch plan v2').getByText('Edited just now')).toBeVisible();
  });

  test('a weekend does not make a card stale', async ({ page }) => {
    await openBoard(page, '');
    await advanceDays(page, 2); // Friday 9:30
    await newProject(page, 'Weekend check');
    await advanceDays(page, 2); // Sunday
    await expect(card(page, 'Weekend check').getByText('Fri', { exact: true })).toBeVisible();
    await expect(card(page, 'Weekend check').locator('[data-level]')).toHaveCount(0);
    await advanceDays(page, 1); // Monday
    await expect(card(page, 'Weekend check').locator('[data-level]')).toContainText('1d');
  });

  test('persists projects across a reload (IndexedDB)', async ({ page }) => {
    await openBoard(page, '');
    await newProject(page, 'Persisted project');
    await card(page, 'Persisted project').getByRole('button', { name: 'More for Persisted project' }).click();
    await page.getByRole('menuitemradio', { name: 'Sage' }).click();
    await expect(card(page, 'Persisted project')).toHaveAttribute('data-bar', '');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await storedBoard(page))?.projects[0]).toMatchObject({ title: 'Persisted project', color: 'sage' });

    await page.reload();
    await expect(card(page, 'Persisted project')).toBeVisible();
    await expect(card(page, 'Persisted project')).toHaveAttribute('data-bar', '');
  });

  test('Esc on an empty new title removes the card without an undo step', async ({ page }) => {
    await openBoard(page, '');
    await page.keyboard.press('n');
    const input = page.getByRole('textbox', { name: 'Project title' });
    await expect(input).toBeFocused();
    await input.press('Escape');
    await expect(board(page).getByRole('article')).toHaveCount(0);
    await expect(board(page).getByText('No projects yet')).toBeVisible();

    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect(board(page).getByRole('article')).toHaveCount(0);
  });

  test('blurring an empty new title keeps an Untitled card (D-32)', async ({ page }) => {
    await openBoard(page, '');
    await page.keyboard.press('n');
    await page.getByRole('heading', { name: 'Today' }).click();
    await expect(titleButton(page, 'Untitled')).toBeVisible();
  });

  test('Esc while renaming restores the old title', async ({ page }) => {
    await openBoard(page, '');
    await newProject(page, 'Keep me');
    await titleButton(page, 'Keep me').click();
    await page.getByRole('textbox', { name: 'Project title' }).fill('Changed my mind');
    await page.keyboard.press('Escape');
    await expect(titleButton(page, 'Keep me')).toBeFocused();
  });

  test('⌘Z undoes and ⇧⌘Z redoes a rename outside text fields', async ({ page }) => {
    await openBoard(page, '');
    await newProject(page, 'First name');
    await titleButton(page, 'First name').click();
    await page.getByRole('textbox', { name: 'Project title' }).fill('Second name');
    await page.keyboard.press('Enter');
    await expect(card(page, 'Second name')).toBeVisible();

    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect(card(page, 'First name')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Shift+KeyZ');
    await expect(card(page, 'Second name')).toBeVisible();
  });
});

test.describe('cards (M1, demo board)', () => {
  test('seeds 8 projects with every hard case', async ({ page }) => {
    await openBoard(page);
    await expect(board(page).getByRole('article')).toHaveCount(8);

    const site = card(page, 'Website refresh: new pricing, onboarding flow, and the long-awaited docs search');
    await expect(site.locator('[data-level="warn"]')).toContainText('1d');
    await expect(card(page, 'Hiring: design systems lead').locator('[data-level="alert"]')).toContainText('3d');

    const overdue = card(page, 'Vendor contract renewal').getByRole('img', { name: 'Overdue' });
    await expect(overdue).toBeVisible();
    await expect(overdue).toHaveAccessibleDescription('Overdue. Status last updated 6 workdays ago. Weekly updates are due every 5 workdays.');

    await expect(card(page, 'Team offsite').getByText('4 open')).toBeVisible();
    await expect(card(page, 'Team offsite').getByRole('listitem')).toHaveCount(0);
    await expect(card(page, 'Spring launch').getByText('Archived · 2')).toBeVisible();

    // The long title wraps onto a second line, and the long status truncates to one.
    const title = site.getByRole('heading');
    const lineHeight = await title.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    const titleHeight = (await title.boundingBox())!.height;
    expect(titleHeight).toBeGreaterThan(lineHeight * 1.5);
    expect(titleHeight, 'title clamps at 2 lines').toBeLessThanOrEqual(lineHeight * 2 + 1);
    const status = site.getByRole('button', { name: /^Design is signed off/ });
    expect(await status.locator('span').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect(status).toHaveAccessibleDescription(/might push the docs search into next sprint\.$/);
  });

  test('title-row and status-row text share one baseline (§14.4)', async ({ page }) => {
    await openBoard(page);
    const rows = await page.evaluate(() => {
      // A zero-size inline-block's bottom edge sits exactly on the baseline of the line it's placed in.
      const baseline = (el: Element) => {
        const probe = document.createElement('span');
        probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
        el.prepend(probe);
        const y = probe.getBoundingClientRect().bottom;
        probe.remove();
        return y;
      };
      const article = (name: string) => [...document.querySelectorAll('article')].find((a) => a.getAttribute('aria-label')?.startsWith(name))!;
      const site = article('Website refresh');
      const vendor = article('Vendor contract renewal');
      // Label, date, and the status text itself (the icon buttons and the Overdue icon have no text baseline).
      const row = vendor.querySelector('[class*="_row_"]')!;
      const statusParts = [...row.querySelectorAll<HTMLElement>(':scope > span, :scope > time, [class*="textInner"]')].filter(
        (e) => !e.hidden && e.getAttribute('role') !== 'img',
      );
      return {
        title: [site.querySelector('h2 span')!, site.querySelector('time')!, site.querySelector('[data-level] > span')!].map(baseline),
        status: statusParts.map(baseline),
      };
    });
    expect(rows.status).toHaveLength(3);
    for (const ys of [rows.title, rows.status]) {
      expect(ys.length).toBeGreaterThanOrEqual(3);
      expect(Math.max(...ys) - Math.min(...ys), `baselines ${ys.join(', ')}`).toBeLessThanOrEqual(0.5);
    }
  });

  test('shows the full timestamp in a tooltip on the last-edited label', async ({ page }) => {
    await openBoard(page);
    await card(page, 'Spring launch').getByText(/^1[12]m ago$/).hover();
    await expect(page.locator('[class*="bubble"]')).toHaveText(/^Edited Wed, Dec 2, 2026 at 9:1[78] AM$/);
  });

  test('the status Overdue mark is a triangle alone, named "Overdue", with a tooltip after the usual delay (D-130)', async ({ page }) => {
    await openBoard(page);
    const icon = card(page, 'Vendor contract renewal').getByRole('img', { name: 'Overdue' });
    expect(await icon.textContent()).toBe('\u200b');
    await expect(icon.locator('svg')).toHaveCount(1);
    await expect(icon).toHaveAttribute('data-level', 'warn');
    const bubble = page.locator('[class*="bubble"]');
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    await icon.hover();
    await page.clock.runFor(250);
    await expect(bubble).toHaveCount(0);
    await page.clock.runFor(200);
    await expect(bubble).toHaveText('Overdue. Status last updated 6 workdays ago. Weekly updates are due every 5 workdays.');
  });

  test('lays out cards in shortest-column masonry with no overlap, in reading order', async ({ page }) => {
    await openBoard(page);
    const slots = board(page).locator('[data-project-id]');
    await expect(slots).toHaveCount(8);
    await page.waitForFunction(() => document.getAnimations().length === 0);
    const boxes = await slots.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        expect(overlap, `cards ${i} and ${j} overlap`).toBe(false);
      }
    }
    const columns = new Set(boxes.map((b) => Math.round(b.left)));
    expect(columns.size).toBe(3);
    // First row is the first three projects, left to right.
    const firstRow = boxes.slice(0, 3).map((b) => b.left);
    expect([...firstRow].sort((x, y) => x - y)).toEqual(firstRow);
    for (const b of boxes) {
      expect(b.width).toBeGreaterThanOrEqual(300);
      expect(b.width).toBeLessThanOrEqual(380);
    }
  });

  test('changes a card color from the ⋯ menu, by keyboard', async ({ page }) => {
    await openBoard(page);
    const c = card(page, 'Expense report');
    await expect(c).not.toHaveAttribute('data-bar');
    const more = c.getByRole('button', { name: 'More for Expense report' });
    await page.keyboard.press('Shift');
    await more.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Expense report options' });
    await expect(menu.getByRole('menuitemradio', { name: 'Clay' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(menu.getByRole('menuitemradio', { name: 'Peach' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(menu.getByRole('menuitemradio', { name: 'Peach' })).toHaveAttribute('aria-checked', 'true');
    await expect(c).toHaveAttribute('data-bar', '');
    // Contrast is judged on the settled menu, not mid-way through its 180 ms fade-in.
    await expect(menu).toHaveCSS('opacity', '1');
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(more).toBeFocused();
  });

  test('the ⋯ tooltip never covers the menu it opened', async ({ page }) => {
    await openBoard(page);
    await card(page, 'Spring launch').getByRole('button', { name: 'More for Spring launch' }).click();
    await expect(page.getByRole('menu', { name: 'Spring launch options' })).toBeVisible();
    await page.waitForTimeout(600); // longer than the 400 ms tooltip delay
    await expect(page.locator('[class*="bubble"]')).toHaveCount(0);
  });

  test('deletes a project after confirming, and Undo in the toast brings it back', async ({ page }) => {
    await openBoard(page);
    await card(page, 'Reading list').getByRole('button', { name: 'More for Reading list' }).click();
    await page.getByRole('menuitem', { name: 'Delete project…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete project' });
    await expect(dialog.getByText('Delete “Reading list”?')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Delete' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Delete' }).click();

    await expect(card(page, 'Reading list')).toHaveCount(0);
    await expect(board(page).getByRole('article')).toHaveCount(7);
    const toast = page.getByRole('status').filter({ hasText: 'Deleted “Reading list”' });
    await expect(toast).toBeVisible();
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(card(page, 'Reading list')).toBeVisible();
    await expect(board(page).getByRole('article')).toHaveCount(8);
  });

  test('a delete can also be undone with ⌘Z, and the toast leaves after 5 s', async ({ page }) => {
    await openBoard(page);
    await card(page, 'Team offsite').getByRole('button', { name: 'More for Team offsite' }).click();
    await page.getByRole('menuitem', { name: 'Delete project…' }).click();
    await page.getByRole('dialog', { name: 'Delete project' }).getByRole('button', { name: 'Delete' }).click();
    await expect(card(page, 'Team offsite')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect(card(page, 'Team offsite')).toBeVisible();

    // Real time: advancing the fake clock would stall the exit animation (see advanceDays).
    await expect(page.getByText('Deleted “Team offsite”')).toHaveCount(0, { timeout: 8_000 });
  });

  test('cancelling the delete keeps the project', async ({ page }) => {
    await openBoard(page);
    await card(page, 'Reading list').getByRole('button', { name: 'More for Reading list' }).click();
    await page.getByRole('menuitem', { name: 'Delete project…' }).click();
    await page.getByRole('dialog', { name: 'Delete project' }).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(card(page, 'Reading list')).toBeVisible();
  });

  test('demo mode never writes to IndexedDB (D-42)', async ({ page }) => {
    await openBoard(page);
    await newProject(page, 'Demo only');
    const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
    expect(dbs).not.toContain('project-board');
  });

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test(`card menu sits 6px under the trigger's resting box (${reducedMotion})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await openBoard(page);
      const trigger = page.getByRole('button', { name: 'More for Spring launch' });
      await trigger.click();
      await expect(page.getByRole('menu', { name: 'Spring launch options' })).toHaveCSS('opacity', '1');
      const gap = () =>
        page.evaluate(() => {
          const t = document.querySelector('[aria-label="More for Spring launch"]')!.getBoundingClientRect();
          let m = document.querySelector<HTMLElement>('[role="menu"]')!;
          while (!m.style.top && m.parentElement) m = m.parentElement;
          return Math.round((parseFloat(m.style.top) - t.bottom) * 1000) / 1000;
        });
      await expect.poll(gap).toBe(6);
    });
  }

  test('the first painted frame is already packed: cards never flash stacked before measuring (D-33)', async ({ page, browserName }) => {
    // Real frames: page.clock would fake requestAnimationFrame, so this test loads the board without it.
    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    }
    await page.addInitScript(() => {
      const w = window as unknown as { firstFrame?: number[] };
      const tick = () => {
        const els = [...document.querySelectorAll<HTMLElement>('[data-project-id]')];
        if (els.length === 0) return void requestAnimationFrame(tick);
        w.firstFrame = els.map((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).m42));
      };
      requestAnimationFrame(tick);
    });
    await page.goto('./?demo=1');
    await expect(board(page).getByRole('article').first()).toBeVisible();
    await page.waitForTimeout(1000);
    const [first, settled] = await page.evaluate(() => [
      (window as unknown as { firstFrame: number[] }).firstFrame,
      [...document.querySelectorAll<HTMLElement>('[data-project-id]')].map((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).m42)),
    ]);
    expect(first).toEqual(settled);
  });

  test('editing a title that grows the card never moves other cards between columns (D-67)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openBoard(page);
    const columns = () =>
      page.evaluate(() =>
        Object.fromEntries(
          [...document.querySelectorAll<HTMLElement>('[data-project-id]')].map((el) => [el.dataset.projectId, el.offsetLeft + new DOMMatrix(getComputedStyle(el).transform).m41]),
        ),
      );
    const before = await columns();
    const c = card(page, 'Website refresh: new pricing, onboarding flow, and the long-awaited docs search');
    // Whichever card sits directly below it in the same column.
    const belowId = await c.evaluate((el) => {
      const host = el.closest<HTMLElement>('[data-project-id]') ?? el;
      const box = host.getBoundingClientRect();
      const under = [...document.querySelectorAll<HTMLElement>('[data-project-id]')]
        .map((o) => ({ id: o.dataset.projectId!, r: o.getBoundingClientRect() }))
        .filter((o) => Math.abs(o.r.left - box.left) < 2 && o.r.top > box.bottom - 1)
        .sort((a, b) => a.r.top - b.r.top);
      return under[0]?.id ?? null;
    });
    expect(belowId).not.toBeNull();
    const below = page.locator(`[data-project-id="${belowId}"]`);
    const gap = async () => (await below.boundingBox())!.y - (await c.boundingBox())!.y;
    const belowTop = await gap();
    await c.getByRole('button', { name: /^Website refresh/ }).click();
    const input = page.getByRole('textbox', { name: 'Project title' });
    await expect(input).toBeFocused();
    await input.press('End');
    await input.pressSequentially(' plus a longer tail so it wraps again');
    // The card below in the same column moves down; nothing changes column.
    await expect.poll(gap).toBeGreaterThan(belowTop + 10);
    expect(await columns()).toEqual(before);
    await page.getByRole('heading', { name: 'Projects' }).click();
    await expect(input).toBeHidden();
    await page.waitForTimeout(200);
    expect(await columns()).toEqual(before);
  });

  test('hovering a card under reduced motion does not move it (§12)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openBoard(page);
    const c = card(page, 'Spring launch');
    await c.hover();
    await expect(c).toHaveCSS('transform', /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  });
});

test.describe('cards on mobile (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('stacks one full-width column with the ⋯ button visible', async ({ page }) => {
    await openBoard(page);
    const slots = board(page).locator('[data-project-id]');
    await expect(slots).toHaveCount(8);
    const lefts = await slots.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
    await expect(card(page, 'Spring launch').getByRole('button', { name: 'More for Spring launch' })).toHaveCSS('opacity', '1');
  });
});
