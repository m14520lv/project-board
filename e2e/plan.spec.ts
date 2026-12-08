import type { Locator, Page } from '@playwright/test';
import { boardOf, importBoard, item, project } from './boards';
import { advanceDays, expect, expectNoSeriousA11yViolations, FIXED_NOW, openBoard, settle, test } from './fixtures';

/** M4: plans, due dates, the date picker, inline tokens, and hover actions (SPEC §5.4, §5.5, §6). */

const board = (page: Page) => page.getByRole('main', { name: 'Board' });
const card = (page: Page, title: string) => board(page).getByRole('article', { name: title, exact: true });
/** A card row by its text (matched on the row's mirror layer, which always holds the current text). */
const rowOf = (page: Page, text: string) => board(page).locator('li[data-item-id]').filter({ hasText: text });
const pill = (row: Locator) => row.getByRole('button', { name: /\. Remove plan$/ });
const rail = (page: Page) => page.getByRole('complementary', { name: 'Today' });
const railRow = (page: Page, text: string) => rail(page).locator('[data-item-id]').filter({ hasText: text });
const fieldOf = (row: Locator) => row.locator('textarea');

/** The row shows this pill. Matched by name, so a pill still fading out under the fake clock doesn't count. */
const expectPill = (row: Locator, label: string) => expect(row.getByRole('button', { name: `${label}. Remove plan` })).toBeVisible();

/**
 * The browser's local time (Los Angeles, PST in December) on a day of Dec 2026; Wed Dec 2 is FIXED_NOW's day. Built with
 * an explicit offset, since the test runner's own zone differs (CI runs in UTC).
 */
const pad = (n: number) => String(n).padStart(2, '0');
const at = (day: number, hour: number, minute = 0) => new Date(`2026-12-${pad(day)}T${pad(hour)}:${pad(minute)}:00-08:00`);

async function typeInNewRow(page: Page, cardTitle: string, text: string) {
  const c = card(page, cardTitle);
  const last = c.locator('li[data-item-id] textarea').last();
  await last.focus();
  await last.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  await page.keyboard.press('Enter');
  await page.keyboard.type(text);
}

const oneItem = (text: string, over: Parameters<typeof item>[2] = {}, settings = {}) =>
  boardOf([project('p1', 'Errands', [item('i1', text, over), item('i2', 'Something else')])], settings);

