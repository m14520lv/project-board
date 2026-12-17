import { describe, expect, it } from 'vitest';
import { NOTICE_PRIORITY, pickNotice } from './notices';

describe('pickNotice (§9.1 notice budget)', () => {
  it('shows nothing when nothing asks', () => {
    expect(pickNotice({})).toBeNull();
    expect(pickNotice({ backup: false, 'bridge-login': false })).toBeNull();
  });

  it('shows the one that asks', () => {
    expect(pickNotice({ backup: true })).toBe('backup');
    expect(pickNotice({ 'bridge-login': true })).toBe('bridge-login');
  });

  it('puts data safety first, so only one shows at a time', () => {
    expect(pickNotice({ backup: true, 'bridge-login': true })).toBe('backup');
  });

  it('ranks data safety first', () => {
    expect(NOTICE_PRIORITY[0]).toBe('backup');
  });

  it('puts a bridge too old for the app after data safety and before its sign-in', () => {
    expect(pickNotice({ 'bridge-too-old': true })).toBe('bridge-too-old');
    expect(pickNotice({ backup: true, 'bridge-too-old': true, 'bridge-login': true })).toBe('backup');
    expect(pickNotice({ 'bridge-too-old': true, 'bridge-login': true })).toBe('bridge-too-old');
  });

  it('puts the voice offer last, behind every fault', () => {
    expect(pickNotice({ 'voice-model': true })).toBe('voice-model');
    expect(pickNotice({ 'voice-model': true, 'bridge-login': true })).toBe('bridge-login');
    expect(NOTICE_PRIORITY.at(-1)).toBe('voice-model');
  });
});
