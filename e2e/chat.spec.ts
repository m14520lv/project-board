import type { Page } from '@playwright/test';
import type { BoardData, Project } from '../src/logic/schema';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { FakeBridge, type FakeEvent } from './bridge';
import { CHAT_CONNECT_URL, installChat, type FakeChat, type FakeCommitment } from './chatBridge';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';

/** §18.9 chat to-dos against the fake bridge's chat endpoint. Every message, link, and name is made up. */

const at = (h: number, m = 0, day = 2) => new Date(`2026-12-0${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000-08:00`).toISOString();
const LINK = 'https://chat.example.com/archives/C0000/p1001';
const DONE_LINK = 'https://chat.example.com/archives/D0000/p1002';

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

async function setup(page: Page, data: BoardData, chatOpts: Parameters<typeof installChat>[1] | null = {}, network: FakeBridge['network'] = null) {
  const bridge = await FakeBridge.install(page, { paired: true });
  bridge.network = network;
  const chat = chatOpts ? installChat(bridge, chatOpts) : null;
  await openBoard(page, '');
  await importBoard(page, data);
  return { bridge, chat };
}

const card = (page: Page, name: string) => page.getByRole('article', { name });
const settingsDialog = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const chatToggle = (page: Page) => settingsDialog(page).getByRole('checkbox', { name: /^Chat to-dos/ });
const chatRow = (page: Page, cardName = 'Spring launch', text = 'Send the pricing deck') => card(page, cardName).getByRole('group', { name: `Suggestion: ${text}` });
const chatRows = (page: Page) => page.locator('[data-suggestion="chat"]');
const toast = (page: Page, text: string | RegExp) => page.getByRole('status').locator('> *', { hasText: text });
const reads = (chat: FakeChat | null) => chat?.reads.length ?? 0;

