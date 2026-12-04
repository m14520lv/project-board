import { createContext, useContext } from 'react';
import { planContext, type PlanContext } from '../logic/plan';
import { ranks } from '../logic/schedule';
import type { BoardData } from '../logic/schema';

/** Today, the next workday, and the calendar, refreshed with `useNow` (§4). Provided once at the top of the app. */
export const PlanCtx = createContext<PlanContext>(planContext(new Date(), { workdays: [1, 2, 3, 4, 5], holidays: [] }));

export const usePlanContext = () => useContext(PlanCtx);

let cache: { board: BoardData; ctx: PlanContext; ranks: Map<string, number> } | null = null;

/** Dense priority ranks, computed once per board version however many cards ask (§7). */
export function boardRanks(board: BoardData, ctx: PlanContext): Map<string, number> {
  if (cache?.board !== board || cache.ctx !== ctx) cache = { board, ctx, ranks: ranks(board, ctx) };
  return cache.ranks;
}