test.describe('time edge cases (M4, D-12, D-14)', () => {
  test('midnight while the app stays open: Tomorrow becomes Today, unfinished Today becomes ADDRESS, and the pills animate in', async ({ page }) => {
    await openBoard(page, '?demo=1', at(2, 23, 59));
    const sam = rowOf(page, 'Review the onboarding emails with Sam');
    const beta = rowOf(page, 'Send the beta invite list to support');
    await expectPill(sam, 'Do today');
    await expectPill(beta, 'Do tomorrow');
    await expect(sam.getByRole('button', { name: 'Priority 2' })).toBeVisible();

    // The new pills pop in (scale .8 → 1) while the old ones fade out. Each new pill's scale is read the moment it
    // mounts, since a slow machine can finish the pop before the test gets to look.
    await page.evaluate(() => {
      const w = window as unknown as { mountScales: number[] };
      w.mountScales = [];
      new MutationObserver((records) => {
        for (const r of records)
          for (const n of r.addedNodes)
            if (n instanceof HTMLElement)
              for (const b of [n, ...n.querySelectorAll('button')])
                if (b.getAttribute('aria-label') === 'Address. Remove plan')
                  w.mountScales.push(new DOMMatrix(getComputedStyle(b.parentElement!).transform).a);
      }).observe(document.body, { childList: true, subtree: true });
    });
    // No reload and no visibilitychange: the app's own minute tick crosses midnight.
    await page.clock.runFor(60_500);
    const mountScales = () => page.evaluate(() => (window as unknown as { mountScales: number[] }).mountScales);
    await expect.poll(async () => (await mountScales()).length).toBeGreaterThan(0);
    for (const s of await mountScales()) expect(s).toBeLessThan(1);
    // Moving the fake clock a minute ahead of the document timeline freezes WAAPI mid-flight (D-61), so the end of the
    // pop is checked on the plain date change in the weekend test below.
    await expectPill(sam, 'Address');
    await expectPill(beta, 'Do today');

    // Numbered Today items keep their numbers as ADDRESS; Tomorrow items arrive unnumbered.
    await expect(sam.getByRole('button', { name: 'Priority 2' })).toBeVisible();
    await expect(beta.getByRole('button', { name: /^Priority \d/ })).toHaveCount(0);
    await expect(railRow(page, 'Review the onboarding emails with Sam')).toHaveAttribute('data-plan', 'address');
    await expect(railRow(page, 'Send the beta invite list to support')).toHaveAttribute('data-plan', 'today');
    await expect(rail(page).getByText('Thu, Dec 3')).toBeVisible();
  });

  test('Friday reads "Do Mon", and "Do Tue" when Monday is a holiday', async ({ page }) => {
    await openBoard(page, '', at(4, 9, 30));
    await importBoard(page, oneItem('Return the library books'));
    const row = rowOf(page, 'Return the library books');
    await row.hover();
    await expect(row.locator('[data-action="tomorrow"]')).toHaveAccessibleName('Do Mon');
    await row.locator('[data-action="tomorrow"]').click();
    await expectPill(row, 'Do Mon');
    await expect(rail(page).getByText('Mon', { exact: true })).toBeVisible();

    await importBoard(page, oneItem('Return the library books', {}, { holidays: ['2026-12-07'] }));
    const again = rowOf(page, 'Return the library books');
    await again.hover();
    await expect(again.locator('[data-action="tomorrow"]')).toHaveAccessibleName('Do Tue');
    await again.locator('[data-action="tomorrow"]').click();
    await expectPill(again, 'Do Tue');
    await expect(rail(page).getByText('Tue', { exact: true })).toBeVisible();
  });

  test('a weekend due date plans on the last workday before it, and turns ADDRESS only after the real date (D-12)', async ({ page }) => {
    await openBoard(page, '', FIXED_NOW);
    await importBoard(page, oneItem('Renew the parking permit', { due: '2026-12-06' }));
    const row = rowOf(page, 'Renew the parking permit');
    await expect(pill(row)).toHaveCount(0); // Wed: Friday is still two workdays away.
    await advanceDays(page, 1); // Thu
    await settle(page);
    await expectPill(row, 'Do tomorrow');
    const popped = row.getByRole('button', { name: 'Do tomorrow. Remove plan' });
    await expect.poll(() => popped.evaluate((el) => new DOMMatrix(getComputedStyle(el.parentElement!).transform).a)).toBeCloseTo(1, 2);
    await advanceDays(page, 1); // Fri
    await settle(page);
    await expectPill(row, 'Do today');
    await advanceDays(page, 1); // Sat: past the anchor, but not yet the real date.
    await settle(page);
    await expectPill(row, 'Do today');
    await advanceDays(page, 2); // Mon
    await settle(page);
    await expectPill(row, 'Address');
    await expect(row.getByRole('button', { name: /overdue/ })).toBeVisible();
  });

  test('asleep over the weekend: everything is right on the next visibilitychange', async ({ page }) => {
    await openBoard(page, '', at(4, 17, 0));
    await importBoard(
      page,
      boardOf([
        project('p1', 'Errands', [
          item('a', 'Pay the plumber', { plannedFor: '2026-12-04', priority: 1 }),
          item('b', 'Order the new tires', { plannedFor: '2026-12-07' }),
          item('c', 'Call the landlord', { due: '2026-12-08' }),
        ]),
      ]),
    );
    await expectPill(rowOf(page, 'Order the new tires'), 'Do Mon');
    await expect(pill(rowOf(page, 'Call the landlord'))).toHaveCount(0);

    // The laptop sleeps: no timers run while the clock jumps to Monday morning.
    await page.clock.setSystemTime(at(7, 8, 45));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await settle(page);
    await expectPill(rowOf(page, 'Pay the plumber'), 'Address');
    await expect(rowOf(page, 'Pay the plumber').getByRole('button', { name: 'Priority 1' })).toBeVisible();
    await expectPill(rowOf(page, 'Order the new tires'), 'Do today');
    await expectPill(rowOf(page, 'Call the landlord'), 'Do tomorrow');
    await expect(rail(page).getByText('Mon, Dec 7')).toBeVisible();
    await expect(railRow(page, 'Pay the plumber')).toHaveAttribute('data-plan', 'address');
  });
});

