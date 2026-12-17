import { wantsAccurateNudge } from '../logic/voiceStatus';
import { useBoard } from '../store/board';
import { useToasts } from '../store/toasts';
import { getToken } from '../tracker/bridge';
import { downloadModel, getVoiceStatus } from './client';
import { dismissNudge, nudgeDismissed, postToMac, useVoiceNudge, voiceUsed } from './mac';

/**
 * The one-time "Want more accurate text?" line (§20): after voice was used and the accurate model isn't on this Mac.
 * One status read per page, never a poll. It waits its turn in the notice budget (§9.1), and once dismissed or used
 * it never comes back on this device.
 */

let checked = false;

export async function checkNudge(): Promise<void> {
  if (checked || useBoard.getState().mode === 'demo' || !getToken() || !voiceUsed() || nudgeDismissed()) return;
  checked = true;
  try {
    const status = await getVoiceStatus();
    useVoiceNudge.setState({ wanted: wantsAccurateNudge(voiceUsed(), nudgeDismissed(), status.accurate.state) });
  } catch {
    // An older bridge, or none answering: nothing to offer.
  }
}

export async function downloadFromNudge(): Promise<void> {
  dismissNudge();
  try {
    await downloadModel();
    useToasts.getState().show('Downloading the accurate model. Settings → Voice shows how far along it is.');
  } catch {
    if (postToMac({ type: 'download-model' })) return;
    useToasts.getState().show('Couldn’t start the download. Try again from Settings → Voice.');
  }
}
