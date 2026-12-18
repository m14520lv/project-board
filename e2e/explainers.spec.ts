import type { Locator, Page } from '@playwright/test';
import { openSettings } from './boards';
import { expect, expectNoSeriousA11yViolations, openBoard, settle, test } from './fixtures';
import { atStop, startTour, tour, tourButton } from './tour';

/** D-161 the ⓘ beside each Assist switch: hover, keyboard, and tap open a card with a looping scene and its words. */

const TOPICS = [
  { topic: 'ai', name: 'About AI capture, drafts, and plans', switch: /^AI capture/, words: 'with a project and a date' },
  { topic: 'calendar', name: 'About Work calendar', switch: /^Work calendar/, words: 'Meetings match cards' },
  { topic: 'chat', name: 'About Chat to-dos', switch: /^Chat to-dos/, words: 'spots promises' },
  { topic: 'suggestions', name: 'About Suggestions', switch: /^Suggestions/, words: 'prep before a meeting' },
] as const;

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const info = (page: Page, name: string) => settings(page).getByRole('button', { name, exact: true });
const card = (page: Page, topic: string) => page.locator(`[data-explainer="${topic}"]`);

/** A real pointer move onto the control, from just outside it (D-153). */
async function hoverOnto(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  const b = (await target.boundingBox())!;
  await page.mouse.move(b.x - 30, b.y + b.height / 2);
  // Expanding a Settings section can still move the target after the scroll.
  // Recheck its stable, unobscured center before the real pointer enters it.
  await target.hover();
}

async function expectInViewport(page: Page, el: Locator) {
  const b = (await el.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
  expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
}

/** Looping CSS animations running inside the card. */
const loops = (el: Locator) =>
  el.evaluate((n) => n.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations === Infinity && a.playState === 'running').length);

test.describe('Assist explainers', () => {
  test.beforeEach(async ({ page }) => {
    await openBoard(page);
    await openSettings(page, 'assist');
  });

  test('hovering each ⓘ opens its card with a looping scene and what it reads; moving away closes it', async ({ page }) => {
    for (const t of TOPICS) {
      const button = info(page, t.name);
      // The ⓘ sits beside the switch, not in its label, so the switch's name is unchanged.
      await expect(settings(page).getByRole('checkbox', { name: t.switch })).not.toHaveAccessibleName(/About/);
      await expect(button).toHaveAccessibleDescription(new RegExp(`${t.words}.* Reads: .+ Never: .+`));
      await hoverOnto(page, button);
      await expect(card(page, t.topic)).toBeVisible();
      await expect(card(page, t.topic)).toContainText(t.words);
      await expect(card(page, t.topic)).toContainText('Reads');
      await expect(card(page, t.topic)).toContainText('Never');
      await expect(card(page, t.topic)).toHaveAttribute('aria-hidden', 'true');
      await expect.poll(() => loops(card(page, t.topic))).toBeGreaterThan(0);
      await expectInViewport(page, card(page, t.topic));
      await page.mouse.move(20, 450, { steps: 2 });
      await expect(card(page, t.topic)).toHaveCount(0);
    }
    // Nothing keeps running once they're closed.
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations === Infinity && (a.effect as KeyframeEffect).target?.closest('[data-explainer]')).length)).toBe(0);
  });

  test('a hovered card lets the pointer through to the next ⓘ, and a click keeps it open', async ({ page }) => {
    await hoverOnto(page, info(page, TOPICS[0].name));
    await expect(card(page, 'ai')).toBeVisible();
    await expect(card(page, 'ai')).toHaveCSS('pointer-events', 'none');
    await hoverOnto(page, info(page, TOPICS[1].name));
    await expect(card(page, 'ai')).toHaveCount(0);
    await expect(card(page, 'calendar')).toBeVisible();
    await info(page, TOPICS[1].name).click();
    await page.mouse.move(20, 450, { steps: 2 });
    await page.waitForTimeout(600);
    await expect(card(page, 'calendar')).toBeVisible();
    await expect(card(page, 'calendar')).toHaveCSS('pointer-events', 'auto');
    // A press on the card itself keeps it; a press elsewhere closes it, and Settings stays open.
    await card(page, 'calendar').click();
    await expect(card(page, 'calendar')).toBeVisible();
    await settings(page).getByRole('heading', { name: 'Assist' }).click();
    await expect(card(page, 'calendar')).toHaveCount(0);
    await expect(settings(page)).toBeVisible();
  });

  test('keyboard: Tab onto the ⓘ stays quiet; Enter opens it, Esc closes only the card, Tab away closes it', async ({ page }) => {
    await settings(page).getByRole('checkbox', { name: /^AI capture/ }).focus();
    await page.keyboard.press('Tab');
    const button = info(page, TOPICS[0].name);
    await expect(button).toBeFocused();
    await page.waitForTimeout(600);
    await expect(card(page, 'ai')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(card(page, 'ai')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card(page, 'ai')).toHaveCount(0);
    await expect(settings(page)).toBeVisible();
    await expect(button).toBeFocused();
    await page.keyboard.press('Space');
    await expect(card(page, 'ai')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(card(page, 'ai')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(card(page, 'ai')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(card(page, 'ai')).toHaveCount(0);
    // With nothing open, Esc closes Settings as before.
    await page.keyboard.press('Escape');
    await expect(settings(page)).toHaveCount(0);
  });

  test('with an explainer open there are no serious axe violations', async ({ page }) => {
    await info(page, TOPICS[2].name).click();
    await expect(card(page, 'chat')).toBeVisible();
    await settle(page, 20);
    // The moving scene is a picture; its still frame is scanned with reduced motion below.
    await expectNoSeriousA11yViolations(page, { exclude: ['[data-scene]'] });
  });
});

test.describe('Assist explainers with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const t of TOPICS) {
    test(`the ${t.topic} card shows a still frame and its words, with nothing looping`, async ({ page }) => {
      await openBoard(page);
      await openSettings(page, 'assist');
      await info(page, t.name).click();
      await expect(card(page, t.topic)).toBeVisible();
      await expect(card(page, t.topic)).toContainText(t.words);
      expect(await loops(card(page, t.topic))).toBe(0);
      if (t.topic === 'chat') {
        // The still frame is the moment before Add: the proposed row shows, the added one doesn't.
        await expect(card(page, 'chat').getByText(/^From chat thread/)).toHaveCSS('opacity', '1');
        const added = await card(page, 'chat')
          .getByText('Message', { exact: true })
          .evaluate((el) => {
            for (let n: Element | null = el; n; n = n.parentElement) if (getComputedStyle(n).opacity !== '1') return getComputedStyle(n).opacity;
            return '1';
          });
        expect(added).toBe('0');
      }
      await expectNoSeriousA11yViolations(page);
      await info(page, t.name).click();
      await expect(card(page, t.topic)).toHaveCount(0);
    });
  }
});

