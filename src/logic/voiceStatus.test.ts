import { describe, expect, it } from 'vitest';
import {
  accurateLine,
  cloudErrorText,
  DEFAULT_VOICE_PREFS,
  liveEngine,
  modelErrorText,
  progressRatio,
  progressText,
  quotaUsed,
  readAccurate,
  readVoicePrefs,
  readVoiceStatus,
  readWordLimit,
  resetsText,
  usageText,
  wantsAccurateNudge,
  type AccurateModel,
} from './voiceStatus';

const status = {
  slack: { canSend: true },
  live: {
    apple: true,
    speechify: {
      connected: true,
      last4: 'a1B2',
      wordsUsed: 87_700,
      wordLimit: 500_000,
      resetsAt: '2027-01-01T08:00:00.000Z',
      usage: { sttSeconds: 11_520, costUsd: 4.1, asOf: '2026-12-02T17:00:00.000Z' },
    },
  },
  accurate: { state: 'downloading', source: 'own', progress: { bytes: 1.2e9, total: 3e9 }, loaded: false },
  labels: { speechify: 'Parrot', accurate: 'Scribe', sharedSource: 'Other App', signupUrl: 'https://parrot.example/signup' },
};

describe('reading /voice/status (§20)', () => {
  it('reads a full answer', () => {
    expect(readVoiceStatus(status)).toEqual({
      slack: { canSend: true },
      live: { speechify: { ...status.live.speechify, error: null } },
      accurate: { ...status.accurate, error: null },
      labels: status.labels,
    });
  });

  it('is null for anything that is not a voice status', () => {
    expect(readVoiceStatus(null)).toBeNull();
    expect(readVoiceStatus({ ok: true })).toBeNull();
    expect(readVoiceStatus({ ...status, accurate: { state: 'melting' } })).toBeNull();
  });

  it('falls back part by part, and never keeps more than a 4-character tail of a key', () => {
    const r = readVoiceStatus({
      accurate: { state: 'error', error: '  Not enough disk space  ', loaded: 'yes', progress: { bytes: -1 } },
      live: { speechify: { connected: true, last4: 'sk-live-abcdef', wordsUsed: -5, resetsAt: 'soon', error: ' ' } },
      labels: { speechify: ' ', accurate: 'A'.repeat(60), sharedSource: 7, signupUrl: 'javascript:alert(1)' },
    })!;
    expect(r.slack).toEqual({ canSend: false });
    expect(r.accurate).toEqual({ state: 'error', source: null, progress: null, loaded: false, error: 'Not enough disk space' });
    expect(r.live.speechify).toEqual({ connected: true, last4: null, wordsUsed: 0, wordLimit: 0, resetsAt: null, usage: null, error: null });
    expect(r.labels).toEqual({ speechify: 'Cloud live', accurate: 'A'.repeat(40), sharedSource: null, signupUrl: null });
    for (const bad of ['http://parrot.example/', 'https://a b', `https://x.example/${'a'.repeat(200)}`, 42]) {
      expect(readVoiceStatus({ ...status, labels: { ...status.labels, signupUrl: bad } })!.labels.signupUrl, String(bad)).toBeNull();
    }
    expect(readVoiceStatus({ ...status, labels: { ...status.labels, sharedSource: '  ' } })!.labels.sharedSource).toBeNull();
    expect(readVoiceStatus({ accurate: { state: 'ready' }, live: {}, labels: 'x' })!.labels).toEqual({ speechify: 'Cloud live', accurate: 'Accurate', sharedSource: null, signupUrl: null });
  });

  it('reads the model routes, bare or wrapped', () => {
    expect(readAccurate({ accurate: { state: 'paused' } })).toMatchObject({ state: 'paused' });
    expect(readAccurate({ state: 'ready', source: 'shared' })).toMatchObject({ state: 'ready', source: 'shared' });
    expect(readAccurate({ state: 'gone' })).toBeNull();
    expect(readAccurate(null)).toBeNull();
  });

  it('keeps setup phases and pending key checks separate from download bytes and missing keys', () => {
    const raw = { ...status, live: { speechify: { connected: false, pending: true } } };
    const read = (phase: string) => readVoiceStatus({ ...raw, accurate: { ...status.accurate, phase } })!;
    expect(read('runtime').live.speechify.pending).toBe(true);
    expect(accurateLine(read('runtime').accurate, null)).toBe('Preparing the accurate model…');
    expect(accurateLine(read('verify').accurate, null)).toBe('Verifying the accurate model…');
    expect(accurateLine(read('model').accurate, null)).toBe('Downloading… 1.2 of 3.0 GB');
    expect(read('unknown').accurate.phase).toBeNull();
  });
});

