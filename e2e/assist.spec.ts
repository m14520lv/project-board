import type { Page } from '@playwright/test';
import type { BoardData, Project } from '../src/logic/schema';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { CONNECT_URL, FakeBridge, type FakeBridgeOptions, type FakeEvent } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';

/** §18 assist: AI capture, drafts, plans, and quiet calendar suggestions, against a fake bridge. All data is made up. */

const at = (h: number, m = 0, day = 2) => `2026-12-0${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000-08:00`;

const meeting = (id: string, title: string, start: string, end: string, over: Partial<FakeEvent> = {}): FakeEvent => ({
  id,
  title,
  start: new Date(start).toISOString(),
  end: new Date(end).toISOString(),
  allDay: false,
  attendees: 4,
  response: 'accepted',
  recurring: false,
  ...over,
});

const launch = (over: Partial<Project> = {}) =>
  project('p1', 'Spring launch', [item('i1', 'Finalize pricing page copy', { due: '2026-12-02' }), item('i2', 'Draft the checklist')], over);
const mobile = (over: Partial<Project> = {}) => project('p2', 'Mobile app', [item('m1', 'Fix the crash on cold start', { due: '2026-12-02' })], over);

function withCalendar(data: BoardData, events: FakeEvent[]): BoardData {
  return { ...data, calendar: { events, fetchedAt: new Date(at(9)).toISOString() } };
}

async function setup(page: Page, data: BoardData, opts: FakeBridgeOptions = {}) {
  const bridge = await FakeBridge.install(page, opts);
  await openBoard(page, '');
  await importBoard(page, data);
  return bridge;
}

const ready: FakeBridgeOptions = { paired: true, ai: 'ready' };
const card = (page: Page, name: string) => page.getByRole('article', { name });
const toast = (page: Page, text: string | RegExp) => page.getByRole('status').locator('> *', { hasText: text });
const sheet = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });
const itemRow = (page: Page, cardName: string, text: string) => card(page, cardName).locator('textarea').filter({ hasText: text });

