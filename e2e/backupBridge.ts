import type { FakeBridge } from './bridge';

/**
 * The fake bridge's §2.5 backup endpoints (`PUT /backup`, `GET /backup/status`, `POST /backup/reveal`), hooked into
 * FakeBridge through its extensions. Nothing touches the disk: saves are kept in memory for the test to read.
 */
export interface FakeBackup {
  /** What /health says; 'absent' leaves `backup` out, like a bridge from before §2.5. */
  capability: 'absent' | 'ready';
  /** Every board the app sent, as sent. */
  readonly saves: string[];
  savedAt: string | null;
  reveals: number;
  /** Answer saves with this error instead, e.g. macOS refusing the Documents folder. */
  fail: 'no_access' | null;
}

export function installBackup(bridge: FakeBridge, opts: Partial<Pick<FakeBackup, 'capability' | 'savedAt'>> = {}): FakeBackup {
  const b: FakeBackup = { capability: opts.capability ?? 'ready', saves: [], savedAt: opts.savedAt ?? null, reveals: 0, fail: null };
  bridge.extensions.push({
    capabilities: (): Record<string, string> => (b.capability === 'absent' ? {} : { backup: b.capability }),
    handle: (method, url, body) => {
      if (!url.pathname.startsWith('/backup')) return null;
      if (b.capability !== 'ready') return { status: 404, body: { error: 'not_found' } };
      if (url.pathname === '/backup' && method === 'PUT') {
        if (b.fail) return { status: 503, body: { error: b.fail } };
        const board = JSON.parse(body ?? 'null') as { schemaVersion?: unknown } | null;
        if (!board || typeof board.schemaVersion !== 'number') return { status: 400, body: { error: 'bad_request' } };
        b.saves.push(body!);
        b.savedAt = new Date().toISOString();
        return { status: 200, body: { savedAt: b.savedAt } };
      }
      if (url.pathname === '/backup/status' && method === 'GET') return { status: 200, body: { savedAt: b.savedAt } };
      if (url.pathname === '/backup/reveal' && method === 'POST') {
        if (!b.savedAt) return { status: 404, body: { error: 'not_found' } };
        b.reveals++;
        return { status: 200, body: { ok: true } };
      }
      return { status: 404, body: { error: 'not_found' } };
    },
  });
  return b;
}
