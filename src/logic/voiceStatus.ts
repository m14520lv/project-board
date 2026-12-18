import * as z from 'zod/mini';

/**
 * What the bridge says about voice (`GET /voice/status`, §20) and how Settings words it. Provider names come only from
 * the bridge's `labels`; the app's own words are generic ("cloud live", "accurate"). A Speechify-style key is never in
 * an answer: only whether one is connected and its last 4 characters, which are dropped unless they look like that.
 */

export const ACCURATE_STATES = ['not_installed', 'downloading', 'paused', 'ready', 'error', 'unsupported'] as const;
export type AccurateState = (typeof ACCURATE_STATES)[number];

/** Optional: absent, null, or not parsing all read as null. */
const opt = <T extends z.core.SomeType>(schema: T) =>
  z.catch(z.pipe(z.nullish(schema), z.transform((v: z.output<T> | null | undefined) => v ?? null)), null);
const label = (fallback: string) => z.catch(z.pipe(z.string(), z.transform((s: string) => s.trim().slice(0, 40) || fallback)), fallback);
const message = opt(z.pipe(z.string(), z.transform((s: string) => s.trim().slice(0, 200) || null)));
const count = z.catch(z.number().check(z.minimum(0)), 0);
const time = opt(z.iso.datetime({ offset: true }));

const ProgressSchema = z.object({ bytes: z.number().check(z.minimum(0)), total: z.number().check(z.minimum(0)) });

export const AccurateSchema = z.object({
  state: z.enum(ACCURATE_STATES),
  phase: z.optional(opt(z.enum(['runtime', 'model', 'verify']))),
  source: opt(z.enum(['own', 'shared'])),
  progress: opt(ProgressSchema),
  loaded: z.catch(z.boolean(), false),
  error: message,
});

const SpeechifySchema = z.object({
  connected: z.catch(z.boolean(), false),
  pending: z.optional(z.catch(z.boolean(), false)),
  last4: opt(z.string().check(z.regex(/^[A-Za-z0-9]{4}$/))),
  wordsUsed: count,
  wordLimit: count,
  resetsAt: time,
  usage: opt(z.object({ sttSeconds: z.number().check(z.minimum(0)), costUsd: z.number().check(z.minimum(0)), asOf: z.iso.datetime({ offset: true }) })),
  error: message,
});

