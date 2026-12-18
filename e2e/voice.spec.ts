import type { Page } from '@playwright/test';
import type { Project } from '../src/logic/schema';
import { boardOf, importBoard, item, openSettings, project } from './boards';
import { FakeBridge, type FakeBridgeOptions } from './bridge';
import { expect, expectNoSeriousA11yViolations, openBoard, settle, test } from './fixtures';
import { installVoice, MODEL_BYTES, type FakeVoice, type MacMessage } from './voiceBridge';
import { installUpdater, NEW } from './updateBridge';

/**
 * §20 voice, the page's side: Settings → Voice against the fake bridge's voice routes, `window.__pbVoice` with a
 * stand-in for the Mac app, the header's mic, card notes, and the one-time offer. The provider names are the fake
 * bridge's labels. Nothing here reaches a real bridge or service, and the page never sends a chat message itself.
 */

const TRACKER = { name: 'Work tracker', label: 'WT', autoPost: false as const };
const checkout = (over: Partial<Project> = {}) => project('p1', 'Checkout redesign', [item('i1', 'Ship the payment form')], over);
const pricing = () => project('p2', 'Pricing launch', [item('i2', 'Draft the pricing page')]);

type Options = { mac?: boolean | 'old'; bridge?: FakeBridgeOptions | false; voice?: Partial<Omit<FakeVoice, 'requests'>>; projects?: Project[]; init?: () => void };

/** A stand-in for the Mac app's web view: `window.projectBoardMac` and a message handler that records what it's told. */
async function stubMacApp(page: Page, voice: boolean) {
  await page.addInitScript((hasVoice) => {
    const sent: unknown[] = [];
    const w = window as unknown as Record<string, unknown>;
    w.macMessages = sent;
    w.projectBoardMac = hasVoice ? { version: '2.0.0', voice: true } : { version: '1.0.0' };
    w.webkit = { messageHandlers: { pbVoice: { postMessage: (m: unknown) => sent.push(JSON.parse(JSON.stringify(m))) } } };
  }, voice);
}

const macMessages = (page: Page) => page.evaluate(() => (window as unknown as { macMessages: MacMessage[] }).macMessages);

async function setup(page: Page, opts: Options = {}) {
  if (opts.mac) await stubMacApp(page, opts.mac === true);
  if (opts.init) await page.addInitScript(opts.init);
  const bridge = opts.bridge === false ? null : await FakeBridge.install(page, { paired: true, ...opts.bridge });
  const voice = bridge ? installVoice(bridge, opts.voice) : null;
  await openBoard(page, '');
  await importBoard(page, boardOf(opts.projects ?? [checkout(), pricing()], { tracker: TRACKER }));
  return { bridge, voice };
}

async function openVoice(page: Page) {
  await openSettings(page, 'voice', 'dock');
  const section = page.getByRole('dialog', { name: 'Settings' }).locator('[data-settings-section="voice"]');
  await expect(section.locator(':scope > h3')).not.toContainText('Checking…');
  if (await section.locator('[data-settings-section="cloud"]').count()) await section.getByRole('button', { name: 'Advanced voice' }).click();
  await section.scrollIntoViewIfNeeded();
  return section;
}

const toast = (page: Page, text: string | RegExp) => page.getByRole('status').locator('> *', { hasText: text });
const card = (page: Page, name: string) => page.getByRole('article', { name });

