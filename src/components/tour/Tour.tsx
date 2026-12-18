import { Sparkles } from 'lucide-react';
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { followFrames } from '../../lib/follow';
import { holeMask, holeRect, placeCoach, type Rect, type Size } from '../../logic/coach';
import { applyTourChat, FEATURE_STOPS, moveStop, resolveStop, tourStops, type TourStop } from '../../logic/setup';
import { useBoard } from '../../store/board';
import { markSetupDone } from '../../store/setup';
import { useUi } from '../../store/ui';
import { dur, easeOut, springLayout } from '../../styles/motion';
import { probeBridge, useTracker } from '../../tracker/engine';
import { AiToggle, CalendarToggle, ChatToggle, SuggestionsToggle } from '../settings/AssistSettings';
import { DockAppNudge } from '../settings/DockAppNudge';
import { SyncSettings } from '../settings/SyncSettings';
import { RecommendedTag, SyncWhy } from '../settings/SyncRecommended';
import { requestPersistence } from '../../backup/engine';
import { TrackerSettings } from '../settings/TrackerSettings';
import panel from '../SettingsPanel.module.css';
import { BridgeStop } from './BridgeStop';
import styles from './Tour.module.css';

/**
 * §19 the first-run tour: the board stays in view behind a blurred, dimmed backdrop; a spotlight opens over the place
 * each choice lives, and one coach mark glides between them holding that choice's real Settings control.
 */
export function Tour() {
  const open = useUi((s) => s.setupOpen);
  return open ? createPortal(<TourView />, document.body) : null;
}

/** Where each stop points, first visible match wins; none (or nothing visible) centers the box with no arrow. */
const TARGETS: Record<TourStop, readonly string[]> = {
  planning: ['[data-tour="rail-head"]', '#tab-today'],
  capture: ['[data-quick-add-trigger]', '[data-search-trigger]'],
  actions: ['[data-capture-trigger]', '[data-settings-trigger]'],
  protection: ['[data-tour="sync"]'],
  welcome: [],
  sync: ['[data-tour="sync"]'],
  bridge: [],
  tracker: ['[data-project-id]', '[data-tour="cards"]'],
  ai: ['[data-capture-trigger]', '[data-settings-trigger]'],
  calendar: ['[data-tour="rail-head"]', '#tab-today'],
  suggestions: ['#today-rail', '#tab-today'],
  chat: ['[data-project-id]', '[data-tour="cards"]'],
  done: ['[data-settings-trigger]'],
};

const SHEET_QUERY = '(max-width: 599px)';
const GAP = 14;
const MARGIN = 12;
const ARROW = 14;
const HOLE_PAD = 6;
const HOLE_RADIUS = 12;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function findTarget(stop: TourStop): Element | null {
  for (const selector of TARGETS[stop]) {
    for (const el of document.querySelectorAll(selector)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && !el.closest('[hidden]')) return el;
    }
  }
  return null;
}

const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b || (!!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5);

interface Geometry {
  target: Rect | null;
  box: Size;
  view: Size;
  /** The stop whose content alone fills the box, or null mid-swap. */
  body: string | null;
}

const sameGeo = (a: Geometry, b: Geometry) =>
  sameRect(a.target, b.target) &&
  a.box.width === b.box.width &&
  a.box.height === b.box.height &&
  a.view.width === b.view.width &&
  a.view.height === b.view.height &&
  a.body === b.body;

interface Moving {
  gliding: boolean;
  swapping: boolean;
}

const markMoving = (el: HTMLElement | null, m: Moving) => {
  if (m.gliding || m.swapping) el?.setAttribute('data-moving', '');
  else el?.removeAttribute('data-moving');
};

