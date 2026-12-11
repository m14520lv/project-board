/** `?demo=1` opens the in-memory demo board (D-42). */
export function isDemoSearch(search: string): boolean {
  return new URLSearchParams(search).get('demo') === '1';
}

/**
 * Where "Leave demo" goes: the same page without the demo flag, so a fork's base path, any other query, and the hash
 * stay as they are. Returned as a path (no origin), for `location.replace`.
 */
export function leaveDemoHref(href: string): string {
  const url = new URL(href);
  url.searchParams.delete('demo');
  return `${url.pathname}${url.search}${url.hash}`;
}
