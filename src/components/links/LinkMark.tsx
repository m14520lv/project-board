import { ClipboardList, FileText, Link2, Presentation, Sheet, Video, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { LinkKind } from '../../logic/links';

// Bundled, single-color marks in Lucide's 24 px stroke style (D-160). The Slack, GitHub, and Figma paths are Lucide's
// former brand icons (ISC license).
const DRAWN: Partial<Record<LinkKind, ReactNode>> = {
  slack: (
    <>
      <rect width="3" height="8" x="13" y="2" rx="1.5" />
      <path d="M19 8.5V10h1.5A1.5 1.5 0 1 0 19 8.5" />
      <rect width="3" height="8" x="8" y="14" rx="1.5" />
      <path d="M5 15.5V14H3.5A1.5 1.5 0 1 0 5 15.5" />
      <rect width="8" height="3" x="14" y="13" rx="1.5" />
      <path d="M15.5 19H14v1.5a1.5 1.5 0 1 0 1.5-1.5" />
      <rect width="8" height="3" x="2" y="8" rx="1.5" />
      <path d="M8.5 5H10V3.5A1.5 1.5 0 1 0 8.5 5" />
    </>
  ),
  github: (
    <>
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </>
  ),
  figma: (
    <>
      <path d="M5 5.5A3.5 3.5 0 0 1 8.5 2H12v7H8.5A3.5 3.5 0 0 1 5 5.5z" />
      <path d="M12 2h3.5a3.5 3.5 0 1 1 0 7H12V2z" />
      <path d="M12 12.5a3.5 3.5 0 1 1 7 0 3.5 3.5 0 1 1-7 0z" />
      <path d="M5 19.5A3.5 3.5 0 0 1 8.5 16H12v3.5a3.5 3.5 0 1 1-7 0z" />
      <path d="M5 12.5A3.5 3.5 0 0 1 8.5 9H12v7H8.5A3.5 3.5 0 0 1 5 12.5z" />
    </>
  ),
  drive: (
    <>
      <path d="M8.5 3h7L22 14.5 18.5 21h-13L2 14.5z" />
      <path d="M8.5 3 15 14.5h7M15.5 3 9 14.5 5.5 21" />
    </>
  ),
  jira: (
    <>
      <path d="M12 2.5 21.5 12 12 21.5 2.5 12z" />
      <path d="M12 8.5 15.5 12 12 15.5 8.5 12z" />
    </>
  ),
  confluence: (
    <>
      <path d="M2.5 17c3.5-5.5 7.5-6.5 12.5-3.5l4.5 2.5-1.5 3-4.5-2.5c-3.5-2-6-1.5-8.5 2.5z" />
      <path d="M21.5 7c-3.5 5.5-7.5 6.5-12.5 3.5L4.5 8 6 5l4.5 2.5c3.5 2 6 1.5 8.5-2.5z" />
    </>
  ),
  notion: (
    <>
      <rect width="16" height="18" x="4" y="3" rx="2.5" />
      <path d="M9 16.5v-9l6 9v-9" />
    </>
  ),
  loom: (
    <>
      <circle cx="12" cy="12" r="2.5" />
      <path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5M5.3 5.3l3.5 3.5M15.2 15.2l3.5 3.5M5.3 18.7l3.5-3.5M15.2 8.8l3.5-3.5" />
    </>
  ),
};

const LUCIDE: Partial<Record<LinkKind, LucideIcon>> = {
  doc: FileText,
  sheet: Sheet,
  slides: Presentation,
  form: ClipboardList,
  zoom: Video,
  meet: Video,
};

/** The destination's mark: 12 px, the pill's gray. Unknown sites get a plain link icon, never a fetched favicon. */
export function LinkMark({ kind }: { kind: LinkKind }) {
  const drawn = DRAWN[kind];
  if (drawn) {
    return (
      <svg
        viewBox="0 0 24 24"
        width="12"
        height="12"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {drawn}
      </svg>
    );
  }
  const Icon = LUCIDE[kind] ?? Link2;
  return <Icon size={12} strokeWidth={2} aria-hidden="true" />;
}
