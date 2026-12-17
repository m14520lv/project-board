import type { SyncErrorKind } from './sync';

/**
 * §2.3 the sync setup cards: five short steps that replace the raw owner / repo / token form. Pure helpers only; the
 * component holds the typed values and the engine does the checking.
 */
export const SYNC_STEPS = ['intro', 'repo', 'token', 'paste', 'done'] as const;
export type SyncStep = (typeof SYNC_STEPS)[number];

export const DEFAULT_REPO_NAME = 'project-board-data';

/**
 * Bring your board (§19.1): where Settings → Sync starts for someone whose board is already in a repository. With the
 * bridge's sign-in, a card whose one button signs in (pairing needs that click, D-149); otherwise the token cards at
 * the repository step, worded for one that exists.
 */
export function bringStart(signIn: boolean): 'bring' | 'repo' {
  return signIn ? 'bring' : 'repo';
}

export function syncStepNumber(step: SyncStep): number {
  return SYNC_STEPS.indexOf(step) + 1;
}

/** The step after (`1`) or before (`-1`) this one, or null past either end. */
export function moveSyncStep(step: SyncStep, by: 1 | -1): SyncStep | null {
  return SYNC_STEPS[SYNC_STEPS.indexOf(step) + by] ?? null;
}

export interface RepoRef {
  owner: string;
  repo: string;
}

// GitHub's own rules: owners are letters, digits, and single hyphens (up to 39); repo names are ASCII letters, digits,
// `.`, `-`, and `_` (up to 100), and never just `.` or `..`.
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

export const isOwner = (s: string): boolean => OWNER.test(s);
export const isRepoName = (s: string): boolean => REPO.test(s) && s !== '.' && s !== '..';

/**
 * Reads what someone pastes into the repository field: `owner/repo`, the repo's page
 * (`https://github.com/owner/repo`, with or without `.git`, a trailing slash, or a deeper path like `/tree/main`), or
 * the SSH remote (`git@github.com:owner/repo.git`). Anything else is null.
 */
export function parseRepoInput(input: string): RepoRef | null {
  let s = input.trim();
  if (!s) return null;
  const ssh = /^git@github\.com:(.+)$/i.exec(s);
  if (ssh) s = ssh[1]!;
  else if (/^(https?:\/\/)?(www\.)?github\.com\//i.test(s)) {
    s = s.replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/[?#].*$/, '');
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return null;
  const [owner = '', raw = ''] = s.split('/');
  const repo = raw.replace(/\.git$/i, '');
  return isOwner(owner) && isRepoName(repo) ? { owner, repo } : null;
}

/**
 * GitHub's new-repository page with the name and Private already chosen (documented query parameters: `name`,
 * `visibility`, `owner`). An unknown owner would be ignored by GitHub, so it's only sent when it looks valid.
 */
export function newRepoUrl(name: string = DEFAULT_REPO_NAME, owner?: string): string {
  const q = new URLSearchParams({ name: isRepoName(name) ? name : DEFAULT_REPO_NAME, visibility: 'private' });
  if (owner && isOwner(owner)) q.set('owner', owner);
  return `https://github.com/new?${q.toString()}`;
}

/**
 * GitHub's new fine-grained token page, pre-filled through its documented template parameters: `name` (40 characters
 * at most), `description`, `target_name` (the resource owner), `expires_in` (days, 1–366), and `contents=write`. The
 * repository itself can't be pre-selected, so the card says to pick "Only select repositories".
 */
export function newTokenUrl(ref: RepoRef): string {
  const q = new URLSearchParams({
    name: `Projects sync: ${ref.repo}`.slice(0, 40),
    description: `Lets the Projects board read and write data.json in ${ref.owner}/${ref.repo}.`,
    target_name: ref.owner,
    expires_in: '366',
    contents: 'write',
  });
  return `https://github.com/settings/personal-access-tokens/new?${q.toString()}`;
}

export const repoPageUrl = (ref: RepoRef): string => `https://github.com/${ref.owner}/${ref.repo}`;

/** Where to manage the token later, in GitHub's own words. */
export const TOKEN_SETTINGS_PATH = 'GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens';

/** What "Test & turn on sync" found. `public` still works; it only warns. */
export type SyncCheck = { kind: 'ok'; private: boolean } | { kind: 'error'; error: SyncErrorKind };

export interface CheckMessage {
  title: string;
  fix: string;
}

/** Plain words for a failed check: what went wrong, then how to fix it. Never includes the token. */
export function checkMessage(error: SyncErrorKind): CheckMessage {
  switch (error) {
    case 'auth':
      return {
        title: 'GitHub didn’t accept this token.',
        fix: 'It may be mistyped, expired, or deleted. Make a new one in step 3 and paste it again.',
      };
    case 'notFound':
      return {
        title: 'Couldn’t find that repository with this token.',
        fix: 'Check the owner and name in step 2. If they’re right, the token wasn’t given this repository: under Repository access, choose Only select repositories and pick it.',
      };
    case 'forbidden':
      return {
        title: 'The token can see the repository but can’t use its files.',
        fix: 'Edit the token on GitHub and set Repository permissions → Contents to Read and write.',
      };
    case 'rateLimit':
      return { title: 'GitHub asked us to slow down.', fix: 'Wait a minute, then try again.' };
    case 'network':
      return { title: 'Couldn’t reach GitHub.', fix: 'Check your connection, then try again.' };
    case 'invalid':
      return {
        title: 'That repository has a data.json this app can’t read.',
        fix: 'Use an empty repository just for this board, or fix the file on GitHub.',
      };
    case 'renew':
      return { title: 'Couldn’t reach the bridge on this Mac.', fix: 'Check that it’s running, then try again.' };
    case 'conflict':
    case 'server':
      return { title: 'GitHub had a problem answering.', fix: 'Try again in a moment.' };
  }
}

export const PUBLIC_REPO_WARNING =
  'This repository is public, so anyone can read your board. On GitHub, open the repository’s Settings → General → Danger Zone → Change visibility, and make it private.';
