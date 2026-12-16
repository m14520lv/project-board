import type { FakeBridge } from './bridge';

/**
 * The fake bridge's version fields and `POST /update` (§17.7, D-177), hooked into FakeBridge through its extensions.
 * On `POST /update` it answers 202, reports a step, goes away for a moment like a restarting LaunchAgent, then comes
 * back as the new commit (or the old one, after a rollback) with how it ended.
 */

export interface FakeOffer {
  available: boolean;
  latest: { version: string; commit: string } | null;
  blocked: 'local_changes' | 'branch' | 'diverged' | 'not_git' | null;
  running: { step: string } | null;
  last: { outcome: string; finishedAt: string; message: string } | null;
}

export interface FakeUpdater {
  version: string;
  commit: string;
  /** Null leaves `contract` out, like every bridge before updates (contract 1). */
  contract: number | null;
  /** Whether /health says `updater: true`. */
  updater: boolean;
  /** Null leaves `updateCommand` out. */
  updateCommand: string | null;
  /** Null leaves `update` out, like a bridge from before updates. */
  update: FakeOffer | null;
  /** How an update ends. */
  outcome: 'updated' | 'rolled_back' | 'failed';
  /** When set, `POST /update` answers this instead (no update runs). 404 is a bridge without the endpoint. */
  postAnswer: { status: number; body: unknown } | null;
  /** How long it stays away while restarting, in ms. */
  restartMs: number;
  /** An update is already running (another tab started it): `POST /update` answers 409 busy, and that one goes on. */
  busy: boolean;
  readonly posts: number[];
}

export const NEW = { version: '1.2.0', commit: 'bbbbbbb' };

const offer = (over: Partial<FakeOffer> = {}): FakeOffer => ({ available: true, latest: NEW, blocked: null, running: null, last: null, ...over });

export function installUpdater(bridge: FakeBridge, opts: Partial<Omit<FakeUpdater, 'posts'>> = {}): FakeUpdater {
  const u: FakeUpdater = {
    version: '1.1.0',
    commit: 'aaaaaaa',
    contract: 2,
    updater: true,
    updateCommand: 'npm run bridge:update',
    update: offer(),
    outcome: 'updated',
    postAnswer: null,
    restartMs: 1200,
    busy: false,
    posts: [],
    ...opts,
  };
  const later = (ms: number, run: () => void) => setTimeout(run, ms);

  bridge.extensions.push({
    health: () => ({
      version: u.version,
      commit: u.commit,
      ...(u.contract === null ? {} : { contract: u.contract }),
      ...(u.updater ? { updater: true } : {}),
      ...(u.updateCommand === null ? {} : { updateCommand: u.updateCommand }),
      ...(u.update === null ? {} : { update: u.update }),
    }),
    handle: (method, url) => {
      if (method !== 'POST' || url.pathname !== '/update') return null;
      u.posts.push(Date.now());
      if (u.postAnswer) return u.postAnswer;
      const from = u.commit;
      u.update = { ...(u.update ?? offer()), running: { step: 'installing' } };
      later(500, () => {
        u.update = { ...u.update!, running: { step: 'restarting' } };
        bridge.offline = true;
      });
      later(500 + u.restartMs, () => {
        bridge.offline = false;
        const updated = u.outcome === 'updated';
        if (updated) Object.assign(u, NEW, { contract: Math.max(u.contract ?? 1, 2) });
        const message = updated ? `Bridge updated to ${NEW.commit}.` : u.outcome === 'rolled_back' ? `went back to ${from}` : 'failed';
        u.update = offer({ available: !updated, latest: updated ? null : NEW, last: { outcome: u.outcome, finishedAt: new Date().toISOString(), message } });
      });
      return u.busy ? { status: 409, body: { error: 'busy' } } : { status: 202, body: { started: true, from } };
    },
  });
  return u;
}
