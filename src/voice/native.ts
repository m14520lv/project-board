import { aiAvailability } from '../assist/engine';
import { liveProjects } from '../logic/ops';
import { planContext } from '../logic/plan';
import { applyVoiceNote, applyVoiceTodo, readAction, voiceCards, type VoiceApplied } from '../logic/voice';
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