test.describe('capture', () => {
  test('a prompt becomes proposed items, each approved before anything is added', async ({ page }) => {
    const bridge = await setup(page, boardOf([launch(), mobile()]), ready);
    bridge.aiAnswers.push({
      items: [
        { text: 'Email Sam the pricing FAQ', project: 'p1', plan: null, due: '2026-12-04' },
        { text: 'Book the review room', project: 'p2', plan: 'tomorrow', due: null },
        { text: 'Something for nowhere', project: 'nope', plan: null, due: null },
      ],
    });

    await page.getByRole('button', { name: 'Capture with AI' }).click();
    const dialog = sheet(page, 'Capture');
    await expect(dialog).toHaveCSS('opacity', '1');
    await dialog.getByRole('textbox', { name: 'What to capture' }).fill('Email Sam the pricing FAQ by Friday, and book the review room tomorrow.');
    await page.keyboard.press('ControlOrMeta+Enter');

    const list = dialog.getByRole('list', { name: 'Proposed items' });
    await expect(list.getByRole('listitem')).toHaveCount(3);
    // No project means it can't be added until one is chosen.
    await expect(dialog.getByRole('checkbox', { name: 'Add “Something for nowhere”' })).toBeDisabled();
    await dialog.getByRole('checkbox', { name: 'Add “Book the review room”' }).uncheck();
    await expect(dialog.getByTestId('capture-add')).toHaveText('Add 1 item');
    expect(bridge.aiCalls).toHaveLength(1);
    expect(bridge.aiCalls[0]!.user).toContain('book the review room tomorrow');
    await expectNoSeriousA11yViolations(page);

    await dialog.getByTestId('capture-add').click();
    await expect(dialog).toBeHidden();
    await expect(itemRow(page, 'Spring launch', 'Email Sam the pricing FAQ')).toBeVisible();
    await expect(itemRow(page, 'Mobile app', 'Book the review room')).toHaveCount(0);

    await toast(page, 'Added 1 item').getByRole('button', { name: 'Undo' }).click();
    await expect(itemRow(page, 'Spring launch', 'Email Sam the pricing FAQ')).toHaveCount(0);
  });

  test('without the bridge, capture explains why and sends nothing', async ({ page }) => {
    const bridge = await setup(page, boardOf([launch()]), { paired: false });
    await page.keyboard.press('c');
    const dialog = sheet(page, 'Capture');
    await dialog.getByRole('textbox', { name: 'What to capture' }).fill('Anything');
    await expect(dialog.getByText('AI runs through the bridge on your Mac. Connect it in Settings first.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Find items' })).toBeDisabled();
    expect(bridge.aiCalls).toHaveLength(0);
  });

  test('an AI error shows a word, not just color, and keeps what was typed', async ({ page }) => {
    await setup(page, boardOf([launch()]), ready);
    await page.getByRole('button', { name: 'Capture with AI' }).click();
    const dialog = sheet(page, 'Capture');
    await dialog.getByRole('textbox', { name: 'What to capture' }).fill('Plan the offsite');
    await dialog.getByRole('button', { name: 'Find items' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('The AI didn’t answer. Try again in a moment.');
    await expect(dialog.getByRole('textbox', { name: 'What to capture' })).toHaveValue('Plan the offsite');
  });
});

test.describe('suggestions', () => {
  const review = () => meeting('e1', 'Spring launch review', at(11), at(11, 45));

  test('a prep suggestion adds one undoable item', async ({ page }) => {
    await setup(page, withCalendar(boardOf([launch(), mobile()]), [review()]));
    const row = card(page, 'Spring launch').getByRole('group', { name: 'Suggestion: Prep for Spring launch review' });
    await expect(row).toContainText('Today 11:00 AM');
    // Suggestions never pop up anywhere else.
    await expect(page.getByRole('group', { name: /^Suggestion:/ })).toHaveCount(1);

    await row.getByRole('button', { name: 'Add' }).click();
    await expect(itemRow(page, 'Spring launch', 'Prep for Spring launch review')).toBeVisible();
    await expect(row).toHaveCount(0);
    await toast(page, /^Added/).getByRole('button', { name: 'Undo' }).click();
    await expect(row).toBeVisible();
  });

  test('dismiss stays dismissed after a reload', async ({ page }) => {
    await setup(page, withCalendar(boardOf([launch()]), [review()]));
    const row = card(page, 'Spring launch').getByRole('group', { name: /^Suggestion:/ });
    await row.hover();
    await row.getByRole('button', { name: 'Dismiss suggestion' }).click();
    await expect(row).toHaveCount(0);
    await page.waitForTimeout(800); // the debounced save (D-69)
    await page.reload();
    await expect(card(page, 'Spring launch')).toBeVisible();
    await expect(page.getByRole('group', { name: /^Suggestion:/ })).toHaveCount(0);
  });

  test('mute for an hour hides every suggestion, and Unmute brings them back', async ({ page }) => {
    await setup(page, withCalendar(boardOf([launch()]), [review()]));
    const row = card(page, 'Spring launch').getByRole('group', { name: /^Suggestion:/ });
    await row.hover();
    await row.getByRole('button', { name: 'Suggestion options' }).click();
    await page.getByRole('menuitem', { name: 'Mute suggestions for 1 hour' }).click();
    await expect(row).toHaveCount(0);
    await toast(page, 'Suggestions muted for an hour').getByRole('button', { name: 'Unmute' }).click();
    await expect(row).toBeVisible();
  });

  test('turning a kind off is a setting you can turn back on', async ({ page }) => {
    await setup(page, withCalendar(boardOf([launch()]), [review()]));
    const row = card(page, 'Spring launch').getByRole('group', { name: /^Suggestion:/ });
    await row.hover();
    await row.getByRole('button', { name: 'Suggestion options' }).click();
    await page.getByRole('menuitem', { name: 'Don’t suggest this kind' }).click();
    await expect(row).toHaveCount(0);

    await openSettings(page, 'assist');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    const prep = settings.getByRole('checkbox', { name: 'Prep before meetings' });
    await expect(prep).not.toBeChecked();
    await prep.check();
    await page.keyboard.press('Escape');
    await expect(row).toBeVisible();
  });

  test('the master switch turns them all off', async ({ page }) => {
    await setup(page, withCalendar(boardOf([launch()]), [review()]));
    await openSettings(page, 'assist');
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('checkbox', { name: /^Suggestions/ }).uncheck();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('group', { name: /^Suggestion:/ })).toHaveCount(0);
  });

  test('at most two cards show a suggestion at once', async ({ page }) => {
    const projects = ['Alpha', 'Bravo', 'Charlie'].map((t, i) => project(`p${i}`, `${t} launch`, [item(`i${i}`, 'Something')]));
    const events = ['Alpha', 'Bravo', 'Charlie'].map((t, i) => meeting(`e${i}`, `${t} launch sync`, at(11 + i), at(11 + i, 30)));
    await setup(page, withCalendar(boardOf(projects), events));
    await expect(page.getByRole('group', { name: /^Suggestion:/ })).toHaveCount(2);
    await expect(card(page, 'Charlie launch').getByRole('group', { name: /^Suggestion:/ })).toHaveCount(0);
  });

  test('a meeting nobody matched asks which project it is for', async ({ page }) => {
    await setup(page, withCalendar(boardOf([launch(), mobile()]), [meeting('e9', 'Quarterly business review', at(13), at(14), { attendees: 6 })]));
    const rail = page.getByRole('complementary');
    await rail.getByRole('button', { name: 'Suggestions · 1' }).click();
    await rail.getByRole('button', { name: 'Choose' }).click();
    const dialog = sheet(page, 'Which project is Quarterly business review for?');
    await dialog.getByRole('button', { name: 'Mobile app' }).click();
    await expect(dialog).toBeHidden();
    await expect(card(page, 'Mobile app').getByRole('group', { name: 'Suggestion: Prep for Quarterly business review' })).toBeVisible();
    await toast(page, 'Meetings like this now match Mobile app').getByRole('button', { name: 'Undo' }).click();
    await expect(card(page, 'Mobile app').getByRole('group', { name: /^Suggestion:/ })).toHaveCount(0);
  });
});