function TourView() {
  const reduced = useReducedMotion() ?? false;
  const sheet = useMediaQuery(SHEET_QUERY);
  const connection = useTracker((s) => s.connection);
  const reach = useTracker((s) => s.reach);
  const chatCapability = useTracker((s) => s.info?.capabilities.chat ?? 'off');
  const name = useBoard((s) => s.board?.settings.tracker.name ?? 'Tracker');
  const bridge = connection !== 'unpaired' || reach === 'found';
  const intro = useUi((s) => s.tourIntro);
  const features = useUi(s => s.featureTour);
  const stops = useMemo<readonly TourStop[]>(() => features ? FEATURE_STOPS : tourStops({ bridge, chat: bridge && chatCapability !== 'off', intro }), [features, bridge, chatCapability, intro]);
  const [wanted, setWanted] = useState<TourStop>(() => stops[0] ?? 'welcome');
  const stop = resolveStop(stops, wanted);
  const index = stops.indexOf(stop);
  const last = index === stops.length - 1;

  // §18.9 pre-switched on (D-155); applied when the tour ends, only if the stop showed.
  const [chatOn, setChatOn] = useState(true);
  // While the sync cards are open they carry their own Back and Next, so the tour's step aside.
  const [syncing, setSyncing] = useState(false);
  const nav = !(stop === 'sync' && syncing);
  const chatShown = useRef(false);
  useEffect(() => {
    if (stop === 'chat') chatShown.current = true;
  }, [stop]);

  const card = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<Geometry>({ target: null, box: { width: 0, height: 0 }, view: { width: window.innerWidth, height: window.innerHeight }, body: null });

  useEffect(() => {
    if (!features) void probeBridge();
  }, [features]);

  // The target moves with scrolling, resizing, and the board itself (turning AI on adds the ✨ button). One frame
  // loop reads it while anything moves, and only a real change re-renders.
  useLayoutEffect(() => {
    let last: Geometry | null = null;
    return followFrames((watch) => {
      const el = findTarget(stop);
      watch(el);
      watch(card.current);
      const r = el?.getBoundingClientRect();
      const target = r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      const box = card.current ? { width: card.current.offsetWidth, height: card.current.offsetHeight } : { width: 0, height: 0 };
      const bodies = card.current?.querySelectorAll('[data-body]');
      const body = bodies?.length === 1 ? bodies[0]!.getAttribute('data-body') : null;
      const next = { target, box, view: { width: window.innerWidth, height: window.innerHeight }, body };
      const same = !!last && sameGeo(last, next);
      last = next;
      setGeo((g) => (sameGeo(g, next) ? g : next));
      return same ? 'same' : 'changed';
    });
  }, [stop]);

  const place = placeCoach(geo.target, geo.box, geo.view, { gap: GAP, margin: MARGIN, sheet, inset: 24 });
  const hole = geo.target ? holeRect(geo.target, HOLE_PAD, geo.view) : null;

  // The box glides on the layout spring; reduced motion jumps, and only the content's fade remains.
  const x = useMotionValue(place.x);
  const y = useMotionValue(place.y);
  const ax = useMotionValue(0);
  const ay = useMotionValue(0);
  const placed = useRef(false);
  const lastSide = useRef(place.side);
  const ready = geo.box.height > 0;
  const moving = useRef<Moving>({ gliding: false, swapping: false });
  // The old stop's content fades out before the new one is measured, so the box may still resize and glide.
  useLayoutEffect(() => {
    moving.current.swapping = geo.body !== stop;
    markMoving(card.current, moving.current);
  }, [geo.body, stop]);
  // A layout effect, so `data-moving` lands in the same commit as the new stop and its geometry.
  useLayoutEffect(() => {
    if (!ready) return;
    const arrowX = place.side === 'left' ? geo.box.width - ARROW / 2 : place.side === 'right' ? -ARROW / 2 : place.arrow - ARROW / 2;
    const arrowY = place.side === 'bottom' ? -ARROW / 2 : place.side === 'top' ? geo.box.height - ARROW / 2 : place.arrow - ARROW / 2;
    const jump = reduced || !placed.current;
    const turned = lastSide.current !== place.side;
    placed.current = true;
    lastSide.current = place.side;
    const runs: ReturnType<typeof animate>[] = [];
    const move = (v: typeof x, to: number, instant: boolean) => {
      if (instant) v.set(to);
      else runs.push(animate(v, to, springLayout));
    };
    move(x, place.x, jump);
    move(y, place.y, jump);
    move(ax, arrowX, jump || turned);
    move(ay, arrowY, jump || turned);
    // `data-moving` while the box glides: a press aimed at a button mid-glide can land on the blocker behind it.
    const el = card.current;
    const m = moving.current;
    let current = true;
    m.gliding = runs.length > 0;
    markMoving(el, m);
    Promise.all(runs.map((r) => r.finished)).then(
      () => {
        if (!current) return;
        m.gliding = false;
        markMoving(el, m);
      },
      () => {},
    );
    return () => {
      current = false;
      for (const r of runs) r.stop();
    };
  }, [ready, place.x, place.y, place.side, place.arrow, geo.box.width, geo.box.height, reduced, x, y, ax, ay]);

  // Focus starts in the box and goes back where it was when the tour ends.
  useEffect(() => {
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : null;
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      else if (features) document.querySelector<HTMLElement>('[data-settings-trigger]')?.focus({preventScroll: true});
    };
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => {
      const root = card.current;
      if (!root || root.contains(document.activeElement)) return;
      root.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(t);
  }, [stop]);

  // Ends by fading everything out, then closing. (An exit through AnimatePresence could stall on a crossfade still
  // running in WebKit, leaving an invisible tour over the board.)
  const [closing, setClosing] = useState(false);
  const finish = () => {
    if (closing) return;
    if (chatShown.current) useBoard.getState().commit((b, at) => applyTourChat(b, chatOn, true, at));
    setClosing(true);
    if (!features) markSetupDone();
    void requestPersistence();
    window.setTimeout(() => useUi.getState().setSetupOpen(false), (reduced ? dur.fast : dur.base) * 1000);
  };
  const go = (by: 1 | -1) => {
    const next = moveStop(stops, stop, by);
    if (next) setWanted(next);
    else if (by === 1) finish();
  };

  // On the document, not the box: Safari doesn't focus a clicked checkbox or button, so keys can come from the body.
  const onKeyDown = (e: globalThis.KeyboardEvent) => {
    if (e.isComposing || e.defaultPrevented) return;
    // ⌘K would open search under the tour.
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyK') {
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish();
      return;
    }
    const typing = e.target instanceof HTMLElement && e.target.matches('input:not([type="checkbox"]), textarea, select, [contenteditable]');
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && nav && !typing && !e.metaKey && !e.altKey && !e.ctrlKey) {
      e.preventDefault();
      if (e.key === 'ArrowLeft') go(-1);
      else if (!last) go(1);
      return;
    }
    if (e.key !== 'Tab' || !card.current) return;
    const nodes = [...card.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => !n.closest('[inert]'));
    if (nodes.length === 0) return;
    e.preventDefault();
    const i = nodes.indexOf(document.activeElement as HTMLElement);
    nodes[i === -1 ? 0 : (i + (e.shiftKey ? -1 : 1) + nodes.length) % nodes.length]?.focus();
  };

  const keys = useRef(onKeyDown);
  keys.current = onKeyDown;
  useEffect(() => {
    const listen = (e: globalThis.KeyboardEvent) => keys.current(e);
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, []);

  const content = STOPS[stop]({ name, chatOn, setChatOn, setSyncing });
  const fade = { duration: reduced ? dur.fast : dur.base, ease: easeOut };

  return (
    <>
      <AnimatePresence initial>
        <motion.div
          key={stop}
          className={styles.backdrop}
          style={{ maskImage: holeMask(hole, HOLE_RADIUS, geo.view), WebkitMaskImage: holeMask(hole, HOLE_RADIUS, geo.view) }}
          initial={{ opacity: 0 }}
          animate={{ opacity: closing ? 0 : 1, transition: { duration: reduced ? dur.fast : closing ? dur.base : dur.slow, ease: easeOut } }}
          exit={{ opacity: 0, transition: { duration: reduced ? dur.fast : dur.slow, ease: easeOut } }}
          aria-hidden="true"
        >
          {hole && <span className={styles.ring} data-spotlight="" style={{ left: hole.x, top: hole.y, width: hole.width, height: hole.height }} />}
        </motion.div>
      </AnimatePresence>
      <div className={styles.blocker} aria-hidden="true" onPointerDown={(e) => e.preventDefault()} />
      <motion.div
        ref={card}
        className={styles.coach}
        data-sheet={sheet ? '' : undefined}
        data-stop={stop}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        style={{ x, y, visibility: ready ? 'visible' : 'hidden' }}
        initial={{ opacity: 0 }}
        animate={
          closing
            ? { opacity: 0, transition: { duration: dur.fast, ease: easeOut } }
            : { opacity: 1, transition: { duration: reduced ? dur.fast : dur.base, ease: easeOut, delay: reduced ? 0 : 0.08 } }
        }
      >
        {place.side !== 'none' && <motion.span className={styles.arrow} style={{ x: ax, y: ay, rotate: 45 }} aria-hidden="true" />}
        <div className={styles.inner}>
          <p className="sr-only" aria-live="polite">
            {`Step ${index + 1} of ${stops.length}: ${content.title}`}
          </p>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={stop}
              className={styles.body}
              data-body={stop}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: fade }}
              exit={{ opacity: 0, transition: { duration: dur.fast, ease: easeOut } }}
            >
              <div className={styles.top}>
                <span className={styles.count}>
                  {index + 1} of {stops.length}
                </span>
                {!last && (
                  <button type="button" className={styles.skip} onClick={finish}>
                    Skip tour
                  </button>
                )}
              </div>
              <h2 id="tour-title" className={styles.title}>
                {content.title}
              </h2>
              <div id="tour-text" className={styles.text} hidden={!nav}>
                {content.text}
              </div>
              {content.controls && <div className={styles.controls}>{content.controls}</div>}
            </motion.div>
          </AnimatePresence>
          {nav && (
            <div className={styles.foot}>
              <span className={styles.dots} aria-hidden="true">
                {stops.map((s, i) => (
                  <span key={s} className={styles.dot} data-on={i === index ? '' : undefined} />
                ))}
              </span>
              <span className={styles.spacer} />
              {index > 0 && (
                <button type="button" className={panel.button} onClick={() => go(-1)}>
                  Back
                </button>
              )}
              <button type="button" className={panel.primary} onClick={() => go(1)} data-autofocus>
                {index === 0 && stop === 'welcome' ? 'Start' : last ? 'Done' : 'Next'}
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </>
  );
}

