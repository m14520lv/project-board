import type { Locator, Page } from '@playwright/test';
import type { BoardData } from '../src/logic/schema';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { FakeBridge } from './bridge';
import { installChat, installChatPrivacy, type FakeChannel, type FakeCommitment } from './chatBridge';
import { expect, expectNoSeriousA11yViolations, FIXED_NOW, openBoard, test } from './fixtures';

/** §18.9 chat privacy (D-183): leaving conversations out, pausing, and what the last check read. All made up. */

const at = (h: number, m = 0) => new Date(`2026-12-01T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000-08:00`).toISOString();

const todo = (id: string, text: string, permalink: string, channelName: string | null): FakeCommitment => ({
  id,
  text,
  permalink,
  sentAt: at(8),
  source: 'sent',
  channelName,
  confidence: 0.92,
  status: 'open',
  topics: ['pricing'],
});

const deck = todo('m-1', 'Send the pricing deck', 'https://chat.example.com/archives/C0LAUNCH/p1001', 'launch-team');
const secret = todo('m-2', 'Share the pricing notes', 'https://chat.example.com/archives/C0SECRET/p1002', 'pricing-secret');
const dm = todo('m-3', 'Review the pricing copy', 'https://chat.example.com/archives/D0LEE/p1003', null);

const KNOWN: FakeChannel[] = [
  { id: 'C0LAUNCH', name: 'launch-team', private: false },
  { id: 'C0SECRET', name: 'pricing-secret', private: true },
  { id: 'C0ENGWEB', name: 'eng-web', private: null },
];

const tally = (conversations: number, messages: number) => ({ conversations, messages });
const AUDIT = {
  startedAt: '2026-12-02T17:20:00.000Z',
  finishedAt: '2026-12-02T17:21:00.000Z',
  outcome: 'ok',
  read: { channel: tally(2, 6), private: tally(0, 0), dm: tally(1, 2), group: tally(0, 0) },
  channels: ['eng-web', 'launch-team'],
  leftOut: tally(1, 4),
  toModel: 5,
  contextReads: 1,
};

const board = (): BoardData => boardOf([project('p1', 'Pricing', [item('i1', 'Finalize pricing page copy')])], { chat: true });

async function setup(page: Page, privacy: Parameters<typeof installChatPrivacy>[2] | null = {}) {
  const bridge = await FakeBridge.install(page, { paired: true });
  const chat = installChat(bridge, { commitments: [deck, secret, dm] });
  const clock = { now: () => FIXED_NOW.getTime() };
  const p = privacy ? installChatPrivacy(bridge, chat, { known: KNOWN, audit: AUDIT, ...privacy }, () => clock.now()) : null;
  await openBoard(page, '');
  clock.now = () => FIXED_NOW.getTime() + 60_000;
  await importBoard(page, board());
  return { bridge, chat, privacy: p };
}

const settingsDialog = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const chatToggle = (page: Page) => settingsDialog(page).getByRole('checkbox', { name: /^Chat to-dos/ });
const button = (page: Page, name: string | RegExp) => settingsDialog(page).getByRole('button', { name, exact: typeof name === 'string' });
const panel = (page: Page) => settingsDialog(page).getByRole('group', { name: 'Slack privacy' });
/** The board's "Suggestions · n" button: every proposed chat to-do counts. */
const suggestionCount = (page: Page) => page.getByRole('button', { name: /^Suggestions · \d+$/ });
const refreshes = (bridge: FakeBridge) => bridge.log.filter((l) => l.path === '/chat/refresh').length;

