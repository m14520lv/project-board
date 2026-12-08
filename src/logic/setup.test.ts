import { describe, expect, it } from 'vitest';
import { makeBoard, makeProject, T0 } from '../test/factories';
import { parseBoard } from './schema';
import { bridgeInstallCommand, completeSetup, moveStep, needsSetup, SETUP_STEPS, SETUP_TITLES, stepNumber, type SetupGate } from './setup';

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

describe('steps', () => {
  it('runs welcome, data, connections, features, each with a title', () => {
    expect(SETUP_STEPS).toEqual(['welcome', 'data', 'connections', 'features']);
    expect(SETUP_STEPS.map((s) => SETUP_TITLES[s])).toEqual(['Welcome', 'Your data', 'Connections', 'Features']);
    expect(SETUP_STEPS.map(stepNumber)).toEqual([1, 2, 3, 4]);
  });

  it('moves forward and back, and stops at both ends', () => {
    expect(moveStep('welcome', 1)).toBe('data');
    expect(moveStep('features', -1)).toBe('connections');
    expect(moveStep('features', 1)).toBeNull();
    expect(moveStep('welcome', -1)).toBeNull();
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
