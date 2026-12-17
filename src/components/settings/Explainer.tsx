import { CalendarDays, Check, Clock, Info, Link2, Mic, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { nextExplainer, placeExplainer, type ExplainerEvent, type ExplainerPlacement, type ExplainerState } from '../../logic/explain';
import { followFrames } from '../../lib/follow';
import { cssMs } from '../../lib/tokens';
import { dur, easeOut } from '../../styles/motion';
import styles from './Explainer.module.css';

const GAP_PX = 6;
const EDGE_PX = 8;

export type ExplainerTopic = 'ai' | 'calendar' | 'chat' | 'suggestions' | 'voice';

interface Explainer {
  title: string;
  summary: string;
  reads: string;
  never: string;
  Scene: () => ReactNode;
}

/** What each Assist switch does (§18), in the words the features themselves use. Plain text only. */
const EXPLAINERS: Record<ExplainerTopic, Explainer> = {
  ai: {
    title: 'AI capture, drafts, and plans',
    summary: 'Paste notes or drop a screenshot, and it proposes to-dos with a project and a date; you choose which to add. It also drafts statuses and plans your day.',
    reads: 'What you paste or drop in, and the card or day you ask about, through the bridge on your Mac.',
    never: 'Adds or changes anything before you approve it.',
    Scene: AiScene,
  },
  calendar: {
    title: 'Work calendar',
    summary: 'Meetings match cards by their title words and keywords. A card shows its next one, and Today shows what’s up next and how much time is free.',
    reads: 'Meeting titles and times, and how many people are invited, through the bridge on your Mac.',
    never: 'Reads names, descriptions, or links, or changes your calendar.',
    Scene: CalendarScene,
  },
  chat: {
    title: 'Chat to-dos',
    summary:
      'The bridge spots promises in messages you sent, from “I’ll send the deck” to “will try it out”, and reads the thread to make each one clear; one it can’t name shows as Unclear, with your words. Done ones go away, or ask to be marked done.',
    reads: 'Every message you sent or marked with a reaction in the last 14 days, with its thread (or nearby channel if still unclear), every 10–15 minutes or when you sync. Not while paused.',
    never: 'Reads DMs or channels you leave out under Privacy, keeps message text on disk, sends your board off this device, or adds or checks off a to-do without your click.',
    Scene: ChatScene,
  },
  suggestions: {
    title: 'Suggestions',
    summary: 'Worked out from your board and calendar: prep before a meeting, follow-ups after one, an overdue status, a day that’s too full. ×\u00a0dismisses one.',
    reads: 'Your board, plus meetings and chat to-dos when those are on. It all runs on this device.',
    never: 'Pops up, or changes the board before you click.',
    Scene: SuggestionsScene,
  },
  voice: {
    title: 'Voice',
    summary:
      'In the Mac app, hold your shortcut and say it: “note for pricing, legal wants the FAQ first”. It proposes notes, to-dos, status drafts, and Slack messages, and you confirm each one. The accurate pass checks the words again when you stop.',
    reads: 'Your voice while you hold the shortcut, and your card titles to pick the card. Live text stays on your Mac unless you add your own cloud key.',
    never: 'Listens when you aren’t holding the shortcut, keeps recordings, sends a message, or changes the board before you confirm.',
    Scene: VoiceScene,
  },
};

/** A switch's label with its ⓘ beside it. The button sits outside the label, so it never joins the switch's name. */
export function ExplainedToggle({ topic, children }: { topic: ExplainerTopic; children: ReactNode }) {
  return (
    <div className={styles.row}>
      {children}
      <InfoButton topic={topic} />
    </div>
  );
}

const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
};

/**
 * The ⓘ: hover (after the tooltip delay, on a real pointer move, D-153), a click, a tap, Enter, or Space opens its card.
 * The card is a picture with words: it's hidden from assistive tech, which gets the same words as the button's
 * description.
 */