test.describe('calendar', () => {
  test('cards and the rail show meetings quietly', async ({ page }) => {
    await setup(
      page,
      withCalendar(boardOf([launch(), mobile()]), [
        meeting('e1', 'Mobile app go/no-go', at(10, 0, 3), at(10, 30, 3), { attendees: 1 }),
        meeting('e2', 'Standup', at(10), at(10, 15), { recurring: true, attendees: 8 }),
      ]),
    );
    await expect(card(page, 'Mobile app').locator('[data-card-meeting]')).toHaveText('Next meeting: Mobile app go/no-go · Tomorrow 10:00 AM');
    const rail = page.getByRole('complementary');
    await expect(rail.locator('[data-rail-day]')).toContainText('Up next: Standup in 30 min');
    await expect(rail.locator('[data-rail-day]')).toContainText('15 min meetings');
  });

  test('a bridge that needs calendar access links to the page that grants it', async ({ page }) => {
    await setup(page, boardOf([launch()]), { paired: true, calendar: 'needs_connect' });
    await openSettings(page, 'assist');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect(settings.getByText('Needs calendar access, one time.')).toBeVisible();
    await expect(settings.getByRole('link', { name: 'Connect calendar' })).toHaveAttribute('href', CONNECT_URL);
  });

  test('the bridge calendar is read into the board', async ({ page }) => {
    await setup(page, boardOf([launch()]), { paired: true, calendar: 'ready', events: [meeting('e1', 'Spring launch review', at(11), at(11, 45))] });
    await openSettings(page, 'assist');
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Read now' }).click();
    await page.keyboard.press('Escape');
    await expect(card(page, 'Spring launch').getByRole('group', { name: 'Suggestion: Prep for Spring launch review' })).toBeVisible();
  });
});

test.describe('plan my day', () => {
  test('orders today around meetings and numbers it in one undo step', async ({ page }) => {
    await setup(page, withCalendar(boardOf([launch(), mobile()]), [meeting('e1', 'Pricing review', at(10), at(11), { attendees: 1 })]));
    await page.getByRole('complementary').getByRole('button', { name: 'Plan my day' }).click();
    const dialog = sheet(page, 'Plan my day');
    const plan = dialog.getByRole('list', { name: 'Today’s plan' });
    await expect(plan.getByRole('listitem')).toHaveCount(3);
    await expect(plan.getByRole('listitem').nth(1)).toContainText('Pricing review');
    await dialog.getByRole('button', { name: 'Move Fix the crash on cold start earlier' }).click();
    await expectNoSeriousA11yViolations(page);
    await dialog.getByRole('button', { name: 'Number in this order' }).click();
    await expect(dialog).toBeHidden();

    const rail = page.getByRole('complementary');
    await expect(rail.locator('[data-item-id="m1"]')).toHaveAccessibleName(/^priority 1, Fix the crash/);
    await expect(rail.locator('[data-item-id="i1"]')).toHaveAccessibleName(/^priority 2, Finalize/);
    await toast(page, /^Numbered/).getByRole('button', { name: 'Undo' }).click();
    await expect(rail.locator('[data-item-id="m1"]')).toHaveAccessibleName(/^Fix the crash/);
  });
});