test.describe('Settings → Voice', () => {
  test('contract 2 updates through restart to contract 4, even with Voice folded', async ({page}) => {
    await stubMacApp(page, true);
    const bridge = await FakeBridge.install(page, { paired: true });
    const voice = installVoice(bridge);
    const updater = installUpdater(bridge);
    bridge.extensions.push({health: () => updater.commit === NEW.commit ? {contract:4, voice:true} : {contract:2, voice:false}});
    await openBoard(page, '');
    await openSettings(page, 'voice');
    const section = page.locator('[data-settings-section="voice"]');
    const toggle = section.locator(':scope > h3 button');
    await expect(toggle).toContainText('Update bridge');
    expect(voice.requests).toHaveLength(0);
    await section.getByRole('button',{name:'Update now'}).click();
    await expect(toggle).toContainText('Bridge updating');
    await toggle.click();
    await expect(toggle).toContainText('Bridge restarting');
    await expect(toggle).toContainText('Model download needed', {timeout:15000});
    await toggle.click();
    await section.getByRole('button',{name:/Download \(about/}).click();
    await expect(toggle).toContainText(/Downloading… \d\.\d of 3\.0 GB/);
    await section.getByRole('button',{name:'Pause'}).click();
    await expect(toggle).toContainText('Paused');
    await section.getByRole('button',{name:'Open Mac voice settings'}).click();
    expect(await macMessages(page)).toContainEqual({type:'settings'});
  });

  test('voice distinguishes offline, a malformed reply, and a recovered status', async ({page}) => {
    const {bridge} = await setup(page, {mac:true});
    bridge!.offline = true;
    await openSettings(page,'voice');
    const section = page.locator('[data-settings-section="voice"]');
    await expect(section).toContainText('Bridge offline');
    bridge!.offline = false;
    bridge!.extensions.unshift({handle: (_,url) => url.pathname === '/voice/status' ? {status:200,body:{}} : null});
    await section.getByRole('button',{name:'Try again'}).click();
    await expect(section).toContainText('Status unavailable');
    bridge!.extensions.shift();
    await section.getByRole('button',{name:'Try again'}).click();
    await expect(section).toContainText('Model download needed');
  });

  test('a plain browser explains voice lives in the Mac app, with no key field anywhere', async ({ page }) => {
    const { voice } = await setup(page);
    const section = await openVoice(page);
    await expect(section.getByRole('heading', { name: 'Voice' })).toBeVisible();
    await expect(section).toContainText('Voice needs the Project Board Mac app');
    // One download path (D-175): where Basics offers the app (a Mac user agent), the section points there instead.
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect(settings.getByRole('link', { name: 'Get the Mac app' })).toHaveCount(1);
    if (await settings.locator('[data-mac-app-download]').count()) await expect(section).toContainText('Get it under Use it as a Mac app.');
    await expect(section.locator('input')).toHaveCount(0);
    expect(voice!.requests).toEqual([]);
  });

  test('with the Basics offer dismissed, the section links the app itself', async ({ page }) => {
    await setup(page, { init: () => localStorage.setItem('project-board:dock-nudge-dismissed', '1') });
    const section = await openVoice(page);
    await expect(section.getByRole('link', { name: 'Get the Mac app' })).toHaveAttribute('href', /\/releases\/latest$/);
  });

  test('an older Mac app is asked to update', async ({ page }) => {
    await setup(page, { mac: 'old' });
    const section = await openVoice(page);
    await expect(section).toContainText('Voice needs the latest Project Board Mac app.');
    await expect(section.getByRole('link', { name: 'Get the latest Mac app' })).toHaveAttribute('href', /\/releases\/latest$/);
  });

  test('the accurate model downloads with progress, pauses, resumes, and is removed after a confirm', async ({ page }) => {
    const { voice } = await setup(page, { mac: true, voice: { step: 600_000_000 } });
    const section = await openVoice(page);
    const model = section.locator('[data-accurate]');
    await expect(model).toContainText('Scribe model');
    await expect(model).toContainText('Not installed');
    await model.getByRole('button', { name: 'Download (about 3 GB)' }).click();

    const bar = model.getByRole('progressbar', { name: 'Scribe model download' });
    await expect(bar).toBeVisible();
    await expect(model).toContainText(/Downloading… \d\.\d of 3\.0 GB/);
    await expect.poll(async () => Number(await bar.getAttribute('aria-valuenow'))).toBeGreaterThan(0);

    await model.getByRole('button', { name: 'Pause' }).click();
    await expect(model).toHaveAttribute('data-accurate', 'paused');
    await expect(model).toContainText(/Paused · \d\.\d of 3\.0 GB/);
    await model.getByRole('button', { name: 'Resume' }).click();
    await expect(model).toHaveAttribute('data-accurate', 'ready', { timeout: 15_000 });
    await expect(model).toContainText('Ready');

    await model.getByRole('button', { name: 'Remove' }).click();
    await model.getByRole('button', { name: 'Remove model' }).click();
    await expect(model).toHaveAttribute('data-accurate', 'not_installed');
    const calls = voice!.requests.filter((r) => r.method !== 'GET').map((r) => `${r.method} ${r.path}`);
    expect(calls).toEqual(['POST /voice/model/download', 'POST /voice/model/pause', 'POST /voice/model/download', 'DELETE /voice/model']);
  });

  test('preparation and verification do not show stale bytes or prompt for a pending key', async ({ page }) => {
    const { voice } = await setup(page, {
      mac: true,
      voice: {
        step: 0,
        accurate: { state: 'downloading', phase: 'runtime', progress: { bytes: 0, total: MODEL_BYTES }, loaded: false },
        cloud: { connected: false, pending: true, wordsUsed: 0, wordLimit: 500_000, resetsAt: null },
      },
    });
    const section = await openVoice(page);
    const model = section.locator('[data-accurate]');
    await expect(model).toContainText('Preparing the accurate model');
    await expect(model.getByRole('progressbar')).toHaveCount(0);
    await expect(section).toContainText('Checking key');
    await expect(section).not.toContainText('Add your key');
    voice!.accurate.phase = 'verify';
    await expect(model).toContainText('Verifying the accurate model');
    await expect(model.getByRole('progressbar')).toHaveCount(0);
    voice!.accurate = { state: 'ready', loaded: false };
    await expect(model).toContainText('Ready');
    voice!.cloud.pending = false;
    await expect(section).toContainText('Add your key');
  });

  test('a download can be cancelled', async ({ page }) => {
    const { voice } = await setup(page, { mac: true, voice: { step: 1, accurate: { state: 'downloading', progress: { bytes: 1_200_000_000, total: MODEL_BYTES }, loaded: false } } });
    const model = (await openVoice(page)).locator('[data-accurate]');
    await expect(model).toContainText('Downloading… 1.2 of 3.0 GB');
    await model.getByRole('button', { name: 'Cancel' }).click();
    await expect(model).toHaveAttribute('data-accurate', 'not_installed');
    expect(voice!.requests.some((r) => r.method === 'DELETE' && r.path === '/voice/model')).toBe(true);
  });

  test('ready from another app, an error with Try again, and an Intel Mac', async ({ page }) => {
    const { voice } = await setup(page, { mac: true, voice: { accurate: { state: 'ready', source: 'shared', loaded: true }, labels: { speechify: 'Parrot', accurate: 'Scribe', sharedSource: 'Notes app' } } });
    const section = await openVoice(page);
    const model = section.locator('[data-accurate]');
    await expect(model).toContainText('Ready · Using Notes app’s copy');
    await expect(model.getByRole('button', { name: 'Remove' })).toHaveCount(0);

    voice!.accurate = { state: 'error', loaded: false, error: 'disk_space' };
    await page.keyboard.press('Escape');
    await openVoice(page);
    await expect(model).toContainText('Not enough free space (about 3 GB). Free some up, then try again.');
    await expect(model).not.toContainText('disk_space');
    await expect(model.locator('svg').first()).toBeVisible();
    await model.getByRole('button', { name: 'Try again' }).click();
    await expect(model).toHaveAttribute('data-accurate', 'downloading');

    voice!.accurate = { state: 'unsupported', loaded: false };
    await page.keyboard.press('Escape');
    await openVoice(page);
    await expect(model).toContainText('Needs an Apple Silicon Mac');
    await expect(model.getByRole('button')).toHaveCount(0);
  });

  test('cloud live, not connected: own key, steps, Create account, and Add your key opens the Mac app', async ({ page }) => {
    await setup(page, { mac: true });
    const section = await openVoice(page);
    const cloud = section.locator('[data-cloud]');
    await expect(cloud).toHaveAttribute('data-cloud', 'off');
    await expect(cloud).toContainText('Parrot cloud live');
    await expect(cloud).toContainText('each person uses their own key');
    await expect(cloud.getByRole('listitem')).toHaveCount(3);
    await expect(cloud.getByRole('link', { name: 'Create account' })).toHaveAttribute('href', 'https://parrot.example/signup');
    await expect(section.getByRole('radio', { name: /Parrot cloud live/ })).toBeDisabled();
    await expect(section.getByRole('radio', { name: /On this Mac/ })).toBeChecked();

    await cloud.getByRole('button', { name: 'Add your key' }).click();
    expect(await macMessages(page)).toContainEqual({ type: 'add-speechify-key' });
    // The website never takes a key: no text or password field anywhere in the section.
    await expect(section.locator('input[type="password"], input[type="text"], input:not([type]), textarea')).toHaveCount(0);

    // Without the app's message handler, Add your key opens the bridge's voice setup page, key step first.
    const opened = await page.evaluate(() => {
      const w = window as unknown as { webkit: { messageHandlers: Record<string, unknown> }; opened: string[] };
      w.opened = [];
      delete w.webkit.messageHandlers.pbVoice;
      window.open = (url?: string | URL) => (w.opened.push(String(url)), null);
      return w.opened;
    });
    expect(opened).toEqual([]);
    await cloud.getByRole('button', { name: 'Add your key' }).click();
    const urls = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
    expect(urls).toHaveLength(1);
    expect(new URL(urls[0]!).pathname + new URL(urls[0]!).search).toBe('/setup?step=speechify');
  });

  test('cloud live: the sign-up link comes only from the bridge, and a key problem is told in words', async ({ page }) => {
    await setup(page, { mac: true, voice: { labels: { speechify: 'Parrot', accurate: 'Scribe' }, cloud: { connected: false, wordsUsed: 0, wordLimit: 500_000, resetsAt: null, error: 'invalid_key' } } });
    const section = await openVoice(page);
    const cloud = section.locator('[data-cloud]');
    await expect(cloud.getByRole('button', { name: 'Add your key' })).toBeVisible();
    await expect(cloud.getByRole('link', { name: 'Create account' })).toHaveCount(0);
    await expect(cloud).toContainText('The key stopped working. Replace it with a new one.');
    await expect(cloud).not.toContainText('invalid_key');
  });

  test('cloud live, connected: last 4, words left, the limit, and Remove after a confirm', async ({ page }) => {
    const { voice } = await setup(page, {
      mac: true,
      voice: {
        cloud: { connected: true, last4: '4F2k', wordsUsed: 87_700, wordLimit: 500_000, resetsAt: '2027-01-01T08:00:00.000Z', usage: { sttSeconds: 11_520, costUsd: 4.1, asOf: '2026-12-02T17:00:00.000Z' } },
      },
    });
    const section = await openVoice(page);
    const cloud = section.locator('[data-cloud]');
    await expect(cloud).toContainText('Connected · Key •••• 4F2k');
    await expect(cloud).toContainText('412,300 of 500,000 words left');
    await expect(cloud).toContainText('Resets Jan 1 · 3 h 12 min this month · $4.10');
    await expect(cloud.getByRole('meter', { name: 'Words used this month' })).toHaveAttribute('aria-valuetext', '412,300 of 500,000 words left');

    const limit = cloud.getByLabel('Monthly word limit');
    await limit.fill('12');
    await cloud.getByRole('button', { name: 'Save' }).click();
    await expect(cloud).toContainText('Enter a whole number from 1,000 to 100,000,000.');
    await limit.fill('750,000');
    await cloud.getByRole('button', { name: 'Save' }).click();
    await expect(cloud.getByRole('button', { name: 'Saved' })).toBeVisible();
    expect(voice!.requests.find((r) => r.method === 'PUT')).toEqual({ method: 'PUT', path: '/voice/speechify/limit', body: { words: 750_000 } });
    await expect(cloud).toContainText('662,300 of 750,000 words left');

    await section.getByRole('radio', { name: /Parrot cloud live/ }).check();
    expect(await macMessages(page)).toContainEqual({ type: 'prefs', prefs: { live: 'cloud', accurate: true } });

    await cloud.getByRole('button', { name: 'Replace key' }).click();
    expect(await macMessages(page)).toContainEqual({ type: 'add-speechify-key' });
    await cloud.getByRole('button', { name: 'Remove', exact: true }).click();
    await cloud.getByRole('button', { name: 'Remove key' }).click();
    await expect(cloud).toHaveAttribute('data-cloud', 'off');
    await expect(section.getByRole('radio', { name: /On this Mac/ })).toBeChecked();
    expect(voice!.requests.some((r) => r.method === 'DELETE' && r.path === '/voice/speechify/key')).toBe(true);
  });

  test('Slack sending off, the shortcut, and Open at login', async ({ page }) => {
    await setup(page, { mac: true, voice: { canSend: false } });
    const section = await openVoice(page);
    await expect(section).toContainText('voice offers Copy and open Slack instead');
    await expect(section).toContainText('Keep the Mac app open at login');
    await section.getByRole('button', { name: 'Change the shortcut in the Mac app' }).click();
    expect(await macMessages(page)).toContainEqual({ type: 'settings' });
  });

  test('a bridge from before voice asks to be updated', async ({ page }) => {
    await setup(page, { mac: true, voice: { supported: false } });
    const section = await openVoice(page);
    await expect(section).toContainText('Update the bridge to use voice.');
  });

  test('without a paired bridge it says where to connect', async ({ page }) => {
    await setup(page, { mac: true, bridge: false });
    const section = await openVoice(page);
    await expect(section).toContainText('Voice runs through the bridge on your Mac. Connect it under Work tracker.');
    await section.getByRole('button', { name: 'Open board connection' }).click();
    const tracker = page.locator('[data-settings-section="tracker"] > h3 button');
    await expect(tracker).toHaveAttribute('aria-expanded', 'true');
    await expect(tracker).toBeFocused();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious axe violations (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await setup(page, {
        mac: true,
        voice: {
          step: 1,
          accurate: { state: 'downloading', progress: { bytes: 1_200_000_000, total: MODEL_BYTES }, loaded: false },
          cloud: { connected: true, last4: '4F2k', wordsUsed: 470_000, wordLimit: 500_000, resetsAt: '2027-01-01T08:00:00.000Z' },
        },
      });
      const section = await openVoice(page);
      await expect(section.locator('[data-cloud]')).toContainText('Almost out');
      await expectNoSeriousA11yViolations(page);
    });
  }
});

test.describe('window.__pbVoice', () => {
  test('only inside the Mac app with voice', async ({ page }) => {
    await setup(page, { mac: 'old' });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => '__pbVoice' in window)).toBe(false);
  });

  test('applies a note and a to-do as one undo step each, and never sends a message', async ({ page }) => {
    const { bridge } = await setup(page, { mac: true });
    await page.waitForFunction(() => '__pbVoice' in window);
    const cards = await page.evaluate(() => (window as unknown as { __pbVoice: { cards(): Promise<unknown> } }).__pbVoice.cards());
    expect(cards).toEqual([
      { id: 'p1', title: 'Checkout redesign' },
      { id: 'p2', title: 'Pricing launch' },
    ]);

    const apply = (action: unknown) => page.evaluate((a) => (window as unknown as { __pbVoice: { apply(x: unknown): Promise<unknown> } }).__pbVoice.apply(a), action);

    expect(await apply({ type: 'note', cardId: 'p2', text: 'Legal wants the FAQ first' })).toEqual({ ok: true, cardId: 'p2', cardTitle: 'Pricing launch' });
    const notes = card(page, 'Pricing launch').getByRole('region', { name: 'Notes for Pricing launch' });
    await expect(notes).toContainText('Legal wants the FAQ first');
    await toast(page, 'Note added to Pricing launch').getByRole('button', { name: 'Undo' }).click();
    await expect(notes).toBeHidden();

    expect(await apply({ type: 'todo', cardId: 'p1', text: 'Send the checkout copy to Lee', due: '2026-12-04' })).toEqual({ ok: true, cardId: 'p1', cardTitle: 'Checkout redesign' });
    await expect(card(page, 'Checkout redesign')).toContainText('Send the checkout copy to Lee');
    await expect(toast(page, 'Added to Checkout redesign')).toBeVisible();

    const inbox = (await apply({ type: 'todo', cardId: null, text: 'Call the venue' })) as { ok: boolean; cardTitle: string };
    expect(inbox).toMatchObject({ ok: true, cardTitle: 'Inbox' });
    await expect(card(page, 'Inbox')).toContainText('Call the venue');

    expect(await apply({ type: 'slack_message', to: { kind: 'user', ids: ['U1'], labels: ['Lee'] }, text: 'Deck is in your inbox' })).toEqual({ ok: false });
    expect(await apply({ type: 'note', cardId: 'p1', text: '' })).toEqual({ ok: false });
    expect(bridge!.log.some((l) => l.path.startsWith('/slack/'))).toBe(false);
  });

  type Api = { snapshot(): Promise<unknown>; jump(r: unknown): Promise<unknown>; focusedField(): Promise<unknown>; insertText(t: unknown): Promise<unknown> };
  const call = <K extends keyof Api>(page: Page, name: K, arg?: unknown) =>
    page.evaluate(([n, a]) => (window as unknown as { __pbVoice: Record<string, (x?: unknown) => Promise<unknown>> }).__pbVoice[n as string]!(a), [name, arg] as const);

  test('a snapshot for a spoken question, and a jump to what the answer names (§20.6)', async ({ page }) => {
    const iso = '2026-12-02';
    const { bridge } = await setup(page, { mac: true, projects: [checkout(), project('p2', 'Pricing launch', [item('i2', 'Draft the pricing page', { due: iso }), item('i3', 'Old', { done: true })], { order: 1 })] });
    await page.waitForFunction(() => '__pbVoice' in window);
    const snap = (await call(page, 'snapshot')) as { today: string; cards: { id: string; title: string; items: unknown[] }[]; chat: unknown[] };
    expect(snap.today).toBe(iso);
    expect(snap.cards).toEqual([
      { id: 'p1', title: 'Checkout redesign', items: [{ id: 'i1', text: 'Ship the payment form' }] },
      { id: 'p2', title: 'Pricing launch', items: [{ id: 'i2', text: 'Draft the pricing page', due: iso, plan: 'today' }] },
    ]);
    expect(snap.chat).toEqual([]);
    expect(await call(page, 'jump', { cardId: 'p2', itemId: 'i2' })).toEqual({ ok: true });
    const row = page.locator('li[data-item-id="i2"]');
    await expect.poll(async () => (await settle(page, 4), row.getAttribute('data-flash'))).toBe('');
    expect(await call(page, 'jump', { cardId: 'gone' })).toEqual({ ok: false });
    expect(bridge!.log.some((l) => /^\/voice\/(ask|intent)/.test(l.path))).toBe(false);
  });

  test('dictation types into the focused board field through its normal change path (§20.7)', async ({ page }) => {
    await setup(page, { mac: true });
    await page.waitForFunction(() => '__pbVoice' in window);
    expect(await call(page, 'focusedField')).toBeNull();
    expect(await call(page, 'insertText', 'nothing focused')).toEqual({ ok: false });

    const field = card(page, 'Checkout redesign').getByRole('textbox', { name: 'Checklist item' });
    await field.click();
    await page.keyboard.press('End');
    expect(await call(page, 'focusedField')).toEqual({ kind: 'item', label: 'Item on Checkout redesign' });
    expect(await call(page, 'insertText', ' and the  receipt\n')).toEqual({ ok: true, label: 'Item on Checkout redesign' });
    await expect(field).toHaveValue('Ship the payment form and the receipt');
    expect(await call(page, 'insertText', 42)).toEqual({ ok: false });

    // The board took it like typing: after the field loses focus, the board itself holds the new text.
    await page.keyboard.press('Escape');
    await expect(field).not.toBeFocused();
    expect(await call(page, 'focusedField')).toBeNull();
    const snap = (await call(page, 'snapshot')) as { cards: { id: string; items: { text: string }[] }[] };
    expect(snap.cards.find((c) => c.id === 'p1')!.items).toEqual([{ id: 'i1', text: 'Ship the payment form and the receipt' }]);
  });
});

