import type { Locator, Page } from '@playwright/test';
import { expect, openBoard, settle, test } from './fixtures';

/**
 * Every control in the header and on a card does something visible when clicked, so nothing ships as a dead button.
 * The inventory test fails when a new kind of control appears without a case here.
 */

const CARD = 'Spring launch';
const ROW = 'Draft the launch-day checklist';

const board = (page: Page) => page.getByRole('main', { name: 'Board' });
const banner = (page: Page) => page.getByRole('banner');
const card = (page: Page) => board(page).locator('[data-project-id]').getByRole('article', { name: CARD, exact: true });
const row = (page: Page, text = ROW) => card(page).locator('[data-item-id]').filter({ hasText: text });
const toast = (page: Page, text: string | RegExp) => page.getByRole('status').locator('> *', { hasText: text });

/** Shows a row's hover actions, the way a pointer resting on the row does. */
async function revealRow(page: Page, text = ROW) {
  await row(page, text).hover();
  await settle(page, 12);
}

interface Case {
  /** Matches the control's accessible name. */
  name: RegExp;
  run: (page: Page) => Promise<void>;
}

const header: Case[] = [
  {
    name: /^Leave demo$/,
    run: async (page) => {
      await banner(page).getByRole('button', { name: 'Leave demo' }).click();
      await expect(page).not.toHaveURL(/demo=1/);
      await expect(banner(page).getByRole('group', { name: 'Demo board' })).toHaveCount(0);
    },
  },
  {
    name: /^Search/,
    run: async (page) => {
      await banner(page).getByRole('button', { name: /^Search/ }).click();
      await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible();
    },
  },
  {
    name: /^New project$/,
    run: async (page) => {
      const before = await board(page).locator('[data-project-id]').count();
      await banner(page).getByRole('button', { name: 'New project' }).click();
      await expect(board(page).locator('[data-project-id]')).toHaveCount(before + 1);
      await expect(page.getByRole('textbox', { name: 'Project title' })).toBeFocused();
    },
  },
  {
    name: /^Capture with AI$/,
    run: async (page) => {
      await banner(page).getByRole('button', { name: 'Capture with AI' }).click();
      await expect(page.getByRole('dialog', { name: 'Capture' })).toBeVisible();
    },
  },
  {
    name: /^Sync status/,
    run: async (page) => {
      await banner(page).getByRole('button', { name: /^Sync status/ }).click();
      await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    },
  },
  {
    name: /^Settings$/,
    run: async (page) => {
      await banner(page).getByRole('button', { name: 'Settings', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    },
  },
];

const suggestion = (page: Page) => card(page).getByRole('group', { name: /^Suggestion:/ });

const cardCases: Case[] = [
  {
    name: /^Add$/,
    run: async (page) => {
      await suggestion(page).getByRole('button', { name: 'Add' }).click();
      await expect(toast(page, /^Added “Prep for/)).toBeVisible();
    },
  },
  {
    name: /^Dismiss suggestion$/,
    run: async (page) => {
      await suggestion(page).hover();
      await suggestion(page).getByRole('button', { name: 'Dismiss suggestion' }).click();
      await expect(suggestion(page)).toHaveCount(0);
    },
  },
  {
    name: /^Suggestion options$/,
    run: async (page) => {
      await suggestion(page).hover();
      await suggestion(page).getByRole('button', { name: 'Suggestion options' }).click();
      await expect(page.getByRole('menu', { name: 'Suggestion options' })).toBeVisible();
    },
  },
  {
    name: /^Reorder /,
    run: async (page) => {
      await card(page).hover();
      await card(page).getByRole('button', { name: `Reorder ${CARD}` }).click();
      await expect(toast(page, `Drag to move “${CARD}”`)).toBeVisible();
    },
  },
  {
    name: new RegExp(`^${CARD}$`),
    run: async (page) => {
      await card(page).getByRole('button', { name: CARD, exact: true }).click();
      await expect(card(page).getByRole('textbox', { name: 'Project title' })).toBeFocused();
    },
  },
  {
    name: /^More for /,
    run: async (page) => {
      await card(page).hover();
      await card(page).getByRole('button', { name: `More for ${CARD}` }).click();
      await expect(page.getByRole('menu', { name: `${CARD} options` })).toBeVisible();
    },
  },
  {
    name: /^Status history for /,
    run: async (page) => {
      await card(page).getByRole('button', { name: `Status history for ${CARD}` }).click();
      await expect(page.getByRole('dialog', { name: `Status history for ${CARD}` })).toBeVisible();
    },
  },
  {
    name: /^On track for the 14th/,
    run: async (page) => {
      await card(page).getByRole('button', { name: /^On track for the 14th/ }).click();
      await expect(card(page).locator('input:focus, textarea:focus')).toHaveCount(1);
    },
  },
  {
    name: /^(More|Less) of the status for /,
    run: async (page) => {
      await card(page).getByRole('button', { name: `More of the status for ${CARD}` }).click();
      await expect(card(page).getByRole('button', { name: `Less of the status for ${CARD}` })).toHaveAttribute('aria-expanded', 'true');
    },
  },
  {
    name: /^Archive status for /,
    run: async (page) => {
      await card(page).locator('[data-jump="status"]').hover();
      await card(page).getByRole('button', { name: `Archive status for ${CARD}` }).click();
      await expect(card(page).getByRole('textbox', { name: `New status for ${CARD}` })).toBeFocused();
    },
  },
  {
    name: /^Priority \d/,
    run: async (page) => {
      await card(page).getByRole('button', { name: /^Priority \d/ }).first().click();
      await expect(page.getByRole('menu', { name: 'Priority' })).toBeVisible();
    },
  },
  {
    name: /\. Change date$/,
    run: async (page) => {
      await card(page).getByRole('button', { name: /\. Change date$/ }).first().click();
      await expect(page.getByRole('dialog', { name: 'Due date' })).toBeVisible();
    },
  },
  {
    name: /^Due .+\. Change due date$/,
    run: async (page) => {
      await card(page).getByRole('button', { name: /^Due .+\. Change due date$/ }).click();
      await expect(page.getByRole('dialog', { name: 'Due date' })).toBeVisible();
    },
  },
  {
    name: /^Due date$/,
    run: async (page) => {
      await revealRow(page);
      await row(page).getByRole('button', { name: 'Due date', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Due date' })).toBeVisible();
    },
  },
  {
    name: /^(Checklist|Bullet|Text)$/,
    run: async (page) => {
      const marker = row(page).getByRole('checkbox');
      await marker.hover();
      // The clock flows with real time, so this waits out the 1 s rest (D-88) and the fade, then clicks a settled menu.
      await expect(row(page).getByRole('group', { name: 'Kind' })).toHaveCSS('opacity', '1');
      const bullet = row(page).getByRole('button', { name: 'Bullet', exact: true });
      await bullet.click();
      await expect(row(page).getByRole('textbox', { name: 'Bullet' })).toBeVisible();
      await expect(row(page).getByRole('checkbox')).toHaveCount(0);
    },
  },
  {
    name: /^Add item$/,
    run: async (page) => {
      const items = card(page).locator('[data-item-id]');
      const before = await items.count();
      await card(page).getByRole('button', { name: 'Add item' }).click();
      await expect(items).toHaveCount(before + 1);
      await expect(card(page).locator('[data-item-id] textarea:focus')).toHaveCount(1);
    },
  },
  {
    name: /^Archived · \d+$/,
    run: async (page) => {
      const toggle = card(page).getByRole('button', { name: /^Archived · \d+$/ });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    },
  },
];

const checkbox: Case = {
  name: /.*/,
  run: async (page) => {
    const box = row(page).getByRole('checkbox');
    await expect(box).toHaveAttribute('aria-checked', 'false');
    await box.click();
    await expect(box).toHaveAttribute('aria-checked', 'true');
  },
};

/** The accessible names of every visible control in a region, with the card's first-row actions and kind menu showing. */
async function controlNames(region: Locator): Promise<string[]> {
  return region.evaluate((root) => {
    const sel = 'button, a[href], [role=button], [role=tab], [role=switch]';
    const visible = (e: Element) => {
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !e.closest('[inert]');
    };
    return [...root.querySelectorAll(sel)]
      .filter((e) => e.getAttribute('role') !== 'checkbox' && visible(e))
      .map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim());
  });
}

test.describe('every control does something', () => {
  test('inventory: each header and card control has a case below', async ({ page }) => {
    await openBoard(page, '?demo=1');
    const known = [...header, ...cardCases].map((c) => c.name);
    const unknown = (names: string[]) => names.filter((n) => !known.some((re) => re.test(n)));

    expect(unknown(await controlNames(banner(page)))).toEqual([]);
    await revealRow(page);
    expect(unknown(await controlNames(card(page)))).toEqual([]);
    await row(page).getByRole('checkbox').hover();
    await expect(row(page).getByRole('group', { name: 'Kind' })).toHaveCSS('opacity', '1');
    expect(unknown(await controlNames(card(page)))).toEqual([]);
  });

  for (const c of header) {
    test(`header: ${c.name.source}`, async ({ page }) => {
      await openBoard(page, '?demo=1');
      await c.run(page);
    });
  }

  for (const c of cardCases) {
    test(`card: ${c.name.source}`, async ({ page }) => {
      await openBoard(page, '?demo=1');
      await c.run(page);
    });
  }

  test('card: checkbox', async ({ page }) => {
    await openBoard(page, '?demo=1');
    await checkbox.run(page);
  });

  test.describe('mobile', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('header tabs switch views', async ({ page }) => {
      await openBoard(page, '?demo=1');
      const today = page.getByRole('tablist').getByRole('tab', { name: 'Today' });
      await today.tap();
      await expect(today).toHaveAttribute('aria-selected', 'true');
      await expect(board(page)).toBeHidden();
      const boardTab = page.getByRole('tablist').getByRole('tab', { name: 'Board' });
      await boardTab.tap();
      await expect(boardTab).toHaveAttribute('aria-selected', 'true');
      await expect(board(page)).toBeVisible();
    });

    test('header buttons respond to taps', async ({ page }) => {
      await openBoard(page, '?demo=1');
      for (const name of [/^Search/, /^Settings$/]) {
        await banner(page).getByRole('button', { name }).tap();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
      }
    });
  });
});
