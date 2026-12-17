import { readAccurate, readVoiceStatus, type AccurateModel, type VoiceStatus } from '../logic/voiceStatus';
import { BridgeError, call } from '../tracker/bridge';

/**
 * §20 the bridge's voice routes, with the pairing token like every other call. A bridge from before voice answers 404
 * (`not_found`). Adding a cloud key is never offered here: it goes into the Mac app or the bridge's own setup page.
 */

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export async function getVoiceStatus(): Promise<VoiceStatus> {
  const status = readVoiceStatus(await call('/voice/status'));
  if (!status) throw new BridgeError('error');
  return status;
}

const model = async (path: string, init: RequestInit): Promise<AccurateModel | null> => readAccurate(await call(path, init));

export const downloadModel = () => model('/voice/model/download', json('POST', {}));
export const pauseModel = () => model('/voice/model/pause', json('POST', {}));
export const removeModel = () => model('/voice/model', { method: 'DELETE' });

export async function setWordLimit(words: number): Promise<void> {
  await call('/voice/speechify/limit', json('PUT', { words }));
}

export async function removeCloudKey(): Promise<void> {
  await call('/voice/speechify/key', { method: 'DELETE' });
}

/**
 * The bridge's voice setup page, where a cloud key can be pasted outside the website: the bridge starts it on a
 * one-time link of its own and goes on to it, with the key step first.
 */
export const bridgeSetupUrl = (origin: string): string => `${origin}/setup?step=speechify`;
