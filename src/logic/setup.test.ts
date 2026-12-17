import { describe, expect, it } from 'vitest';
import { makeBoard, makeProject, T0 } from '../test/factories';
import { parseBoard } from './schema';
import { applyTourChat, bridgeInstallCommand, bringBoardLead, completeSetup, moveStop, needsSetup, resolveStop, TOUR_STOPS, tourStops, type SetupGate } from './setup';

const fresh: SetupGate = { mode: 'local', setupDone: false, deviceDone: false, hasProjects: false, syncConfigured: false, bridgePaired: false };

describe('needsSetup (§19)', () => {
  it('shows on a fresh, unconfigured local board', () => {
    expect(needsSetup(fresh)).toBe(true);
  });

  it('never shows in the demo or while loading', () => {
    expect(needsSetup({ ...fresh, mode: 'demo' })).toBe(false);
    expect(needsSetup({ ...fresh, mode: 'loading' })).toBe(false);
  });

  it('skips anything already in use: done, done on this device, projects, sync, or a paired bridge (D-131)', () => {
    expect(needsSetup({ ...fresh, setupDone: true })).toBe(false);
    expect(needsSetup({ ...fresh, deviceDone: true })).toBe(false);
    expect(needsSetup({ ...fresh, hasProjects: true })).toBe(false);
    expect(needsSetup({ ...fresh, syncConfigured: true })).toBe(false);
    expect(needsSetup({ ...fresh, bridgePaired: true })).toBe(false);
  });
});

describe('tour stops', () => {
  it('runs every stop with a bridge that offers chat', () => {
    expect(tourStops({ bridge: true, chat: true })).toEqual(['welcome', 'sync', 'tracker', 'ai', 'calendar', 'suggestions', 'chat', 'done']);
  });

  it('drops chat for a bridge without it, and swaps the bridge’s stops for the install stop without a bridge', () => {
    expect(tourStops({ bridge: true, chat: false })).toEqual(['welcome', 'sync', 'tracker', 'ai', 'calendar', 'suggestions', 'done']);
    expect(tourStops({ bridge: false, chat: true })).toEqual(['welcome', 'sync', 'bridge', 'suggestions', 'done']);
    expect(TOUR_STOPS).toHaveLength(9);
  });

  it('leaves Welcome out when the welcome board opened it (§19.1), and keeps it otherwise', () => {
    expect(tourStops({ bridge: false, chat: false, intro: false })).toEqual(['sync', 'bridge', 'suggestions', 'done']);
    expect(tourStops({ bridge: false, chat: false, intro: true })[0]).toBe('welcome');
  });

  it('moves forward and back, and stops at both ends', () => {
    const stops = tourStops({ bridge: false, chat: false });
    expect(moveStop(stops, 'welcome', 1)).toBe('sync');
    expect(moveStop(stops, 'suggestions', -1)).toBe('bridge');
    expect(moveStop(stops, 'done', 1)).toBeNull();
    expect(moveStop(stops, 'welcome', -1)).toBeNull();
    expect(moveStop(stops, 'chat', 1)).toBeNull();
  });

  it('keeps its place when the stops change under it', () => {
    const none = tourStops({ bridge: false, chat: false });
    const all = tourStops({ bridge: true, chat: true });
    expect(resolveStop(all, 'ai')).toBe('ai');
    expect(resolveStop(all, 'bridge')).toBe('tracker');
    expect(resolveStop(none, 'calendar')).toBe('bridge');
    expect(resolveStop(none, 'chat')).toBe('bridge');
    expect(resolveStop(tourStops({ bridge: true, chat: false }), 'chat')).toBe('suggestions');
    expect(resolveStop(['done'], 'bridge')).toBe('done');
    expect(resolveStop(['sync', 'done'], 'welcome')).toBe('sync');
    expect(resolveStop([], 'welcome')).toBe('welcome');
  });
});

describe('applyTourChat', () => {
  const at = '2026-12-03T00:00:00.000Z';
  it('turns chat to-dos on when the tour ends with its stop shown and the switch on', () => {
    const board = makeBoard([]);
    expect(board.settings.chat).toBe(false);
    expect(applyTourChat(board, true, true, at).settings).toMatchObject({ chat: true, updatedAt: at });
  });

  it('changes nothing when the stop never showed or the choice matches', () => {
    const board = makeBoard([]);
    expect(applyTourChat(board, true, false, at)).toBe(board);
    expect(applyTourChat(board, false, true, at)).toBe(board);
    const on = applyTourChat(board, true, true, at);
    expect(applyTourChat(on, false, true, at).settings.chat).toBe(false);
  });
});

describe('completeSetup', () => {
  it('sets the synced flag and stamps settings', () => {
    const board = makeBoard([makeProject()]);
    const next = completeSetup(board, '2026-12-03T00:00:00.000Z');
    expect(next.settings).toMatchObject({ setupDone: true, updatedAt: '2026-12-03T00:00:00.000Z' });
    expect(next.projects).toBe(board.projects);
  });

  it('returns the same board when setup is already done', () => {
    const board = completeSetup(makeBoard([]), T0);
    expect(completeSetup(board, '2026-12-04T00:00:00.000Z')).toBe(board);
  });

  it('defaults to not done for boards saved before the flag existed', () => {
    const { setupDone: _, ...old } = makeBoard([]).settings;
    const r = parseBoard({ ...makeBoard([]), settings: old });
    expect(r.kind === 'ok' && r.data.settings.setupDone).toBe(false);
  });
});

describe('bridgeInstallCommand', () => {
  it('passes this app origin to the installer', () => {
    expect(bridgeInstallCommand('https://you.github.io')).toBe('npm run bridge:install -- --origin https://you.github.io');
  });
});

describe('bringBoardLead (§19.1)', () => {
  it('asks a browser visitor whether they already use the board, and tells the Mac app why it starts empty', () => {
    expect(bringBoardLead(false)).toBe('Already use Project Board?');
    expect(bringBoardLead(true)).toBe('This app keeps its own copy.');
  });
});
