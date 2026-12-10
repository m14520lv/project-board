import type { Locator, Page } from '@playwright/test';
import { advanceDays, expect, expectNoSeriousA11yViolations, openBoard, test, type NativeTiming } from './fixtures';

const MAC = process.platform === 'darwin';
const MOVE_UP = MAC ? 'Control+Meta+ArrowUp' : 'Control+Shift+ArrowUp';
const MOVE_DOWN = MAC ? 'Control+Meta+ArrowDown' : 'Control+Shift+ArrowDown';

const card = (page: Page, title: string) => page.getByRole('main', { name: 'Board' }).getByRole('article', { name: title, exact: true });
const list = (c: Locator) => c.getByRole('list', { name: 'Items', exact: true });
const rows = (c: Locator) => list(c).locator(':scope > li');
const field = (c: Locator, i: number) => rows(c).nth(i).locator('textarea');
const values = (c: Locator) => list(c).locator(':scope > li textarea').evaluateAll((els) => els.map((e) => (e as HTMLTextAreaElement).value));
const kinds = (c: Locator) => rows(c).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.kind));
const indents = (c: Locator) => rows(c).evaluateAll((els) => els.map((e) => (e as HTMLElement).style.getPropertyValue('--indent')));
const selectedCount = (c: Locator) => list(c).locator(':scope > li[data-selected]').count();

/** The focused textarea's value and caret. */
const active = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLTextAreaElement;
    return { value: a.value, start: a.selectionStart, end: a.selectionEnd, tag: a.tagName };
  });

/** Focuses row `i` with the caret at `offset` (or the end). */
async function caretAt(c: Locator, i: number, offset: number | 'end' = 'end') {
  const ta = field(c, i);
  await ta.focus();
  await ta.evaluate((el: HTMLTextAreaElement, o) => {
    const n = o === 'end' ? el.value.length : o;
    el.setSelectionRange(n, n);
  }, offset);
}

/** The caret's x on screen, measured on the row's mirror like the app does. */
const caretX = (page: Page) =>
  page.evaluate(() => {
    const ta = document.activeElement as HTMLTextAreaElement;
    const text = ta.previousElementSibling!.firstChild!;
    const r = document.createRange();
    r.setStart(text, ta.selectionStart);
    r.collapse(true);
    // At a soft wrap a collapsed range has a rect on both lines; the caret sits on the later one.
    const rects = r.getClientRects();
    return (rects[rects.length - 1] ?? r.getBoundingClientRect()).x;
  });

