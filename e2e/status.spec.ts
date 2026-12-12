import type { Locator, Page } from '@playwright/test';
import { advanceDays, expect, expectNoSeriousA11yViolations, openBoard, test } from './fixtures';

const board = (page: Page) => page.getByRole('main', { name: 'Board' });
const card = (page: Page, title: string) => board(page).getByRole('article', { name: title, exact: true });
const statusDate = (c: Locator) => c.locator('[class*="_row_"] > time');
/** The archive icon is hover-revealed (D-151): point at the row first, as a person does. */
const archiveStatus = async (c: Locator, title: string) => {
  await c.locator('[data-jump="status"]').hover();
  await c.getByRole('button', { name: `Archive status for ${title}` }).click();
};

async function newProject(page: Page, title: string) {
  await page.getByRole('banner').getByRole('button', { name: 'New project' }).click();
  const input = page.getByRole('textbox', { name: 'Project title' });
  await input.fill(title);
  await input.press('Enter');
  await expect(card(page, title)).toBeVisible();
}

function storedStatus(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ current: { text: string } | null; history: { text: string }[] } | undefined>((resolve, reject) => {
        const open = indexedDB.open('project-board');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const req = open.result.transaction('kv').objectStore('kv').get('board');
          req.onsuccess = () => resolve(req.result?.projects[0]?.status);
          req.onerror = () => reject(req.error);
        };
      }),
  );
}

test.describe('status row (M2, local board)', () => {
  test('adds a status, archives it for a new one, lists the old one in history; Overdue at 5 and 10 workdays (§14.2 #3)', async ({ page }) => {
    await openBoard(page, '');
    await newProject(page, 'Launch plan');
    const c = card(page, 'Launch plan');

    const add = c.getByRole('textbox', { name: 'Add a status for Launch plan' });
    await expect(add).toHaveAttribute('placeholder', 'Add a status…');
    await add.fill('Kickoff done');
    await add.press('Enter');
    await expect(c.getByRole('button', { name: 'Kickoff done' })).toBeFocused();
    await expect(statusDate(c)).toHaveText('Dec 2');

    await advanceDays(page, 1); // Thursday
    await archiveStatus(c, 'Launch plan');
    const compose = c.getByRole('textbox', { name: 'New status for Launch plan' });
    await expect(compose).toBeFocused();
    await expect(compose).toHaveAttribute('placeholder', 'What’s the latest?');
    await expect(c.getByRole('button', { name: 'Kickoff done' })).toHaveCount(0);
    await compose.fill('Design review booked');
    await compose.press('Enter');
    await expect(c.getByRole('button', { name: 'Design review booked' })).toBeFocused();
    await expect(statusDate(c)).toHaveText('Dec 3');
    await expect(statusDate(c)).toHaveAttribute('data-flash', '');
    await expect(c.getByText('Edited just now')).toBeVisible();

    await c.getByRole('button', { name: 'Status history for Launch plan' }).click();
    const history = page.getByRole('dialog', { name: 'Status history for Launch plan' });
    await expect(history.getByRole('listitem')).toHaveText([/^Dec 3\s*Current\s*Design review booked$/, /^Dec 2\s*Kickoff done$/]);
    await page.keyboard.press('Escape');
    await expect(history).toHaveCount(0);
    await expect(c.getByRole('button', { name: 'Status history for Launch plan' })).toBeFocused();

    await expect.poll(() => storedStatus(page)).toMatchObject({ current: { text: 'Design review booked' }, history: [{ text: 'Kickoff done' }] });

    await advanceDays(page, 7); // Thu Dec 10: 5 workdays since the Dec 3 update
    const overdue = c.getByRole('img', { name: 'Overdue' });
    await expect(overdue).toHaveAttribute('data-level', 'warn');
    await expect(overdue).toHaveAccessibleDescription('Overdue. Status last updated 5 workdays ago. Weekly updates are due every 5 workdays.');

    await advanceDays(page, 7); // Thu Dec 17: 10 workdays
    await expect(overdue).toHaveAttribute('data-level', 'alert');
    await expect(overdue).toHaveAccessibleDescription('Overdue. Status last updated 10 workdays ago (2+ weeks). Weekly updates are due every 5 workdays.');
  });

  test('a project with no status shows "Add a status…"; Esc clears it and blur saves what was typed (D-64)', async ({ page }) => {
    await openBoard(page, '');
    await newProject(page, 'Fresh');
    const c = card(page, 'Fresh');
    const add = c.getByRole('textbox', { name: 'Add a status for Fresh' });

    await add.fill('Half a thought');
    await add.press('Escape');
    await expect(add).toHaveValue('');
    await expect(add).not.toBeFocused();

    await add.fill('Scoping');
    await page.getByRole('heading', { name: 'Today' }).click();
    await expect(c.getByRole('button', { name: 'Scoping' })).toBeVisible();
  });
});

