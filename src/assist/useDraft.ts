import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlanContext } from '../hooks/usePlan';
import { parseText, statusRequest } from '../logic/ai';
import type { Project } from '../logic/schema';
import { draftBasis, readDraftLength, readStatusDraft, statusDraftRequest, type DraftLength } from '../logic/statusDraft';
import { useBoard } from '../store/board';
import { useToasts } from '../store/toasts';
import { useUi } from '../store/ui';
import { useChat } from './chat';
import { aiErrorText, askAi, askStatusDraft, useAiAvailability, useAssist } from './engine';

let handledRequest = 0;

/**
 * §18.6 Draft my status: the AI writes a status from what changed since the last one. The draft only fills the status
 * field; nothing is saved until Enter, like typing it. `redirect` takes a "Draft" suggestion's request instead, for a
 * linked card that drafts its update (D-176).
 */
export function useStatusDraft(project: Project, redirect: (() => void) | null = null) {
  const ctx = usePlanContext();
  const ready = useAiAvailability() === 'ready';
  const [drafting, setDrafting] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const redirectRef = useRef(redirect);
  redirectRef.current = redirect;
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
    if (redirectRef.current) redirectRef.current();
    else void start();
  }, [request, start]);

  return { ready, drafting, draft, start, clear: () => setDraft(null) };
}

const LENGTH_KEY = 'project-board:draft-length';

function storedLength(): DraftLength {
  try {
    return readDraftLength(localStorage.getItem(LENGTH_KEY));
  } catch {
    return 'normal';
  }
}

export interface UpdateDraft {
  /** This card can draft its update: linked, AI ready, and a bridge with the route. */
  available: boolean;
  open: boolean;
  busy: boolean;
  /** The latest draft from the bridge; the panel edits its own copy. Bumps `version` on every answer. */
  text: string;
  version: number;
  basis: string;
  length: DraftLength;
  start: () => void;
  regenerate: () => void;
  setLength: (l: DraftLength) => void;
  discard: () => void;
}

/**
 * §18.6 Draft my update (D-176), on a linked card: the bridge writes a status from the items done since the item's last
 * update, what's next, and chat to-dos resolved for this card. It opens an inline draft; nothing is saved until the user
 * accepts it, and posting still only happens through the send arrow and its confirm.
 */
export function useUpdateDraft(project: Project): UpdateDraft {
  const ctx = usePlanContext();
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const ready = useAiAvailability() === 'ready';
  const supported = useAssist((s) => s.statusDraft);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [version, setVersion] = useState(0);
  const [basis, setBasis] = useState('');
  const [length, setLengthState] = useState<DraftLength>(storedLength);
  const abort = useRef<AbortController | null>(null);
  const hasText = useRef(false);
  useEffect(() => () => abort.current?.abort(), []);

  const generate = useCallback(
    async (len: DraftLength) => {
      const { board } = useBoard.getState();
      const live = board?.projects.find((p) => p.id === project.id);
      if (!board || !live) return;
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setOpen(true);
      setBusy(true);
      const chat = board.settings.chat ? useChat.getState().commitments : null;
      const req = statusDraftRequest(board, live, ctxRef.current, len, chat);
      try {
        const answer = readStatusDraft(await askStatusDraft(req, controller.signal));
        if (controller.signal.aborted) return;
        if (answer) {
          hasText.current = true;
          setText(answer.text);
          setVersion((v) => v + 1);
          setBasis(draftBasis(req, answer.chat, ctxRef.current.now));
        } else {
          useToasts.getState().show('The AI didn’t write a draft. Try again in a moment.');
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        useToasts.getState().show(aiErrorText(err));
      } finally {
        if (!controller.signal.aborted) {
          setBusy(false);
          // A first draft that never came leaves nothing to edit.
          if (!hasText.current) setOpen(false);
        }
      }
    },
    [project.id],
  );

  const discard = useCallback(() => {
    abort.current?.abort();
    hasText.current = false;
    setOpen(false);
    setBusy(false);
    setText('');
    setBasis('');
  }, []);

  const setLength = useCallback(
    (l: DraftLength) => {
      setLengthState(l);
      if (useBoard.getState().mode === 'local') {
        try {
          localStorage.setItem(LENGTH_KEY, l);
        } catch {
          // Private mode: the choice lasts for this page.
        }
      }
      void generate(l);
    },
    [generate],
  );

  return {
    available: ready && supported && Boolean(project.tracker),
    open,
    busy,
    text,
    version,
    basis,
    length,
    start: () => void generate(length),
    regenerate: () => void generate(length),
    setLength,
    discard,
  };
}
