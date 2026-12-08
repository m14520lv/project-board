import { useMemo } from 'react';
import { usePlanContext } from '../hooks/usePlan';
import { matchKey, nextMeetings } from '../logic/calendar';
import { insertItems, newItem } from '../logic/editor';
import type { PlanContext } from '../logic/plan';
import { planFor } from '../logic/schedule';
import type { BoardData, CalendarEvent } from '../logic/schema';
import { cardSuggestions, dismissSuggestion, muteUntil, railSuggestions, setKindOff, setMuted, suggestions, type Suggestion } from '../logic/suggest';
import { useBoard } from '../store/board';
import { useToasts } from '../store/toasts';
import { useUi } from '../store/ui';
import { useAiAvailability } from './engine';

/** §18.4 suggestions, computed once per board version however many cards ask, like the priority ranks. */
let cache: { board: BoardData; ctx: PlanContext; ai: boolean; list: Suggestion[]; cards: Map<string, Suggestion> } | null = null;

function cached(board: BoardData, ctx: PlanContext, ai: boolean) {
  if (cache?.board !== board || cache.ctx !== ctx || cache.ai !== ai) {
    const list = suggestions(board, ctx, { ai });
    cache = { board, ctx, ai, list, cards: cardSuggestions(list) };
  }
  return cache;
}

export const suggestionsFor = (board: BoardData, ctx: PlanContext, ai: boolean): Suggestion[] => cached(board, ctx, ai).list;
const cardFor = (board: BoardData, ctx: PlanContext, ai: boolean, projectId: string) => cached(board, ctx, ai).cards.get(projectId) ?? null;

const sig = (s: Suggestion | null | undefined) => (s ? `${s.key}\u0000${s.text}\u0000${s.detail}` : '');

/** A card's one suggestion. The selector returns a string, so typing elsewhere doesn't re-render the card. */
export function useCardSuggestion(projectId: string): Suggestion | null {
  const ctx = usePlanContext();
  const ai = useAiAvailability() === 'ready';
  const key = useBoard((s) => (s.board ? sig(cardFor(s.board, ctx, ai, projectId)) : ''));
  return useMemo(() => {
    const board = useBoard.getState().board;
    return key && board ? cardFor(board, ctx, ai, projectId) : null;
  }, [key, ctx, ai, projectId]);
}

export function useRailSuggestions(): Suggestion[] {
  const ctx = usePlanContext();
  const ai = useAiAvailability() === 'ready';
  const key = useBoard((s) => (s.board ? railSuggestions(suggestionsFor(s.board, ctx, ai)).map(sig).join('\u0001') : ''));
  return useMemo(() => {
    const board = useBoard.getState().board;
    return key && board ? railSuggestions(suggestionsFor(board, ctx, ai)) : [];
  }, [key, ctx, ai]);
}

/**
 * Every card's next meeting, recomputed only when the calendar, the clock, or a project's title or keywords change, so
 * typing in an item costs one string compare instead of a match per card.
 */
let meetingCache: { calendar: BoardData['calendar']; key: string; ctx: PlanContext; map: Map<string, CalendarEvent> } | null = null;
let keyCache: { board: BoardData; key: string } | null = null;

function meetingFor(board: BoardData, ctx: PlanContext, projectId: string): CalendarEvent | null {
  if (!board.settings.calendar || !board.calendar) return null;
  if (keyCache?.board !== board) keyCache = { board, key: matchKey(board) };
  const { key } = keyCache;
  if (meetingCache?.calendar !== board.calendar || meetingCache.key !== key || meetingCache.ctx !== ctx) {
    meetingCache = { calendar: board.calendar, key, ctx, map: nextMeetings(board, ctx.now) };
  }
  return meetingCache.map.get(projectId) ?? null;
}

/** The card's next matched meeting, through the next workday. */
export function useNextMeeting(projectId: string): CalendarEvent | null {
  const ctx = usePlanContext();
  const id = useBoard((s) => (s.board ? (meetingFor(s.board, ctx, projectId)?.id ?? '') : ''));
  return useMemo(() => {
    const board = useBoard.getState().board;
    return id && board ? meetingFor(board, ctx, projectId) : null;
  }, [id, ctx, projectId]);
}

const toast = (message: string, step: ReturnType<ReturnType<typeof useBoard.getState>['commit']>) => {
  if (step) useToasts.getState().show(message, { label: 'Undo', run: () => useBoard.getState().revert(step) });
};

/** The suggestion's main button. Adding and moving are undoable edits; the rest open a sheet or the composer. */
export function runSuggestion(s: Suggestion, ctx: PlanContext): void {
  const a = s.action;
  const ui = useUi.getState();
  const { commit, breakGroup } = useBoard.getState();
  switch (a.type) {
    case 'add': {
      const row = newItem(crypto.randomUUID(), 'check', a.text, 0, new Date().toISOString());
      breakGroup();
      const step = commit((b, t) => planFor(insertItems(b, a.projectId, null, [{ ...row, createdAt: t, updatedAt: t }], t), a.projectId, [row.id], a.plan, ctx, t));
      toast(`Added “${a.text}”`, step);
      return;
    }
    case 'move': {
      breakGroup();
      const step = commit((b, t) => a.refs.reduce((x, r) => planFor(x, r.projectId, [r.itemId], 'tomorrow', ctx, t), b));
      toast(`Moved ${a.refs.length} to tomorrow`, step);
      return;
    }
    case 'notes':
      ui.openSheet({ kind: 'capture', mode: 'notes', projectId: a.projectId, eventTitle: a.eventTitle });
      return;
    case 'status':
      ui.setView('board');
      ui.requestDraft(a.projectId);
      return;
    case 'digest':
      ui.openSheet({ kind: 'digest' });
      return;
    case 'match':
      ui.openSheet({ kind: 'match', eventTitle: a.eventTitle, dismiss: { key: s.key, expires: s.expires } });
  }
}

/** Dismissing, muting, and kinds off are preferences, not edits: they sync but never take an undo step. */
export function dismiss(s: Suggestion): void {
  useBoard.getState().applyBackground((b) => dismissSuggestion(b, s, new Date()));
}

export function mute(choice: 'hour' | 'today'): void {
  const now = new Date();
  useBoard.getState().applyBackground((b) => setMuted(b, muteUntil(choice, now), now));
  useToasts.getState().show(choice === 'hour' ? 'Suggestions muted for an hour' : 'Suggestions muted for today', {
    label: 'Unmute',
    run: () => useBoard.getState().applyBackground((b) => setMuted(b, null, new Date())),
  });
}

export function turnOffKind(s: Suggestion): void {
  const now = new Date();
  useBoard.getState().applyBackground((b) => setKindOff(b, s.kind, true, now));
  useToasts.getState().show('Won’t suggest that again', {
    label: 'Undo',
    run: () => useBoard.getState().applyBackground((b) => setKindOff(b, s.kind, false, new Date())),
  });
}
