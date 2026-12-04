import type { Transition } from 'motion/react';

/** JS mirrors of the §12 motion tokens, for Motion components that can't read CSS variables. */
export const easeOut = [0.16, 1, 0.3, 1] as const;
export const easeIos = [0.32, 0.72, 0, 1] as const;

export const dur = {
  fast: 0.12,
  base: 0.2,
  slow: 0.36,
  popoverIn: 0.18,
  pillOut: 0.16,
  /** §7: priority numbers crossfade as they change. */
  badge: 0.15,
  toast: 0.24,
  cardOut: 0.24,
  collapse: 0.26,
  /** §5.4: a checked row holds still this long before it sinks. */
  sinkHold: 0.4,
} as const;

export const springLayout: Transition = { type: 'spring', stiffness: 520, damping: 42, mass: 1 };
export const springPop: Transition = { type: 'spring', duration: 0.28, bounce: 0.2 };
