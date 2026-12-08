import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlanContext } from '../hooks/usePlan';
import { parseText, statusRequest } from '../logic/ai';
import type { Project } from '../logic/schema';
import { useBoard } from '../store/board';
import { useToasts } from '../store/toasts';
import { useUi } from '../store/ui';
import { aiErrorText, askAi, useAiAvailability } from './engine';

let handledRequest = 0;

/**
 * §18.6 Draft my status: the AI writes a status from what changed since the last one. The draft only fills the status
 * field; nothing is saved until Enter, like typing it.
 */
export function useStatusDraft(project: Project) {
  const ctx = usePlanContext();
  const ready = useAiAvailability() === 'ready';
  const [drafting, setDrafting] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  useEffect(() => () => abort.current?.abort(), []);

  const start = useCallback(async () => {
    const live = useBoard.getState().board?.projects.find((p) => p.id === project.id);
    if (!live) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setDrafting(true);
    try {
      const text = parseText(await askAi(statusRequest(live, ctxRef.current), controller.signal), 'status');
      if (controller.signal.aborted) return;
      if (text) setDraft(text);
      else useToasts.getState().show('The AI didn’t write a draft. Try again in a moment.');
    } catch (err) {
      if (!controller.signal.aborted) useToasts.getState().show(aiErrorText(err));
    } finally {
      if (!controller.signal.aborted) setDrafting(false);
    }
  }, [project.id]);

  // A "Draft" suggestion asks for this card's draft through the UI store. Requests are numbered app-wide, so a card that
  // remounts doesn't answer an old one again.
  const request = useUi((s) => (s.draftStatus?.projectId === project.id ? s.draftStatus.seq : 0));
  useEffect(() => {
    if (request <= handledRequest) return;
    handledRequest = request;
    void start();
  }, [request, start]);

  return { ready, drafting, draft, start, clear: () => setDraft(null) };
}
