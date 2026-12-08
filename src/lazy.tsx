import { lazy, Suspense, useState, type ReactNode } from 'react';
import { setDateParser } from './logic/tokens';

/**
 * M9 (D-62): chrono-node, ⌘K, Settings, and the item popovers are their own chunks. They start loading once the board
 * is up, so the first open almost never waits; if it does, the component mounts the moment its chunk arrives.
 */

let parser: Promise<void> | null = null;

export function loadDateParser(): Promise<void> {
  return (parser ??= import('chrono-node').then((m) => setDateParser(m.casual)));
}

const palette = () => import('./components/CommandPalette');
const settings = () => import('./components/SettingsPanel');
const datePicker = () => import('./components/DatePicker');
const menus = () => import('./components/PriorityMenu');
const sheets = () => import('./components/assist/AssistSheets');

export const CommandPalette = lazy(() => palette().then((m) => ({ default: m.CommandPalette })));
export const SettingsPanel = lazy(() => settings().then((m) => ({ default: m.SettingsPanel })));
export const DatePicker = lazy(() => datePicker().then((m) => ({ default: m.DatePicker })));
export const PriorityMenu = lazy(() => menus().then((m) => ({ default: m.PriorityMenu })));
export const RowMenu = lazy(() => menus().then((m) => ({ default: m.RowMenu })));
export const AssistSheets = lazy(() => sheets().then((m) => ({ default: m.AssistSheets })));
/** §19: only a first run or Settings → Run setup again loads it, so it isn't preloaded. */
export const SetupSheet = lazy(() => import('./components/setup/SetupSheet').then((m) => ({ default: m.SetupSheet })));

/** Fetches every deferred chunk in the background. A failed fetch is retried by the next real open. */
export function preloadDeferred(): void {
  void loadDateParser().catch(() => (parser = null));
  for (const load of [palette, settings, datePicker, menus, sheets]) void load().catch(() => {});
}

/** Mounts its children the first time `when` is true, then keeps them mounted so their exit animation can play. */
export function Deferred({ when, children }: { when: boolean; children: ReactNode }) {
  const [seen, setSeen] = useState(when);
  if (when && !seen) setSeen(true);
  return seen || when ? <Suspense fallback={null}>{children}</Suspense> : null;
}
