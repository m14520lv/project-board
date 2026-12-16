import type { FakeBridge } from './bridge';

/**
 * The fake bridge's GitHub sign-in (D-168): GitHub's device flow, run by the bridge, hooked into FakeBridge through its
 * extensions. It answers like the real bridge's `/github/*` endpoints. Every code and token is made up, and none is
 * shaped like a real GitHub token, so the repo's secret scan stays exact.
 */

export const USER_CODE = 'WDJB-MJHT';
export const SIGNED_IN_TOKEN = 'fake_signin_access_e2e_0001';
export const SIGNED_IN_REFRESH = 'fake_signin_refresh_e2e_0001';
export const RENEWED_TOKEN = 'fake_signin_access_e2e_0002';
export const RENEWED_REFRESH = 'fake_signin_refresh_e2e_0002';
export const APP_SLUG = 'project-board-example';
const FLOW = 'fakeFlowIdForE2eTests01';

export interface FakeSignIn {
  /** What /health says. `absent` leaves `github` out, like a bridge from before sign-in. */
  capability: 'absent' | 'off' | 'ready';
  /** What the next poll answers. `authorize()` lets it through. */
  status: 'pending' | 'authorized' | 'denied' | 'expired';
  /** The start answers 503 github_setup, like a GitHub App with device flow off. */
  setupBroken: boolean;
  /** Refresh answers 400 signed_out, like a refresh token GitHub no longer takes. */
  refreshSignedOut: boolean;
  /** Refresh answers this instead, like a reinstalled bridge (401 unpaired) or GitHub refusing the app (503 github_setup). */
  refreshError: { status: number; error: string } | null;
  starts: number;
  polls: number;
  cancels: number;
  /** The refresh token of every refresh, in order. */
  readonly refreshes: string[];
  authorize(): void;
}

export function installSignIn(bridge: FakeBridge, opts: Partial<Pick<FakeSignIn, 'capability' | 'status'>> = {}): FakeSignIn {
  const s: FakeSignIn = {
    capability: opts.capability ?? 'ready',
    status: opts.status ?? 'pending',
    setupBroken: false,
    refreshSignedOut: false,
    refreshError: null,
    starts: 0,
    polls: 0,
    cancels: 0,
    refreshes: [],
    authorize() {
      s.status = 'authorized';
    },
  };
  const tokens = (access: string, refresh: string) => ({ accessToken: access, refreshToken: refresh, expiresIn: 28_800, refreshTokenExpiresIn: 15_897_600 });
  bridge.extensions.push({
    capabilities: (): Record<string, string> => (s.capability === 'absent' ? {} : { github: s.capability }),
    health: () => (s.capability === 'ready' ? { github: { clientId: 'Iv23liFakeClientId00', appSlug: APP_SLUG } } : {}),
    handle: (method, url, body) => {
      if (method !== 'POST' || !url.pathname.startsWith('/github/')) return null;
      if (s.capability !== 'ready') return { status: 404, body: { error: 'not_found' } };
      const sent = JSON.parse(body ?? '{}') as { flow?: string; refreshToken?: string };
      switch (url.pathname) {
        case '/github/device':
          s.starts += 1;
          if (s.setupBroken) return { status: 503, body: { error: 'github_setup' } };
          return { status: 200, body: { flow: FLOW, userCode: USER_CODE, verificationUri: 'https://github.com/login/device', expiresIn: 899, interval: 5 } };
        case '/github/device/poll':
          s.polls += 1;
          if (sent.flow !== FLOW) return { status: 400, body: { error: 'bad_request' } };
          if (s.status === 'pending') return { status: 200, body: { status: 'pending', interval: 5 } };
          if (s.status === 'authorized') return { status: 200, body: { status: 'authorized', ...tokens(SIGNED_IN_TOKEN, SIGNED_IN_REFRESH) } };
          return { status: 200, body: { status: s.status } };
        case '/github/device/cancel':
          s.cancels += 1;
          return { status: 200, body: { ok: true } };
        case '/github/refresh':
          s.refreshes.push(sent.refreshToken ?? '');
          if (s.refreshSignedOut) return { status: 400, body: { error: 'signed_out' } };
          if (s.refreshError) return { status: s.refreshError.status, body: { error: s.refreshError.error } };
          return { status: 200, body: tokens(RENEWED_TOKEN, RENEWED_REFRESH) };
      }
      return { status: 404, body: { error: 'not_found' } };
    },
  });
  return s;
}
