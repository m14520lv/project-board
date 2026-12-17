import { describe, expect, it } from 'vitest';
import {
  DEVICE_PAGE,
  installUrl,
  preselectRepo,
  readCreatedRepo,
  readDevicePoll,
  readDeviceStart,
  readInstallations,
  readLogin,
  readRepos,
  readSignInInfo,
  readTokens,
  refreshExpired,
  refreshFailure,
  REFRESH_EARLY_MS,
  shouldRefresh,
  signInMessage,
  sortRepos,
  suggestRepoName,
  type PickRepo,
  type SignInProblem,
} from './githubAuth';

const NOW = 1_800_000_000_000;
const ACCESS = 'ghu_' + 'a'.repeat(36);
const REFRESH = 'ghr_' + 'b'.repeat(76);
const FLOW = 'AbCdEfGhIjKlMnOpQrStUv';

describe('readDeviceStart', () => {
  it('reads a start answer and always points at GitHub’s own page', () => {
    expect(readDeviceStart({ flow: FLOW, userCode: 'WDJB-MJHT', verificationUri: 'https://evil.example/', expiresIn: 899, interval: 5 })).toEqual({
      flow: FLOW,
      userCode: 'WDJB-MJHT',
      verificationUri: DEVICE_PAGE,
      expiresIn: 899,
      interval: 5,
    });
  });

  it('falls back to safe timings and clamps them', () => {
    expect(readDeviceStart({ flow: FLOW, userCode: 'AAAA-1111' })).toMatchObject({ expiresIn: 900, interval: 5 });
    expect(readDeviceStart({ flow: FLOW, userCode: 'AAAA-1111', expiresIn: 99_999, interval: 999 })).toMatchObject({ expiresIn: 1800, interval: 120 });
    expect(readDeviceStart({ flow: FLOW, userCode: 'AAAA-1111', expiresIn: -1, interval: 1.5 })).toMatchObject({ expiresIn: 900, interval: 5 });
    expect(readDeviceStart({ flow: FLOW, userCode: 'AAAA-1111', interval: 2 })).toMatchObject({ interval: 5 });
  });

  it('rejects anything that isn’t a flow id and a code', () => {
    expect(readDeviceStart(null)).toBeNull();
    expect(readDeviceStart([FLOW])).toBeNull();
    expect(readDeviceStart({ flow: 'short', userCode: 'WDJB-MJHT' })).toBeNull();
    expect(readDeviceStart({ flow: 7, userCode: 'WDJB-MJHT' })).toBeNull();
    expect(readDeviceStart({ flow: FLOW, userCode: '<b>hi</b>' })).toBeNull();
    expect(readDeviceStart({ flow: FLOW, userCode: 42 })).toBeNull();
  });
});

describe('readTokens', () => {
  it('turns lifetimes into absolute times', () => {
    expect(readTokens({ accessToken: ACCESS, refreshToken: REFRESH, expiresIn: 28_800, refreshTokenExpiresIn: 15_897_600 }, NOW)).toEqual({
      accessToken: ACCESS,
      refreshToken: REFRESH,
      expiresAt: NOW + 28_800_000,
      refreshExpiresAt: NOW + 15_897_600_000,
    });
  });

  it('assumes GitHub’s defaults when lifetimes are missing', () => {
    expect(readTokens({ accessToken: ACCESS, refreshToken: REFRESH }, NOW)).toMatchObject({ expiresAt: NOW + 8 * 3600_000, refreshExpiresAt: NOW + 15_897_600_000 });
  });

  it('treats a token without a refresh token as non-expiring', () => {
    expect(readTokens({ accessToken: ACCESS, refreshToken: 'not a token!', expiresIn: 60 }, NOW)).toEqual({
      accessToken: ACCESS,
      refreshToken: null,
      expiresAt: null,
      refreshExpiresAt: null,
    });
  });

  it('rejects a missing or malformed access token', () => {
    expect(readTokens({}, NOW)).toBeNull();
    expect(readTokens({ accessToken: 'has space in it, not allowed' }, NOW)).toBeNull();
    expect(readTokens({ accessToken: 12 }, NOW)).toBeNull();
  });
});