export const VoiceStatusSchema = z.object({
  slack: z.catch(z.object({ canSend: z.catch(z.boolean(), false) }), { canSend: false }),
  live: z.object({ speechify: z.catch(SpeechifySchema, { connected: false, last4: null, wordsUsed: 0, wordLimit: 0, resetsAt: null, usage: null, error: null }) }),
  accurate: AccurateSchema,
  labels: z.catch(
    z.object({
      speechify: label('Cloud live'),
      accurate: label('Accurate'),
      sharedSource: opt(z.pipe(z.string(), z.transform((s: string) => s.trim().slice(0, 40) || null))),
      /** The provider's sign-up page, from the bridge, so this repo names no provider. Only https. */
      signupUrl: opt(z.pipe(z.string(), z.transform((s: string) => (/^https:\/\/[^\s"'<>]+$/.test(s) && s.length <= 200 ? s : null)))),
    }),
    { speechify: 'Cloud live', accurate: 'Accurate', sharedSource: null, signupUrl: null },
  ),
});

export type VoiceStatus = z.output<typeof VoiceStatusSchema>;
export type AccurateModel = z.output<typeof AccurateSchema>;
export type SpeechifyStatus = VoiceStatus['live']['speechify'];

/** The bridge's voice status, or null when it isn't one. Each optional part that doesn't parse falls back on its own. */
export function readVoiceStatus(raw: unknown): VoiceStatus | null {
  const parsed = VoiceStatusSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** The model routes answer with the model's state, bare or as `{accurate}`. */
export function readAccurate(raw: unknown): AccurateModel | null {
  const inner = raw && typeof raw === 'object' && 'accurate' in raw ? (raw as { accurate: unknown }).accurate : raw;
  const parsed = AccurateSchema.safeParse(inner);
  return parsed.success ? parsed.data : null;
}

const gb = (bytes: number) => (bytes / 1e9).toFixed(1);

/** "1.2 of 3.0 GB", or null before the size is known. */
export function progressText(progress: AccurateModel['progress']): string | null {
  if (!progress || progress.total <= 0) return null;
  return `${gb(Math.min(progress.bytes, progress.total))} of ${gb(progress.total)} GB`;
}

/** How far along, 0 to 1. */
export function progressRatio(progress: AccurateModel['progress']): number {
  if (!progress || progress.total <= 0) return 0;
  return Math.min(1, Math.max(0, progress.bytes / progress.total));
}

/** The accurate model card's state line, without the model's name. */
export function accurateLine(model: AccurateModel, sharedSource: string | null): string {
  const done = progressText(model.progress);
  switch (model.state) {
    case 'not_installed':
      return 'Not installed';
    case 'downloading':
      if (model.phase === 'runtime') return 'Preparing the accurate model…';
      if (model.phase === 'verify') return 'Verifying the accurate model…';
      return done ? `Downloading… ${done}` : 'Downloading…';
    case 'paused':
      return done ? `Paused · ${done}` : 'Paused';
    case 'ready':
      return model.source === 'shared' ? `Ready · Using ${sharedSource ?? 'another app'}’s copy` : 'Ready';
    case 'error':
      return modelErrorText(model.error);
    case 'unsupported':
      return 'Needs an Apple Silicon Mac';
  }
}

/** The bridge's download error code, in words. The code itself is never shown. */
export function modelErrorText(code: string | null): string {
  switch (code) {
    case 'disk_space':
      return 'Not enough free space (about 3 GB). Free some up, then try again.';
    case 'no_registry':
    case 'runtime_failed':
      return 'The voice runtime didn’t install. Run the bridge’s setup again.';
    case 'verify_failed':
      return 'The download didn’t check out, so it isn’t used. Try again.';
    default:
      return 'The download didn’t finish. Try again: it picks up where it stopped.';
  }
}

/** Why the cloud key stopped working (`live.speechify.error`), in words. The code itself is never shown. */
export function cloudErrorText(code: string | null): string | null {
  switch (code) {
    case null:
      return null;
    case 'invalid_key':
      return 'The key stopped working. Replace it with a new one.';
    case 'insufficient_scope':
      return 'The key can’t use dictation. Replace it with one that has the audio:dictation scope.';
    case 'payment_required':
      return 'The workspace’s balance or spend cap is used up. Check its billing.';
    case 'no_access':
    case 'no_dictation_access':
      return 'That workspace doesn’t include dictation. Use another workspace’s key.';
    default:
      return 'The key couldn’t be used last time. Voice used your Mac’s own speech instead.';
  }
}

/** The words budget as a share of the limit used, 0 to 1. */
export function quotaUsed(s: Pick<SpeechifyStatus, 'wordsUsed' | 'wordLimit'>): number {
  return s.wordLimit > 0 ? Math.min(1, s.wordsUsed / s.wordLimit) : 1;
}

/** "Resets Jan 1", in this device's calendar. */
export function resetsText(resetsAt: string | null): string | null {
  return resetsAt ? `Resets ${new Date(resetsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : null;
}

/** The provider's own usage report: "3 h 12 min this month · $4.10". */
export function usageText(usage: SpeechifyStatus['usage']): string | null {
  if (!usage) return null;
  const minutes = Math.round(usage.sttSeconds / 60);
  const h = Math.floor(minutes / 60);
  const time = h > 0 ? `${h} h ${minutes % 60} min` : `${minutes} min`;
  return `${time} this month · $${usage.costUsd.toFixed(2)}`;
}

export const MIN_WORD_LIMIT = 1_000;
export const MAX_WORD_LIMIT = 100_000_000;

/** A typed word budget ("500,000" or "500000"), or null when it isn't a whole number in range. */
export function readWordLimit(input: string): number | null {
  const digits = input.replace(/[\s,._]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  return n >= MIN_WORD_LIMIT && n <= MAX_WORD_LIMIT ? n : null;
}

/** Device-only voice choices. The Mac app reads them through `window.__pbVoice.prefs()`. */
export interface VoicePrefs {
  live: 'apple' | 'cloud';
  accurate: boolean;
}

export const DEFAULT_VOICE_PREFS: VoicePrefs = { live: 'apple', accurate: true };

export function readVoicePrefs(raw: string | null): VoicePrefs {
  try {
    const v = JSON.parse(raw ?? '') as Partial<VoicePrefs>;
    return { live: v.live === 'cloud' ? 'cloud' : 'apple', accurate: v.accurate !== false };
  } catch {
    return DEFAULT_VOICE_PREFS;
  }
}

/** Cloud live only while a key is connected; otherwise the on-device engine, whatever was chosen. */
export const liveEngine = (prefs: VoicePrefs, cloudConnected: boolean): VoicePrefs['live'] => (prefs.live === 'cloud' && cloudConnected ? 'cloud' : 'apple');

/** The one-time "more accurate text" line (§20, D-175): after voice was used without the model, until dismissed. */
export const wantsAccurateNudge = (used: boolean, dismissed: boolean, state: AccurateState | null): boolean =>
  used && !dismissed && state === 'not_installed';