test.describe('Assist explainers on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('a tap opens each card inside the screen, a second tap or a tap elsewhere closes it', async ({ page }) => {
    await openBoard(page);
    await openSettings(page, 'assist');
    for (const t of TOPICS) {
      const button = info(page, t.name);
      await button.scrollIntoViewIfNeeded();
      await button.tap();
      await expect(card(page, t.topic)).toBeVisible();
      await expectInViewport(page, card(page, t.topic));
      await button.tap();
      await expect(card(page, t.topic)).toHaveCount(0);
    }
    await info(page, TOPICS[3].name).tap();
    await expect(card(page, 'suggestions')).toBeVisible();
    await settings(page).getByRole('heading', { name: 'Assist' }).tap();
    await expect(card(page, 'suggestions')).toHaveCount(0);
    await expect(settings(page)).toBeVisible();
  });
});

test.describe('Assist explainers in the first-run tour', () => {
  test.use({ setupSeen: false });

  test('the ⓘ works inside the coach mark, above it, and Esc closes the card before the tour', async ({ page }) => {
    await openBoard(page, '');
    await startTour(page);
    await tourButton(page, 'Next').click();
    await atStop(page, 'bridge');
    await expect(tour(page).getByText('Bridge: Not found on this Mac')).toBeVisible();
    await tourButton(page, 'Next').click();
    await atStop(page, 'suggestions', 'Quiet suggestions');
    const button = tour(page).getByRole('button', { name: TOPICS[3].name, exact: true });
    await settle(page, 30);
    await hoverOnto(page, button);
    await expect(card(page, 'suggestions')).toBeVisible();
    await expectInViewport(page, card(page, 'suggestions'));
    // It floats above the coach mark and the backdrop.
    const onTop = await card(page, 'suggestions').evaluate((el) => {
      const r = el.getBoundingClientRect();
      const was = el.style.pointerEvents;
      el.style.pointerEvents = 'auto';
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      el.style.pointerEvents = was;
      return !!hit && el.contains(hit);
    });
    expect(onTop).toBe(true);
    await page.keyboard.press('Escape');
    await expect(card(page, 'suggestions')).toHaveCount(0);
    await atStop(page, 'suggestions');
    // The keyboard reaches it inside the tour's focus trap.
    await tour(page).getByRole('checkbox', { name: /^Suggestions/ }).focus();
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(card(page, 'suggestions')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card(page, 'suggestions')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(tour(page)).toHaveCount(0);
  });
});