describe('readDevicePoll', () => {
  it('reads each status', () => {
    expect(readDevicePoll({ status: 'denied' }, NOW)).toEqual({ status: 'denied' });
    expect(readDevicePoll({ status: 'expired' }, NOW)).toEqual({ status: 'expired' });
    expect(readDevicePoll({ status: 'pending', interval: 10 }, NOW)).toEqual({ status: 'pending', interval: 10 });
    expect(readDevicePoll({ status: 'authorized', accessToken: ACCESS }, NOW)).toEqual({
      status: 'authorized',
      tokens: { accessToken: ACCESS, refreshToken: null, expiresAt: null, refreshExpiresAt: null },
    });
  });

  it('keeps waiting on anything it can’t read', () => {
    expect(readDevicePoll({ status: 'authorized' }, NOW)).toEqual({ status: 'pending', interval: 5 });
    expect(readDevicePoll('nope', NOW)).toEqual({ status: 'pending', interval: 5 });
  });
});

describe('refresh rules', () => {
  it('refreshes only an expiring token close to its end', () => {
    expect(shouldRefresh({ refreshToken: REFRESH, expiresAt: NOW + REFRESH_EARLY_MS }, NOW)).toBe(true);
    expect(shouldRefresh({ refreshToken: REFRESH, expiresAt: NOW + REFRESH_EARLY_MS + 1 }, NOW)).toBe(false);
    expect(shouldRefresh({ refreshToken: null, expiresAt: NOW }, NOW)).toBe(false);
    expect(shouldRefresh({ refreshToken: REFRESH, expiresAt: null }, NOW)).toBe(false);
  });

  it('knows when the refresh token itself has run out', () => {
    expect(refreshExpired({ refreshExpiresAt: NOW }, NOW)).toBe(true);
    expect(refreshExpired({ refreshExpiresAt: NOW + 1 }, NOW)).toBe(false);
    expect(refreshExpired({ refreshExpiresAt: null }, NOW)).toBe(false);
  });

  it('asks to sign in again only when a refresh will never work on its own', () => {
    for (const kind of ['signed_out', 'unpaired', 'not_found', 'github_setup', 'bad_request']) expect(refreshFailure(kind)).toBe('auth');
    for (const kind of ['offline', 'timeout', 'rate_limited', 'error', 'needs_network']) expect(refreshFailure(kind)).toBe('renew');
  });
});

describe('sign-in info', () => {
  it('reads the capability and a valid app slug', () => {
    expect(readSignInInfo('ready', { clientId: 'Iv23abc', appSlug: 'my-project-board' })).toEqual({ ready: true, appSlug: 'my-project-board' });
    expect(readSignInInfo('off', undefined)).toEqual({ ready: false, appSlug: null });
    expect(readSignInInfo('ready', { appSlug: '../evil' })).toEqual({ ready: true, appSlug: null });
    expect(readSignInInfo('ready', { appSlug: 5 })).toEqual({ ready: true, appSlug: null });
  });

  it('links the install page only for a valid slug', () => {
    expect(installUrl('my-project-board')).toBe('https://github.com/apps/my-project-board/installations/new');
    expect(installUrl(null)).toBeNull();
    expect(installUrl('Bad Slug')).toBeNull();
  });
});

