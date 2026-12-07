import { parseDuration } from '../logic/format';

/** Reads a §12 duration token (e.g. `--dur-kind-menu-delay: 1000ms`) so JS timers stay tunable from CSS. */
export function cssMs(name: string, fallback: number): number {
  return parseDuration(getComputedStyle(document.documentElement).getPropertyValue(name)) ?? fallback;
}