test.describe('due-driven pills (M4, §6)', () => {
  test('dismissing a due-driven pill sticks across reloads, and changing the due date resets it', async ({ page }) => {
    await openBoard(page, '');
    await importBoard(page, oneItem('Submit the expense form', { due: '2026-12-02' }));
    const row = rowOf(page, 'Submit the expense form');
    await expectPill(row, 'Do today');
    await pill(row).click();
    await expect(pill(row)).toHaveCount(0);
    await expect(row.getByRole('button', { name: /^Due today/ })).toBeVisible();

    await page.waitForTimeout(800); // the debounced save (D-69)
    await page.reload();
    await expect(rowOf(page, 'Submit the expense form')).toBeVisible();
    await expect(pill(rowOf(page, 'Submit the expense form'))).toHaveCount(0);
    await expect(railRow(page, 'Submit the expense form')).toHaveCount(0);

    await rowOf(page, 'Submit the expense form').getByRole('button', { name: /^Due today/ }).click();
    const picker = page.getByRole('dialog', { name: 'Due date' });
    await picker.getByRole('button', { name: /^Tomorrow/ }).click();
    await settle(page);
    await expectPill(rowOf(page, 'Submit the expense form'), 'Do tomorrow');

    await page.waitForTimeout(800);
    await page.reload();
    await expectPill(rowOf(page, 'Submit the expense form'), 'Do tomorrow');
  });
});

test.describe('ADDRESS look (M4)', () => {
  test('one ADDRESS look everywhere: a solid red pill and the 2px bar, never animated', async ({ page }) => {
    await openBoard(page);
    await page.clock.runFor(2000);
    const pills = board(page).locator('button[data-plan="address"]');
    await expect(pills).toHaveCount(2);
    const looks = await pills.evaluateAll((els) =>
      els.map((el) => {
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, color: s.color, animation: s.animationName, anims: el.getAnimations().length, text: el.textContent };
      }),
    );
    expect(new Set(looks.map((l) => JSON.stringify(l))).size).toBe(1);
    expect(looks[0]).toMatchObject({ animation: 'none', anims: 0, text: 'Address' });

    // Every ADDRESS row, in the cards and in the rail, has the same 2px bar.
    const bars = page.locator('li[data-plan="address"], [data-item-id][data-plan="address"]').locator('> span[aria-hidden="true"]').first();
    await expect(bars).toBeVisible();
    const widths = await page.locator('[data-plan="address"] > span[aria-hidden="true"]:first-child').evaluateAll((els) =>
      els.map((el) => ({ w: getComputedStyle(el).width, bg: getComputedStyle(el).backgroundColor, anim: getComputedStyle(el).animationName })),
    );
    expect(widths.length).toBe(4);
    expect(new Set(widths.map((w) => JSON.stringify(w))).size).toBe(1);
    expect(widths[0]).toMatchObject({ w: '2px', anim: 'none' });
  });
});

