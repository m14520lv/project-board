import { describe, expect, it } from 'vitest';
import { backupMethod, backupNotice, fingerprint, hasRealContent, readBackupStatus, readSnooze, savedAgo, storageLine, type NoticeInput } from './backup';
import { d, makeBoard, makeItem, makeProject, makeStatus, T0 } from '../test/factories';

describe('fingerprint', () => {
  it('is stable, short, and changes with the text', () => {
    expect(fingerprint('')).toBe('811c9dc5');
    expect(fingerprint('{"a":1}')).toBe(fingerprint('{"a":1}'));
    expect(fingerprint('{"a":1}')).not.toBe(fingerprint('{"a":2}'));
    expect(fingerprint('x'.repeat(10_000))).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('hasRealContent', () => {
  it('is false for an empty board and for blank or removed projects', () => {
    expect(hasRealContent(makeBoard())).toBe(false);
    expect(hasRealContent(makeBoard([makeProject({ title: '  ' })]))).toBe(false);
    expect(hasRealContent(makeBoard([makeProject({ deletedAt: T0 })]))).toBe(false);
    expect(hasRealContent(makeBoard([makeProject({ title: '', items: [makeItem({ text: ' ' }), makeItem({ id: 'i2', text: 'Gone', deletedAt: T0 })] })]))).toBe(false);
    expect(hasRealContent(makeBoard([makeProject({ title: '', status: { current: makeStatus({ text: '' }), history: [] } })]))).toBe(false);
  });

  it('is true for a titled project, an item, or a status', () => {
    expect(hasRealContent(makeBoard([makeProject({ title: 'Launch' })]))).toBe(true);
    expect(hasRealContent(makeBoard([makeProject({ title: '', items: [makeItem({ text: 'Call Sam' })] })]))).toBe(true);
    expect(hasRealContent(makeBoard([makeProject({ title: '', status: { current: makeStatus(), history: [] } })]))).toBe(true);
    // Archived projects still count: they're on the board's archive.
    expect(hasRealContent(makeBoard([makeProject({ archivedAt: T0 })]))).toBe(true);
  });
});

describe('backupMethod', () => {
  it('prefers the bridge, then a file the browser can write, then a download', () => {
    expect(backupMethod({ bridge: true, fileApi: true })).toBe('bridge');
    expect(backupMethod({ bridge: true, fileApi: false })).toBe('bridge');
    expect(backupMethod({ bridge: false, fileApi: true })).toBe('file');
    expect(backupMethod({ bridge: false, fileApi: false })).toBe('download');
  });
});

describe('storageLine', () => {
  it('pairs each state with words', () => {
    expect(storageLine('kept')).toMatchObject({ tone: 'ok', word: 'Kept' });
    expect(storageLine('may-clear')).toMatchObject({ tone: 'quiet', word: 'May be cleared by the browser' });
    expect(storageLine('may-clear').detail).toContain('Safari');
    expect(storageLine('unknown')).toMatchObject({ tone: 'quiet', word: 'Not reported' });
    for (const s of ['kept', 'may-clear', 'unknown'] as const) expect(storageLine(s).detail.length).toBeGreaterThan(10);
  });

  it('says GitHub has the board with sync on', () => {
    expect(storageLine('may-clear', true)).toMatchObject({ tone: 'quiet', word: 'May be cleared by the browser' });
    expect(storageLine('may-clear', true).detail).toContain('GitHub');
    expect(storageLine('kept', true)).toEqual(storageLine('kept'));
    expect(storageLine('unknown', true)).toEqual(storageLine('unknown'));
  });
});

describe('backupNotice', () => {
  const base: NoticeInput = { demo: false, syncOn: false, content: true, snoozedUntil: null, nowMs: 1_000_000, fileKept: false };

  it('shows on a real board with sync off', () => {
    expect(backupNotice(base)).toEqual({ label: 'Not backed up', tooltip: expect.stringContaining('only in this browser') });
  });

  it('says "Not synced" while a backup file is kept', () => {
    expect(backupNotice({ ...base, fileKept: true })?.label).toBe('Not synced');
  });

  it('hides in the demo, with sync on, on an empty board, and while snoozed', () => {
    expect(backupNotice({ ...base, demo: true })).toBeNull();
    expect(backupNotice({ ...base, syncOn: true })).toBeNull();
    expect(backupNotice({ ...base, content: false })).toBeNull();
    expect(backupNotice({ ...base, snoozedUntil: base.nowMs + 1 })).toBeNull();
  });

  it('comes back once the snooze ends', () => {
    expect(backupNotice({ ...base, snoozedUntil: base.nowMs })).not.toBeNull();
  });
});

describe('readSnooze', () => {
  it('reads positive epoch ms only', () => {
    expect(readSnooze('1700000000000')).toBe(1_700_000_000_000);
    expect(readSnooze(null)).toBeNull();
    expect(readSnooze('')).toBeNull();
    expect(readSnooze('soon')).toBeNull();
    expect(readSnooze('-5')).toBeNull();
    expect(readSnooze('Infinity')).toBeNull();
  });
});

describe('readBackupStatus', () => {
  it('reads a saved time or null, and nothing else', () => {
    expect(readBackupStatus({ savedAt: '2026-12-11T10:00:00-08:00' })).toEqual({ savedAt: '2026-12-11T18:00:00.000Z' });
    expect(readBackupStatus({ savedAt: null })).toEqual({ savedAt: null });
    expect(readBackupStatus({ savedAt: 'later' })).toBeNull();
    expect(readBackupStatus({ savedAt: 5 })).toBeNull();
    expect(readBackupStatus({})).toBeNull();
    expect(readBackupStatus(null)).toBeNull();
    expect(readBackupStatus('x')).toBeNull();
  });
});

describe('savedAgo', () => {
  const now = d(2026, 12, 11, 15, 0);
  const at = (date: Date) => date.toISOString();

  it('reads like the sync line', () => {
    expect(savedAgo(at(d(2026, 12, 11, 14, 59, )), now)).toBe('saved 1m ago');
    expect(savedAgo(new Date(now.getTime() - 10_000).toISOString(), now)).toBe('saved just now');
    expect(savedAgo(at(d(2026, 12, 11, 12, 0)), now)).toBe('saved 3h ago');
    expect(savedAgo(at(d(2026, 12, 10, 12, 0)), now)).toBe('saved yesterday');
    expect(savedAgo(at(d(2026, 12, 7, 12, 0)), now)).toBe('saved Mon');
    expect(savedAgo(at(d(2026, 11, 28, 12, 0)), now)).toBe('saved Nov 28');
    expect(savedAgo(at(d(2025, 11, 28, 12, 0)), now)).toBe('saved Nov 28, 2025');
  });
});