test.describe('items editor (M3)', () => {
  test.beforeEach(async ({ page }) => {
    await openBoard(page);
  });

  test('Enter, Backspace, Tab, kind toggles, move, markdown, and paste (§14.2 #4)', async ({ page }) => {
    const c = card(page, 'Expense report');
    await caretAt(c, 0);
    await page.keyboard.press('Enter');
    await expect.poll(() => values(c)).toEqual(['Upload the conference receipts', '']);
    expect(await active(page)).toMatchObject({ value: '', start: 0 });
    await page.keyboard.type('Book flights');
    await page.keyboard.press('Enter');
    // Enter on an empty checklist row leaves the list: the row becomes text.
    await page.keyboard.press('Enter');
    await expect(field(c, 2)).toHaveAccessibleName('Text');
    // Backspace on the empty row deletes it, caret to the end of the row above.
    await page.keyboard.press('Backspace');
    await expect.poll(() => values(c)).toEqual(['Upload the conference receipts', 'Book flights']);
    expect(await active(page)).toMatchObject({ value: 'Book flights', start: 12 });

    await page.keyboard.press('Tab');
    await expect.poll(() => indents(c)).toEqual(['0', '1']);
    await page.keyboard.press('Shift+Tab');
    await expect.poll(() => indents(c)).toEqual(['0', '0']);

    await page.keyboard.press('ControlOrMeta+Shift+KeyL');
    await expect(field(c, 1)).toHaveAccessibleName('Bullet');
    await page.keyboard.press('Alt+KeyL');
    await expect(field(c, 1)).toHaveAccessibleName('Checklist item');

    await page.keyboard.press(MOVE_UP);
    await expect.poll(() => values(c)).toEqual(['Book flights', 'Upload the conference receipts']);
    expect(await active(page)).toMatchObject({ value: 'Book flights' });
    await page.keyboard.press(MOVE_DOWN);
    await expect.poll(() => values(c)).toEqual(['Upload the conference receipts', 'Book flights']);

    // Backspace at the start: first the marker goes, then the row merges into the one above.
    await caretAt(c, 1, 0);
    await page.keyboard.press('Backspace');
    await expect(field(c, 1)).toHaveAccessibleName('Text');
    await page.keyboard.press('Backspace');
    await expect.poll(() => values(c)).toEqual(['Upload the conference receiptsBook flights']);
    expect(await active(page)).toMatchObject({ start: 30 });
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect.poll(() => values(c)).toEqual(['Upload the conference receipts', 'Book flights']);
    expect(await active(page)).toMatchObject({ value: 'Book flights', start: 0 });

    // Markdown at the start of a row.
    await caretAt(c, 1);
    await page.keyboard.press('Enter');
    await page.keyboard.type('- ');
    await expect(field(c, 2)).toHaveAccessibleName('Bullet');
    await page.keyboard.type('[] Hotel');
    await expect(field(c, 2)).toHaveAccessibleName('Checklist item');
    await expect.poll(() => values(c)).toEqual(['Upload the conference receipts', 'Book flights', 'Hotel']);

    // Pasting several lines makes rows of the same kind.
    await caretAt(c, 2);
    await field(c, 2).evaluate((el) => {
      const data = new DataTransfer();
      data.setData('text/plain', ' booked\nTrain\nTaxi\n');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect.poll(() => values(c)).toEqual(['Upload the conference receipts', 'Book flights', 'Hotel booked', 'Train', 'Taxi']);
    // "Book flights" is still text: the undo above reverted the merge, not the marker removal before it.
    expect(await kinds(c)).toEqual(['check', 'text', 'check', 'check', 'check']);
    expect(await active(page)).toMatchObject({ value: 'Taxi', start: 4 });
  });

  test('↑/↓ cross rows keeping the caret column, ←/→ cross at the edges', async ({ page }) => {
    const c = card(page, 'Spring launch');
    const first = 'Finalize pricing page copy';
    const second = 'Review the onboarding emails with Sam';
    // Rows 0 and 1 both start after a DO TODAY pill; row 1 wraps, its second line is the short "with Sam".
    await caretAt(c, 0, 10);
    const x0 = await caretX(page);
    await page.keyboard.press('ArrowDown');
    let a = await active(page);
    expect(a.value).toBe(second);
    expect(Math.abs((await caretX(page)) - x0)).toBeLessThan(9);
    await page.keyboard.press('ArrowUp');
    expect(await active(page)).toMatchObject({ value: first, start: 10 });

    // The column survives a short line in between: down into row 1, down onto "with Sam" (clamped), back up twice.
    await caretAt(c, 0, 23);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowDown');
    expect((await active(page)).value).toBe(second);
    await page.keyboard.press('ArrowDown');
    a = await active(page);
    expect(a).toMatchObject({ value: second, start: second.length });
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    expect(await active(page)).toMatchObject({ value: first, start: 22 });

    // ↑ on the first row stays in it.
    await caretAt(c, 0, 3);
    await page.keyboard.press('ArrowUp');
    expect((await active(page)).value).toBe(first);

    await caretAt(c, 3, 0);
    await page.keyboard.press('ArrowLeft');
    a = await active(page);
    expect(a).toMatchObject({ value: 'Send the beta invite list to support', start: a.value.length });
    await page.keyboard.press('ArrowRight');
    expect(await active(page)).toMatchObject({ value: 'Draft the launch-day checklist', start: 0 });
  });

  test('clicking below the last row adds or reuses an empty row; clicking right of a row puts the caret at its end', async ({ page }) => {
    const c = card(page, 'Expense report');
    const add = c.getByRole('button', { name: 'Add item' });
    const box = (await add.boundingBox())!;
    await page.mouse.click(box.x + box.width - 10, box.y + box.height / 2);
    await expect.poll(() => values(c)).toEqual(['Upload the conference receipts', '']);
    expect(await active(page)).toMatchObject({ value: '', tag: 'TEXTAREA' });
    await page.mouse.click(box.x + box.width - 10, (await add.boundingBox())!.y + box.height / 2);
    await expect.poll(() => values(c)).toEqual(['Upload the conference receipts', '']);
    expect(await active(page)).toMatchObject({ value: '' });

    // The hover actions own the row's far right edge (§5.4); the faded strip just before them still puts the caret at the end.
    await rows(c).nth(0).hover();
    const row = (await rows(c).nth(0).boundingBox())!;
    const actions = (await rows(c).nth(0).locator('[data-action]').first().boundingBox())!;
    await page.mouse.click(actions.x - 6, row.y + row.height / 2);
    expect(await active(page)).toMatchObject({ value: 'Upload the conference receipts', start: 30 });
    // The empty row was never typed in, so leaving the editor drops it, and undo doesn't bring it back (D-71).
    await page.getByRole('heading', { name: 'Projects' }).click();
    await expect.poll(() => values(c)).toEqual(['Upload the conference receipts']);
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await page.waitForTimeout(100);
    expect(await values(c)).toEqual(['Upload the conference receipts']);
  });

  test('selects whole rows: Esc, ⇧↑/⇧↓, ⇧-click, and acts on all of them', async ({ page }) => {
    const c = card(page, 'Spring launch');
    await caretAt(c, 3, 4);
    await page.keyboard.press('Escape');
    await expect(rows(c).nth(3)).toHaveAttribute('data-selected', '');
    await expect(list(c)).toBeFocused();
    await expect(page.getByText('1 row selected')).toBeAttached();
    await page.keyboard.press('Shift+ArrowDown');
    expect(await selectedCount(c)).toBe(2);
    await expect(page.getByText('2 rows selected')).toBeAttached();

    await page.keyboard.press('Tab');
    await expect.poll(() => indents(c)).toEqual(['0', '0', '0', '1', '1', '1', '0', '0']);
    await page.keyboard.press('Shift+Tab');
    await expect.poll(() => indents(c)).toEqual(['0', '0', '0', '0', '0', '1', '0', '0']);

    await page.keyboard.press('Alt+KeyL');
    await expect.poll(() => kinds(c)).toEqual(['check', 'check', 'check', 'check', 'check', 'bullet', 'check', 'check']);
    await page.keyboard.press('ControlOrMeta+Shift+KeyL');
    await expect.poll(() => kinds(c)).toEqual(['check', 'check', 'check', 'bullet', 'bullet', 'bullet', 'check', 'check']);

    // ⌥T and ⌥M no longer plan anything; the date is the plan (D-128).
    await page.keyboard.press('Alt+KeyT');
    await page.keyboard.press('Alt+KeyM');
    await page.waitForTimeout(100);
    expect(await kinds(c)).toEqual(['check', 'check', 'check', 'bullet', 'bullet', 'bullet', 'check', 'check']);
    await expect(rows(c).nth(4).getByRole('button', { name: /\. Change date$/ })).toHaveCount(0);

    await page.keyboard.press(MOVE_UP);
    await expect.poll(() => values(c)).toEqual([
      'Finalize pricing page copy',
      'Review the onboarding emails with Sam',
      'Draft the launch-day checklist',
      'Press kit',
      'Send the beta invite list to support',
      'Screenshots for the app store listing',
      'Lock the launch date',
      'Pick the hero illustration',
    ]);
    expect(await selectedCount(c)).toBe(2);

    const copied = await list(c).evaluate((el) => {
      let text = '';
      const read = (e: Event) => (text = (e as ClipboardEvent).clipboardData!.getData('text/plain'));
      document.addEventListener('copy', read);
      el.dispatchEvent(new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }));
      document.removeEventListener('copy', read);
      return text;
    });
    expect(copied).toBe('Draft the launch-day checklist\nPress kit');

    await page.keyboard.press('Backspace');
    await expect.poll(() => values(c)).toHaveLength(6);
    expect(await active(page)).toMatchObject({ value: 'Review the onboarding emails with Sam' });
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect.poll(() => values(c)).toHaveLength(8);
    expect(await active(page)).toMatchObject({ value: 'Draft the launch-day checklist', start: 0 });

    // ⇧-click selects a range from the focused row; cut writes the lines and removes the rows.
    await rows(c).nth(1).locator('textarea').click({ modifiers: ['Shift'] });
    expect(await selectedCount(c)).toBe(2);
    const cut = await list(c).evaluate((el) => {
      let text = '';
      const read = (e: Event) => (text = (e as ClipboardEvent).clipboardData!.getData('text/plain'));
      document.addEventListener('cut', read);
      el.dispatchEvent(new ClipboardEvent('cut', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }));
      document.removeEventListener('cut', read);
      return text;
    });
    expect(cut).toBe('Review the onboarding emails with Sam\nDraft the launch-day checklist');
    await expect.poll(() => values(c)).toHaveLength(6);

    await caretAt(c, 0, 0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    expect(await selectedCount(c)).toBe(0);
    await expectNoSeriousA11yViolations(page);
  });

  test('undo groups typing by word and pause, keeps structure separate, and restores the caret', async ({ page }) => {
    const c = card(page, 'Expense report');
    const base = 'Upload the conference receipts';
    await caretAt(c, 0);
    await page.keyboard.type(' and taxi');
    await page.keyboard.press('ControlOrMeta+KeyZ');
    expect(await active(page)).toMatchObject({ value: `${base} and `, start: base.length + 5 });
    await page.keyboard.press('ControlOrMeta+KeyZ');
    expect((await active(page)).value).toBe(`${base} `);
    await page.keyboard.press('ControlOrMeta+KeyZ');
    expect(await active(page)).toMatchObject({ value: base, start: base.length });
    await page.keyboard.press('ControlOrMeta+Shift+KeyZ');
    expect((await active(page)).value).toBe(`${base} `);

    // A pause of about a second ends a step, even inside a word.
    await caretAt(c, 0);
    await page.keyboard.type('ab');
    await page.clock.runFor(1100);
    await page.keyboard.type('cd');
    await page.keyboard.press('ControlOrMeta+KeyZ');
    expect((await active(page)).value).toBe(`${base} ab`);

    // Enter is its own step, and undoing it puts the caret back where Enter was pressed.
    await page.keyboard.press('Enter');
    await page.keyboard.type('x');
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect.poll(() => values(c)).toEqual([`${base} ab`, '']);
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect.poll(() => values(c)).toEqual([`${base} ab`]);
    expect(await active(page)).toMatchObject({ value: `${base} ab`, start: base.length + 3 });

    // Checking is its own step too.
    await c.getByRole('checkbox', { name: `${base} ab` }).click();
    await expect(c.getByRole('checkbox', { name: `${base} ab` })).toBeChecked();
    await caretAt(c, 0);
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect(c.getByRole('checkbox', { name: `${base} ab` })).not.toBeChecked();
    expect((await active(page)).value).toBe(`${base} ab`);
  });

  test('no key handling fires during IME composition', async ({ page, browserName }) => {
    const c = card(page, 'Expense report');
    await caretAt(c, 0, 0);
    const keyDuringComposition = (key: string) =>
      field(c, 0).evaluate((el, k) => {
        el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
        const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, isComposing: true });
        el.dispatchEvent(e);
        return e.defaultPrevented;
      }, key);
    for (const key of ['Enter', 'Backspace', 'Tab', 'Escape', 'ArrowUp', 'ArrowLeft']) {
      expect(await keyDuringComposition(key), key).toBe(false);
    }
    expect(await values(c)).toEqual(['Upload the conference receipts']);
    expect(await selectedCount(c)).toBe(0);
    await expect(field(c, 0)).toBeFocused();

    if (browserName === 'chromium') {
      // Real composition through the browser's IME path: a dead-key accent, then Japanese.
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.imeSetComposition', { text: '´', selectionStart: 1, selectionEnd: 1 });
      await cdp.send('Input.insertText', { text: 'é' });
      await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
      await cdp.send('Input.imeSetComposition', { text: '日本', selectionStart: 2, selectionEnd: 2 });
      await cdp.send('Input.insertText', { text: '日本 ' });
      await expect.poll(() => values(c)).toEqual(['é日本 Upload the conference receipts']);
      await page.keyboard.press('ControlOrMeta+KeyZ');
      await expect.poll(async () => (await values(c))[0]).not.toContain('日本');
    }
  });

  test('a burst of typing saves to IndexedDB once, after it stops (D-69)', async ({ page }) => {
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      (window as unknown as { puts: number }).puts = 0;
      IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
        (window as unknown as { puts: number }).puts++;
        return put.apply(this, args);
      };
    });
    await openBoard(page, '');
    await page.getByRole('banner').getByRole('button', { name: 'New project' }).click();
    await page.getByRole('textbox', { name: 'Project title' }).fill('Typing');
    await page.keyboard.press('Enter');
    const c = card(page, 'Typing');
    await c.getByRole('button', { name: 'Add item' }).click();
    // From here only the test moves time: the new project's own save runs during the jump, and the keys land 20 ms
    // apart however slowly a busy runner delivers them, so the burst stays inside the save's 2 s max wait.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 3000);
    const puts = () => page.evaluate(() => (window as unknown as { puts: number }).puts);
    const before = await puts();
    for (const key of 'Saved without blocking typing') {
      await page.keyboard.type(key);
      await page.clock.runFor(20);
    }
    expect(await puts()).toBe(before);
    await page.clock.runFor(1000);
    await expect.poll(puts).toBe(before + 1);
    await page.reload();
    await expect(field(card(page, 'Typing'), 0)).toHaveValue('Saved without blocking typing');
  });

  test('check and sink: fill and tick, fade, 400 ms hold, then quick checks sink together in order (§14.2 #5)', async ({ page }) => {
    const c = card(page, 'Spring launch');
    type Track = { frames: { t: number; ys: number[] }[]; clicks: number[]; done: boolean };
    // Every row's y relative to the list, each frame for 1.6 s after the first click, and the clicks' times, all on
    // the page's clock. `ys` keeps the DOM order from before the clicks.
    await page.evaluate(() => {
      const ul = document.querySelector('[data-project-id="demo-launch"] ul[aria-label="Items"]')!;
      const els = [...ul.children] as HTMLElement[];
      const rec: Track = { frames: [], clicks: [], done: false };
      (window as unknown as { rec: Track }).rec = rec;
      document.addEventListener('click', () => rec.clicks.push(performance.now()), true);
      const tick = () => {
        const top = ul.getBoundingClientRect().y;
        rec.frames.push({ t: performance.now(), ys: els.map((e) => e.getBoundingClientRect().y - top) });
        if (rec.clicks.length === 0 || performance.now() - rec.clicks[0]! < 1600) requestAnimationFrame(tick);
        else rec.done = true;
      };
      tick();
    });

    const first = 'Finalize pricing page copy';
    const second = 'Review the onboarding emails with Sam';
    const b = (await c.getByRole('checkbox', { name: first }).boundingBox())!;
    // The second check must land inside the first one's 400 ms hold. Two separate mouse clicks from the runner can
    // arrive over 500 ms apart on a busy machine, so the page itself clicks the second box 100 ms after the first.
    await c.getByRole('checkbox', { name: second }).evaluate((box) =>
      document.addEventListener('click', () => setTimeout(() => (box as HTMLElement).click(), 100), { capture: true, once: true }),
    );
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);

    // Fill, tick, and text fade land on the checked rows, checked while the page records the sink.
    await expect(c.getByRole('checkbox', { name: first })).toBeChecked();
    await expect(c.getByRole('checkbox', { name: second })).toBeChecked();
    await expect(c.getByRole('checkbox', { name: first }).locator('path')).toHaveCSS('stroke-dashoffset', '0px');
    const openColor = await rows(c).nth(2).locator('textarea').evaluate((el) => getComputedStyle(el).color);
    await expect(c.getByRole('textbox', { name: 'Checklist item, done' }).first()).not.toHaveCSS('color', openColor);

    await expect.poll(() => page.evaluate(() => (window as unknown as { rec: Track }).rec.done)).toBe(true);
    const rec = await page.evaluate(() => (window as unknown as { rec: Track }).rec);
    expect(rec.clicks).toHaveLength(2);
    const lastClick = rec.clicks[1]!;
    // The second check landed inside the first one's hold, so both rows must sink together.
    expect(lastClick - rec.clicks[0]!).toBeLessThan(400);
    const recorded = rec.frames;

    // Done rows sit newest first, above the older done rows. The toast only lasts 5 s, so its Undo comes before the
    // recorded frames are checked below.
    await expect.poll(() => values(c)).toEqual([
      'Send the beta invite list to support',
      'Draft the launch-day checklist',
      'Press kit',
      'Screenshots for the app store listing',
      second,
      first,
      'Lock the launch date',
      'Pick the hero illustration',
    ]);
    const toast = page.getByRole('status').filter({ hasText: '2 completed' });
    await expect(toast).toBeVisible();
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => values(c)).toEqual([
      first,
      second,
      'Send the beta invite list to support',
      'Draft the launch-day checklist',
      'Press kit',
      'Screenshots for the app store listing',
      'Lock the launch date',
      'Pick the hero illustration',
    ]);

    // No row moves (nor reflows) until 400 ms after the last check; then the two checked rows start sinking in the same
    // frame. The test clock's frames are timers that run as tasks of their own, so one can read the page between two
    // renders the browser paints as one: a row may read up to 1 px off for a frame before the sink (D-147). A row
    // departs at the first frame it never comes back from; a spring's first frame moves it a fraction of a pixel.
    const startY = recorded[0]!.ys;
    const off = (f: { ys: number[] }, i: number) => Math.abs(f.ys[i]! - startY[i]!);
    const departs = (i: number) => {
      let at = -1;
      for (let f = recorded.length - 1; f >= 0 && off(recorded[f]!, i) > 0.05; f--) at = f;
      return at;
    };
    const early = recorded.filter((f) => f.t < lastClick + 380).flatMap((f) => f.ys.flatMap((_, i) => (off(f, i) > 1 ? [`row ${i} at ${Math.round(f.t - lastClick)} ms: ${off(f, i).toFixed(1)} px`] : [])));
    expect(early, 'rows moved during the hold').toEqual([]);
    const firstMove = Math.min(...startY.map((_, i) => departs(i)).filter((m) => m !== -1));
    const m0 = departs(0);
    const m1 = departs(1);
    expect(firstMove).toBe(Math.min(m0, m1));
    const around = recorded.slice(Math.max(0, Math.min(m0, m1) - 2), Math.max(m0, m1) + 2).map((f) => [Math.round(f.t), f.ys.slice(0, 3)]);
    expect(Math.abs(m0 - m1), `frames ${m0}, ${m1}: ${JSON.stringify(around)}`).toBeLessThanOrEqual(1);
    expect(recorded[m0]!.t - lastClick).toBeGreaterThan(380);
    expect(recorded[m0]!.t - lastClick).toBeLessThan(400 + 250);
    // The slide is continuous: the row shows at least 3 positions partway, the middle 80% of the trip takes at least
    // 3 frames (a stalled runner only stretches it), and no single frame snaps it more than half the way.
    const end = recorded.at(-1)!.ys;
    for (const i of [0, 1]) {
      const distance = Math.abs(end[i]! - startY[i]!);
      expect(distance).toBeGreaterThan(40);
      const share = (f: { ys: number[] }) => off(f, i) / distance;
      const trip = `row ${i}, a trip of ${distance.toFixed(1)} px: ${recorded.map((f) => `${Math.round(f.t)}:${(share(f) * 100).toFixed(0)}%`).join(' ')}`;
      expect(recorded.filter((f) => share(f) > 0.1 && share(f) < 0.9).length, trip).toBeGreaterThanOrEqual(3);
      const from = recorded.find((f) => share(f) > 0.1)!;
      const to = recorded.find((f) => share(f) >= 0.9)!;
      expect(to.t - from.t, trip).toBeGreaterThanOrEqual(50);
      const snaps = recorded.slice(1).filter((f, n) => Math.abs(f.ys[i]! - recorded[n]!.ys[i]!) >= distance / 2);
      expect(snaps.length, trip).toBe(0);
    }
  });

  test('archived rows: hidden after the archive window, shown on demand, unchecking restores them', async ({ page }) => {
    const c = card(page, 'Spring launch');
    await expect(c.getByRole('button', { name: 'Archived · 2' })).toBeVisible();
    // "Pick the hero illustration" was checked 2 days ago; 6 more puts it past the 7-day window.
    await advanceDays(page, 6);
    const toggle = c.getByRole('button', { name: 'Archived · 3' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    const archived = c.getByRole('list', { name: 'Archived items' });
    await expect(archived.getByRole('checkbox')).toHaveCount(3);
    await archived.getByRole('checkbox', { name: 'Kickoff with marketing' }).click();
    await expect(list(c).getByRole('checkbox', { name: 'Kickoff with marketing' })).not.toBeChecked();
    await expect(c.getByRole('button', { name: 'Archived · 2' })).toBeVisible();
    // axe samples contrast mid-fade otherwise; the restored row fades in from opacity 0.
    await expect.poll(() => rows(c).evaluateAll((els) => els.every((e) => getComputedStyle(e).opacity === '1'))).toBe(true);
    await expectNoSeriousA11yViolations(page);
  });

  test('the slash menu converts a row or plans it', async ({ page }) => {
    const c = card(page, 'Expense report');
    await caretAt(c, 0);
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    const menu = page.getByRole('listbox');
    await expect(menu.getByRole('option')).toHaveCount(6);
    await expect(menu.getByRole('option', { name: /Due date/ })).toBeVisible();
    await expect(field(c, 1)).toBeFocused();
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.type('bu');
    await expect(menu.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(menu).toBeHidden();
    await expect(field(c, 1)).toHaveAccessibleName('Bullet');
    await expect(field(c, 1)).toHaveValue('');

    await page.keyboard.type('Flights');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/today');
    await page.keyboard.press('Enter');
    await expect(rows(c).nth(2).getByText('Do today', { exact: true })).toBeVisible();
    await expect(field(c, 2)).toHaveAccessibleName('Checklist item');

    await page.keyboard.type('/');
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(field(c, 2)).toHaveValue('/');
  });
});

test('the idle warm-up never saves or adds an undo step (D-74)', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    (window as unknown as { puts: number }).puts = 0;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      (window as unknown as { puts: number }).puts++;
      return put.apply(this, args);
    };
  });
  await openBoard(page, '');
  await page.getByRole('banner').getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project title' }).fill('Warm');
  await page.keyboard.press('Enter');
  await card(page, 'Warm').getByRole('button', { name: 'Add item' }).click();
  await page.keyboard.type('Stays as typed');
  await page.waitForTimeout(700);

  await page.reload();
  const c = card(page, 'Warm');
  await expect(field(c, 0)).toHaveValue('Stays as typed');
  await page.evaluate(() => new Promise<void>((r) => requestIdleCallback(() => r(), { timeout: 3000 })));
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => (window as unknown as { puts: number }).puts)).toBe(0);
  await caretAt(c, 0);
  await page.keyboard.press('ControlOrMeta+KeyZ');
  await expect(field(c, 0)).toHaveValue('Stays as typed');
});