test.describe('header mic', () => {
  test('in a browser it says voice works in the Mac app', async ({ page }) => {
    await setup(page);
    const mic = page.getByRole('banner').getByRole('button', { name: 'Voice' });
    await mic.click();
    const popover = page.getByRole('dialog', { name: 'Voice' });
    await expect(popover).toContainText('Voice works in the Project Board Mac app');
    await expect(popover.getByRole('link', { name: 'Get the Mac app' })).toHaveAttribute('href', /\/releases\/latest$/);
    await expectNoSeriousA11yViolations(page);
    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden();
    await expect(mic).toBeFocused();
  });

  test('in the Mac app it opens the voice panel', async ({ page }) => {
    await setup(page, { mac: true });
    await page.getByRole('banner').getByRole('button', { name: 'Voice' }).click();
    expect(await macMessages(page)).toContainEqual({ type: 'open' });
    await expect(page.getByRole('dialog', { name: 'Voice' })).toHaveCount(0);
  });

  test.describe('on Windows', () => {
    test.use({ uaPlatform: 'Windows' });
    test('there is no mic', async ({ page }) => {
      await setup(page, { bridge: false });
      await expect(page.getByRole('banner').getByRole('button', { name: 'Voice' })).toHaveCount(0);
    });
  });
});

test.describe('card notes', () => {
  test('a typed note from the card menu, and removing it with Undo', async ({ page }) => {
    await setup(page, { bridge: false });
    const pricingCard = card(page, 'Pricing launch');
    await pricingCard.hover();
    await pricingCard.getByRole('button', { name: 'More for Pricing launch' }).click();
    await page.getByRole('menuitem', { name: 'Add note' }).click();
    const field = pricingCard.getByRole('textbox', { name: 'New note for Pricing launch' });
    await expect(field).toBeFocused();
    await field.fill('Legal wants   the FAQ first');
    await field.press('Enter');
    const notes = pricingCard.getByRole('region', { name: 'Notes for Pricing launch' });
    await expect(notes.getByRole('listitem')).toHaveText(/Legal wants the FAQ first/);
    await expect(notes.getByRole('listitem')).toHaveCount(1);

    await notes.getByRole('button', { name: /^Remove note/ }).click();
    await expect(notes).toBeHidden();
    await toast(page, 'Note removed').getByRole('button', { name: 'Undo' }).click();
    await expect(pricingCard.getByRole('region', { name: 'Notes for Pricing launch' })).toContainText('Legal wants the FAQ first');
  });

  test('Escape leaves the card without a note', async ({ page }) => {
    await setup(page, { bridge: false });
    const pricingCard = card(page, 'Pricing launch');
    await pricingCard.hover();
    await pricingCard.getByRole('button', { name: 'More for Pricing launch' }).click();
    await page.getByRole('menuitem', { name: 'Add note' }).click();
    const field = pricingCard.getByRole('textbox', { name: 'New note for Pricing launch' });
    await field.fill('Never mind');
    await field.press('Escape');
    await expect(pricingCard.getByRole('region', { name: /Notes/ })).toHaveCount(0);
  });

  test('voice notes show the mic and fold past three', async ({ page }) => {
    const at = (h: number) => `2026-12-0${h}T17:00:00.000Z`;
    const notes = [1, 2, 3, 4].map((n) => ({ id: `n${n}`, text: `Note ${n}`, source: n % 2 ? ('voice' as const) : ('manual' as const), createdAt: at(n), updatedAt: at(n) }));
    await setup(page, { bridge: false, projects: [checkout({ notes })] });
    const region = card(page, 'Checkout redesign').getByRole('region', { name: 'Notes for Checkout redesign' });
    await expect(region.getByRole('listitem')).toHaveCount(3);
    await expect(region.getByRole('listitem').first()).toHaveText(/Note 4/);
    await expect(region.getByRole('listitem').nth(1)).toContainText('Said by voice: Note 3');
    await region.getByRole('button', { name: '1 more note' }).click();
    await expect(region.getByRole('listitem')).toHaveCount(4);
    await expectNoSeriousA11yViolations(page);
  });
});

