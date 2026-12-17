import { describe, expect, it } from 'vitest';
import {
  auditHeading,
  auditLines,
  filterChannels,
  MAX_EXCLUDED,
  PAUSE_CHOICES,
  PAUSE_LABELS,
  pausedText,
  privacyChange,
  privacySummary,
  readAudit,
  readChannels,
  readPause,
  readPrivacy,
  toggleChannel,
  type ChatAudit,
  type ChatChannel,
  type ChatPrivacy,
} from './chatPrivacy';

// Made-up bridge answers. Wed Dec 16 2026, 9:30 Pacific (the tests run in Los Angeles time).
const NOW = new Date('2026-12-16T17:30:00Z');

const privacy = (over: Partial<ChatPrivacy> = {}): ChatPrivacy => ({
  readable: true,
  excludeDms: false,
  excludeGroupDms: false,
  excludePrivate: false,
  channels: [],
  pause: null,
  ...over,
});

const channel = (name: string, over: Partial<ChatChannel> = {}): ChatChannel => ({ id: `C0${name.toUpperCase().replace(/[^A-Z0-9]/g, '')}`, name, private: false, excluded: false, ...over });

const tally = (conversations: number, messages: number) => ({ conversations, messages });
const auditAnswer = (over: Record<string, unknown> = {}) => ({
  startedAt: '2026-12-16T17:20:00.000Z',
  finishedAt: '2026-12-16T17:21:00.000Z',
  outcome: 'ok',
  read: { channel: tally(2, 7), private: tally(1, 1), dm: tally(0, 0), group: tally(0, 0) },
  channels: ['docs', 'launch'],
  leftOut: tally(1, 3),
  toModel: 5,
  contextReads: 2,
  ...over,
});

describe('readPause', () => {
  it('reads a timed pause, normalized, and one until resumed', () => {
    expect(readPause({ until: '2026-12-16T10:30:00-08:00' })).toEqual({ until: '2026-12-16T18:30:00.000Z' });
    expect(readPause({ until: null })).toEqual({ until: null });
  });

  it('reads nothing as not paused, and a bad answer too', () => {
    expect(readPause(null)).toBeNull();
    expect(readPause(undefined)).toBeNull();
    expect(readPause({ until: 'soon' })).toBeNull();
    expect(readPause('paused')).toBeNull();
  });
});

describe('readPrivacy', () => {
  it('reads the bridge’s settings, with names it knows and the pause', () => {
    const raw = { readable: true, excludeDms: true, excludeGroupDms: false, excludePrivate: true, channels: [{ id: 'C0DOCS', name: ' docs ' }, { id: 'G0OLD', name: null }], pause: { until: null } };
    expect(readPrivacy(raw)).toEqual(privacy({ excludeDms: true, excludePrivate: true, channels: [{ id: 'C0DOCS', name: 'docs' }, { id: 'G0OLD', name: null }], pause: { until: null } }));
  });

  it('keeps what a save dropped, and reads a missing `readable` or a bad name or pause safely', () => {
    const raw = { excludeDms: false, excludeGroupDms: true, excludePrivate: false, channels: [{ id: 'C0DOCS', name: 42 }], pause: 'later', dropped: 3 };
    expect(readPrivacy(raw)).toEqual(privacy({ excludeGroupDms: true, channels: [{ id: 'C0DOCS', name: null }], dropped: 3 }));
    expect(readPrivacy({ ...raw, dropped: -1 })?.dropped).toBe(0);
  });

  it('says when the bridge’s own settings can’t be read', () => {
    expect(readPrivacy({ ...privacyChange(privacy()), channels: [], readable: false })?.readable).toBe(false);
  });

  it('rejects answers that aren’t settings', () => {
    expect(readPrivacy(null)).toBeNull();
    expect(readPrivacy({ excludeDms: 'yes', excludeGroupDms: false, excludePrivate: false, channels: [] })).toBeNull();
    expect(readPrivacy({ excludeDms: false, excludeGroupDms: false, excludePrivate: false, channels: [{ id: 'D0DM', name: 'lee' }] })).toBeNull();
    const many = Array.from({ length: MAX_EXCLUDED + 1 }, (_, i) => ({ id: `C0X${i}`, name: null }));
    expect(readPrivacy({ excludeDms: false, excludeGroupDms: false, excludePrivate: false, channels: many })).toBeNull();
  });
});

describe('privacyChange and toggleChannel', () => {
  it('sends ids only', () => {
    expect(privacyChange(privacy({ excludeDms: true, channels: [{ id: 'C0DOCS', name: 'docs' }], pause: { until: null } }))).toEqual({
      excludeDms: true,
      excludeGroupDms: false,
      excludePrivate: false,
      channels: ['C0DOCS'],
    });
  });

  it('leaves a channel out once, and lets it back in', () => {
    const docs = channel('docs');
    const out = toggleChannel(toggleChannel(privacy(), docs, true), docs, true);
    expect(out.channels).toEqual([{ id: docs.id, name: 'docs' }]);
    expect(toggleChannel(out, docs, false).channels).toEqual([]);
  });
});

