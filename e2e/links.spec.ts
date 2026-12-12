import type { Locator, Page } from '@playwright/test';
import { expect, expectNoSeriousA11yViolations, openBoard, settle, test } from './fixtures';

// D-160: links in item text show as pills, and no user text overflows its card. Every URL here is made up.
const THREAD = 'https://acme.slack.com/archives/C0000EXAMPLE/p1700000000123456?thread_ts=1700000000.000100&cid=C0000EXAMPLE';
const PR = 'https://github.com/acme/app/pull/123';
const LONG_TOKEN = 'x'.repeat(90);

const card = (page: Page, title: string) => page.getByRole('main', { name: 'Board' }).getByRole('article', { name: title, exact: true });
const row = (c: Locator, text: string) => c.locator('[data-item-id]', { has: c.page().locator('textarea', { hasText: text }) });

/** Leaves the row being edited, without a click that would wait on the board's layout settling. */
const leave = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

async function addRows(page: Page, c: Locator, lines: string[]) {
  await c.getByRole('button', { name: /Add item/ }).click();
  for (const [i, line] of lines.entries()) {
    if (i > 0) await page.keyboard.press('Enter');
    await page.keyboard.type(line);
  }
  await leave(page);
  await settle(page, 10);
}

/** Every element inside the card's rows that sticks out past the card's edges. */
const overflowing = (c: Locator) =>
  c.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll('[data-item-id] *, [data-suggestion] *')]
      .filter((n) => getComputedStyle(n).opacity !== '0')
      .filter((n) => {
        const r = n.getBoundingClientRect();
        return r.width > 0 && (r.left < box.left - 0.5 || r.right > box.right + 0.5);
      })
      .map((n) => `${n.tagName}.${n.className}`);
  });

for (const width of [1440, 390]) {
  test(`long links and unbroken words stay inside the card at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openBoard(page);
    const c = card(page, 'Spring launch');
    await addRows(page, c, [`Try it out in Studio · ${THREAD}`, `Unbroken ${LONG_TOKEN}`]);
    await c.scrollIntoViewIfNeeded();
    expect(await overflowing(c)).toEqual([]);

    // Editing shows the full URL, which wraps inside the card too.
    const ta = row(c, 'Try it out').locator('textarea');
    await ta.focus();
    await expect(ta).toHaveCSS('opacity', '1');
    const [cardBox, taBox] = [await c.boundingBox(), await ta.boundingBox()];
    expect(taBox!.x + taBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);
    expect(await overflowing(c)).toEqual([]);
  });
}

test('a link shows as a pill that opens in a new tab; editing shows the raw text', async ({ page, context }) => {
  test.slow(); // a second tab and an axe scan
  await context.route('https://acme.slack.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>ok</title>' }));
  await openBoard(page);
  const c = card(page, 'Spring launch');
  await addRows(page, c, [`Try it out in Studio · ${THREAD}`, `Review ${PR} today`, 'Not a link: javascript:alert(1)']);

  const r = row(c, 'Try it out');
  const pill = r.getByRole('link', { name: 'Slack thread link' });
  await expect(pill).toHaveText('Slack thread');
  await expect(pill).toHaveAttribute('href', THREAD);
  await expect(pill).toHaveAttribute('target', '_blank');
  await expect(pill).toHaveAttribute('rel', 'noopener noreferrer');
  // The separator before a pill is tidied away; the raw text keeps it.
  await expect(r.locator('[data-part]').first()).toHaveText('Try it out in Studio ');
  await expect(r.locator('textarea')).toHaveValue(`Try it out in Studio · ${THREAD}`);
  await expect(r.getByRole('checkbox')).toHaveAccessibleName('Try it out in Studio · Slack thread');
  await expect(row(c, 'Review').getByRole('link', { name: 'GitHub PR #123 link' })).toHaveAttribute('href', PR);
  await expect(row(c, 'javascript:').getByRole('link')).toHaveCount(0);

  await pill.hover();
  await expect(page.locator('[class*="bubble"]')).toHaveText(THREAD);

  const [tab] = await Promise.all([context.waitForEvent('page'), pill.click()]);
  await tab.waitForLoadState();
  expect(tab.url()).toBe(THREAD);
  expect(await tab.evaluate(() => [window.opener, document.referrer])).toEqual([null, '']);
  await tab.close();
  // Opening the link doesn't start editing the row.
  await expect(r.locator('textarea')).not.toBeFocused();

  // Clicking the words edits the raw text at the same spot.
  await r.locator('[data-part]').first().click({ position: { x: 3, y: 8 } });
  const ta = r.locator('textarea');
  await expect(ta).toBeFocused();
  expect(await ta.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBeLessThanOrEqual(1);
  await expect(pill).toBeHidden();
  await ta.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  await page.keyboard.type(' now');
  await leave(page);
  await expect(ta).toHaveValue(`Try it out in Studio · ${THREAD} now`);
  await expect(r.getByRole('link', { name: 'Slack thread link' })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});

test('a suggestion’s action sits flush right; × and ⋯ fade in beside it without moving it', async ({ page }) => {
  await openBoard(page);
  const s = page.getByRole('group', { name: /^Suggestion:/ }).first();
  const add = s.getByRole('button', { name: 'Add' });
  const right = async (l: Locator) => {
    const b = (await l.boundingBox())!;
    return b.x + b.width;
  };
  await page.mouse.move(2, 2);
  const atRest = await right(add);
  expect(Math.abs(atRest - (await right(s)))).toBeLessThanOrEqual(1);
  const more = s.getByRole('button', { name: 'Dismiss suggestion' }).locator('xpath=..');
  await expect(more).toHaveCSS('opacity', '0');

  await s.hover();
  await expect(more).toHaveCSS('opacity', '1');
  expect(await right(add)).toBe(atRest);
  expect(await right(s.getByRole('button', { name: 'Suggestion options' }))).toBeLessThanOrEqual((await add.boundingBox())!.x);
  await expectNoSeriousA11yViolations(page);
});

test.describe('touch at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a link row’s checkbox keeps its 40 px hit area over the pill view', async ({ page }) => {
    await openBoard(page);
    const c = card(page, 'Spring launch');
    await c.getByRole('button', { name: /Add item/ }).tap();
    await page.keyboard.type(THREAD);
    await leave(page);
    const check = row(c, THREAD).getByRole('checkbox');
    await expect(row(c, THREAD).getByRole('link', { name: 'Slack thread link' })).toBeVisible();
    const misses = await check.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
      return [[-18, 0], [18, 0], [0, -18], [0, 18]].filter(([dx, dy]) => !el.contains(document.elementFromPoint(cx + dx!, cy + dy!)));
    });
    expect(misses).toEqual([]);
  });
});
