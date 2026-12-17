import { useChat } from '../assist/chat';
import { aiAvailability } from '../assist/engine';
import { liveProjects } from '../logic/ops';
import { planContext } from '../logic/plan';
import { applyVoiceNote, applyVoiceTodo, readAction, voiceCards, type VoiceApplied } from '../logic/voice';
import { askJump, boardField, boardSnapshot, dictationInsert, type BoardField, type BoardSnapshot } from '../logic/voiceAsk';
import { VOICE_PREFS_KEY, VOICE_USED_KEY } from '../logic/voiceKeys';
import { readVoicePrefs, type VoicePrefs } from '../logic/voiceStatus';
import { useBoard } from '../store/board';
import { useToasts } from '../store/toasts';
import { useUi } from '../store/ui';
import { nudgeDismissed } from './mac';
import { checkNudge } from './nudge';

/**
 * `window.__pbVoice` (§20), the Mac app's way onto the board. The app asks for the cards to send with a transcript, then
 * hands back each action the person accepted. To-dos and notes are one undo step each, with a toast naming the card;
 * a status draft opens the card's draft (D-176), which never posts. Slack messages aren't the board's: the app sends
 * them after its own confirm, so they answer `ok: false` here.
 */

export interface VoiceResult {
  ok: boolean;
  cardId?: string;
  cardTitle?: string;
}

export interface PbVoice {
  cards(): Promise<{ id: string; title: string }[]>;
  apply(action: unknown): Promise<VoiceResult>;
  /** The live engine and accurate pass chosen in Settings on this device. */
  prefs(): Promise<VoicePrefs>;
  /** A compact board for one spoken question (§20.6): built per call, never kept. */
  snapshot(): Promise<BoardSnapshot | null>;
  /** Jumps to a card or item an answer refers to. */
  jump(ref: unknown): Promise<{ ok: boolean }>;
  /** The text field that has focus, if dictation may type into it (§20.7). */
  focusedField(): Promise<BoardField | null>;
  /** Types dictated words at the caret of the focused field, the way typing them would. */
  insertText(text: unknown): Promise<{ ok: boolean; label?: string }>;
}

type TextField = HTMLInputElement | HTMLTextAreaElement;

/** The focused element as dictation sees it: a text field and what it is, or null. */
function focused(): { el: TextField; field: BoardField } | null {
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return null;
  const field = boardField({
    tag: el.tagName,
    type: el instanceof HTMLInputElement ? el.type : '',
    readOnly: el.readOnly,
    disabled: el.disabled,
    voiceField: el.closest('[data-voice-field]')?.getAttribute('data-voice-field') ?? null,
    ariaLabel: el.getAttribute('aria-label'),
    placeholder: el.getAttribute('placeholder'),
    card: el.closest('article')?.getAttribute('aria-label') ?? null,
  });
  return field ? { el, field } : null;
}

/**
 * Inserts through the browser's own editing command, so the field's input event reaches React's onChange and the
 * field's undo works as for typing. Where the command isn't there, the value goes in through the element's own setter
 * and an input event, which React also reads as a change.
 */
function typeInto(el: TextField, text: string): boolean {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  const room = el.maxLength > 0 ? el.maxLength - (el.value.length - (end - start)) : -1;
  const insert = dictationInsert(el.value.slice(0, start), el.value.slice(end), text, room);
  if (!insert) return false;
  el.focus({ preventScroll: true });
  if (document.execCommand?.('insertText', false, insert)) return true;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, el.value.slice(0, start) + insert + el.value.slice(end));
  el.setSelectionRange(start + insert.length, start + insert.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

function markUsed() {
  try {
    if (localStorage.getItem(VOICE_USED_KEY) === '1') return;
    localStorage.setItem(VOICE_USED_KEY, '1');
  } catch {
    return;
  }
  if (!nudgeDismissed()) void checkNudge();
}

function commitVoice(run: (board: NonNullable<ReturnType<typeof useBoard.getState>['board']>, now: string) => VoiceApplied, message: (where: string) => string): VoiceApplied | null {
  const { commit, breakGroup, revert } = useBoard.getState();
  let result: VoiceApplied | null = null;
  breakGroup();
  const step = commit((b, t) => {
    result = run(b, t);
    return result.board;
  });
  if (!step || !result) return null;
  const applied: VoiceApplied = result;
  useToasts.getState().show(message(applied.where), { label: 'Undo', run: () => revert(step) });
  return applied;
}

async function apply(raw: unknown): Promise<VoiceResult> {
  const action = readAction(raw);
  const board = useBoard.getState().board;
  if (!action || !board) return { ok: false };
  markUsed();
  const ui = useUi.getState();

  if (action.type === 'todo') {
    const ctx = planContext(new Date(), board.settings);
    const itemId = crypto.randomUUID();
    const done = commitVoice((b, t) => applyVoiceTodo(b, action, ctx, t, { item: itemId, project: crypto.randomUUID() }), (where) => `Added to ${where}`);
    if (!done) return { ok: false };
    ui.jumpTo({ projectId: done.projectId, itemId });
    return { ok: true, cardId: done.projectId, cardTitle: done.where };
  }

  if (action.type === 'note') {
    const done = commitVoice((b, t) => applyVoiceNote(b, action, t, { note: crypto.randomUUID(), project: crypto.randomUUID() }), (where) => `Note added to ${where}`);
    if (!done) return { ok: false };
    const collapsed = useBoard.getState().board?.projects.find((p) => p.id === done.projectId)?.collapsed;
    ui.jumpTo({ projectId: done.projectId, part: collapsed ? 'title' : 'notes' });
    return { ok: true, cardId: done.projectId, cardTitle: done.where };
  }

  if (action.type === 'status_draft') {
    const project = liveProjects(board).find((p) => p.id === action.cardId);
    if (!project || aiAvailability() !== 'ready') return { ok: false };
    ui.jumpTo({ projectId: project.id, part: 'status' });
    ui.requestDraft(project.id);
    return { ok: true, cardId: project.id, cardTitle: project.title.trim() || 'Untitled' };
  }

  return { ok: false };
}

export function installVoice(): void {
  if (window.__pbVoice) return;
  const api: PbVoice = {
    cards: async () => {
      markUsed();
      const board = useBoard.getState().board;
      return board ? voiceCards(board) : [];
    },
    apply,
    snapshot: async () => {
      const board = useBoard.getState().board;
      if (!board) return null;
      markUsed();
      return boardSnapshot(board, planContext(new Date(), board.settings), useChat.getState().commitments);
    },
    jump: async (ref) => {
      const board = useBoard.getState().board;
      const target = board ? askJump(board, ref) : null;
      if (!target) return { ok: false };
      useUi.getState().jumpTo(target);
      return { ok: true };
    },
    focusedField: async () => focused()?.field ?? null,
    insertText: async (raw) => {
      const at = focused();
      if (!at || typeof raw !== 'string') return { ok: false };
      return typeInto(at.el, raw) ? { ok: true, label: at.field.label } : { ok: false };
    },
    prefs: async () => {
      try {
        return readVoicePrefs(localStorage.getItem(VOICE_PREFS_KEY));
      } catch {
        return readVoicePrefs(null);
      }
    },
  };
  window.__pbVoice = Object.freeze(api);
}
