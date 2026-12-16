import { format } from 'date-fns';
import { formatRailDate } from './format';
import { sortItems } from './items';
import { findProject, liveProjects } from './ops';
import { effectivePlan, overdueLabel, shortDay, tomorrowName, type PlanContext } from './plan';
import { railModel, type RailRow } from './rail';
import { describeRepeat } from './repeat';
import { ranks } from './schedule';
import type { BoardData, Item, Project } from './schema';

/**
 * "Copy as Markdown" and "Copy as text" (§9.3, D-180): a card, the whole board, or the Today view as words to paste
 * into a doc or a chat. Markdown uses task lists and headings; plain text uses ○ ✓ • so it reads the same in any chat.
 */

export type ExportFormat = 'markdown' | 'text';

export interface ExportOptions {
  format: ExportFormat;
  /** Also list done items that haven't moved to Archived yet. */
  done: boolean;
}

/** A line that Markdown would read as a heading, quote, list, or rule keeps its marker as text. */
const BLOCK_START = /^(#|>|[-+*] |[-*_]{3})/;
const ORDERED = /^(\d+)([.)] )/;
const escapeLine = (line: string) => (BLOCK_START.test(line) ? `\\${line}` : line.replace(ORDERED, '$1\\$2'));

function marker(item: Item, fmt: ExportFormat): string {
  if (item.kind === 'text') return '';
  if (item.kind === 'bullet') return fmt === 'markdown' ? '- ' : '• ';
  if (fmt === 'markdown') return item.done ? '- [x] ' : '- [ ] ';
  return item.done ? '✓ ' : '○ ';
}

/** The item's text, its soft line breaks kept under the marker. Empty rows are left out. */
function row(item: Item, fmt: ExportFormat, meta: readonly string[]): string | null {
  const lines = item.text.split('\n').map((l) => l.trimEnd());
  if (lines.every((l) => l.trim() === '')) return null;
  const pad = '  '.repeat(item.indent);
  const head = marker(item, fmt);
  const tail = meta.length > 0 ? ` — ${meta.join(', ')}` : '';
  return lines
    .map((l, i) => {
      const text = fmt === 'markdown' && (i > 0 || item.kind === 'text') ? escapeLine(l) : l;
      const lead = i === 0 ? head : ' '.repeat(head.length);
      return `${pad}${lead}${text}${i === lines.length - 1 ? tail : ''}`;
    })
    .join('\n');
}

/** "Today", "Address, 2 days overdue", "Mon", "due Dec 12", then "#1" and "repeats every workday", as they apply. */
function planMeta(item: Item, rank: number | undefined, ctx: PlanContext): string[] {
  if (item.done || item.kind !== 'check') return [];
  const out: string[] = [];
  const plan = effectivePlan(item, ctx).plan;
  if (plan === 'address') out.push(`Address, ${overdueLabel(item.due!, ctx)}`);
  else if (plan === 'today') out.push('Today');
  else if (plan === 'tomorrow') out.push(tomorrowName(ctx));
  else if (item.due) out.push(`due ${shortDay(item.due, ctx)}`);
  if (rank !== undefined) out.push(`#${rank}`);
  if (item.repeat) out.push(`repeats ${describeRepeat(item.repeat, item.due)}`);
  return out;
}

const heading = (text: string, level: 1 | 2, fmt: ExportFormat) => (fmt === 'markdown' ? `${'#'.repeat(level)} ${text}` : text);
const title = (p: Project) => p.title.trim() || 'Untitled';

interface BoardFacts {
  rank: Map<string, number>;
  archiveDays: number;
}

const facts = (board: BoardData, ctx: PlanContext): BoardFacts => ({ rank: ranks(board, ctx), archiveDays: board.settings.archiveDoneAfterDays });

function projectBlock(project: Project, { rank, archiveDays }: BoardFacts, ctx: PlanContext, opts: ExportOptions, level: 1 | 2): string {
  const { open, done } = sortItems(project.items, ctx.now, archiveDays);
  const lines = [heading(title(project), level, opts.format)];
  const status = project.status.current;
  if (status && status.text.trim()) {
    const label = `Status (${format(new Date(status.createdAt), 'MMM d')}):`;
    lines.push(`${opts.format === 'markdown' ? `*${label}*` : label} ${status.text.trim().replace(/\s*\n\s*/g, ' ')}`);
  }
  const rows = [...open, ...(opts.done ? done : [])]
    .map((i) => row(i, opts.format, planMeta(i, rank.get(i.id), ctx)))
    .filter((r): r is string => r !== null);
  lines.push('', ...(rows.length > 0 ? rows : ['Nothing open.']));
  return lines.join('\n');
}

/** One card: its title, current status, open items with their dates, and (optionally) done items. */
export function projectExport(board: BoardData, projectId: string, ctx: PlanContext, opts: ExportOptions): string {
  const project = findProject(board, projectId);
  return project ? projectBlock(project, facts(board, ctx), ctx, opts, 1) : '';
}

/** Every card on the board, in board order. Archived projects stay out. */
export function boardExport(board: BoardData, ctx: PlanContext, opts: ExportOptions): string {
  const known = facts(board, ctx);
  const blocks = liveProjects(board).map((p) => projectBlock(p, known, ctx, opts, 2));
  return [heading(`Projects · ${formatRailDate(ctx.now)}`, 1, opts.format), '', ...(blocks.length > 0 ? [blocks.join('\n\n')] : ['No projects.'])].join('\n');
}

function railRow(r: RailRow, ctx: PlanContext, fmt: ExportFormat): string | null {
  const meta = [title(r.project)];
  if (r.rank !== null) meta.push(`#${r.rank}`);
  if (r.plan === 'address') meta.push(overdueLabel(r.item.due!, ctx));
  if (r.item.repeat && !r.item.done) meta.push(`repeats ${describeRepeat(r.item.repeat, r.item.due)}`);
  return row({ ...r.item, indent: 0 }, fmt, meta);
}

/** The Today rail as a list: Address, Today (numbered first), the next workday, and (optionally) Done today. */
export function todayExport(board: BoardData, ctx: PlanContext, opts: ExportOptions): string {
  const m = railModel(board, ctx);
  const sections: [string, RailRow[]][] = [
    ['Address', m.address],
    ['Today', [...m.numbered, ...m.unnumbered]],
    [tomorrowName(ctx), m.tomorrow],
  ];
  if (opts.done) sections.push(['Done today', m.done]);
  const out = [heading(`Today · ${formatRailDate(ctx.now)}`, 1, opts.format)];
  for (const [name, rows] of sections) {
    const lines = rows.map((r) => railRow(r, ctx, opts.format)).filter((l): l is string => l !== null);
    if (lines.length > 0) out.push('', heading(name, 2, opts.format), ...lines);
  }
  if (out.length === 1) out.push('', 'Nothing planned.');
  return out.join('\n');
}

/** For the download fallback: "project-board-today-2026-12-16.md". */
export function exportFileName(scope: string, fmt: ExportFormat, today: string): string {
  const slug =
    scope
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'card';
  return `project-board-${slug}-${today}.${fmt === 'markdown' ? 'md' : 'txt'}`;
}