test.describe('status row (M2, demo board)', () => {
  test('archive a status, write a new one, then open and close the history popover', async ({ page }) => {
    await openBoard(page);
    const c = card(page, 'Vendor contract renewal');
    await expect(c.getByRole('img', { name: 'Overdue' })).toBeVisible();
    await expect(statusDate(c)).toHaveText('Nov 24');

    await archiveStatus(c, 'Vendor contract renewal');
    const compose = c.getByRole('textbox', { name: 'New status for Vendor contract renewal' });
    await compose.fill('Legal signed off; countersigning Friday.');
    await compose.press('Enter');
    await expect(c.getByRole('button', { name: 'Legal signed off; countersigning Friday.' })).toBeVisible();
    await expect(statusDate(c)).toHaveText('Dec 2');
    await expect(c.getByRole('img', { name: 'Overdue' })).toHaveCount(0);

    const chevron = c.getByRole('button', { name: 'Status history for Vendor contract renewal' });
    await chevron.click();
    await expect(chevron).toHaveAttribute('aria-expanded', 'true');
    const history = page.getByRole('dialog', { name: 'Status history for Vendor contract renewal' });
    await expect(history.getByRole('listitem')).toHaveText([
      /^Dec 2\s*Current\s*Legal signed off; countersigning Friday\.$/,
      /^Nov 24\s*Waiting on legal review before we can sign\.$/,
    ]);
    expect(await history.evaluate((el) => (el as HTMLElement).offsetWidth)).toBe(320);
    await page.keyboard.press('Escape');
    await expect(history).toHaveCount(0);
    await expect(chevron).toBeFocused();

    await chevron.click();
    await expect(history).toBeVisible();
    await page.getByRole('heading', { name: 'Today' }).click();
    await expect(history).toHaveCount(0);
    await expect(chevron).toHaveAttribute('aria-expanded', 'false');

    // One undo step restores the old status, its date, and the Overdue pill.
    await page.keyboard.press('ControlOrMeta+KeyZ');
    await expect(c.getByRole('button', { name: 'Waiting on legal review before we can sign.' })).toBeVisible();
    await expect(statusDate(c)).toHaveText('Nov 24');
    await expect(c.getByRole('img', { name: 'Overdue' })).toBeVisible();
  });

  test('Esc while writing a new status restores the old one and refocuses the archive button', async ({ page }) => {
    await openBoard(page);
    const c = card(page, 'Vendor contract renewal');
    const archive = c.getByRole('button', { name: 'Archive status for Vendor contract renewal' });
    await archive.focus();
    await page.keyboard.press('Enter');
    const compose = c.getByRole('textbox', { name: 'New status for Vendor contract renewal' });
    await expect(compose).toBeFocused();
    await compose.fill('Never mind');
    await page.keyboard.press('Escape');
    await expect(c.getByRole('button', { name: 'Waiting on legal review before we can sign.' })).toBeVisible();
    await expect(archive).toBeFocused();
    await expect(c.getByText('2h ago')).toBeVisible();
  });

  test('an empty Enter while writing a new status cancels', async ({ page }) => {
    await openBoard(page);
    const c = card(page, 'Vendor contract renewal');
    await archiveStatus(c, 'Vendor contract renewal');
    await c.getByRole('textbox', { name: 'New status for Vendor contract renewal' }).press('Enter');
    await expect(c.getByRole('button', { name: 'Waiting on legal review before we can sign.' })).toBeVisible();
    await expect(statusDate(c)).toHaveText('Nov 24');
  });

  test('clicking the status text quick-fixes it in place: a touch that keeps the date and the overdue clock (D-17)', async ({ page }) => {
    await openBoard(page);
    const c = card(page, 'Vendor contract renewal');
    await c.getByRole('button', { name: 'Waiting on legal review before we can sign.' }).click();
    const input = c.getByRole('textbox', { name: 'Status for Vendor contract renewal' });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Waiting on legal review before we can sign.');
    await input.fill('Waiting on legal review (sent Monday) before we can sign.');
    await input.press('Enter');
    await expect(c.getByRole('button', { name: 'Waiting on legal review (sent Monday) before we can sign.' })).toBeFocused();
    await expect(statusDate(c)).toHaveText('Nov 24');
    await expect(statusDate(c)).not.toHaveAttribute('data-flash');
    await expect(c.getByRole('img', { name: 'Overdue' })).toBeVisible();
    await expect(c.getByText('Edited just now')).toBeVisible();
  });

  test('history lists the current status, then entries newest first, says "No past updates yet." when empty, and passes axe while open', async ({ page }) => {
    await openBoard(page);
    await card(page, 'Expense report').getByRole('button', { name: 'Status history for Expense report' }).click();
    const empty = page.getByRole('dialog', { name: 'Status history for Expense report' });
    await expect(empty).toHaveText('No past updates yet.');
    await page.keyboard.press('Escape');

    await card(page, 'Spring launch').getByRole('button', { name: 'Status history for Spring launch' }).click();
    const history = page.getByRole('dialog', { name: 'Status history for Spring launch' });
    await expect(history.getByRole('listitem')).toHaveText([/Current\s*On track for the 14th\. Pricing copy is the last open question\.$/, /^Nov 20\s*Scoping with marketing/]);
    await expect(history).toHaveCSS('opacity', '1');
    await expectNoSeriousA11yViolations(page);
  });

  test('only a truncated status gets the full-text tooltip', async ({ page }) => {
    await openBoard(page);
    const short = card(page, 'Team offsite').getByRole('button', { name: 'Venue held for March 9–11.' });
    await expect(short).not.toHaveAttribute('aria-describedby');
    const long = card(page, 'Vendor contract renewal').getByRole('button', { name: 'Waiting on legal review before we can sign.' });
    await expect(long).toHaveAccessibleDescription('Waiting on legal review before we can sign.');
  });

  test('the new-status field passes axe', async ({ page }) => {
    await openBoard(page);
    const c = card(page, 'Vendor contract renewal');
    await archiveStatus(c, 'Vendor contract renewal');
    await expect(c.getByRole('textbox', { name: 'New status for Vendor contract renewal' })).toBeFocused();
    // Scan the settled state: mid-fade, the outgoing text is deliberately low-contrast.
    await expect(c.getByRole('button', { name: 'Waiting on legal review before we can sign.' })).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);
  });
});