test.describe('the accurate model offer', () => {
  // Voice was used in the Mac app; the backup notice, ahead of the offer in the notice budget (§9.1), is snoozed.
  const used = () => {
    localStorage.setItem('project-board:voice-used', '1');
    localStorage.setItem('project-board:backup-notice-until', String(Date.now() + 86_400_000));
  };

  test('shows once after voice was used without the model, and × ends it for good', async ({ page }) => {
    const { voice } = await setup(page, { init: used });
    const offer = page.locator('[data-voice-nudge]');
    await expect(offer).toContainText('Want more accurate voice text?');
    await offer.getByRole('button', { name: 'Don’t offer the accurate model again' }).click();
    await expect(offer).toBeHidden();
    await page.reload();
    await expect(page.getByRole('main', { name: 'Board' })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(offer).toHaveCount(0);
    expect(voice!.requests.filter((r) => r.path === '/voice/status')).toHaveLength(1);
  });

  test('Download starts the model and the offer goes', async ({ page }) => {
    const { voice } = await setup(page, { init: used });
    const offer = page.locator('[data-voice-nudge]');
    await offer.getByRole('button', { name: 'Download (about 3 GB)' }).click();
    await expect(offer).toBeHidden();
    await expect(toast(page, 'Downloading the accurate model')).toBeVisible();
    expect(voice!.requests.some((r) => r.method === 'POST' && r.path === '/voice/model/download')).toBe(true);
  });

  test('inside the Mac app too, on a later visit', async ({ page }) => {
    await setup(page, { mac: true, init: used });
    await expect(page.locator('[data-voice-nudge]')).toContainText('Want more accurate voice text?');
  });

  test('the first use in the Mac app checks once', async ({ page }) => {
    const { voice } = await setup(page, { mac: true, init: () => localStorage.setItem('project-board:backup-notice-until', String(Date.now() + 86_400_000)) });
    await page.waitForFunction(() => '__pbVoice' in window);
    // Importing the board opened Settings, which read the status while it was open; nothing reads it since.
    const reads = () => voice!.requests.filter((r) => r.path === '/voice/status').length;
    const before = reads();
    await page.waitForTimeout(300);
    await expect(page.locator('[data-voice-nudge]')).toHaveCount(0);
    expect(reads()).toBe(before);
    await page.evaluate(() => (window as unknown as { __pbVoice: { cards(): Promise<unknown> } }).__pbVoice.cards());
    await expect(page.locator('[data-voice-nudge]')).toBeVisible();
    expect(reads()).toBe(before + 1);
  });

  test('never when the model is already there', async ({ page }) => {
    const { voice } = await setup(page, { init: used, voice: { accurate: { state: 'ready', source: 'own', loaded: false } } });
    await expect.poll(() => voice!.requests.length).toBeGreaterThan(0);
    await expect(page.locator('[data-voice-nudge]')).toHaveCount(0);
  });
});