describe('account readers', () => {
  it('reads the login', () => {
    expect(readLogin({ login: 'octo-cat' })).toBe('octo-cat');
    expect(readLogin({ login: '-bad' })).toBeNull();
    expect(readLogin({})).toBeNull();
  });

  it('reads installations and skips broken ones', () => {
    expect(
      readInstallations({
        installations: [
          { id: 1, account: { login: 'octo' }, repository_selection: 'all' },
          { id: 2, account: { login: 'org' }, repository_selection: 'selected' },
          { id: 3, account: { login: 'odd' } },
          { id: 0, account: { login: 'zero' } },
          { id: 1.5, account: { login: 'frac' } },
          { id: '4', account: { login: 'str' } },
          { id: 5, account: { login: '' } },
          { id: 6 },
          null,
        ],
      }),
    ).toEqual([
      { id: 1, account: 'octo', selection: 'all' },
      { id: 2, account: 'org', selection: 'selected' },
      { id: 3, account: 'odd', selection: 'selected' },
    ]);
    expect(readInstallations({})).toEqual([]);
    expect(readInstallations(null)).toEqual([]);
  });

  it('reads repositories, treating unknown visibility as private', () => {
    expect(
      readRepos({
        repositories: [
          { owner: { login: 'octo' }, name: 'project-board-data', private: true, pushed_at: '2026-12-01T00:00:00Z' },
          { owner: { login: 'octo' }, name: 'site', private: false },
          { owner: { login: 'octo' }, name: 'notes' },
          { owner: { login: 'octo' }, name: 'bad name' },
          { owner: {}, name: 'x' },
          { name: 'y' },
        ],
      }),
    ).toEqual([
      { owner: 'octo', repo: 'project-board-data', private: true, pushedAt: '2026-12-01T00:00:00Z' },
      { owner: 'octo', repo: 'site', private: false, pushedAt: '' },
      { owner: 'octo', repo: 'notes', private: true, pushedAt: '' },
    ]);
    expect(readRepos({ repositories: 'no' })).toEqual([]);
  });

  it('reads a created repository', () => {
    expect(readCreatedRepo({ owner: { login: 'octo' }, name: 'project-board-data', private: true })).toEqual({
      owner: 'octo',
      repo: 'project-board-data',
      private: true,
      pushedAt: '',
    });
    expect(readCreatedRepo({ message: 'Validation Failed' })).toBeNull();
  });
});

describe('picker helpers', () => {
  const repo = (name: string, pushedAt = '', owner = 'octo'): PickRepo => ({ owner, repo: name, private: true, pushedAt });

  it('puts board repos first, then the most recently pushed, and drops duplicates', () => {
    const sorted = sortRepos([
      repo('zeta', '2026-01-01'),
      repo('alpha', '2026-03-01'),
      repo('my-board', '2025-01-01'),
      repo('Project-Board-Data', '2024-01-01'),
      repo('beta', '2026-03-01'),
      repo('alpha', '2026-03-01', 'OCTO'),
      repo('older', '2026-02-01'),
    ]);
    expect(sorted.map((r) => r.repo)).toEqual(['Project-Board-Data', 'my-board', 'alpha', 'beta', 'older', 'zeta']);
  });

  it('suggests the default name, or the next free number', () => {
    expect(suggestRepoName([])).toBe('project-board-data');
    expect(suggestRepoName(['Project-Board-Data'])).toBe('project-board-data-2');
    expect(suggestRepoName(['project-board-data', 'project-board-data-2'])).toBe('project-board-data-3');
  });

  it('preselects the default name, else the only repo', () => {
    expect(preselectRepo([repo('a'), repo('project-board-data')])?.repo).toBe('project-board-data');
    expect(preselectRepo([repo('only')])?.repo).toBe('only');
    expect(preselectRepo([repo('a'), repo('b')])).toBeNull();
    expect(preselectRepo([])).toBeNull();
    // Bring your board: someone who already syncs gets an existing repo chosen, never Create.
    expect(preselectRepo([repo('a'), repo('b')], true)?.repo).toBe('a');
    expect(preselectRepo([repo('a'), repo('project-board-data')], true)?.repo).toBe('project-board-data');
    expect(preselectRepo([], true)).toBeNull();
  });
});

describe('signInMessage', () => {
  it('gives every problem a title and a fix', () => {
    const all: SignInProblem[] = ['denied', 'expired', 'setup', 'bridge', 'pairing', 'github', 'nameTaken', 'createForbidden', 'badName'];
    const titles = new Set<string>();
    for (const p of all) {
      const m = signInMessage(p);
      expect(m.title.length).toBeGreaterThan(5);
      expect(m.fix.length).toBeGreaterThan(5);
      titles.add(m.title);
    }
    expect(titles.size).toBe(all.length);
  });
});
