const SETTLE_FRAMES = 3;
const MAX_WAIT_MS = 1500;

/**
 * Jump-to (§8): smooth-scrolls an item row to the middle of the view, then flashes it once it has come to rest, so the
 * flash is seen. Only the page scrolls; nothing on the board moves.
 */
export function revealAndFlash(el: HTMLElement): void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
  const started = performance.now();
  let last = Number.NaN;
  let still = 0;
  const wait = () => {
    const top = el.getBoundingClientRect().top;
    still = top === last ? still + 1 : 0;
    last = top;
    if (still < SETTLE_FRAMES && performance.now() - started < MAX_WAIT_MS) {
      requestAnimationFrame(wait);
      return;
    }
    delete el.dataset.flash;
    void el.offsetWidth;
    el.dataset.flash = '';
    el.addEventListener('animationend', () => delete el.dataset.flash, { once: true });
  };
  requestAnimationFrame(wait);
}
