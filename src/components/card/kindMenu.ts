import type { PointerEvent as ReactPointerEvent } from 'react';
import { inBox, inSafeArea, type Point } from '../../logic/aim';
import { cssMs } from '../../lib/tokens';

/**
 * The ○ • ¶ kind control under a row's marker (§5.4, D-88). It opens only after the pointer rests on the marker for
 * `--dur-kind-menu-delay`, stays open while the pointer heads for it (safe triangle), and closes
 * `--dur-kind-menu-grace` after the pointer leaves both. Esc, a press elsewhere, typing, or a scroll close it at once.
 * One menu at a time, so this is a module-level controller that toggles a data attribute instead of re-rendering rows.
 */

/** How far outside the menu the pointer can stray and still count as on its way there. */
const SLACK_PX = 8;
/** Hit slop around the marker and the menu. */
const EDGE_PX = 2;

let slot: HTMLElement | null = null;
let pending: HTMLElement | null = null;
let openTimer: number | undefined;
let graceTimer: number | undefined;
let last: Point = { x: 0, y: 0 };
let apex: Point = { x: 0, y: 0 };

const menuOf = (el: HTMLElement) => el.querySelector<HTMLElement>('[data-kinds]');
const pointOf = (e: { clientX: number; clientY: number }): Point => ({ x: e.clientX, y: e.clientY });

function cancelGrace() {
  window.clearTimeout(graceTimer);
  graceTimer = undefined;
}

export function closeKindMenu(): void {
  window.clearTimeout(openTimer);
  cancelGrace();
  pending = null;
  if (!slot) return;
  delete slot.dataset.kindsOpen;
  slot = null;
  document.removeEventListener('pointermove', onMove, true);
  document.removeEventListener('pointerdown', onDown, true);
  document.removeEventListener('keydown', onKey, true);
  window.removeEventListener('scroll', closeKindMenu, true);
  window.removeEventListener('blur', closeKindMenu);
}

function open(el: HTMLElement) {
  closeKindMenu();
  slot = el;
  apex = last;
  el.dataset.kindsOpen = '';
  document.addEventListener('pointermove', onMove, true);
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('scroll', closeKindMenu, true);
  window.addEventListener('blur', closeKindMenu);
}

function onMove(e: PointerEvent) {
  const el = slot;
  const menu = el && menuOf(el);
  if (!el || !menu || !el.isConnected) return closeKindMenu();
  const p = pointOf(e);
  const marker = el.getBoundingClientRect();
  const box = menu.getBoundingClientRect();
  if (inBox(p, marker, EDGE_PX)) {
    apex = p;
    cancelGrace();
  } else if (inSafeArea(p, apex, box, SLACK_PX)) {
    cancelGrace();
  } else if (graceTimer === undefined) {
    graceTimer = window.setTimeout(closeKindMenu, cssMs('--dur-kind-menu-grace', 300));
  }
}

function onDown(e: PointerEvent) {
  if (slot && e.target instanceof Node && slot.contains(e.target)) return;
  closeKindMenu();
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Shift' || e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt') return;
  closeKindMenu();
}

export function markerEnter(e: ReactPointerEvent<HTMLElement>): void {
  if (e.pointerType !== 'mouse') return;
  const el = e.currentTarget;
  last = pointOf(e);
  if (slot === el) return cancelGrace();
  window.clearTimeout(openTimer);
  pending = el;
  openTimer = window.setTimeout(() => {
    const row = el.closest('li');
    if (pending !== el || !el.isConnected || row?.hasAttribute('data-typing') || row?.hasAttribute('data-done')) return;
    pending = null;
    open(el);
  }, cssMs('--dur-kind-menu-delay', 1000));
}

export function markerMove(e: ReactPointerEvent<HTMLElement>): void {
  last = pointOf(e);
}

export function markerLeave(e: ReactPointerEvent<HTMLElement>): void {
  if (pending !== e.currentTarget) return;
  window.clearTimeout(openTimer);
  pending = null;
}
