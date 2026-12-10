import type { Page } from '@playwright/test';
import type { BoardData, Project } from '../src/logic/schema';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { FakeBridge, type FakeEvent } from './bridge';
import { CHAT_CONNECT_URL, installChat, type FakeChat, type FakeCommitment } from './chatBridge';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';

/** §18.9 chat to-dos against the fake bridge's chat endpoint. Every message, link, and name is made up. */

const at = (h: number, m = 0, day = 2) => new Date(`2026-12-0${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000-08:00`).toISOString();
const LINK = 'https://chat.example.com/archives/C0000/p1001';

const review: FakeEvent = {
  id: 'e1',
  title: 'Spring launch review',
  start: at(11),
  end: at(11, 45),
  allDay: false,
  attendees: 4,
  response: 'accepted',
  recurring: false,
};

const deck = (over: Partial<FakeCommitment> = {}): FakeCommitment => ({
  id: 'm-1',
  text: 'Send the pricing deck',
  permalink: LINK,
  sentAt: at(8, 0, 1),
  source: 'sent',
  eventId: 'e1',
  eventTitle: 'Spring launch review',
  eventStart: at(11),
  channelName: 'launch-team',
  confidence: 0.92,
  ...over,
});

const launch = (over: Partial<Project> = {}) => project('p1', 'Spring launch', [item('i1', 'Finalize pricing page copy')], over);
const mobile = () => project('p2', 'Mobile app', [item('m1', 'Fix the crash on cold start')]);

function board(chat = true): BoardData {
  return { ...boardOf([launch(), mobile()], { chat }), calendar: { events: [review], fetchedAt: at(9) } };
}

async function setup(page: Page, data: BoardData, chatOpts: Parameters<typeof installChat>[1] | null = {}) {
  const bridge = await FakeBridge.install(page, { paired: true });
  const chat = chatOpts ? installChat(bridge, chatOpts) : null;
  await openBoard(page, '');
  await importBoard(page, data);
  return { bridge, chat };
}

const card = (page: Page, name: string) => page.getByRole('article', { name });
const settingsDialog = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const chatToggle = (page: Page) => settingsDialog(page).getByRole('checkbox', { name: /^Chat to-dos/ });
const chatRow = (page: Page, cardName = 'Spring launch') => card(page, cardName).getByRole('group', { name: /^Suggestion: From chat:/ });
const toast = (page: Page, text: string | RegExp) => page.getByRole('status').locator('> *', { hasText: text });
const reads = (chat: FakeChat | null) => chat?.reads.length ?? 0;