test.describe('date picker (M4, §5.5)', () => {
  test.beforeEach(async ({ page }) => {
    await openBoard(page);
  });

  test('is fully keyboard-driven, with a live preview and an inline error', async ({ page }) => {
    const row = rowOf(page, 'Upload the conference receipts');
    await fieldOf(row).focus();
    await page.keyboard.press('Alt+KeyD');
    const picker = page.getByRole('dialog', { name: 'Due date' });
    const input = picker.getByRole('textbox', { name: 'Type a date' });
    const preview = picker.locator('#date-preview');
    await expect(input).toBeFocused();
    await expect(preview).toHaveText('Wed, Dec 2');

    await page.keyboard.type('fri next week');
    await expect(preview).toHaveText('Fri, Dec 11');
    await input.fill('');
    await page.keyboard.type('blorp');
    await expect(preview).toHaveText('Couldn’t read that date');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await page.keyboard.press('Enter');
    await expect(picker).toBeVisible(); // Enter on nonsense picks nothing.
    await expectNoSeriousA11yViolations(page);

    // With the field empty, arrows move days and PageUp/PageDown move months, from the last date shown (Fri, Dec 11).
    await input.fill('');
    await page.keyboard.press('ArrowRight');
    await expect(preview).toHaveText('Sat, Dec 12');
    await page.keyboard.press('ArrowDown');
    await expect(preview).toHaveText('Sat, Dec 19');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await expect(preview).toHaveText('Fri, Dec 11');
    await page.keyboard.press('PageDown');
    await expect(preview).toHaveText('Mon, Jan 11');
    await expect(picker.getByText('January 2027')).toBeVisible();
    await page.keyboard.press('PageUp');
    await page.keyboard.press('PageUp');
    await expect(preview).toHaveText('Wed, Nov 11');
    await page.keyboard.press('PageDown');
    await page.keyboard.press('ArrowDown');
    await expect(preview).toHaveText('Fri, Dec 18');
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();
    await expect(row.getByRole('button', { name: /^Due Dec 18/ })).toBeVisible();
    await expect(fieldOf(row)).toBeFocused();

    // Esc closes without changing anything.
    await page.keyboard.press('Alt+KeyD');
    await expect(picker).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(row.getByRole('button', { name: /^Due Dec 18/ })).toBeVisible();
    await expect(fieldOf(row)).toBeFocused();

    // Typed dates pick with Enter.
    await page.keyboard.press('Alt+KeyD');
    await page.keyboard.type('tomorrow');
    await expect(preview).toHaveText('Thu, Dec 3');
    await page.keyboard.press('Enter');
    await settle(page);
    await expectPill(row, 'Do tomorrow');
  });

  test('opens below the row, or above it when there is no room, and never covers the row text', async ({ page }) => {
    for (const where of ['top', 'bottom'] as const) {
      const row = rowOf(page, where === 'top' ? 'Upload the conference receipts' : 'Release notes');
      await row.evaluate((el, w) => {
        const r = el.getBoundingClientRect();
        window.scrollBy(0, w === 'top' ? r.top - 120 : r.bottom - (window.innerHeight - 40));
      }, where);
      await fieldOf(row).focus({});
      await page.keyboard.press('Alt+KeyD');
      const picker = page.getByRole('dialog', { name: 'Due date' });
      await expect(picker).toHaveCSS('opacity', '1');
      const p = (await picker.boundingBox())!;
      const r = (await row.boundingBox())!;
      if (where === 'top') expect(p.y).toBeGreaterThanOrEqual(r.y + r.height);
      else expect(p.y + p.height).toBeLessThanOrEqual(r.y);
      await page.keyboard.press('Escape');
      await expect(picker).toBeHidden();
    }
  });
});

test.describe('inline tokens (M4, §5.4)', () => {
  test.beforeEach(async ({ page }) => {
    await openBoard(page);
  });

  test('highlight while typing, become chips on space or Enter, and ⌘Z right after turns a chip back into text', async ({ page }) => {
    await typeInNewRow(page, 'Expense report', 'Call the bank !today');
    const row = page.locator('li[data-item-id]').filter({ has: page.locator(':focus') });
    await expect(row.locator('mark')).toHaveText('!today');
    await expect(pill(row)).toHaveCount(0);

    await page.keyboard.type(' ');
    await expect(fieldOf(row)).toHaveValue('Call the bank ');
    await expectPill(row, 'Do today');
    await expect(row.locator('mark')).toHaveCount(0);

    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect(fieldOf(row)).toHaveValue('Call the bank !today ');
    await expect(pill(row)).toHaveCount(0);
    // Kept as plain words: no highlight, and typing on doesn't convert it again.
    await expect(row.locator('mark')).toHaveCount(0);
    await page.keyboard.type('please ');
    await expect(fieldOf(row)).toHaveValue('Call the bank !today please ');
    await expect(pill(row)).toHaveCount(0);

    // A date converts on the space after it; Enter commits whatever tokens are left, here a priority.
    await typeInNewRow(page, 'Expense report', 'File the receipts @fri ');
    const filed = rowOf(page, 'File the receipts');
    await expect(filed.getByRole('button', { name: /^Due Fri/ })).toBeVisible();
    await page.keyboard.type('!2');
    await expect(filed.locator('mark')).toHaveText('!2');
    await page.keyboard.press('Enter');
    await expect(fieldOf(filed)).toHaveValue('File the receipts');
    await expect(filed.getByRole('button', { name: 'Priority 2' })).toBeVisible();
    await expectPill(filed, 'Do today');
    await expect(page.locator('li[data-item-id]').filter({ has: page.locator(':focus') }).locator('textarea')).toHaveValue('');
  });

  test('@ inside an email address or a URL never triggers', async ({ page }) => {
    for (const text of ['Write to sam@today.example ', 'See https://example.com/@tomorrow ', 'Ping ops@fri ']) {
      await typeInNewRow(page, 'Expense report', text);
      const row = page.locator('li[data-item-id]').filter({ has: page.locator(':focus') });
      await expect(fieldOf(row)).toHaveValue(text);
      await expect(row.locator('mark')).toHaveCount(0);
      await expect(pill(row)).toHaveCount(0);
      await expect(row.getByRole('button', { name: /\. Change due date$/ })).toHaveCount(0);
    }
  });
});

