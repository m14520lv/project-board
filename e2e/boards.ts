import { Buffer } from 'node:buffer';
import { expect, type Page } from '@playwright/test';
import { CURRENT_SCHEMA_VERSION, defaultSettings, type BoardData, type Item, type Project } from '../src/logic/schema';

/** Small fake boards for E2E, loaded through Settings → Restore from backup file so tests exercise the real import path. */

const STAMP = '2026-11-20T12:00:00.000Z';

export function item(id: string, text: string, over: Partial<Item> = {}): Item {
  return {
    id,
    kind: 'check',
    text,
    indent: 0,
    order: 0,
    done: false,
    doneAt: null,
    due: null,
    plannedFor: null,
    autoPlanDismissed: false,
    priority: null,
    repeat: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...over,
  };
}

export function project(id: string, title: string, items: Item[], over: Partial<Project> = {}): Project {
  return {
    id,
    title,
    color: 'sage',
    order: 0,
    collapsed: false,
    archivedAt: null,
    lastTouchedAt: STAMP,
    status: { current: null, history: [] },
    items: items.map((i, n) => ({ ...i, order: n })),
    tracker: null,
    trackerUpdatedAt: STAMP,
    keywords: [],
    notes: [],
    createdAt: STAMP,
    updatedAt: STAMP,
    ...over,
  };
}

export function boardOf(projects: Project[], settings: Partial<BoardData['settings']> = {}): BoardData {
  return { schemaVersion: CURRENT_SCHEMA_VERSION, projects: projects.map((p, n) => ({ ...p, order: n })), settings: { ...defaultSettings(STAMP), ...settings }, calendar: null };
}

export async function openSettings(page: Page, ...sections: string[]) {
  await page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toHaveCSS('opacity', '1');
  for (const section of sections) {
    const toggle = page.locator(`[data-settings-section="${section}"] > h3 button`);
    if (section === 'dock' && !(await toggle.count())) continue;
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  }
}

/** §9.1 Settings' folded Advanced (History, Run setup again): opens it unless it already is. */
export async function openMoreSettings(page: Page) {
  const toggle = page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Advanced' });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

export async function chooseImportFile(page: Page, contents: string, name = 'board.json') {
  await page.getByRole('dialog', { name: 'Settings' }).locator('input[type="file"]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(contents) });
}

/** Replaces the whole board with `data` through Settings → Restore from backup file → Replace board. */
export async function importBoard(page: Page, data: BoardData) {
  await openSettings(page, 'data');
  await chooseImportFile(page, JSON.stringify(data));
  await page.getByRole('button', { name: 'Replace board' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
}
