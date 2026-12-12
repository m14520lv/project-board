import { describe, expect, it } from 'vitest';
import { classifyLink, findLinks, linkText, rawOffset, safeHref, splitLinks, type Part } from './links';

// Every URL here is made up.
const label = (url: string) => classifyLink(url)?.label;

describe('safeHref', () => {
  it('allows http and https with a host', () => {
    expect(safeHref('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(safeHref('http://example.com')).toBe('http://example.com');
  });

  it('blocks every other scheme and unparseable text', () => {
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('JaVaScRiPt:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,<b>x</b>')).toBeNull();
    expect(safeHref('vbscript:msgbox(1)')).toBeNull();
    expect(safeHref('mailto:a@example.com')).toBeNull();
    expect(safeHref('file:///etc/passwd')).toBeNull();
    expect(safeHref('https://')).toBeNull();
    expect(safeHref('not a url')).toBeNull();
  });
});

describe('classifyLink', () => {
  it('returns null for unsafe links', () => {
    expect(classifyLink('javascript:alert(1)')).toBeNull();
  });

  it('names Slack links by what they point at', () => {
    expect(classifyLink('https://acme.slack.com/archives/C0123ABCD/p1700000000123456?thread_ts=1700000000.000100&cid=C0123ABCD')).toEqual({
      href: 'https://acme.slack.com/archives/C0123ABCD/p1700000000123456?thread_ts=1700000000.000100&cid=C0123ABCD',
      kind: 'slack',
      label: 'Slack thread',
      name: 'Slack thread link',
    });
    expect(label('https://acme.slack.com/archives/C0123ABCD/p1700000000123456')).toBe('Slack message');
    expect(label('https://acme.slack.com/archives/C0123ABCD')).toBe('Slack channel');
    expect(label('https://acme.slack.com/archives/C0123ABCD/notamessage')).toBe('Slack channel');
    expect(label('https://acme.slack.com/archives')).toBe('Slack');
    expect(label('https://app.slack.com/client/T01/C01')).toBe('Slack');
    expect(label('https://slack.com/')).toBe('Slack');
  });

  it('does not trust look-alike hosts', () => {
    expect(classifyLink('https://slack.com.example.net/archives/C1')?.kind).toBe('web');
    expect(classifyLink('https://notslack.com/x')?.kind).toBe('web');
    expect(classifyLink('https://slack.com@example.net/x')).toMatchObject({ kind: 'web', label: 'example.net' });
  });

  it('names GitHub pull requests, issues, discussions, commits, and gists', () => {
    expect(label('https://github.com/acme/app/pull/123')).toBe('GitHub PR #123');
    expect(label('https://github.com/acme/app/pull/123/files')).toBe('GitHub PR #123');
    expect(label('https://github.com/acme/app/issues/45')).toBe('GitHub issue #45');
    expect(label('https://github.com/acme/app/discussions/7')).toBe('GitHub discussion #7');
    expect(label('https://github.com/acme/app/commit/0123456789abcdef')).toBe('GitHub commit 0123456');
    expect(label('https://github.com/acme/app/commit/zzz')).toBe('GitHub');
    expect(label('https://github.com/acme/app/pull/new')).toBe('GitHub');
    expect(label('https://github.com/acme/app/runs/5')).toBe('GitHub');
    expect(label('https://github.com/acme/app/tree/main')).toBe('GitHub');
    expect(label('https://www.github.com/acme')).toBe('GitHub');
    expect(label('https://gist.github.com/someone/abc')).toBe('GitHub gist');
  });

  it('names Google files and meetings', () => {
    expect(classifyLink('https://docs.google.com/document/d/abc/edit')).toMatchObject({ kind: 'doc', label: 'Doc', name: 'Google Doc link' });
    expect(label('https://docs.google.com/spreadsheets/d/abc/edit#gid=0')).toBe('Sheet');
    expect(label('https://docs.google.com/presentation/d/abc/edit')).toBe('Slides');
    expect(label('https://docs.google.com/forms/d/abc/viewform')).toBe('Form');
    expect(classifyLink('https://docs.google.com/')).toMatchObject({ kind: 'drive', label: 'Drive' });
    expect(classifyLink('https://drive.google.com/drive/folders/abc')).toMatchObject({ kind: 'drive', name: 'Google Drive link' });
    expect(classifyLink('https://meet.google.com/abc-defg-hij')).toMatchObject({ kind: 'meet', label: 'Meet', name: 'Google Meet link' });
  });

  it('names Atlassian, Figma, Zoom, Notion, and Loom', () => {
    expect(classifyLink('https://acme.atlassian.net/browse/ABC-123')).toMatchObject({ kind: 'jira', label: 'Jira ABC-123' });
    expect(label('https://acme.atlassian.net/jira/software/projects/ABC/boards/1?selectedIssue=ABC-9')).toBe('Jira ABC-9');
    expect(label('https://acme.atlassian.net/jira/your-work')).toBe('Jira');
    expect(label('https://acme.atlassian.net/browse/not-a-key')).toBe('Jira');
    expect(classifyLink('https://acme.atlassian.net/wiki/spaces/ENG/pages/1')).toMatchObject({ kind: 'confluence', label: 'Confluence' });
    expect(classifyLink('https://www.figma.com/design/abc/File')).toMatchObject({ kind: 'figma', label: 'Figma' });
    expect(label('https://acme.zoom.us/j/123456789?pwd=x')).toBe('Zoom meeting');
    expect(label('https://zoom.us/')).toBe('Zoom');
    expect(label('https://www.notion.so/acme/Page-abc')).toBe('Notion');
    expect(label('https://acme.notion.site/Page')).toBe('Notion');
    expect(label('https://www.loom.com/share/abc')).toBe('Loom video');
    expect(label('https://loom.com/looms')).toBe('Loom');
  });

  it('falls back to the bare domain', () => {
    expect(classifyLink('https://www.Example.com./a/b')).toMatchObject({ kind: 'web', label: 'example.com', name: 'example.com link' });
    expect(label('http://localhost:5173/x')).toBe('localhost');
  });
});

describe('findLinks', () => {
  it('finds nothing in plain text', () => {
    expect(findLinks('Ship the review doc')).toEqual([]);
    expect(findLinks('')).toEqual([]);
  });

  it('never makes a link of an unsafe scheme', () => {
    expect(findLinks('javascript:alert(1) data:text/html,x')).toEqual([]);
    expect(findLinks('javascript:https://example.com')).toMatchObject([{ link: { href: 'https://example.com' } }]);
  });

  it('skips a URL glued to a word, and a scheme with no host', () => {
    expect(findLinks('xhttps://example.com')).toEqual([]);
    expect(findLinks('see https:// later')).toEqual([]);
    expect(findLinks('see https://... later')).toEqual([]);
  });

  it('drops trailing punctuation', () => {
    for (const end of ['.', ',', ';', ':', '!', '?', '…', '...', '”', '’']) {
      expect(findLinks(`Read https://example.com/a${end}`)[0]?.link.href).toBe('https://example.com/a');
    }
  });

  it('keeps balanced parentheses and drops unbalanced ones', () => {
    expect(findLinks('(see https://example.com/a)')[0]?.link.href).toBe('https://example.com/a');
    expect(findLinks('(see https://example.com/a).')[0]?.link.href).toBe('https://example.com/a');
    expect(findLinks('https://en.example.org/wiki/Foo_(bar)')[0]?.link.href).toBe('https://en.example.org/wiki/Foo_(bar)');
    expect(findLinks('[https://example.com/x]')[0]?.link.href).toBe('https://example.com/x');
    expect(findLinks('{https://example.com/x}')[0]?.link.href).toBe('https://example.com/x');
  });

  it('stops at quotes and angle brackets', () => {
    expect(findLinks('"https://example.com/q"')[0]?.link.href).toBe('https://example.com/q');
    expect(findLinks('<https://example.com/q>')[0]?.link.href).toBe('https://example.com/q');
  });

  it('finds several links with their offsets', () => {
    const text = 'PR https://github.com/acme/app/pull/1 and HTTP://example.com/b';
    expect(findLinks(text).map((l) => [l.start, l.end, l.link.label])).toEqual([
      [3, 37, 'GitHub PR #1'],
      [42, 62, 'example.com'],
    ]);
  });
});

describe('splitLinks', () => {
  it('returns one text part without links', () => {
    expect(splitLinks('Book the venue')).toEqual([{ type: 'text', text: 'Book the venue', start: 0, end: 14 }]);
  });

  it('drops a " · " right before a pill, keeping offsets raw', () => {
    const text = 'Try it out · https://acme.slack.com/archives/C1/p1?thread_ts=1.2 after';
    const parts = splitLinks(text);
    expect(parts.map((p) => (p.type === 'text' ? p.text : p.link.label))).toEqual(['Try it out ', 'Slack thread', ' after']);
    expect(parts[0]).toMatchObject({ start: 0, end: 13 });
    expect(parts[2]).toMatchObject({ start: text.length - 6, end: text.length });
  });

  it('drops a glued separator entirely and keeps it when not tidy', () => {
    expect(splitLinks('Spec·https://example.com')[0]).toMatchObject({ text: 'Spec' });
    expect(splitLinks('Spec · https://example.com', false)[0]).toMatchObject({ text: 'Spec · ' });
  });

  it('handles a link alone and links back to back', () => {
    expect(splitLinks('https://example.com').map((p) => p.type)).toEqual(['link']);
    expect(splitLinks('https://a.example.com https://b.example.com').map((p) => p.type)).toEqual(['link', 'text', 'link']);
  });
});

describe('linkText', () => {
  it('puts each label where its link was', () => {
    expect(linkText('Try it · https://acme.slack.com/archives/C1/p1 and https://example.com/x.')).toBe('Try it · Slack message and example.com.');
    expect(linkText('No links here')).toBe('No links here');
  });
});

describe('rawOffset', () => {
  const parts: Part[] = splitLinks('Ab · https://example.com cd');
  it('maps text offsets into the raw text, clamped to the shown part', () => {
    expect(rawOffset(parts[0]!, 1)).toBe(1);
    expect(rawOffset(parts[0]!, 99)).toBe(3);
    expect(rawOffset(parts[0]!, -1)).toBe(0);
    expect(rawOffset(parts[2]!, 2)).toBe(parts[2]!.start + 2);
  });

  it('maps a link to its end', () => {
    expect(rawOffset(parts[1]!, 0)).toBe(parts[1]!.end);
  });
});