describe('the accurate model card', () => {
  const model = (over: Partial<AccurateModel>): AccurateModel => ({ state: 'not_installed', source: null, progress: null, loaded: false, error: null, ...over });

  it('words every state', () => {
    const progress = { bytes: 1.23e9, total: 3e9 };
    expect(accurateLine(model({}), null)).toBe('Not installed');
    expect(accurateLine(model({ state: 'downloading', progress }), null)).toBe('Downloading… 1.2 of 3.0 GB');
    expect(accurateLine(model({ state: 'downloading' }), null)).toBe('Downloading…');
    expect(accurateLine(model({ state: 'paused', progress }), null)).toBe('Paused · 1.2 of 3.0 GB');
    expect(accurateLine(model({ state: 'paused' }), null)).toBe('Paused');
    expect(accurateLine(model({ state: 'ready', source: 'own' }), 'Other App')).toBe('Ready');
    expect(accurateLine(model({ state: 'ready', source: 'shared' }), 'Other App')).toBe('Ready · Using Other App’s copy');
    expect(accurateLine(model({ state: 'ready', source: 'shared' }), null)).toBe('Ready · Using another app’s copy');
    expect(accurateLine(model({ state: 'error', error: 'disk_space' }), null)).toBe('Not enough free space (about 3 GB). Free some up, then try again.');
    expect(accurateLine(model({ state: 'error' }), null)).toBe('The download didn’t finish. Try again: it picks up where it stopped.');
    expect(accurateLine(model({ state: 'unsupported' }), null)).toBe('Needs an Apple Silicon Mac');
  });

  it('words the bridge’s download error codes, never showing a code', () => {
    for (const code of ['disk_space', 'no_registry', 'runtime_failed', 'download_failed', 'verify_failed', 'something_new', null]) {
      expect(modelErrorText(code), String(code)).not.toMatch(/_/);
    }
    expect(modelErrorText('verify_failed')).toBe('The download didn’t check out, so it isn’t used. Try again.');
    expect(modelErrorText('runtime_failed')).toBe(modelErrorText('no_registry'));
  });

  it('measures progress within 0 to 1', () => {
    expect(progressRatio(null)).toBe(0);
    expect(progressRatio({ bytes: 5, total: 0 })).toBe(0);
    expect(progressRatio({ bytes: 1, total: 4 })).toBe(0.25);
    expect(progressRatio({ bytes: 9, total: 4 })).toBe(1);
    expect(progressText({ bytes: 9e9, total: 3e9 })).toBe('3.0 of 3.0 GB');
    expect(progressText({ bytes: 1, total: 0 })).toBeNull();
  });
});

describe('the cloud live card', () => {
  it('words why the key stopped working, never showing a code', () => {
    expect(cloudErrorText(null)).toBeNull();
    for (const code of ['invalid_key', 'insufficient_scope', 'payment_required', 'no_access', 'no_dictation_access', 'rate_limited']) {
      expect(cloudErrorText(code), code).not.toMatch(/_/);
    }
    expect(cloudErrorText('invalid_key')).toBe('The key stopped working. Replace it with a new one.');
    expect(cloudErrorText('no_access')).toBe(cloudErrorText('no_dictation_access'));
  });

  it('measures the word budget', () => {
    expect(quotaUsed({ wordsUsed: 125_000, wordLimit: 500_000 })).toBe(0.25);
    expect(quotaUsed({ wordsUsed: 9, wordLimit: 0 })).toBe(1);
    expect(quotaUsed({ wordsUsed: 900, wordLimit: 500 })).toBe(1);
  });

  it('says when it resets and what the provider reports', () => {
    expect(resetsText('2027-01-01T08:00:00.000Z')).toBe('Resets Jan 1');
    expect(resetsText(null)).toBeNull();
    expect(usageText({ sttSeconds: 11_520, costUsd: 4.1, asOf: '2026-12-02T17:00:00.000Z' })).toBe('3 h 12 min this month · $4.10');
    expect(usageText({ sttSeconds: 600, costUsd: 0, asOf: '2026-12-02T17:00:00.000Z' })).toBe('10 min this month · $0.00');
    expect(usageText(null)).toBeNull();
  });

  it('reads a typed limit', () => {
    expect(readWordLimit('500,000')).toBe(500_000);
    expect(readWordLimit(' 250 000 ')).toBe(250_000);
    for (const bad of ['', 'lots', '999', '1e6', '-5000', '200000000']) expect(readWordLimit(bad)).toBeNull();
  });
});

describe('device choices and the nudge', () => {
  it('reads saved choices, defaulting to the on-device engine with the accurate pass on', () => {
    expect(readVoicePrefs(null)).toEqual(DEFAULT_VOICE_PREFS);
    expect(readVoicePrefs('{')).toEqual(DEFAULT_VOICE_PREFS);
    expect(readVoicePrefs('{"live":"cloud","accurate":false}')).toEqual({ live: 'cloud', accurate: false });
    expect(readVoicePrefs('{"live":"moon"}')).toEqual({ live: 'apple', accurate: true });
  });

  it('uses cloud live only while a key is connected', () => {
    expect(liveEngine({ live: 'cloud', accurate: true }, true)).toBe('cloud');
    expect(liveEngine({ live: 'cloud', accurate: true }, false)).toBe('apple');
    expect(liveEngine({ live: 'apple', accurate: true }, true)).toBe('apple');
  });

  it('offers the model once voice was used without it, until dismissed', () => {
    expect(wantsAccurateNudge(true, false, 'not_installed')).toBe(true);
    expect(wantsAccurateNudge(false, false, 'not_installed')).toBe(false);
    expect(wantsAccurateNudge(true, true, 'not_installed')).toBe(false);
    for (const s of ['downloading', 'paused', 'ready', 'error', 'unsupported', null] as const) expect(wantsAccurateNudge(true, false, s)).toBe(false);
  });
});
