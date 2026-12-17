import type { Page } from '@playwright/test';
import type { Project } from '../src/logic/schema';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { FakeBridge, type FakeBridgeOptions } from './bridge';
import { installChat, type FakeCommitment } from './chatBridge';
import { installDraft } from './draftBridge';
import { expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';

/**
 * §18.6 Draft my update on a linked card (D-176), against the fake bridge's `/assist/status-draft`. The draft is only
 * ever text in the card until the user saves it, and posting still goes through the send arrow's confirm. All data is
 * made up; nothing here reaches a real bridge, model, or tracker.
 */

const TRACKER = { name: 'Work tracker', label: 'WT', autoPost: false as const };
// The clock is Wed Dec 2, 9:30 AM Pacific. WT #2062's newest update (an import) is Dec 1, 10:00 AM Pacific.
const DONE_TODAY = '2026-12-02T16:00:00.000Z';
const DONE_LAST_WEEK = '2026-11-25T18:00:00.000Z';
const DRAFT = 'Payment form is live and the two layout bugs are fixed. Next is the accessibility pass by Fri, then the 10% rollout.';
const SECOND = 'Shipped the payment form and fixed both layout bugs; accessibility pass by Fri.';

const checkout = (over: Partial<Project> = {}) =>
  project(
    'p1',
    'Checkout',
    [
      item('i1', 'Ship the payment form', { done: true, doneAt: DONE_TODAY }),
      item('i2', 'Fix two layout bugs · https://chat.example.com/archives/C0000/p1111', { done: true, doneAt: DONE_TODAY }),
      item('i3', 'Write the kickoff notes', { done: true, doneAt: DONE_LAST_WEEK }),
      item('i4', 'Accessibility pass', { due: '2026-12-04' }),
    ],
    {
      tracker: {
        id: 2062,
        orgId: 7,
        url: 'https://tracker.example.com/items/2062',
        cached: { name: 'Checkout redesign', status: 'on_track', statusLabel: 'On Track', dri: null, shipDate: null, latestUpdate: null, fetchedAt: '2026-11-20T12:00:00.000Z' },
      },
      ...over,
    },
  );

const resolved: FakeCommitment = {
  id: 'chat-done-1',
  text: 'Send the checkout copy to Lee',
  permalink: 'https://chat.example.com/archives/C0000/p2222',
  sentAt: '2026-12-01T20:00:00.000Z',
  source: 'sent',
  status: 'resolved',
  resolvedAt: '2026-12-02T16:30:00.000Z',
  resolvedPermalink: 'https://chat.example.com/archives/C0000/p3333',
  topics: ['Checkout'],
};

async function setup(page: Page, opts: { projects?: Project[]; bridge?: FakeBridgeOptions; draft?: Parameters<typeof installDraft>[1]; chat?: boolean; sync?: boolean } = {}) {
  const bridge = await FakeBridge.install(page, { paired: true, ai: 'ready', ...opts.bridge });
  const draft = installDraft(bridge, opts.draft);
  const chat = opts.chat ? installChat(bridge, { commitments: [resolved] }) : null;
  await openBoard(page, '');
  await importBoard(page, boardOf(opts.projects ?? [checkout()], { tracker: TRACKER, chat: Boolean(opts.chat) }));
  if (opts.sync === false) return { bridge, draft, chat };
  // The import from WT #2062 lands first, so "since the last update" has its anchor.
  await openSettings(page, 'tracker');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Sync now' }).click();
  await expect(settings.getByText(/Bridge: Connected · Synced just now/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(card(page).getByRole('button', { name: /^This week:/ })).toBeVisible();
  return { bridge, draft, chat };
}

const card = (page: Page, name = 'Checkout') => page.getByRole('article', { name });
const panel = (page: Page) => card(page).getByRole('region', { name: 'Draft update for Checkout' });
const field = (page: Page) => panel(page).getByRole('textbox', { name: 'Draft update for Checkout' });
const toast = (page: Page, text: string | RegExp) => page.getByRole('status').locator('> *', { hasText: text });

async function openDraft(page: Page) {
  await card(page).hover();
  await card(page).getByRole('button', { name: 'Draft my update for Checkout' }).click();
  await expect(panel(page)).toBeVisible();
}

test.describe('draft my update', () => {
  test('the draft appears editable, from what’s done since the last update, and saves only on Use as status', async ({ page }) => {
    const { bridge, draft } = await setup(page);
    draft.answers.push({ draft: DRAFT, chat: 0 });
    await openDraft(page);
    await expect(field(page)).toHaveValue(DRAFT);
    await expect(field(page)).toBeFocused();
    await expect(panel(page).getByText('From 2 items done since Dec 1')).toBeVisible();

    // Only this card's words, since the import, without links; next with its date.
    const [req] = draft.requests;
    expect(req).toMatchObject({ v: 1, title: 'Checkout', length: 'normal', today: '2026-12-02', since: '2026-12-01T18:00:00.000Z', chatIds: [] });
    expect(req!.lastUpdate).toMatch(/^This week: - Finished the payment form/);
    expect(req!.done).toEqual([
      { text: 'Ship the payment form', date: '2026-12-02' },
      { text: 'Fix two layout bugs', date: '2026-12-02' },
    ]);
    expect(req!.next).toEqual([{ text: 'Accessibility pass', date: '2026-12-04' }]);
    await expectNoSeriousA11yViolations(page);

    // Editable; nothing saved yet.
    await field(page).fill(`${DRAFT} Ship date holds.`);
    await expect(card(page).getByRole('button', { name: /^This week:/ })).toBeVisible();
    await panel(page).getByRole('button', { name: 'Use as status' }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(card(page).getByRole('button', { name: `${DRAFT} Ship date holds.` })).toBeVisible();
    expect(bridge.posts).toEqual([]);

    // Sending still asks first, with the exact text.
    await card(page).getByRole('button', { name: 'Post this status to WT #2062' }).click();
    const confirm = page.getByRole('dialog', { name: 'Post update to WT #2062?' });
    await expect(confirm).toContainText(`${DRAFT} Ship date holds.`);
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    expect(bridge.posts).toEqual([]);
    await card(page).getByRole('button', { name: 'Post this status to WT #2062' }).click();
    await page.getByRole('dialog', { name: 'Post update to WT #2062?' }).getByRole('button', { name: 'Post update' }).click();
    await expect(toast(page, 'Posted to WT #2062')).toBeVisible();
    expect(bridge.posts.map((p) => p.text)).toEqual([`${DRAFT} Ship date holds.`]);
  });

  test('Regenerate replaces the draft; Short asks again and is remembered; Enter saves', async ({ page }) => {
    const { draft } = await setup(page);
    draft.answers.push({ draft: DRAFT }, { draft: SECOND }, { draft: 'Payment form live; a11y pass by Fri.' });
    await openDraft(page);
    await expect(field(page)).toHaveValue(DRAFT);
    await field(page).fill('my edits');
    await panel(page).getByRole('button', { name: 'Regenerate' }).click();
    await expect(field(page)).toHaveValue(SECOND);
    expect(draft.requests.map((r) => r.length)).toEqual(['normal', 'normal']);

    await panel(page).getByRole('button', { name: 'Short' }).click();
    await expect(field(page)).toHaveValue('Payment form live; a11y pass by Fri.');
    await expect(panel(page).getByRole('button', { name: 'Short' })).toHaveAttribute('aria-pressed', 'true');
    expect(draft.requests.at(-1)!.length).toBe('short');
    expect(await page.evaluate(() => localStorage.getItem('project-board:draft-length'))).toBe('short');

    await field(page).press('Enter');
    await expect(panel(page)).toHaveCount(0);
    await expect(card(page).getByRole('button', { name: 'Payment form live; a11y pass by Fri.' })).toBeVisible();
  });

  test('Discard and Esc drop the draft and leave the status as it was', async ({ page }) => {
    const { bridge, draft } = await setup(page);
    draft.answers.push({ draft: DRAFT }, { draft: SECOND });
    await openDraft(page);
    await expect(field(page)).toHaveValue(DRAFT);
    await panel(page).getByRole('button', { name: 'Discard' }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(card(page).getByRole('button', { name: /^This week:/ })).toBeVisible();

    await openDraft(page);
    await expect(field(page)).toHaveValue(SECOND);
    await field(page).press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(card(page).getByRole('button', { name: /^This week:/ })).toBeVisible();
    expect(bridge.posts).toEqual([]);
  });

  test('with Chat to-dos on, resolved ones for this card go by id, and the line says so', async ({ page }) => {
    const open = item('i5', 'Send the checkout copy to Lee');
    const { draft } = await setup(page, { chat: true, projects: [checkout({ items: [...checkout().items, open] })] });
    // The chat read has landed once the card asks to check off the to-do it resolved (§18.9).
    await expect(card(page).getByText('Looks done — Send the checkout copy to Lee')).toBeVisible();
    draft.answers.push({ draft: DRAFT, chat: 1 });
    await openDraft(page);
    await expect(field(page)).toHaveValue(DRAFT);
    expect(draft.requests[0]!.chatIds).toEqual(['chat-done-1']);
    await expect(panel(page).getByText('From 2 items done and 1 done in chat since Dec 1')).toBeVisible();
  });

  test('a failure says why and leaves nothing open', async ({ page }) => {
    const { draft } = await setup(page);
    draft.answers.push({ status: 503, error: 'needs_network' });
    await card(page).hover();
    await card(page).getByRole('button', { name: 'Draft my update for Checkout' }).click();
    await expect(toast(page, 'Can’t reach the AI from this network. Connect to the office VPN, then try again.')).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
  });

  test('the card’s Draft suggestion opens the same inline draft; with no update yet it looks back 14 days', async ({ page }) => {
    const { draft } = await setup(page, { sync: false });
    draft.answers.push({ draft: DRAFT });
    await card(page).getByRole('group', { name: 'Suggestion: Draft a status from what got done' }).getByRole('button', { name: 'Draft' }).click();
    await expect(field(page)).toHaveValue(DRAFT);
    expect(draft.requests).toHaveLength(1);
    expect(draft.requests[0]).toMatchObject({ since: expect.stringMatching(/^2026-11-18T17:3\d/), lastUpdate: null });
    expect(draft.requests[0]!.done.map((d) => d.text)).toEqual(['Ship the payment form', 'Fix two layout bugs', 'Write the kickoff notes']);
  });

  test('unlinked cards and older bridges keep the plain status draft', async ({ page }) => {
    const { bridge } = await setup(page, { projects: [checkout(), project('p2', 'Mobile app', [item('m1', 'Fix the crash')])], draft: { supported: false } });
    await card(page).hover();
    await expect(card(page).getByRole('button', { name: 'Draft my update for Checkout' })).toHaveCount(0);
    await expect(card(page).getByRole('button', { name: 'Draft a status for Checkout' })).toBeVisible();
    await card(page, 'Mobile app').hover();
    await expect(card(page, 'Mobile app').getByRole('button', { name: 'Draft a status for Mobile app' })).toBeVisible();
    expect(bridge.log.some((l) => l.path === '/assist/status-draft')).toBe(false);
  });
});

test.describe('draft my update, dark', () => {
  test.use({ colorScheme: 'dark' });
  test('the panel passes axe in dark mode', async ({ page }) => {
    const { draft } = await setup(page);
    draft.answers.push({ draft: DRAFT });
    await openDraft(page);
    await expect(field(page)).toHaveValue(DRAFT);
    await expectNoSeriousA11yViolations(page);
  });
});
