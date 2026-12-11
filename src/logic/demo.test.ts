import { describe, expect, it } from 'vitest';
import { isDemoSearch, leaveDemoHref } from './demo';

describe('isDemoSearch', () => {
  it('is true only for demo=1', () => {
    expect(isDemoSearch('?demo=1')).toBe(true);
    expect(isDemoSearch('?x=2&demo=1')).toBe(true);
    expect(isDemoSearch('')).toBe(false);
    expect(isDemoSearch('?demo=0')).toBe(false);
    expect(isDemoSearch('?demo')).toBe(false);
  });
});

describe('leaveDemoHref', () => {
  it('drops the flag and keeps the base path', () => {
    expect(leaveDemoHref('https://example.github.io/project-board/?demo=1')).toBe('/project-board/');
  });

  it('keeps a fork’s base path, other params, and the hash', () => {
    expect(leaveDemoHref('https://me.github.io/my-board/?a=1&demo=1&b=2#x')).toBe('/my-board/?a=1&b=2#x');
  });

  it('removes every copy of the flag', () => {
    expect(leaveDemoHref('http://localhost:4173/project-board/?demo=1&demo=0')).toBe('/project-board/');
  });

  it('leaves a page without the flag unchanged', () => {
    expect(leaveDemoHref('http://localhost:4173/project-board/index.html')).toBe('/project-board/index.html');
  });
});