test.describe('draft status', () => {
  test('the AI fills the status field, and nothing is saved until Enter', async ({ page }) => {
    const bridge = await setup(page, boardOf([launch()]), ready);
    bridge.aiAnswers.push({ status: 'Pricing copy is in review; checklist next.' });
    await card(page, 'Spring launch').hover();
    await card(page, 'Spring launch').getByRole('button', { name: 'Draft a status for Spring launch' }).click();
    const field = card(page, 'Spring launch').getByRole('textbox', { name: 'Add a status for Spring launch' });
    await expect(field).toHaveValue('Pricing copy is in review; checklist next.');
    await expect(field).toBeFocused();
    await field.press('Enter');
    await expect(card(page, 'Spring launch').getByRole('button', { name: 'Pricing copy is in review; checklist next.' })).toBeVisible();
  });
});

test.describe('⌘K', () => {
  test('a plain-language command previews its changes, then applies them as one undo step', async ({ page }) => {
    const bridge = await setup(page, boardOf([launch(), mobile()]), ready);
    bridge.aiAnswers.push({ ops: [{ op: 'plan', ref: 'p1/i1', plan: 'tomorrow' }, { op: 'done', ref: 'p2/m1' }, { op: 'done', ref: 'p9/x' }] });
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox').fill('push pricing to tomorrow and finish the crash');
    await expect(page.getByRole('option', { name: /^Do it:/ })).toBeVisible();
    await page.keyboard.press('Enter');

    const changes = page.getByRole('list', { name: 'Changes' });
    await expect(changes.getByRole('listitem')).toHaveText(['Do tomorrow: Finalize pricing page copy', 'Check off: Fix the crash on cold start']);
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('combobox')).toBeHidden();
    await expect(card(page, 'Mobile app').getByRole('checkbox', { name: 'Fix the crash on cold start' })).toBeChecked();
    await toast(page, 'Made 2 changes').getByRole('button', { name: 'Undo' }).click();
    await expect(card(page, 'Mobile app').getByRole('checkbox', { name: 'Fix the crash on cold start' })).not.toBeChecked();
  });

  test('Esc backs out of a preview without changing anything', async ({ page }) => {
    const bridge = await setup(page, boardOf([launch()]), ready);
    bridge.aiAnswers.push({ ops: [{ op: 'done', ref: 'p1/i1' }] });
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox').fill('finish the pricing copy');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: 'Changes' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('list', { name: 'Changes' })).toBeHidden();
    await expect(page.getByRole('combobox')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card(page, 'Spring launch').getByRole('checkbox', { name: 'Finalize pricing page copy' })).not.toBeChecked();
  });
});

test.describe('week wrap-up', () => {
  test('lists what got done by project, with an AI recap on request', async ({ page }) => {
    const done = item('d1', 'Lock the launch date', { done: true, doneAt: new Date(at(8, 0, 1)).toISOString() });
    const bridge = await setup(page, boardOf([launch({ items: [done] })]), ready);
    bridge.aiAnswers.push({ summary: 'Launch date is locked.' });
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox').fill('week wrap');
    await page.keyboard.press('Enter');
    const dialog = sheet(page, 'Week of Nov 30');
    await expect(dialog.getByText('1 done')).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveText(['Lock the launch date']);
    await dialog.getByRole('button', { name: 'Write a recap' }).click();
    await expect(dialog.getByText('Launch date is locked.')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });
});

test.describe('meeting keywords', () => {
  test('a card’s keywords match its meetings', async ({ page }) => {
    await setup(page, withCalendar(boardOf([launch()]), [meeting('e1', 'Bluebird sync', at(15), at(15, 30), { attendees: 1 })]));
    await card(page, 'Spring launch').getByRole('button', { name: 'More for Spring launch' }).click();
    await page.getByRole('menuitem', { name: 'Meeting keywords…' }).click();
    const dialog = sheet(page, 'Meetings for Spring launch');
    await expect(dialog.getByText('No meetings through the next workday match yet.')).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Add a keyword' }).fill('bluebird');
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('listitem').filter({ hasText: 'Bluebird sync' })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(card(page, 'Spring launch').locator('[data-card-meeting]')).toContainText('Bluebird sync · Today 3:00 PM');
  });
});

test.describe('settings', () => {
  test('turning AI off removes its entry points', async ({ page }) => {
    await setup(page, boardOf([launch()]), ready);
    await expect(page.getByRole('button', { name: 'Capture with AI' })).toBeVisible();
    await openSettings(page, 'assist');
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('checkbox', { name: /^AI capture/ }).uncheck();
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Capture with AI' })).toHaveCount(0);
    await card(page, 'Spring launch').hover();
    await expect(page.getByRole('button', { name: 'Draft a status for Spring launch' })).toHaveCount(0);
  });
});
