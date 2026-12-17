import { describe, expect, it } from 'vitest';
import { SYNC_STEPS } from './syncSetup';
import {
  bringStart,
  checkMessage,
  DEFAULT_REPO_NAME,
  isOwner,
  isRepoName,
  moveSyncStep,
  newRepoUrl,
  newTokenUrl,
  parseRepoInput,
  PUBLIC_REPO_WARNING,
  repoPageUrl,
  syncStepNumber,
} from './syncSetup';
import type { SyncErrorKind } from './sync';

describe('sync setup steps', () => {
  it('numbers and moves through the five cards', () => {
    expect(SYNC_STEPS).toEqual(['intro', 'repo', 'token', 'paste', 'done']);
    expect(syncStepNumber('intro')).toBe(1);
    expect(syncStepNumber('done')).toBe(5);
    expect(moveSyncStep('intro', 1)).toBe('repo');
    expect(moveSyncStep('paste', -1)).toBe('token');
    expect(moveSyncStep('intro', -1)).toBeNull();
    expect(moveSyncStep('done', 1)).toBeNull();
  });
});

describe('parseRepoInput', () => {
  it.each([
    ['octo/project-board-data', 'octo', 'project-board-data'],
    ['  octo/data  ', 'octo', 'data'],
    ['https://github.com/octo/project-board-data', 'octo', 'project-board-data'],
    ['http://www.github.com/octo/data/', 'octo', 'data'],
    ['github.com/octo/data.git', 'octo', 'data'],
    ['https://github.com/octo/data/tree/main?tab=readme#top', 'octo', 'data'],
    ['git@github.com:octo/data.git', 'octo', 'data'],
    ['octo-org/my.repo_v2', 'octo-org', 'my.repo_v2'],
  ])('reads %s', (input, owner, repo) => {
    expect(parseRepoInput(input)).toEqual({ owner, repo });
  });

  it.each(['', '   ', 'octo', 'octo/', '/data', 'https://gitlab.com/octo/data', 'ftp://github.com/octo/data', '-octo/data', 'oc--to/data', 'octo/..', 'octo/.', 'octo/has space', 'octo/a?b'])(
    'rejects %j',
    (input) => {
      expect(parseRepoInput(input)).toBeNull();
    },
  );

  it('checks owners and names by GitHub’s rules', () => {
    expect(isOwner('a'.repeat(39))).toBe(true);
    expect(isOwner('a'.repeat(40))).toBe(false);
    expect(isOwner('octo-')).toBe(false);
    expect(isRepoName('r'.repeat(100))).toBe(true);
    expect(isRepoName('r'.repeat(101))).toBe(false);
  });
});

describe('GitHub links', () => {
  it('opens a new private repo with the name filled in', () => {
    const u = new URL(newRepoUrl());
    expect(u.origin + u.pathname).toBe('https://github.com/new');
    expect(u.searchParams.get('name')).toBe(DEFAULT_REPO_NAME);
    expect(u.searchParams.get('visibility')).toBe('private');
    expect(u.searchParams.has('owner')).toBe(false);
    const mine = new URL(newRepoUrl('my-board', 'octo'));
    expect(mine.searchParams.get('name')).toBe('my-board');
    expect(mine.searchParams.get('owner')).toBe('octo');
    expect(new URL(newRepoUrl('bad name', '-x')).searchParams.get('name')).toBe(DEFAULT_REPO_NAME);
    expect(new URL(newRepoUrl('bad name', '-x')).searchParams.has('owner')).toBe(false);
  });

  it('pre-fills a fine-grained token for this one repo with Contents: Read and write', () => {
    const u = new URL(newTokenUrl({ owner: 'octo', repo: 'project-board-data' }));
    expect(u.origin + u.pathname).toBe('https://github.com/settings/personal-access-tokens/new');
    expect(u.searchParams.get('name')).toBe('Projects sync: project-board-data');
    expect(u.searchParams.get('target_name')).toBe('octo');
    expect(u.searchParams.get('expires_in')).toBe('366');
    expect(u.searchParams.get('contents')).toBe('write');
    expect(u.searchParams.get('description')).toContain('octo/project-board-data');
    expect(new URL(newTokenUrl({ owner: 'o', repo: 'r'.repeat(80) })).searchParams.get('name')).toHaveLength(40);
  });

  it('links the repo page', () => {
    expect(repoPageUrl({ owner: 'octo', repo: 'data' })).toBe('https://github.com/octo/data');
  });
});

describe('checkMessage', () => {
  const kinds: SyncErrorKind[] = ['auth', 'forbidden', 'notFound', 'rateLimit', 'conflict', 'server', 'network', 'invalid', 'renew'];
  it.each(kinds)('says what went wrong with %s and how to fix it', (kind) => {
    const m = checkMessage(kind);
    expect(m.title.length).toBeGreaterThan(10);
    expect(m.fix.length).toBeGreaterThan(10);
  });

  it('points each fix at the right place', () => {
    expect(checkMessage('auth').fix).toMatch(/expired/);
    expect(checkMessage('notFound').fix).toMatch(/Only select repositories/);
    expect(checkMessage('forbidden').fix).toMatch(/Contents to Read and write/);
    expect(PUBLIC_REPO_WARNING).toMatch(/private/);
  });
});

describe('bringStart (§19.1)', () => {
  it('signs in when the bridge offers it, else starts the token cards at the repository', () => {
    expect(bringStart(true)).toBe('bring');
    expect(bringStart(false)).toBe('repo');
  });
});