test.describe('chat to-dos', () => {
  test('off by default: no reads until it’s turned on in Settings', async ({ page }) => {
    const { bridge, chat } = await setup(page, board(false), { commitments: [deck()] });
    await expect.poll(() => bridge.log.filter((l) => l.path === '/health').length).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    expect(bridge.log.filter((l) => l.path.startsWith('/chat'))).toEqual([]);
    await expect(chatRows(page)).toHaveCount(0);

    await openSettings(page, 'assist');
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
    await expect(chatToggle(page)).toHaveAccessibleName(/Checked Slack just now/);
    await page.keyboard.press('Escape');
    await expect(chatRow(page)).toBeVisible();
  });

  test('a bridge without chat: the switch is disabled with the reason, and nothing is read', async ({ page }) => {
    const { bridge } = await setup(page, board(false), null);
    await expect.poll(() => bridge.log.filter((l) => l.path === '/health').length).toBeGreaterThan(0);
    await openSettings(page, 'assist');
    await expect(chatToggle(page)).toBeDisabled();
    await expect(chatToggle(page)).toHaveAccessibleName(/This bridge doesn’t offer chat to-dos yet/);
    await expectNoSeriousA11yViolations(page);
    expect(bridge.log.filter((l) => l.path.startsWith('/chat'))).toEqual([]);
  });

  test('a commitment becomes a quiet suggestion; Add puts a dated item with its link in the matched card', async ({ page }) => {
    await setup(page, board(), { commitments: [deck()] });
    const row = chatRow(page);
    await expect(row).toBeVisible();
    // The bridge names the service; the link says where the message is.
    await expect(row.getByRole('link', { name: /^From Slack message in #launch-team/ })).toHaveAttribute('href', LINK);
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
    await setup(page, board(), { commitments: [deck({ eventId: null, eventTitle: null, eventStart: null, due: '2026-12-03', text: 'Update the Spring launch FAQ for support' })] });
    const row = chatRow(page, 'Spring launch', 'Update the Spring launch FAQ for support');
    await expect(row).toContainText(/Due\stomorrow/);
    await row.getByRole('button', { name: 'Add' }).click();
    const added = card(page, 'Spring launch').locator('[data-item-id]', { has: page.locator('textarea', { hasText: 'Update the Spring launch FAQ for support' }) });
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
    await expect(chatRows(page)).toHaveCount(0);
  });

  test('the source link opens the https link in a new tab, without the opener or referrer', async ({ page }) => {
    await setup(page, board(), { commitments: [deck(), deck({ id: 'm-2', text: 'Plain http link', permalink: 'http://chat.example.com/x' })] });
    const link = chatRow(page).getByRole('link', { name: /^From Slack message/ });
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

    await openSettings(page, 'assist');
    const kind = settingsDialog(page).getByRole('checkbox', { name: 'To-dos from chat' });
    await expect(kind).not.toBeChecked();
    await kind.check();
    await page.keyboard.press('Escape');
    await expect(row).toBeVisible();
  });

  test('a commitment no card matches waits in the rail, and Add asks which card', async ({ page }) => {
    await setup(page, board(), { commitments: [deck({ eventId: null, eventTitle: null, eventStart: null, channelName: null, source: 'reacted', text: 'Book the team offsite venue' })] });
    const rail = page.getByRole('complementary');
    await rail.getByRole('button', { name: 'Suggestions · 1' }).click();
    await expect(rail.getByText('Book the team offsite venue')).toBeVisible();
    await expect(rail.getByRole('link', { name: /^From Slack message/ })).toHaveAttribute('href', LINK);
    // No card is likely, so there's no first guess.
    await expect(rail.getByRole('button', { name: /^Add to [^…]/ })).toHaveCount(0);
    await rail.getByRole('button', { name: 'Add to…' }).click();
    await expectNoSeriousA11yViolations(page);
    await page.getByRole('menuitem', { name: 'Mobile app' }).click();
    await expect(card(page, 'Mobile app').locator('textarea', { hasText: 'Book the team offsite venue' })).toHaveCount(1);
    await expect(rail.getByRole('button', { name: /^Suggestions/ })).toHaveCount(0);
  });

  test('a thread’s to-do reads on its own, names its source, and offers the likeliest card first', async ({ page }) => {
    const calc = project('p3', 'Calculator', [item('c1', 'Write the help page')]);
    const data = { ...boardOf([launch(), mobile(), calc], { chat: true }), calendar: { events: [review], fetchedAt: at(9) } };
    const text = 'Try the new pricing calculator and report whether discounts apply';
    await setup(page, data, {
      commitments: [deck({ eventId: null, eventTitle: null, eventStart: null, channelName: 'calc-beta', inThread: true, text, context: 'A thread about the calculator beta', topics: ['pricing calculator'] })],
    });
    const rail = page.getByRole('complementary');
    await rail.getByRole('button', { name: 'Suggestions · 1' }).click();
    await expect(rail.getByText(text)).toBeVisible();
    await expect(rail.getByRole('link', { name: /^From Slack thread in #calc-beta/ })).toHaveAttribute('href', LINK);
    const first = rail.getByRole('button', { name: 'Add to Calculator' });
    await expect(first).toBeVisible();
    await expect(rail.getByRole('button', { name: 'Add to…' })).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await first.click();
    await expect(card(page, 'Calculator').locator('textarea', { hasText: `${text} · ${LINK}` })).toHaveCount(1);
    await expect(rail.getByRole('button', { name: /^Suggestions/ })).toHaveCount(0);
  });

  test('a to-do that a later message resolves disappears before it’s added', async ({ page }) => {
    const { chat } = await setup(page, board(), { commitments: [deck()] });
    await expect(chatRow(page)).toBeVisible();
    chat!.commitments = [deck({ status: 'resolved', resolvedPermalink: DONE_LINK, resolvedAt: at(9) })];
    const before = reads(chat);
    // The next read rides on the 10-minute /health check while the page is visible.
    await page.clock.fastForward(10 * 60_000 + 1000);
    await expect.poll(() => reads(chat)).toBeGreaterThan(before);
    await expect(chatRows(page)).toHaveCount(0);
    // Nothing was added or checked off on its own.
    await expect(card(page, 'Spring launch').locator('textarea', { hasText: LINK })).toHaveCount(0);
  });

  test('“Looks done” on an item already on a card: Mark done checks it off, with Undo; nothing happens without the click', async ({ page }) => {
    const added = item('i2', `Send the pricing deck · ${LINK}`);
    const data = { ...boardOf([launch({ items: [item('i1', 'Finalize pricing page copy'), added] }), mobile()], { chat: true }), calendar: { events: [review], fetchedAt: at(9) } };
    await setup(page, data, { commitments: [deck({ status: 'resolved', resolvedPermalink: DONE_LINK, resolvedAt: at(9) })] });
    const row = chatRow(page, 'Spring launch', 'Looks done — Send the pricing deck');
    await expect(row).toBeVisible();
    await expect(row.getByRole('link', { name: /^You said so in Slack/ })).toHaveAttribute('href', DONE_LINK);
    const box = card(page, 'Spring launch').getByRole('checkbox', { name: /^Send the pricing deck/ });
    await expect(box).not.toBeChecked();
    await expectNoSeriousA11yViolations(page);

    await row.getByRole('button', { name: 'Mark done' }).click();
    await expect(row).toHaveCount(0);
    await expect(box).toBeChecked();
    await toast(page, 'Checked off “Send the pricing deck”').getByRole('button', { name: 'Undo' }).click();
    await expect(box).not.toBeChecked();
    await expect(row).toBeVisible();
  });

  test('a bridge from before v2: the app asks again with v1 and still shows its to-dos', async ({ page }) => {
    const { chat } = await setup(page, board(), { commitments: [deck()], versions: [1] });
    await expect(chatRow(page).getByRole('link', { name: /^From chat message in #launch-team/ })).toBeVisible();
    expect(chat!.versionsAsked.slice(0, 2)).toEqual(['2', '1']);
    await expect.poll(() => chat!.versionsAsked.filter((v) => v === '2').length).toBe(1);
  });

  test('a bridge that needs chat access links to the page that grants it', async ({ page }) => {
    await setup(page, board(), { capability: 'needs_connect' });
    await openSettings(page, 'assist');
    await expect(settingsDialog(page).getByText('Needs chat access, one time.')).toBeVisible();
    await expect(settingsDialog(page).getByRole('link', { name: 'Connect chat' })).toHaveAttribute('href', CHAT_CONNECT_URL);
  });

  test('an unclear to-do shows my own words, and Add still takes the to-do, never the quote', async ({ page }) => {
    const vague = deck({ id: 'm-9', text: 'Try it out', sourceSnippet: 'will try it out', confidence: 0.4, vague: true, topics: ['Spring launch'], eventId: null, eventTitle: null, eventStart: null, channelName: null, permalink: `${LINK}9` });
    await setup(page, board(), { commitments: [vague] });
    const row = chatRow(page, 'Spring launch', 'Try it out');
    await expect(row).toBeVisible();
    await expect(row).toContainText('Unclear · “will try it out”');
    await expectNoSeriousA11yViolations(page);
    await row.getByRole('button', { name: 'Add' }).click();
    await expect(card(page, 'Spring launch').locator('textarea', { hasText: `Try it out · ${LINK}9` })).toHaveCount(1);
    await expect(page.locator('textarea', { hasText: 'will try it out' })).toHaveCount(0);
  });

  test.describe('Sync Slack now', () => {
    const syncButton = (page: Page) => settingsDialog(page).getByRole('button', { name: 'Sync Slack now' });

    test('checks at once, says so calmly, then shows what it found', async ({ page }) => {
      const { chat } = await setup(page, board(), { refreshAnswers: [{ kind: 'done', add: [deck()] }] });
      await openSettings(page, 'assist');
      await expect(syncButton(page)).toBeVisible();
      await expectNoSeriousA11yViolations(page);
      let release!: () => void;
      chat!.hold = new Promise((r) => (release = r));
      await syncButton(page).click();
      await expect(chatToggle(page)).toHaveAccessibleName(/Checking Slack…/);
      await expect(syncButton(page)).toBeDisabled();
      release();
      await expect(chatToggle(page)).toHaveAccessibleName(/Checked just now · 1 new/);
      await expect(syncButton(page)).toBeEnabled();
      expect(chat!.refreshes).toBe(1);
      // The status text stays gray, like every hint.
      const hint = settingsDialog(page).getByText('Checked just now · 1 new', { exact: true });
      const gray = await hint.evaluate((el) => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--text-3)';
        el.append(probe);
        const c = getComputedStyle(probe).color;
        probe.remove();
        return c;
      });
      expect(await hint.evaluate((el) => getComputedStyle(el).color)).toBe(gray);
      await expectNoSeriousA11yViolations(page);
      await page.keyboard.press('Escape');
      await expect(chatRow(page)).toBeVisible();
    });

    test('a long check: it asks again until it’s done, and says when nothing is new', async ({ page }) => {
      const { chat } = await setup(page, board(), { refreshAnswers: [{ kind: 'running' }, { kind: 'done' }] });
      await openSettings(page, 'assist');
      await syncButton(page).click();
      await expect(chatToggle(page)).toHaveAccessibleName(/Checked just now · nothing new/, { timeout: 15_000 });
      expect(chat!.refreshes).toBe(2);
    });

    test('says why it didn’t finish, in words, and offers it again', async ({ page }) => {
      const { chat } = await setup(page, board(), { refreshAnswers: [{ kind: 'error', status: 429, error: 'rate_limited' }, { kind: 'done', outcome: 'internal' }] });
      await openSettings(page, 'assist');
      await syncButton(page).click();
      await expect(chatToggle(page)).toHaveAccessibleName(/Slack asked to wait a moment\. It checks again on its own\./);
      await expect(syncButton(page)).toBeEnabled();
      await syncButton(page).click();
      await expect(chatToggle(page)).toHaveAccessibleName(/Couldn’t check Slack just now/);
      expect(chat!.refreshes).toBe(2);
    });

    test('off the company network it says so like the rest of Assist', async ({ page }) => {
      // Like a bridge that doesn't report reachability: the needs_network answer is what says it.
      await setup(page, board(), { refreshAnswers: [{ kind: 'error', status: 503, error: 'needs_network' }] }, { needs: ['tracker', 'ai', 'calendar', 'chat'], reachable: null });
      await openSettings(page, 'assist');
      await syncButton(page).click();
      await expect(chatToggle(page)).toHaveAccessibleName(/Needs your company network/);
    });

    test('an older bridge has no button', async ({ page }) => {
      const { chat } = await setup(page, board(), { refresh: false });
      await openSettings(page, 'assist');
      await expect(chatToggle(page)).toBeChecked();
      await expect(chatToggle(page)).toHaveAccessibleName(/Checked Slack/);
      await expect(syncButton(page)).toHaveCount(0);
      expect(chat!.refreshes).toBe(0);
    });

    test('a bridge that changed under it: a 404 hides the button', async ({ page }) => {
      const { chat } = await setup(page, board(), { refreshAnswers: [{ kind: 'error', status: 404, error: 'not_found' }] });
      await openSettings(page, 'assist');
      await syncButton(page).click();
      await expect(syncButton(page)).toHaveCount(0);
      expect(chat!.refreshes).toBe(1);
    });

    test('never on the demo board or in the tour', async ({ page }) => {
      await openBoard(page, '?demo=1');
      await openSettings(page, 'assist');
      await expect(syncButton(page)).toHaveCount(0);
    });
  });
});