test.describe('chat to-dos', () => {
  test('off by default: no reads until it’s turned on in Settings', async ({ page }) => {
    const { bridge, chat } = await setup(page, board(false), { commitments: [deck()] });
    await expect.poll(() => bridge.log.filter((l) => l.path === '/health').length).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    expect(bridge.log.filter((l) => l.path.startsWith('/chat'))).toEqual([]);
    await expect(page.getByRole('group', { name: /^Suggestion: From chat:/ })).toHaveCount(0);

    await openSettings(page);
    await expect(chatToggle(page)).toBeEnabled();
    await expect(chatToggle(page)).not.toBeChecked();
    await expectNoSeriousA11yViolations(page);
    await chatToggle(page).check();
    await expect.poll(() => reads(chat)).toBe(1);
    // It asks for the last 14 days, by the contract.
    // The installed clock keeps running, so allow the seconds the test took.
    const since = Date.parse(chat!.reads[0]!) - (Date.parse(at(9, 30)) - 14 * 86_400_000);
    expect(since).toBeGreaterThanOrEqual(0);
    expect(since).toBeLessThan(60_000);
    await expect(chatToggle(page)).toHaveAccessibleName(/Synced just now/);
    await page.keyboard.press('Escape');
    await expect(chatRow(page)).toBeVisible();
  });

  test('a bridge without chat: the switch is disabled with the reason, and nothing is read', async ({ page }) => {
    const { bridge } = await setup(page, board(false), null);
    await expect.poll(() => bridge.log.filter((l) => l.path === '/health').length).toBeGreaterThan(0);
    await openSettings(page);
    await expect(chatToggle(page)).toBeDisabled();
    await expect(chatToggle(page)).toHaveAccessibleName(/This bridge doesn’t offer chat to-dos yet/);
    await expectNoSeriousA11yViolations(page);
    expect(bridge.log.filter((l) => l.path.startsWith('/chat'))).toEqual([]);
  });

  test('a commitment becomes a quiet suggestion; Add puts a dated item with its link in the matched card', async ({ page }) => {
    await setup(page, board(), { commitments: [deck()] });
    const row = chatRow(page);
    await expect(row).toHaveAccessibleName('Suggestion: From chat: Send the pricing deck');
    await expect(row).toContainText(/before Spring launch review, Today\s11:00\sAM/);
    // It takes the card's one slot ahead of prep for the same meeting, and nothing shows anywhere else.
    await expect(page.getByRole('group', { name: /^Suggestion:/ })).toHaveCount(1);
    await expectNoSeriousA11yViolations(page);

    await row.getByRole('button', { name: 'Add' }).click();
    await expect(row).toHaveCount(0);
    const added = card(page, 'Spring launch').locator('[data-item-id]', { has: page.locator('textarea', { hasText: `Send the pricing deck · ${LINK}` }) });
    await expect(added).toHaveCount(1);
    await expect(added.getByText('Do today', { exact: true })).toBeVisible();
    await expect(card(page, 'Mobile app').locator('textarea', { hasText: LINK })).toHaveCount(0);

    await toast(page, 'Added “Send the pricing deck”').getByRole('button', { name: 'Undo' }).click();
    await expect(added).toHaveCount(0);
    await expect(row).toBeVisible();
  });

  test('a due date without a meeting dates the item that day', async ({ page }) => {
    await setup(page, board(), { commitments: [deck({ eventId: null, eventTitle: null, eventStart: null, due: '2026-12-03', text: 'Spring launch FAQ for support' })] });
    const row = chatRow(page);
    await expect(row).toContainText(/Due\stomorrow/);
    await row.getByRole('button', { name: 'Add' }).click();
    const added = card(page, 'Spring launch').locator('[data-item-id]', { has: page.locator('textarea', { hasText: 'Spring launch FAQ for support' }) });
    await expect(added.getByText('Do tmrw', { exact: true })).toBeVisible();
  });

  test('dismiss stays dismissed across a reload, while the bridge still returns it', async ({ page }) => {
    const { chat } = await setup(page, board(), { commitments: [deck()] });
    const row = chatRow(page);
    await row.hover();
    await row.getByRole('button', { name: 'Dismiss suggestion' }).click();
    await expect(row).toHaveCount(0);
    await page.waitForTimeout(800); // the debounced save (D-69)
    const before = reads(chat);
    await page.reload();
    await expect(card(page, 'Spring launch')).toBeVisible();
    await expect.poll(() => reads(chat)).toBeGreaterThan(before);
    await page.waitForTimeout(300);
    await expect(page.getByRole('group', { name: /^Suggestion: From chat:/ })).toHaveCount(0);
  });

  test('Open message opens the https link in a new tab, without the opener or referrer', async ({ page }) => {
    await setup(page, board(), { commitments: [deck(), deck({ id: 'm-2', text: 'Plain http link', permalink: 'http://chat.example.com/x' })] });
    const link = chatRow(page).getByRole('link', { name: /^Open message/ });
    await expect(link).toHaveAttribute('href', LINK);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    // A non-https link is dropped by the parser, so it never reaches the page.
    await expect(page.getByText('Plain http link')).toHaveCount(0);
  });

  test('“Don’t suggest this kind” turns chat suggestions off, and Settings turns them back on', async ({ page }) => {
    await setup(page, board(), { commitments: [deck()] });
    const row = chatRow(page);
    await row.hover();
    await row.getByRole('button', { name: 'Suggestion options' }).click();
    await page.getByRole('menuitem', { name: 'Don’t suggest this kind' }).click();
    await expect(row).toHaveCount(0);
    // The prep suggestion for the same meeting takes the slot back.
    await expect(card(page, 'Spring launch').getByRole('group', { name: 'Suggestion: Prep for Spring launch review' })).toBeVisible();

    await openSettings(page);
    const kind = settingsDialog(page).getByRole('checkbox', { name: 'To-dos from chat' });
    await expect(kind).not.toBeChecked();
    await kind.check();
    await page.keyboard.press('Escape');
    await expect(row).toBeVisible();
  });

  test('a commitment no card matches waits in the rail, and Add asks which card', async ({ page }) => {
    await setup(page, board(), { commitments: [deck({ eventId: null, eventTitle: null, eventStart: null, source: 'reacted', text: 'Book the team offsite venue' })] });
    const rail = page.getByRole('complementary');
    await rail.getByRole('button', { name: 'Suggestions · 1' }).click();
    await expect(rail.getByText('From chat: Book the team offsite venue')).toBeVisible();
    await expect(rail.getByRole('link', { name: /^Open message/ })).toHaveAttribute('href', LINK);
    await rail.getByRole('button', { name: 'Add to…' }).click();
    await expectNoSeriousA11yViolations(page);
    await page.getByRole('menuitem', { name: 'Mobile app' }).click();
    await expect(card(page, 'Mobile app').locator('textarea', { hasText: 'Book the team offsite venue' })).toHaveCount(1);
    await expect(rail.getByRole('button', { name: /^Suggestions/ })).toHaveCount(0);
  });

  test('a bridge that needs chat access links to the page that grants it', async ({ page }) => {
    await setup(page, board(), { capability: 'needs_connect' });
    await openSettings(page);
    await expect(settingsDialog(page).getByText('Needs chat access, one time.')).toBeVisible();
    await expect(settingsDialog(page).getByRole('link', { name: 'Connect chat' })).toHaveAttribute('href', CHAT_CONNECT_URL);
  });
});
