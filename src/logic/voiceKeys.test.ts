import { describe, expect, it } from 'vitest';
import { VOICE_NUDGE_KEY, VOICE_PREFS_KEY, VOICE_USED_KEY } from './voiceKeys';

describe('voice storage keys', () => {
  it('are distinct and in the app’s namespace', () => {
    const keys = [VOICE_PREFS_KEY, VOICE_USED_KEY, VOICE_NUDGE_KEY];
    expect(new Set(keys).size).toBe(3);
    for (const k of keys) expect(k.startsWith('project-board:')).toBe(true);
  });
});