/** The color a gray hint resolves to here, to compare text against (§11's gray ramp). */
async function expectGray(el: Locator, token = '--text-3') {
  const want = await el.evaluate((node, t) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${t})`;
    node.append(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  }, token);
  expect(await el.evaluate((node) => getComputedStyle(node).color)).toBe(want);
}

/** Everything this page keeps: localStorage and every IndexedDB store, as text. */
async function storedText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const out: string[] = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })];
    for (const info of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open(info.name!);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      for (const store of Array.from(db.objectStoreNames)) {
        const all = await new Promise<unknown[]>((resolve, reject) => {
          const r = db.transaction(store).objectStore(store).getAll();
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
        out.push(JSON.stringify(all));
      }
      db.close();
    }
    return out.join('\n');
  });
}

test.describe('chat privacy', () => {
  test('leave out DMs and a channel: the bridge gets ids only, and their to-dos go at once', async ({ page }) => {
    const { privacy } = await setup(page);
    await expect(suggestionCount(page)).toHaveAccessibleName('Suggestions · 3');

    await openSettings(page, 'assist');
    await button(page, /^Privacy/).click();
    await expect(button(page, /^Privacy/)).toHaveAttribute('aria-expanded', 'true');
    await expect(panel(page).getByText(/^Reads all your conversations\./)).toBeVisible();
    await expect(panel(page).getByRole('checkbox', { name: /#eng-web/ })).toBeVisible();
    await expectNoSeriousA11yViolations(page);

    await panel(page).getByRole('checkbox', { name: /^Leave out DMs/ }).check();
    await expect.poll(() => privacy!.puts.length).toBe(1);
    expect(privacy!.puts[0]).toEqual({ excludeDms: true, excludeGroupDms: false, excludePrivate: false, channels: [] });
    await expect(panel(page).getByRole('status')).toHaveText('Saved. 1 to-do from there removed.');

    const search = panel(page).getByRole('searchbox', { name: 'Leave out channels' });
    await search.fill('pricing');
    await expect(panel(page).getByRole('checkbox')).toHaveCount(4);
    await expect(panel(page).getByRole('list', { name: 'Channels' }).getByRole('checkbox')).toHaveCount(1);
    await expect(panel(page).getByText('private', { exact: true })).toBeVisible();
    await panel(page).getByRole('checkbox', { name: /#pricing-secret/ }).check();
    await expect.poll(() => privacy!.puts.length).toBe(2);
    expect(privacy!.puts[1]).toEqual({ excludeDms: true, excludeGroupDms: false, excludePrivate: false, channels: ['C0SECRET'] });
    await expect(panel(page).getByText(/^Leaves out DMs and 1 channel\./)).toBeVisible();
    await search.fill('');
    await expect(panel(page).getByRole('list', { name: 'Channels' }).getByRole('checkbox')).toHaveCount(3);

    // Gray by default: the summary and the save note.
    await expectGray(panel(page).getByText(/^Leaves out DMs and 1 channel\./));
    await expectGray(panel(page).getByRole('status'));
    await expectNoSeriousA11yViolations(page);

    await page.keyboard.press('Escape');
    await expect(suggestionCount(page)).toHaveAccessibleName('Suggestions · 1');

    // Channel names live in the bridge and in this page's memory only.
    const stored = await storedText(page);
    expect(stored).not.toContain('pricing-secret');
    expect(stored).not.toContain('eng-web');
    expect(stored).not.toContain('C0SECRET');
  });

  test('a channel let back in is saved without it, and a failed save is undone in words', async ({ page }) => {
    const { bridge, privacy } = await setup(page, { channels: ['C0ENGWEB'] });
    await openSettings(page, 'assist');
    await button(page, /^Privacy/).click();
    const eng = panel(page).getByRole('checkbox', { name: /#eng-web/ });
    await expect(eng).toBeChecked();
    await eng.uncheck();
    await expect.poll(() => privacy!.puts.length).toBe(1);
    expect(privacy!.puts[0]).toMatchObject({ channels: [] });
    await expect(eng).not.toBeChecked();

    bridge.offline = true;
    // The failed save puts it back at once, so `check()` (which waits to see it checked) can't be used.
    await panel(page).getByRole('checkbox', { name: /^Leave out private channels/ }).click();
    await expect(panel(page).getByRole('status')).toHaveText('Couldn’t reach the bridge on your Mac. Try again.');
    await expect(panel(page).getByRole('checkbox', { name: /^Leave out private channels/ })).not.toBeChecked();
  });

  test('pause: a calm gray line with Resume, and nothing syncs until then', async ({ page }) => {
    const { bridge, privacy } = await setup(page);
    await openSettings(page, 'assist');
    const sync = button(page, 'Sync Slack now');
    await expect(sync).toBeEnabled();
    await button(page, /^Pause/).click();
    const choices = settingsDialog(page).getByRole('group', { name: 'Pause Slack to-dos' });
    await expect(choices.getByRole('button')).toHaveText(['For 1 hour', 'Until tomorrow', 'Until I turn it back on']);
    await expectNoSeriousA11yViolations(page);
    await choices.getByRole('button', { name: 'Until I turn it back on' }).click();

    await expect.poll(() => privacy!.pauses).toEqual(['indefinite']);
    await expect(chatToggle(page)).toHaveAccessibleName(/Paused until you turn it back on\./);
    await expectGray(settingsDialog(page).getByText('Paused until you turn it back on.', { exact: true }));
    await expect(sync).toBeDisabled();
    await expect(button(page, 'Resume')).toBeVisible();
    await sync.click({ force: true });
    await page.waitForTimeout(300);
    expect(refreshes(bridge)).toBe(0);
    await expectNoSeriousA11yViolations(page);

    await button(page, 'Resume').click();
    await expect.poll(() => privacy!.pauses).toEqual(['indefinite', 'resume']);
    await expect(chatToggle(page)).not.toHaveAccessibleName(/Paused/);
    await expect(sync).toBeEnabled();
    await expect(button(page, /^Pause/)).toBeVisible();
  });

  test('for 1 hour says until when, and a pause set on the Mac shows after a reload', async ({ page }) => {
    const { privacy } = await setup(page);
    await openSettings(page, 'assist');
    await button(page, /^Pause/).click();
    await settingsDialog(page).getByRole('button', { name: 'For 1 hour' }).click();
    await expect(chatToggle(page)).toHaveAccessibleName(/Paused until 10:31 AM\./);

    privacy!.pause = { until: '2026-12-03T08:00:00-08:00' };
    await page.reload();
    await openSettings(page, 'assist');
    await expect(chatToggle(page)).toHaveAccessibleName(/Paused until tomorrow, 8:00 AM\./);
    await expect(button(page, 'Sync Slack now')).toBeDisabled();
    await expect(button(page, 'Resume')).toBeVisible();
  });

  test('paused on the Mac meanwhile: Sync now says so instead of checking', async ({ page }) => {
    const { bridge, privacy } = await setup(page);
    await openSettings(page, 'assist');
    privacy!.pause = { until: null };
    await button(page, 'Sync Slack now').click();
    await expect(chatToggle(page)).toHaveAccessibleName(/Paused until you turn it back on\./);
    await expect(button(page, 'Sync Slack now')).toBeDisabled();
    expect(refreshes(bridge)).toBe(1);
  });

  test('what it read: counts per kind and channel names, never message text', async ({ page }) => {
    await setup(page);
    await openSettings(page, 'assist');
    await button(page, /^Privacy/).click();
    await button(page, /^What it read/).click();
    await expect(panel(page).getByText(/^Last check \d+m ago$/)).toBeVisible();
    await expect(panel(page).getByRole('listitem').filter({ hasText: /:/ })).toHaveText([
      'Channels: 6 messages in 2 conversations',
      'DMs: 2 messages in 1 conversation',
      'Left out: 4 messages in 1 conversation',
      'Sent to the AI: 5 messages, with 1 context read',
    ]);
    await expect(panel(page).getByText('Read in #eng-web, #launch-team')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });

  test('an older bridge has no Pause or Privacy, and the demo has neither', async ({ page }) => {
    await setup(page, null);
    await openSettings(page, 'assist');
    await expect(button(page, 'Sync Slack now')).toBeVisible();
    await expect(button(page, /^Pause/)).toHaveCount(0);
    await expect(button(page, /^Privacy/)).toHaveCount(0);

    await openBoard(page, '?demo=1');
    await openSettings(page, 'assist');
    await expect(button(page, /^Pause/)).toHaveCount(0);
    await expect(button(page, /^Privacy/)).toHaveCount(0);
  });
});

test.describe('chat privacy, dark', () => {
  test.use({ colorScheme: 'dark' });
  test('the open panels pass axe and stay gray in dark mode', async ({ page }) => {
    await setup(page, { pause: { until: null } });
    await openSettings(page, 'assist');
    await expect(chatToggle(page)).toHaveAccessibleName(/Paused until you turn it back on\./);
    await expectGray(settingsDialog(page).getByText('Paused until you turn it back on.', { exact: true }));
    await button(page, /^Privacy/).click();
    await button(page, /^What it read/).click();
    await expect(panel(page).getByText(/^Last check \d+m ago$/)).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });
});
