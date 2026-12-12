/**
 * Links in user text (D-160): find http(s) URLs, name where they go, and split text into words and link pills. Pure: no
 * fetching, so a URL never leaves the device to fetch a favicon or a title.
 */

export type LinkKind =
  | 'slack'
  | 'github'
  | 'doc'
  | 'sheet'
  | 'slides'
  | 'form'
  | 'drive'
  | 'figma'
  | 'jira'
  | 'confluence'
  | 'zoom'
  | 'meet'
  | 'notion'
  | 'loom'
  | 'web';

export interface LinkInfo {
  /** The URL exactly as written; always http: or https:. */
  href: string;
  kind: LinkKind;
  /** The pill's words, e.g. "Slack thread", "GitHub PR #123", "example.com". */
  label: string;
  /** The accessible name, e.g. "Slack thread link". */
  name: string;
}

export interface TextPart {
  type: 'text';
  /** What shows; with `tidy`, a trailing " · " before a pill is dropped (the pill already separates). */
  text: string;
  /** Offsets into the raw text; `text` is always a prefix of `raw.slice(start, end)`. */
  start: number;
  end: number;
}

export interface LinkPart {
  type: 'link';
  link: LinkInfo;
  start: number;
  end: number;
}

export type Part = TextPart | LinkPart;

const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING = /[.,;:!?*_~…’”]$/;
const CLOSERS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
const JIRA_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

/** An href only for a parseable http(s) URL with a host; anything else (javascript:, data:, mailto:) is null. */
export function safeHref(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '' ? raw : null;
}

const count = (s: string, c: string) => s.split(c).length - 1;

/** Drops sentence punctuation and unbalanced closing brackets from the end, so "(see https://x.com/a)." keeps "/a". */
function trimUrl(candidate: string): string {
  let s = candidate;
  for (;;) {
    const last = s.at(-1)!;
    const opener = CLOSERS[last];
    if (TRAILING.test(last)) s = s.slice(0, -1);
    else if (opener !== undefined && count(s, opener) < count(s, last)) s = s.slice(0, -1);
    else return s;
  }
}

const segments = (url: URL) => url.pathname.split('/').filter(Boolean);

function slackLabel(url: URL): string {
  const [first, channel, message] = segments(url);
  if (first !== 'archives' || !channel) return 'Slack';
  if (!message || !/^p\d+$/.test(message)) return 'Slack channel';
  return url.searchParams.has('thread_ts') ? 'Slack thread' : 'Slack message';
}

function githubLabel(url: URL, host: string): string {
  if (host === 'gist.github.com') return 'GitHub gist';
  const [, , type, ref] = segments(url);
  if (ref && /^\d+$/.test(ref)) {
    if (type === 'pull') return `GitHub PR #${ref}`;
    if (type === 'issues') return `GitHub issue #${ref}`;
    if (type === 'discussions') return `GitHub discussion #${ref}`;
  }
  if (type === 'commit' && ref && /^[0-9a-f]{7,40}$/i.test(ref)) return `GitHub commit ${ref.slice(0, 7)}`;
  return 'GitHub';
}

const GOOGLE_DOCS: Record<string, [LinkKind, string, string]> = {
  document: ['doc', 'Doc', 'Google Doc'],
  spreadsheets: ['sheet', 'Sheet', 'Google Sheet'],
  presentation: ['slides', 'Slides', 'Google Slides'],
  forms: ['form', 'Form', 'Google Form'],
};

function atlassian(url: URL): [LinkKind, string] {
  const parts = segments(url);
  if (parts[0] === 'wiki') return ['confluence', 'Confluence'];
  const key = parts[0] === 'browse' ? parts[1] : url.searchParams.get('selectedIssue');
  return ['jira', key && JIRA_KEY.test(key) ? `Jira ${key}` : 'Jira'];
}

const on = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** Where a link goes, as a pill label; null when it isn't a safe http(s) URL. */
export function classifyLink(raw: string): LinkInfo | null {
  const href = safeHref(raw);
  if (!href) return null;
  const url = new URL(href);
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  const make = (kind: LinkKind, label: string, name = label): LinkInfo => ({ href, kind, label, name: `${name} link` });

  if (on(host, 'slack.com')) return make('slack', slackLabel(url));
  if (host === 'github.com' || host === 'gist.github.com') return make('github', githubLabel(url, host));
  if (host === 'docs.google.com') {
    const doc = GOOGLE_DOCS[segments(url)[0] ?? ''];
    return doc ? make(doc[0], doc[1], doc[2]) : make('drive', 'Drive', 'Google Drive');
  }
  if (host === 'drive.google.com') return make('drive', 'Drive', 'Google Drive');
  if (host === 'meet.google.com') return make('meet', 'Meet', 'Google Meet');
  if (on(host, 'figma.com')) return make('figma', 'Figma');
  if (host.endsWith('.atlassian.net')) {
    const [kind, label] = atlassian(url);
    return make(kind, label);
  }
  if (on(host, 'zoom.us')) return make('zoom', /^\/j\/\d+/.test(url.pathname) ? 'Zoom meeting' : 'Zoom');
  if (on(host, 'notion.so') || on(host, 'notion.site')) return make('notion', 'Notion');
  if (on(host, 'loom.com')) return make('loom', segments(url)[0] === 'share' ? 'Loom video' : 'Loom');
  return make('web', host);
}

/** Every http(s) link in the text with its offsets, left to right. Text that only looks like a link stays text. */
export function findLinks(text: string): LinkPart[] {
  if (!/https?:\/\//i.test(text)) return [];
  const out: LinkPart[] = [];
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index;
    if (start > 0 && /[\p{L}\p{N}]/u.test(text[start - 1]!)) continue;
    const url = trimUrl(m[0]);
    const link = classifyLink(url);
    if (link) out.push({ type: 'link', link, start, end: start + url.length });
  }
  return out;
}

/** The text as words and link pills. With `tidy`, a " · " right before a pill is dropped from what shows. */
export function splitLinks(text: string, tidy = true): Part[] {
  const links = findLinks(text);
  if (links.length === 0) return [{ type: 'text', text, start: 0, end: text.length }];
  const out: Part[] = [];
  let at = 0;
  for (const link of links) {
    if (link.start > at) {
      const raw = text.slice(at, link.start);
      const shown = tidy ? raw.replace(/\s*·\s*$/, (sep) => (/^\s/.test(sep) ? sep[0]! : '')) : raw;
      out.push({ type: 'text', text: shown, start: at, end: link.start });
    }
    out.push(link);
    at = link.end;
  }
  if (at < text.length) out.push({ type: 'text', text: text.slice(at), start: at, end: text.length });
  return out;
}

/** Plain words for labels and narrow places: each link becomes its pill label, e.g. "Try it out · Slack thread". */
export function linkText(text: string): string {
  const links = findLinks(text);
  let out = text;
  for (const l of links.reverse()) out = out.slice(0, l.start) + l.link.label + out.slice(l.end);
  return out;
}

/** A display offset inside a part back to the raw text: a link maps to its end, text to its own position. */
export function rawOffset(part: Part, offset: number): number {
  if (part.type === 'link') return part.end;
  return part.start + Math.max(0, Math.min(offset, part.text.length, part.end - part.start));
}
