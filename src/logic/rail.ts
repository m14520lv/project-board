import { findItem } from './editor';
import { toISODate } from './format';
import { liveProjects } from './ops';
import { effectivePlan, type Plan, type PlanContext } from './plan';
import { numberedRefs, planFor, ranks, setPriority, type ItemRef } from './schedule';
import type { BoardData, Item, Project } from './schema';
import { toLocalDay } from './workdays';

/** The Today rail (§8, D-20–D-22). */
export interface RailRow {
  project: Project;
  item: Item;
  plan: Plan;
  rank: number | null;
}

export interface RailModel {
  address: RailRow[];
  numbered: RailRow[];
  unnumbered: RailRow[];
  tomorrow: RailRow[];
  done: RailRow[];
  /** "N left": open Address and Today items (D-21). */
  left: number;
}

const byRank = (a: RailRow, b: RailRow) => (a.rank ?? Infinity) - (b.rank ?? Infinity);

/** Sections in display order. Unnumbered rows keep board order (project, then item), so nothing jumps (§8). */
export function railModel(board: BoardData, ctx: PlanContext): RailModel {
  const rank = ranks(board, ctx);
  const m: RailModel = { address: [], numbered: [], unnumbered: [], tomorrow: [], done: [], left: 0 };
  for (const project of liveProjects(board)) {
    const items = project.items.filter((i) => !i.deletedAt && i.kind === 'check').sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    for (const item of items) {
      if (item.done) {
        if (item.doneAt && toISODate(toLocalDay(item.doneAt)) === ctx.today) m.done.push({ project, item, plan: 'none', rank: null });
        continue;
      }
      const plan = effectivePlan(item, ctx).plan;
      const row = { project, item, plan, rank: rank.get(item.id) ?? null };
      if (plan === 'address') m.address.push(row);
      else if (plan === 'today') (row.rank === null ? m.unnumbered : m.numbered).push(row);
      else if (plan === 'tomorrow') m.tomorrow.push(row);
    }
  }
  m.address.sort(byRank);
  m.numbered.sort(byRank);
  m.done.sort((a, b) => b.item.doneAt!.localeCompare(a.item.doneAt!));
  m.left = m.address.length + m.numbered.length + m.unnumbered.length;
  return m;
}

/** Zone markers in the rail's sortable order; rows between two markers belong to the first one's zone. */
export const MARK = { today: 'm:today', divider: 'm:divider', tomorrow: 'm:tomorrow' } as const;
export type Zone = 'address' | 'numbered' | 'unnumbered' | 'tomorrow';
const ZONE_OF: Record<string, Zone> = { [MARK.today]: 'numbered', [MARK.divider]: 'unnumbered', [MARK.tomorrow]: 'tomorrow' };

export const isMark = (id: string) => id in ZONE_OF;

export function railOrder(m: RailModel): string[] {
  const ids = (rows: RailRow[]) => rows.map((r) => r.item.id);
  return [...ids(m.address), MARK.today, ...ids(m.numbered), MARK.divider, ...ids(m.unnumbered), MARK.tomorrow, ...ids(m.tomorrow)];
}

/** The zone at `index` of a rail order, and the rows sharing it. */
export function zoneAt(order: readonly string[], index: number): { zone: Zone; rows: string[] } {
  let start = 0;
  let zone: Zone = 'address';
  for (let i = index; i >= 0; i--) {
    if (isMark(order[i]!)) {
      zone = ZONE_OF[order[i]!]!;
      start = i + 1;
      break;
    }
  }
  const end = order.findIndex((id, i) => i >= start && isMark(id));
  return { zone, rows: order.slice(start, end === -1 ? undefined : end) };
}

/**
 * A rail drop (§8, D-20) given the new sortable order: the numbered zone numbers the item where it lands, below the
 * divider clears its number, and Today ↔ Tomorrow re-plans. Address only reorders Address items. Same order: no change.
 */
export function railDrop(board: BoardData, ref: ItemRef, order: readonly string[], ctx: PlanContext, now: string): BoardData {
  const item = findItem(board, ref.projectId, ref.itemId);
  const index = order.indexOf(ref.itemId);
  const before = railOrder(railModel(board, ctx));
  if (!item || index === -1 || before.join() === order.join()) return board;
  const plan = effectivePlan(item, ctx).plan;
  const { zone, rows } = zoneAt(order, index);
  if (zone === 'address' && plan !== 'address') return board;
  if (zone === 'tomorrow') return planFor(board, ref.projectId, [ref.itemId], 'tomorrow', ctx, now);

  const rank = ranks(board, ctx);
  const pos = rows.indexOf(ref.itemId);
  const prev = rows.slice(0, pos).findLast((id) => rank.has(id));
  const next = rows.slice(pos + 1).find((id) => rank.has(id));
  const numbered = zone === 'numbered' || (zone === 'address' && (rank.has(rows[pos - 1] ?? '') || rank.has(rows[pos + 1] ?? '')));
  const planned = zone === 'address' || plan === 'today' ? board : planFor(board, ref.projectId, [ref.itemId], 'today', ctx, now);
  if (!numbered) return setPriority(planned, ref, null, ctx, now);

  const global = numberedRefs(board, ctx)
    .map((r) => r.itemId)
    .filter((id) => id !== ref.itemId);
  const at = next ? global.indexOf(next) : prev ? global.indexOf(prev) + 1 : global.length;
  return setPriority(planned, ref, at + 1, ctx, now);
}
