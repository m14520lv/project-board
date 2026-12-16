const QUIET_FRAMES = 30;
const WAKE_EVENTS = ['scroll', 'resize', 'wheel', 'pointermove', 'pointerdown', 'keydown', 'focusin', 'transitionrun', 'transitionend', 'animationstart', 'animationend'];

export type FollowResult = 'changed' | 'same' | 'stop';

/**
 * Runs `tick` every frame while what it measures keeps moving, and sleeps after about half a second without a change,
 * so an open overlay costs no frames on a still page. Scrolling, resizing, input, DOM changes, CSS transitions and
 * animations, and font loads wake it. The first tick runs at once, so a layout effect can place things before paint.
 * Returns a function that stops it.
 */
export function followFrames(tick: () => FollowResult): () => void {
  let raf = 0;
  let quiet = 0;
  let done = false;

  const frame = () => {
    raf = 0;
    const result = tick();
    if (result === 'stop') return stop();
    quiet = result === 'changed' ? 0 : quiet + 1;
    if (quiet < QUIET_FRAMES) raf = requestAnimationFrame(frame);
  };
  const wake = () => {
    quiet = 0;
    if (!raf && !done) raf = requestAnimationFrame(frame);
  };

  const mutations = new MutationObserver(wake);
  mutations.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  for (const type of WAKE_EVENTS) window.addEventListener(type, wake, { capture: true, passive: true });
  document.fonts?.addEventListener('loadingdone', wake);

  function stop() {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    mutations.disconnect();
    for (const type of WAKE_EVENTS) window.removeEventListener(type, wake, { capture: true });
    document.fonts?.removeEventListener('loadingdone', wake);
  }

  frame();
  return stop;
}
