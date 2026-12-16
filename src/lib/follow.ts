const QUIET_FRAMES = 30;
const WAKE_EVENTS = ['scroll', 'resize', 'wheel', 'pointermove', 'pointerdown', 'keydown', 'focusin', 'transitionrun', 'transitionend', 'animationstart', 'animationend'];

export type FollowResult = 'changed' | 'same' | 'stop';

/**
 * Runs `tick` every frame while what it measures keeps moving, and sleeps after about half a second without a change,
 * so an open overlay costs no frames on a still page. Scrolling, resizing, input, DOM changes, CSS transitions and
 * animations, font loads, and a size change of any element `tick` passes to `watch` (text reflowing in a late font,
 * say, which fires nothing else) wake it. The first tick runs at once, so a layout effect can place things before
 * paint. Returns a function that stops it.
 */
export function followFrames(tick: (watch: (el: Element | null | undefined) => void) => FollowResult): () => void {
  let raf = 0;
  let quiet = 0;
  let done = false;
  let watched = new Set<Element>();

  const frame = () => {
    raf = 0;
    const seen = new Set<Element>();
    const result = tick((el) => {
      if (el) seen.add(el);
    });
    if (result === 'stop') return stop();
    for (const el of watched) if (!seen.has(el)) sizes?.unobserve(el);
    for (const el of seen) if (!watched.has(el)) sizes?.observe(el);
    watched = seen;
    quiet = result === 'changed' ? 0 : quiet + 1;
    if (quiet < QUIET_FRAMES) raf = requestAnimationFrame(frame);
  };
  const wake = () => {
    quiet = 0;
    if (!raf && !done) raf = requestAnimationFrame(frame);
  };

  const mutations = new MutationObserver(wake);
  mutations.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(wake);
  for (const type of WAKE_EVENTS) window.addEventListener(type, wake, { capture: true, passive: true });
  document.fonts?.addEventListener('loadingdone', wake);

  function stop() {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    mutations.disconnect();
    sizes?.disconnect();
    for (const type of WAKE_EVENTS) window.removeEventListener(type, wake, { capture: true });
    document.fonts?.removeEventListener('loadingdone', wake);
  }

  frame();
  return stop;
}