test('an unnumbered Do today pill sits flush, like any other pill (D-117)', async ({ page }) => {
  await openBoard(page);
  const pillX = (text: string) =>
    rowOf(page, text)
      .getByRole('button', { name: /^(Do today|Do tomorrow)/ })
      .first()
      .evaluate((el) => el.getBoundingClientRect().left);
  const today = await pillX('Chase legal for the redlines');
  expect(Math.abs(today - (await pillX('Book a call with the account manager')))).toBeLessThan(1);
  await rowOf(page, 'Chase legal for the redlines').hover();
  expect(await pillX('Chase legal for the redlines')).toBeCloseTo(today, 0);
  await rowOf(page, 'Chase legal for the redlines').getByRole('button', { name: 'Set priority' }).click();
  await expect(page.getByRole('menuitemradio', { name: '1' })).toBeVisible();
});

test.describe('hover actions (M4, §5.4)', () => {
  test.beforeEach(async ({ page }) => {
    await openBoard(page);
  });

  test('hide while typing in that row, and come back after 600 ms idle or on mouse move', async ({ page }) => {
    const row = rowOf(page, 'Upload the conference receipts');
    const actions = row.locator('[data-action]').first().locator('..');
    await row.hover();
    await expect(actions).toHaveCSS('opacity', '1');

    await fieldOf(row).focus();
    // Only the test moves time from here, so a slow machine can't run out the 600 ms between two steps.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    await page.keyboard.type(' now');
    await expect(row).toHaveAttribute('data-typing', '');
    await expect(actions).toHaveCSS('opacity', '0');
    await expect(actions).toHaveCSS('pointer-events', 'none');

    await page.clock.runFor(400);
    await page.keyboard.type('!');
    await page.clock.runFor(400);
    await expect(actions).toHaveCSS('opacity', '0'); // the 600 ms restarts on each keystroke
    await page.clock.runFor(250);
    await expect(row).not.toHaveAttribute('data-typing', '');
    await expect(actions).toHaveCSS('opacity', '1');

    await page.keyboard.press('Backspace');
    await expect(actions).toHaveCSS('opacity', '0');
    const box = (await row.boundingBox())!;
    await page.mouse.move(box.x + 40, box.y + box.height / 2 + 1);
    await expect(actions).toHaveCSS('opacity', '1');
  });

  test('show the active state for a row that already has a plan or a date', async ({ page }) => {
    const today = rowOf(page, 'Finalize pricing page copy');
    const tomorrow = rowOf(page, 'Send the beta invite list to support');
    const dated = rowOf(page, 'Draft the launch-day checklist');
    const plain = rowOf(page, 'Upload the conference receipts');
    const pressed = (row: Locator) =>
      row.locator('[data-action][aria-pressed]').evaluateAll((els) => Object.fromEntries(els.map((e) => [(e as HTMLElement).dataset.action, e.getAttribute('aria-pressed')])));
    expect(await pressed(today)).toEqual({ today: 'true', tomorrow: 'false', due: 'false' });
    expect(await pressed(tomorrow)).toEqual({ today: 'false', tomorrow: 'true', due: 'false' });
    expect(await pressed(dated)).toEqual({ today: 'false', tomorrow: 'false', due: 'true' });
    expect(await pressed(plain)).toEqual({ today: 'false', tomorrow: 'false', due: 'false' });

    await plain.hover();
    await plain.locator('[data-action="today"]').click();
    await expectPill(plain, 'Do today');
    expect(await pressed(plain)).toEqual({ today: 'true', tomorrow: 'false', due: 'false' });
    const sun = plain.locator('[data-action="today"]');
    const idle = await plain.locator('[data-action="tomorrow"]').evaluate((el) => getComputedStyle(el).color);
    // The active color fades in (a paint-only transition), so wait for it.
    await expect.poll(() => sun.evaluate((el) => getComputedStyle(el).color)).not.toBe(idle);
    // Clicking the active sun again clears the plan.
    await sun.click();
    await expect(pill(plain)).toHaveCount(0);
  });
});
