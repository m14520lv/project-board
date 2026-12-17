import { create } from 'zustand';
import { VOICE_NUDGE_KEY, VOICE_USED_KEY } from '../logic/voiceKeys';

/**
 * Voice lives in the Project Board Mac app (§20): it records, and the page applies what belongs on the board. The app
 * says it's there with `window.projectBoardMac` and listens on `window.webkit.messageHandlers.pbVoice`. Everything
 * heavier loads only when it's needed, so the first paint pays for none of it.
 */

export interface MacVoiceMessage {
  type: 'open' | 'settings' | 'download-model' | 'add-speechify-key' | 'prefs';
  [key: string]: unknown;
}

declare global {
  interface Window {
    projectBoardMac?: { version?: string; voice?: boolean };
    webkit?: { messageHandlers?: { pbVoice?: { postMessage(message: MacVoiceMessage): void } } };
    __pbVoice?: unknown;
  }
}

/** Inside the Mac app, whichever version. */
export const inMacApp = (): boolean => typeof window !== 'undefined' && !!window.projectBoardMac;
/** Inside a Mac app that has voice. */
export const macHasVoice = (): boolean => window.projectBoardMac?.voice === true && !!window.webkit?.messageHandlers?.pbVoice;

/** Tells the Mac app something. False when there's no app to tell. */
export function postToMac(message: MacVoiceMessage): boolean {
  const handler = window.webkit?.messageHandlers?.pbVoice;
  if (!handler) return false;
  handler.postMessage(message);
  return true;
}

const flag = (key: string): boolean => {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};

export const voiceUsed = () => flag(VOICE_USED_KEY);
export const nudgeDismissed = () => flag(VOICE_NUDGE_KEY);

/** Whether the one-time "more accurate text" line wants the notice slot (§9.1). Set by `./nudge` after it checks. */
export const useVoiceNudge = create<{ wanted: boolean }>(() => ({ wanted: false }));

/** Ends the one-time offer for good on this device. */
export function dismissNudge(): void {
  try {
    localStorage.setItem(VOICE_NUDGE_KEY, '1');
  } catch {
    // Private mode: it stays away for this page.
  }
  useVoiceNudge.setState({ wanted: false });
}

/** Starts the accurate model's download from the offer; the code for it rides with Settings. */
export const downloadFromNudge = (): Promise<void> => import('../components/SettingsPanel').then((m) => m.downloadFromNudge());

/**
 * Once the board is up: inside the Mac app, hand it `window.__pbVoice`; anywhere voice was used, check whether the
 * accurate model is still missing for the one-time nudge.
 */
export function startVoice(): void {
  const offer = voiceUsed() && !nudgeDismissed();
  if (!macHasVoice() && !offer) return;
  void import('../components/SettingsPanel').then((m) => {
    if (macHasVoice()) m.installVoice();
    if (offer) void m.checkNudge();
  });
}