function InfoButton({ topic }: { topic: ExplainerTopic }) {
  const { title, summary, reads, never } = EXPLAINERS[topic];
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<ExplainerState>('closed');
  const open = state !== 'closed';
  const hoverTimer = useRef<number | undefined>(undefined);
  const leaveTimer = useRef<number | undefined>(undefined);

  const send = useCallback((event: ExplainerEvent) => setState((s) => nextExplainer(s, event)), []);
  const lost = useCallback(() => send('outside'), [send]);
  const clearTimers = () => {
    window.clearTimeout(hoverTimer.current);
    window.clearTimeout(leaveTimer.current);
    hoverTimer.current = undefined;
  };
  useEffect(() => clearTimers, []);

  const enter = () => window.clearTimeout(leaveTimer.current);
  const leave = () => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = undefined;
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => send('unhover'), cssMs('--dur-explainer-grace', 300));
  };

  useEffect(() => {
    if (!open) return;
    // Capture, so this Esc closes only the card: Settings and the tour skip a key that's already handled.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      send('escape');
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !card.current?.contains(t)) send('outside');
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open, send]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.info}
        aria-label={`About ${title}`}
        aria-describedby={id}
        data-explainer-trigger={topic}
        data-open={open ? '' : undefined}
        onPointerMove={(e) => {
          if (e.pointerType !== 'mouse') return;
          enter();
          if (state !== 'closed' || hoverTimer.current !== undefined) return;
          hoverTimer.current = window.setTimeout(() => {
            hoverTimer.current = undefined;
            send('hover');
          }, cssMs('--dur-tooltip-delay', 400));
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') leave();
        }}
        onClick={() => {
          clearTimers();
          send('press');
        }}
        onBlur={() => send('blur')}
      >
        <Info size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <span id={id} hidden>
        {`${summary} Reads: ${reads} Never: ${never}`}
      </span>
      {createPortal(
        <AnimatePresence>
          {open && (
            <Card key={topic} cardRef={card} topic={topic} anchor={button} pinned={state === 'pinned'} onClose={lost} />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

interface CardProps {
  topic: ExplainerTopic;
  anchor: RefObject<HTMLButtonElement | null>;
  cardRef: RefObject<HTMLDivElement | null>;
  /** Opened by a press. Until then the card lets the pointer through, so it never hides the next row's ⓘ. */
  pinned: boolean;
  onClose: () => void;
}

const samePlace = (a: ExplainerPlacement | null, b: ExplainerPlacement) =>
  !!a && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && a.side === b.side && Math.abs(a.originX - b.originX) < 0.5;

function Card({ topic, anchor, cardRef: ref, pinned, onClose }: CardProps) {
  const { title, summary, reads, never, Scene } = EXPLAINERS[topic];
  const [place, setPlace] = useState<ExplainerPlacement | null>(null);
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden);

  // Follows the button while open (the Settings panel scrolls, the tour's box glides); closes if the button goes away.
  useLayoutEffect(() => {
    let last: ExplainerPlacement | null = null;
    return followFrames((watch) => {
      const a = anchor.current?.getBoundingClientRect();
      const el = ref.current;
      watch(anchor.current);
      watch(el);
      if (!a || a.width === 0 || !el) {
        if (!a || a.width === 0) onClose();
        return 'stop';
      }
      const next = placeExplainer(
        { x: a.x, y: a.y, width: a.width, height: a.height },
        { width: el.offsetWidth, height: el.offsetHeight },
        { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
        GAP_PX,
        EDGE_PX,
      );
      const same = samePlace(last, next);
      last = next;
      setPlace((p) => (samePlace(p, next) ? p : next));
      return same ? 'same' : 'changed';
    });
  }, [anchor, ref, onClose]);

  return (
    <motion.div
      ref={ref}
      aria-hidden="true"
      className={styles.card}
      data-explainer={topic}
      data-paused={hidden ? '' : undefined}
      style={{
        left: place?.x ?? 0,
        top: place?.y ?? 0,
        visibility: place ? 'visible' : 'hidden',
        pointerEvents: pinned ? 'auto' : 'none',
        transformOrigin: place ? `${place.originX}px ${place.side === 'below' ? 'top' : 'bottom'}` : undefined,
      }}
      initial={{ opacity: 0, scale: 0.96, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: dur.popoverIn, ease: easeOut } }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: dur.fast, ease: easeOut } }}
      // Keeps focus on the ⓘ, so a click inside the card doesn't close it by blurring the button.
      onPointerDown={(e) => e.preventDefault()}
    >
      <p className={styles.title}>{title}</p>
      <div className={styles.stage} data-scene="">
        <Scene />
      </div>
      <p className={styles.summary}>{keep(summary)}</p>
      <dl className={styles.facts}>
        <div>
          <dt>Reads</dt>
          <dd>{keep(reads)}</dd>
        </div>
        <div>
          <dt>Never</dt>
          <dd>{keep(never)}</dd>
        </div>
      </dl>
    </motion.div>
  );
}

/*
 * The scenes: small copies of real board pieces, looping gently through what the feature does. Only transform and
 * opacity move. Each element's resting style is the scene's still frame, which is all that shows with reduced motion.
 */

/** "to-do" never breaks at its hyphen in the card's narrow column. */
const keep = (text: string) => text.replace(/to-do/g, 'to\u2011do');

function Tick() {
  return <Check size={9} strokeWidth={3} />;
}

function Ring({ done }: { done?: boolean }) {
  return (
    <span className={styles.ring} data-done={done ? '' : undefined}>
      {done && <Tick />}
    </span>
  );
}

function Box() {
  return (
    <span className={styles.box}>
      <Tick />
    </span>
  );
}

function AiScene() {
  return (
    <div className={styles.scene}>
      <div className={`${styles.note} ${styles.aiNote}`}>send pricing deck fri, ask Dana about the copy</div>
      <Sparkles size={14} strokeWidth={1.75} className={`${styles.spark} ${styles.aiSpark}`} />
      <div className={styles.mini}>
        <div className={`${styles.line} ${styles.aiRow1}`}>
          <Box />
          <span className={styles.text}>Send the pricing deck</span>
          <span className={styles.chip}>Fri</span>
        </div>
        <div className={`${styles.line} ${styles.aiRow2}`}>
          <Box />
          <span className={styles.text}>Ask Dana about the copy</span>
        </div>
        <div className={styles.swap}>
          <span className={`${styles.button} ${styles.aiAdd}`}>Add 2 items</span>
          <span className={`${styles.meta} ${styles.aiAdded}`}>Added · Undo</span>
        </div>
      </div>
    </div>
  );
}

function CalendarScene() {
  return (
    <div className={styles.scene}>
      <div className={styles.mini}>
        <span className={styles.bar} />
        <span className={styles.cardTitle}>Pricing launch</span>
        <span className={styles.status}>Copy is in review.</span>
        <span className={`${styles.meta} ${styles.calMeeting}`}>
          <CalendarDays size={12} strokeWidth={1.75} />
          {'Pricing review · Today\u00a011:00\u00a0AM'}
        </span>
      </div>
      <div className={styles.day}>
        <span className={`${styles.dayNext} ${styles.calNext}`}>
          <Clock size={12} strokeWidth={1.75} />
          Up next: Pricing review in 30 min
        </span>
        <span className={`${styles.meta} ${styles.calLoad}`}>2 h meetings · 6 h 30 min free</span>
      </div>
    </div>
  );
}

function ChatScene() {
  return (
    <div className={styles.scene}>
      <div className={styles.thread}>
        <span className={`${styles.bubble} ${styles.theirs} ${styles.chatBubble}`}>Can someone share the pricing deck?</span>
      </div>
      <div className={styles.bubbleRow}>
        <span className={`${styles.bubble} ${styles.chatBubble}`}>I’ll send it before the review</span>
        <span className={`${styles.bubble} ${styles.fly} ${styles.chatFly}`}>I’ll send it before the review</span>
      </div>
      <div className={styles.mini}>
        <span className={styles.cardTitle}>Pricing launch</span>
        <div className={styles.line}>
          <Ring />
          <span className={styles.text}>Draft the pricing page</span>
        </div>
        <div className={styles.swap}>
          <div className={`${styles.line} ${styles.suggest} ${styles.chatSuggest}`}>
            <span className={styles.ghost} />
            <span className={styles.text}>
              Send the pricing deck
              <span className={styles.detail}>{'From chat thread · before Pricing review, Today\u00a011:00\u00a0AM'}</span>
            </span>
            <span className={`${styles.quiet} ${styles.chatAdd}`}>Add</span>
          </div>
          <div className={`${styles.line} ${styles.added} ${styles.chatItem}`}>
            <span className={styles.pill}>Do today</span>
            <Ring />
            <span className={styles.text}>
              Send the pricing deck{' '}
              <span className={styles.linkChip}>
                <Link2 size={10} strokeWidth={2} />
                Message
              </span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function VoiceScene() {
  const said = 'Note for pricing: legal wants the FAQ first';
  return (
    <div className={styles.scene}>
      <div className={styles.bubbleRow}>
        <span className={`${styles.bubble} ${styles.chatBubble}`}>
          <Mic size={10} strokeWidth={2} /> {said}
        </span>
        <span className={`${styles.bubble} ${styles.fly} ${styles.chatFly}`}>
          <Mic size={10} strokeWidth={2} /> {said}
        </span>
      </div>
      <div className={styles.mini}>
        <span className={styles.cardTitle}>Pricing launch</span>
        <div className={styles.line}>
          <Ring />
          <span className={styles.text}>Draft the pricing page</span>
        </div>
        <div className={styles.swap}>
          <div className={`${styles.line} ${styles.suggest} ${styles.chatSuggest}`}>
            <span className={styles.ghost} />
            <span className={styles.text}>
              Legal wants the FAQ first
              <span className={styles.detail}>Note · Pricing launch</span>
            </span>
            <span className={`${styles.quiet} ${styles.chatAdd}`}>Add</span>
          </div>
          <div className={`${styles.line} ${styles.added} ${styles.chatItem}`}>
            <span className={styles.detail}>
              <Mic size={10} strokeWidth={2} /> Legal wants the FAQ first
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function SuggestionsScene() {
  return (
    <div className={styles.scene}>
      <div className={styles.mini}>
        <span className={styles.cardTitle}>Pricing launch</span>
        <div className={styles.line}>
          <Ring done />
          <span className={`${styles.text} ${styles.doneText}`}>Draft the pricing page</span>
        </div>
        <div className={styles.line}>
          <Ring />
          <span className={styles.text}>Review the copy</span>
        </div>
        <div className={styles.swap}>
          <div className={`${styles.line} ${styles.suggest} ${styles.sugSuggest}`}>
            <span className={styles.ghost} />
            <span className={styles.text}>Prep for Pricing review</span>
            <span className={`${styles.quiet} ${styles.sugAdd}`}>Add</span>
          </div>
          <div className={`${styles.line} ${styles.added} ${styles.sugItem}`}>
            <Ring />
            <span className={styles.text}>Prep for Pricing review</span>
          </div>
        </div>
      </div>
    </div>
  );
}