describe('readChannels and filterChannels', () => {
  it('reads the picker’s list, defaulting what’s unclear', () => {
    const raw = { channels: [{ id: 'C0DOCS', name: 'docs', private: false, excluded: true }, { id: 'C0ENG', name: 'eng-web', private: 'maybe' }], paused: true };
    expect(readChannels(raw)).toEqual({ channels: [channel('docs', { excluded: true }), { id: 'C0ENG', name: 'eng-web', private: null, excluded: false }], paused: true });
    expect(readChannels({ channels: [] })).toEqual({ channels: [], paused: false });
  });

  it('rejects a list with a bad id or no name', () => {
    expect(readChannels({ channels: [{ id: 'nope', name: 'docs' }] })).toBeNull();
    expect(readChannels({ channels: [{ id: 'C0DOCS', name: '' }] })).toBeNull();
    expect(readChannels(null)).toBeNull();
  });

  it('finds channels by the start of any word, ignoring #, sorted by name', () => {
    const list = [channel('launch'), channel('eng-web'), channel('docs'), channel('eng_mobile')];
    expect(filterChannels(list, '').map((c) => c.name)).toEqual(['docs', 'eng_mobile', 'eng-web', 'launch']);
    expect(filterChannels(list, '#eng w').map((c) => c.name)).toEqual(['eng-web']);
    expect(filterChannels(list, 'MOB').map((c) => c.name)).toEqual(['eng_mobile']);
    expect(filterChannels(list, 'eb')).toEqual([]);
  });
});

describe('readAudit and its lines', () => {
  it('reads the last run, or none yet, and rejects a bad answer', () => {
    const a = readAudit({ run: auditAnswer(), paused: false });
    expect(a).toEqual({
      finishedAt: '2026-12-16T17:21:00.000Z',
      outcome: 'ok',
      read: { channel: tally(2, 7), private: tally(1, 1), dm: tally(0, 0), group: tally(0, 0) },
      channels: ['docs', 'launch'],
      leftOut: tally(1, 3),
      toModel: 5,
      contextReads: 2,
    });
    expect(readAudit({ run: null, paused: true })).toBeNull();
    expect(readAudit({ run: { finishedAt: 'yesterday' } })).toBeUndefined();
    expect(readAudit(null)).toBeUndefined();
  });

  it('defaults bad counts and names to nothing rather than inventing them', () => {
    const a = readAudit({ run: auditAnswer({ outcome: 7, read: { channel: 'lots', private: tally(0, 0), dm: tally(1, 2), group: tally(0, 0) }, channels: 'docs', leftOut: null, toModel: -3 }) })!;
    expect(a.outcome).toBe('error');
    expect(a.read.channel).toEqual(tally(0, 0));
    expect(a.channels).toEqual([]);
    expect(a.leftOut).toEqual(tally(0, 0));
    expect(a.toModel).toBe(0);
  });

  it('says what it read per type, what it left out, and what went to the AI: counts only', () => {
    expect(auditLines(readAudit({ run: auditAnswer() })!)).toEqual([
      'Channels: 7 messages in 2 conversations',
      'Private channels: 1 message in 1 conversation',
      'Left out: 3 messages in 1 conversation',
      'Sent to the AI: 5 messages, with 2 context reads',
    ]);
    const quiet: ChatAudit = { ...readAudit({ run: auditAnswer() })!, read: { channel: tally(0, 0), private: tally(0, 0), dm: tally(1, 1), group: tally(0, 0) }, leftOut: tally(0, 0), toModel: 1, contextReads: 0 };
    expect(auditLines(quiet)).toEqual(['DMs: 1 message in 1 conversation', 'Sent to the AI: 1 message']);
    expect(auditLines({ ...quiet, read: { ...quiet.read, dm: tally(0, 0) }, toModel: 0 })).toEqual(['No new messages.', 'Sent to the AI: 0 messages']);
  });

  it('heads it with the time, and why a run didn’t finish', () => {
    const a = readAudit({ run: auditAnswer() })!;
    expect(auditHeading(a, NOW)).toBe('Last check 9m ago');
    expect(auditHeading({ ...a, outcome: 'rate_limited' }, NOW)).toBe('Last check 9m ago · didn’t finish (rate limited)');
  });
});

describe('pausedText', () => {
  it('says until when, in this device’s time', () => {
    expect(pausedText({ until: null }, NOW)).toBe('Paused until you turn it back on.');
    expect(pausedText({ until: '2026-12-16T18:30:00.000Z' }, NOW)).toBe('Paused until 10:30 AM.');
    expect(pausedText({ until: '2026-12-17T16:00:00.000Z' }, NOW)).toBe('Paused until tomorrow, 8:00 AM.');
    expect(pausedText({ until: '2026-12-19T16:00:00.000Z' }, NOW)).toBe('Paused until Sat, Dec 19, 8:00 AM.');
  });

  it('reads a time already past as today', () => {
    expect(pausedText({ until: '2026-12-16T17:00:00.000Z' }, NOW)).toBe('Paused until 9:00 AM.');
  });
});

describe('privacySummary', () => {
  it('says what’s left out, in a list', () => {
    expect(privacySummary(privacy())).toBe('Reads all your conversations.');
    expect(privacySummary(privacy({ excludeDms: true }))).toBe('Leaves out DMs.');
    expect(privacySummary(privacy({ excludeDms: true, channels: [{ id: 'C0A', name: 'a' }] }))).toBe('Leaves out DMs and 1 channel.');
    expect(
      privacySummary(privacy({ excludeDms: true, excludeGroupDms: true, excludePrivate: true, channels: [{ id: 'C0A', name: 'a' }, { id: 'C0B', name: null }] })),
    ).toBe('Leaves out DMs, group DMs, private channels and 2 channels.');
  });

  it('says plainly when the bridge can’t read its settings', () => {
    expect(privacySummary(privacy({ readable: false }))).toMatch(/reads nothing/);
  });
});

describe('pause choices', () => {
  it('labels every choice', () => {
    expect(PAUSE_CHOICES.map((c) => PAUSE_LABELS[c])).toEqual(['For 1 hour', 'Until tomorrow', 'Until I turn it back on']);
  });
});