/**
 * Keystroke-to-paint on Chromium with the demo board (D-73, D-74): the key's handlers, React's render, and the frame's
 * style and layout, which the rAF callback forces. Idle time waiting for the next vsync is not work, so it isn't counted.
 */
test.describe('typing speed (§14.3)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'the gates are defined on Chromium');

  const SENTENCE = ' and then a sixty character sentence typed at a steady pace.';

  /** Opens the demo board, waits for the idle warm-up, and records the cost of every keystroke from here on. */
  async function start(page: Page) {
    await openBoard(page);
    await idle(page);
    await caretAt(card(page, 'Spring launch'), 3);
    // Timed on the browser's own clock and frames: the installed clock's performance.now() counts whole milliseconds.
    await page.evaluate(() => {
      const w = window as unknown as { costs: number[]; native: NativeTiming };
      const { now, raf } = w.native;
      w.costs = [];
      let t0 = 0;
      window.addEventListener('keydown', () => (t0 = now()), true);
      document.addEventListener('input', () => {
        const handled = now() - t0;
        raf(() => {
          const s = now();
          void (document.activeElement as HTMLElement).getBoundingClientRect();
          void document.body.offsetHeight;
          w.costs.push(handled + now() - s);
        });
      });
    });
  }

  const idle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestIdleCallback(() => r(), { timeout: 3000 })));

  const takeCosts = async (page: Page, n: number) => {
    await expect.poll(() => page.evaluate(() => (window as unknown as { costs: number[] }).costs.length)).toBe(n);
    return page.evaluate(() => (window as unknown as { costs: number[] }).costs.splice(0));
  };

  /**
   * Types one warm-up key, then the 60-character sentence three times, each after the page goes idle, and returns each
   * round's per-keystroke costs. A busy shared runner can stall one round; a slower app slows all three (D-144).
   */
  async function steadyRounds(page: Page) {
    expect(SENTENCE).toHaveLength(60);
    await page.keyboard.type(' ');
    await takeCosts(page, 1);
    const rounds: number[][] = [];
    for (let r = 0; r < 3; r++) {
      await idle(page);
      await page.keyboard.type(SENTENCE, { delay: 15 });
      rounds.push(await takeCosts(page, SENTENCE.length));
    }
    return rounds;
  }

  /** The round closest to passing both gates: the lowest of p95 / 16 ms and median / 8 ms, whichever is worse. */
  const bestRound = (rounds: number[][]) => {
    const score = (xs: number[]) => Math.max(percentile(xs, 95) / 16, percentile(xs, 50) / 8);
    return rounds.reduce((a, b) => (score(b) < score(a) ? b : a));
  };

  const percentile = (xs: number[], p: number) => {
    const sorted = [...xs].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
  };
  const show = (xs: number[]) => {
    const summary = `p50 ${percentile(xs, 50).toFixed(1)} ms, p95 ${percentile(xs, 95).toFixed(1)} ms`;
    test.info().annotations.push({ type: 'keystroke cost', description: xs.length === 1 ? `${xs[0]!.toFixed(1)} ms` : summary });
    return `${summary}: ${xs.map((x) => x.toFixed(1)).join(' ')}`;
  };

  test('the first keystroke after load takes at most 50 ms', async ({ page }) => {
    await start(page);
    await page.keyboard.type('x');
    const first = await takeCosts(page, 1);
    expect(first[0], show(first)).toBeLessThanOrEqual(50);
  });

  test('steady typing: p95 at most 16 ms and median at most 8 ms', async ({ page }) => {
    await start(page);
    const rounds = await steadyRounds(page);
    const detail = rounds.map(show).join('\n');
    const best = bestRound(rounds);
    expect(percentile(best, 95), detail).toBeLessThanOrEqual(16);
    expect(percentile(best, 50), detail).toBeLessThanOrEqual(8);
  });

  test('steady typing at 3× CPU throttle: p95 at most 16 ms (local only)', async ({ page }) => {
    test.skip(!!process.env.CI, 'shared CI runners are too noisy for a throttled gate; this catches regressions locally');
    await start(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 3 });
    const rounds = await steadyRounds(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const best = rounds.reduce((a, b) => (percentile(b, 95) < percentile(a, 95) ? b : a));
    expect(percentile(best, 95), rounds.map(show).join('\n')).toBeLessThanOrEqual(16);
  });
});
