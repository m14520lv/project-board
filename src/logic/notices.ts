/**
 * The notice budget (§9.1): at most one proactive notice at a time, outside the board's own content. A proactive notice
 * is one the app shows without being asked (the header's "Not backed up", the bridge's banners). Data safety comes
 * first; whatever loses stays reachable where it lives (Settings, the sync dot's tooltip) and takes the slot once the one
 * ahead of it goes away. A bridge too old for the app goes before its sign-in: until it's updated, signing in fixes nothing.
 * The one-time voice nudge (§20) is an offer, not a fault, so it comes last.
 */
export const NOTICE_PRIORITY = ['backup', 'bridge-too-old', 'bridge-login', 'voice-model'] as const;
export type NoticeKind = (typeof NOTICE_PRIORITY)[number];

/** The one notice to show, or null when none wants the slot. */
export function pickNotice(wanted: Readonly<Partial<Record<NoticeKind, boolean>>>): NoticeKind | null {
  return NOTICE_PRIORITY.find((kind) => wanted[kind] === true) ?? null;
}
