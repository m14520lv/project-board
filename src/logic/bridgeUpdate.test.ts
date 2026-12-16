import { describe, expect, it } from 'vitest';
import {
  BRIDGE_NEEDS,
  FALLBACK_UPDATE_COMMAND,
  UPDATE_WAIT_MS,
  blockText,
  contractGap,
  isWorking,
  nextRun,
  readBuild,
  resultText,
  tooOldText,
  versionLabel,
  workingText,
  type BridgeBuild,
  type UpdateRun,
} from './bridgeUpdate';

const T0 = Date.parse('2026-12-16T12:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

const build = (over: Partial<BridgeBuild> = {}): BridgeBuild => ({
  version: '1.1.0',
  commit: 'aaaaaaa',
  contract: 2,
  updater: true,
  updateCommand: 'npm run bridge:update',
  update: null,
  ...over,
});

describe('readBuild', () => {
  it('reads a bridge with the updater', () => {
    const b = readBuild({
      version: '1.1.0',
      commit: 'abc1234',
      contract: 2,
      updater: true,
      updateCommand: 'npm run bridge:update',
      update: {
        available: true,
        latest: { version: '1.2.0', commit: 'def5678' },
        behind: 3,
        blocked: null,
        running: null,
        last: { outcome: 'updated', finishedAt: '2026-12-16T12:00:00.000Z', message: 'Bridge updated to def5678.' },
      },
    });
    expect(b).toEqual({
      version: '1.1.0',
      commit: 'abc1234',
      contract: 2,
      updater: true,
      updateCommand: 'npm run bridge:update',
      update: {
        available: true,
        latest: { version: '1.2.0', commit: 'def5678' },
        blocked: null,
        running: null,
        last: { outcome: 'updated', finishedAt: '2026-12-16T12:00:00.000Z' },
      },
    });
  });

  it('reads an older bridge (no fields) as contract 1 with the generic command and no updater', () => {
    expect(readBuild({ ok: true, version: '1.0.0' })).toEqual({
      version: '1.0.0',
      commit: null,
      contract: 1,
      updater: false,
      updateCommand: FALLBACK_UPDATE_COMMAND,
      update: null,
    });
    expect(readBuild(null).contract).toBe(1);
    expect(readBuild('nope').update).toBeNull();
  });

  it('ignores malformed fields', () => {
    const b = readBuild({
      contract: 1.5,
      updater: 'yes',
      updateCommand: '   ',
      update: { available: 'true', latest: 'x', blocked: 'weird', running: { step: 7 }, last: { outcome: 'exploded' } },
    });
    expect(b.contract).toBe(1);
    expect(b.updater).toBe(false);
    expect(b.updateCommand).toBe(FALLBACK_UPDATE_COMMAND);
    expect(b.update).toEqual({ available: false, latest: null, blocked: null, running: { step: 'starting' }, last: null });
    expect(readBuild({ contract: -1 }).contract).toBe(1);
    expect(readBuild({ contract: 0 }).contract).toBe(0);
    expect(readBuild({ update: [] }).update).toBeNull();
  });

  it('keeps a known block and a last outcome without a time', () => {
    const b = readBuild({ update: { available: true, blocked: 'local_changes', last: { outcome: 'rolled_back' }, latest: { version: 3 } } });
    expect(b.update?.blocked).toBe('local_changes');
    expect(b.update?.last).toEqual({ outcome: 'rolled_back', finishedAt: null });
    expect(b.update?.latest).toEqual({ version: null, commit: null });
  });
});

describe('contract', () => {
  it('this app needs contract 1, which every bridge meets', () => {
    expect(contractGap(1)).toEqual([]);
    expect(contractGap(2)).toEqual([]);
    expect(contractGap(0)).toEqual([BRIDGE_NEEDS[0]!.breaks]);
  });

  it('lists everything that breaks below what the app needs', () => {
    const needs = [
      { contract: 1, breaks: 'a' },
      { contract: 3, breaks: 'b' },
    ];
    expect(contractGap(2, needs)).toEqual(['b']);
    expect(contractGap(0, needs)).toEqual(['a', 'b']);
    expect(tooOldText(['a', 'b'])).toBe('The bridge on this Mac is too old for this version of Project Board: a; b.');
  });
});

describe('words', () => {
  it('says why a bridge can’t update itself', () => {
    expect(blockText('local_changes')).toBe('It can’t update itself: its folder has local changes.');
    expect(blockText('branch')).toMatch(/main branch/);
    expect(blockText('diverged')).toMatch(/commits of its own/);
    expect(blockText('not_git')).toMatch(/downloaded with git/);
  });

  it('labels a version with whatever is known', () => {
    expect(versionLabel({ version: '1.2.0', commit: 'abc1234' })).toBe('1.2.0 (abc1234)');
    expect(versionLabel({ version: '1.2.0', commit: null })).toBe('1.2.0');
    expect(versionLabel({ version: null, commit: 'abc1234' })).toBe('abc1234');
    expect(versionLabel({ version: null, commit: null })).toBe('');
    expect(versionLabel(null)).toBe('');
  });

  it('says what an update is doing', () => {
    expect(workingText({ phase: 'starting' })).toBe('Updating the bridge: starting…');
    expect(workingText({ phase: 'restarting' })).toBe('Updating the bridge: restarting…');
    expect(workingText({ phase: 'running', step: 'installing' })).toBe('Updating the bridge: installing…');
    expect(workingText({ phase: 'running', step: 'rolling_back' })).toBe('Updating the bridge: going back to the previous version…');
    expect(workingText({ phase: 'running', step: 'something_new' })).toBe('Updating the bridge: something_new…');
  });

  it('says how it ended, with the command only when it helps', () => {
    const cmd = 'npm run bridge:update';
    expect(resultText({ phase: 'done', version: '1.2.0', commit: 'bbbbbbb' }, cmd)).toEqual({ text: 'Bridge updated to 1.2.0 (bbbbbbb).', command: null, warn: false });
    expect(resultText({ phase: 'done', version: null, commit: null }, cmd)?.text).toBe('Bridge updated.');
    expect(resultText({ phase: 'rolled_back' }, cmd)).toMatchObject({ command: null, warn: true });
    expect(resultText({ phase: 'rolled_back' }, cmd)?.text).toMatch(/went back to the version it had/);
    expect(resultText({ phase: 'failed' }, cmd)).toMatchObject({ command: cmd, warn: true });
    expect(resultText({ phase: 'unsupported' }, cmd)).toMatchObject({ command: cmd, warn: false });
    expect(resultText({ phase: 'limited' }, cmd)).toMatchObject({ command: null, warn: true });
    expect(resultText({ phase: 'blocked', block: 'local_changes' }, cmd)?.text).toMatch(/^It can’t update itself: its folder has local changes\. Fix that/);
    expect(resultText({ phase: 'blocked', block: null }, cmd)).toMatchObject({ command: cmd, text: 'The bridge can’t update itself. Run this in its folder:' });
    expect(resultText({ phase: 'timeout' }, cmd)).toMatchObject({ command: cmd, warn: true });
    for (const run of [{ phase: 'idle' }, { phase: 'starting' }, { phase: 'restarting' }, { phase: 'running', step: 'x' }] as UpdateRun[]) {
      expect(resultText(run, cmd)).toBeNull();
    }
  });

  it('knows which runs are still working', () => {
    expect(isWorking({ phase: 'starting' })).toBe(true);
    expect(isWorking({ phase: 'running', step: 'pulling' })).toBe(true);
    expect(isWorking({ phase: 'restarting' })).toBe(true);
    expect(isWorking({ phase: 'idle' })).toBe(false);
    expect(isWorking({ phase: 'done', version: null, commit: null })).toBe(false);
  });
});

describe('nextRun', () => {
  const later = T0 + 5000;
  const withUpdate = (update: BridgeBuild['update'], over: Partial<BridgeBuild> = {}) => build({ update, ...over });

  it('no answer while it restarts, then a timeout after the wait', () => {
    expect(nextRun('aaaaaaa', T0, later, 'offline')).toEqual({ phase: 'restarting' });
    expect(nextRun('aaaaaaa', T0, T0 + UPDATE_WAIT_MS + 1, 'offline')).toEqual({ phase: 'timeout' });
  });

  it('follows the bridge’s step while one runs', () => {
    const h = withUpdate({ available: true, latest: null, blocked: null, running: { step: 'installing' }, last: null });
    expect(nextRun('aaaaaaa', T0, later, h)).toEqual({ phase: 'running', step: 'installing' });
    expect(nextRun('aaaaaaa', T0, T0 + UPDATE_WAIT_MS + 1, h)).toEqual({ phase: 'timeout' });
  });

  it('ends on the bridge’s own outcome from this run', () => {
    const at = (outcome: 'updated' | 'current' | 'rolled_back' | 'refused' | 'failed', ms = later) =>
      withUpdate({ available: false, latest: null, blocked: null, running: null, last: { outcome, finishedAt: iso(ms) } }, { version: '1.2.0', commit: 'bbbbbbb' });
    expect(nextRun('aaaaaaa', T0, later, at('updated'))).toEqual({ phase: 'done', version: '1.2.0', commit: 'bbbbbbb' });
    expect(nextRun('aaaaaaa', T0, later, at('current'))).toEqual({ phase: 'done', version: '1.2.0', commit: 'bbbbbbb' });
    expect(nextRun('aaaaaaa', T0, later, at('rolled_back'))).toEqual({ phase: 'rolled_back' });
    expect(nextRun('aaaaaaa', T0, later, at('refused'))).toEqual({ phase: 'failed' });
    expect(nextRun('aaaaaaa', T0, later, at('failed'))).toEqual({ phase: 'failed' });
    // An outcome from an earlier update doesn't count.
    const old = withUpdate({ available: true, latest: null, blocked: null, running: null, last: { outcome: 'rolled_back', finishedAt: iso(T0 - 60_000) } });
    expect(nextRun('aaaaaaa', T0, later, old)).toEqual({ phase: 'starting' });
    const noTime = withUpdate({ available: true, latest: null, blocked: null, running: null, last: { outcome: 'updated', finishedAt: null } });
    expect(nextRun('aaaaaaa', T0, later, noTime)).toEqual({ phase: 'starting' });
  });

  it('a new commit answering counts as done; the same one keeps waiting until the wait runs out', () => {
    expect(nextRun('aaaaaaa', T0, later, build({ commit: 'ccccccc' }))).toEqual({ phase: 'done', version: '1.1.0', commit: 'ccccccc' });
    expect(nextRun('aaaaaaa', T0, later, build())).toEqual({ phase: 'starting' });
    expect(nextRun(null, T0, later, build({ commit: 'ccccccc' }))).toEqual({ phase: 'starting' });
    expect(nextRun('aaaaaaa', T0, later, build({ commit: null }))).toEqual({ phase: 'starting' });
    expect(nextRun('aaaaaaa', T0, T0 + UPDATE_WAIT_MS + 1, build())).toEqual({ phase: 'timeout' });
  });
});