interface StopProps {
  name: string;
  setSyncing: (active: boolean) => void;
  chatOn: boolean;
  setChatOn: (on: boolean) => void;
}

interface StopContent {
  title: string;
  text: ReactNode;
  controls?: ReactNode;
}

/** Each stop's words, one or two plain sentences, and the very Settings control it's about. */
const STOPS: Record<TourStop, (p: StopProps) => StopContent> = {
  planning: () => ({
    title: 'Choose what to do today',
    text: <><p>Give each project a card. Add a checklist item and plan it for Today or the next workday.</p>
      <p>Today gathers those items across projects. If something slips, Address means it’s time to finish it or pick a new date.</p></>,
  }),
  capture: () => ({
    title: 'Quick add from anywhere',
    text: <><p>Open Search and choose New item. On a phone, just tap + in the header.</p>
      <p>Try “Send the first draft”. Pick a project, or leave it in Inbox and sort it later.</p></>,
  }),
  actions: () => ({
    title: 'Turn notes into actions',
    text: <><p>With a bridge on your Mac, turn on AI in Settings → Assist. Use the sparkles to turn meeting notes into tasks or draft a status.</p>
      <p>In the Mac app, hold your voice shortcut and say “Add a reminder to send the draft tomorrow”. Review the proposal before you confirm.</p></>,
  }),
  protection: () => ({
    title: 'Keep a second copy',
    text: <><p>Your board starts in this browser. Clearing browser data can erase it.</p>
      <p>Open Settings → Sync to keep a private copy across devices. Under Backup, download a file you can restore later.</p></>,
  }),
  welcome: () => ({
    title: 'Welcome to your board',
    text: (
      <>
        <p>One card per project, a checklist on each, and a Today rail for what to do next.</p>
        <p>This short tour shows the few things to switch on or off. You can change all of it later in Settings.</p>
      </>
    ),
    controls: (
      <p className={styles.aside}>
        Just looking?{' '}
        <a className={styles.link} href="./?demo=1">
          Try the demo
        </a>{' '}
        with fake data that never saves.
      </p>
    ),
  }),
  sync: ({ setSyncing }) => ({
    title: 'Sync to your own GitHub',
    text: (
      <>
        <RecommendedTag />
        <p>Keep your board in a private GitHub repository that you own, and open it on any device.</p>
        <SyncWhy inherit />
      </>
    ),
    controls: <SyncSettings embedded onActive={setSyncing} />,
  }),
  bridge: () => ({
    title: 'Optional: the bridge',
    text: (
      <p>A small helper on your Mac that links cards to a work tracker and runs AI and your work calendar. Without it, everything else works the same.</p>
    ),
    controls: <BridgeStop />,
  }),
  tracker: ({ name }) => ({
    title: `Connect ${name}`,
    text: <p>Link a card to its {name} item, and the card shows the item’s status and brings in its updates.</p>,
    controls: (
      <div className={styles.section}>
        <TrackerSettings embedded />
      </div>
    ),
  }),
  ai: () => ({
    title: 'AI capture and plans',
    text: <p>Turns notes and screenshots into to-dos, drafts statuses, and plans your day. It lives behind <Sparkles size={13} strokeWidth={1.75} className={styles.inlineIcon} aria-label="the sparkles button" /> in the header.</p>,
    controls: <AiToggle />,
  }),
  calendar: () => ({
    title: 'Your work calendar',
    text: <p>Shows your next meeting under Today and on the card it’s about, and how much free time is left. Only titles and times.</p>,
    controls: <CalendarToggle />,
  }),
  suggestions: () => ({
    title: 'Quiet suggestions',
    text: <p>At most one gray row on a card, like “Prep for Pricing review”, and a short list at the end of Today.</p>,
    controls: <SuggestionsToggle kinds={false} />,
  }),
  chat: ({ chatOn, setChatOn }) => ({
    title: 'Chat to-dos',
    text: (
      <p>
        When you promise something in chat (“I’ll send the deck”), the board suggests it as a to-do on the right card. It’s on; switch
        it off if you’d rather not.
      </p>
    ),
    controls: <ChatToggle checked={chatOn} onChange={setChatOn} />,
  }),
  done: () => ({
    title: 'You’re all set',
    text: (
      <p>
        Everything from this tour is in Settings, right here. Start your first project with New project, or press <span className={styles.nowrap}><kbd className={styles.kbd}>N</kbd>.</span>
      </p>
    ),
    controls: <DockAppNudge variant="tour" />,
  }),
};
