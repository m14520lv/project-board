import { ChevronRight, Plus } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import {
  backspaceAction,
  deleteItems,
  documentRows,
  editText,
  enterAction,
  findItem,
  holdOrder,
  indentItems,
  insertItems,
  markdownKind,
  mergeInto,
  moveItems,
  newItem,
  pastedLines,
  pasteLines,
  rangeIds,
  rowsAsText,
  setKind,
  splitItem,
  toggleCheckBullet,
  typingGroup,
} from '../../logic/editor';
import type { Change } from '../../logic/history';
import { sortItems } from '../../logic/items';
import { dueChip, effectivePlan, isPrioritized, laterLabel, pillLabel } from '../../logic/plan';
import { applyTokenEffects, clearPlan, planFor, setDue, setPriority, togglePlan } from '../../logic/schedule';
import type { BoardData, Item, ItemKind, Project, Settings } from '../../logic/schema';
import { combineEffects, findTokens, isOpenEnded, stripTokens, type Token } from '../../logic/tokens';
import { boardRanks, usePlanContext } from '../../hooks/usePlan';
import { caretPoint, offsetAtX, onFirstLine, onLastLine } from '../../lib/caret';
import { isMac } from '../../lib/platform';
import { revealAndFlash } from '../../lib/reveal';
import { useBoard, type Caret, type CommitOptions } from '../../store/board';
import { getLastKind, setLastKind } from '../../store/prefs';
import { dur } from '../../styles/motion';
import { completeItems } from '../../store/complete';
import { useUi } from '../../store/ui';
import type { RowAction } from '../PriorityMenu';
import { DatePicker, Deferred, PriorityMenu, RowMenu } from '../../lazy';
import type { ShownPlan } from '../plan/Plan';
import { ItemRow, type PlanView, type RowApi, type RowElements } from './ItemRow';
import { SlashMenu, slashOptions, type SlashOption } from './SlashMenu';
import { cssMs } from '../../lib/tokens';
import styles from './Items.module.css';

const SINK_HOLD_MS = dur.sinkHold * 1000;
/** Hover actions come back this long after the last keystroke in a row (M4). */
const TYPING_IDLE_MS = 600;
/** Jump-to requests already shown, so a card that mounts later (expanded, or archive opened) doesn't flash twice. */
let jumpedSeq = 0;

/** A finger moving more than this cancels a long-press; it's a scroll or a drag. */
const LONG_PRESS_SLOP = 8;

/**
 * §10 long-press: hold still on a row to open its menu. iOS doesn't send contextmenu for a press on text, so it's
 * timed here; the click that follows the release is swallowed so the row doesn't also start editing.
 */
function longPress(e: PointerEvent<HTMLElement>, open: (point: { x: number; y: number }) => void) {
  const start = { x: e.clientX, y: e.clientY };
  const id = e.pointerId;
  const stop = () => {
    window.clearTimeout(timer);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
  };
  const move = (ev: globalThis.PointerEvent) => {
    if (ev.pointerId === id && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > LONG_PRESS_SLOP) stop();
  };
  const timer = window.setTimeout(() => {
    stop();
    const swallow = (ev: Event) => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 800);
    open(start);
  }, cssMs('--dur-long-press', 500));
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
}

interface Props {
  project: Project;
  settings: Settings;
  now: Date;
}

type Selection = { anchor: string; focus: string };
type Slash = { itemId: string; query: string; active: number };
type FocusTarget = { id: string; offset: number | 'end' };
type Overlay =
  | { type: 'due'; itemId: string }
  | { type: 'priority'; itemId: string; anchor: HTMLElement }
  | { type: 'menu'; itemId: string; point: { x: number; y: number } };
const NO_KEPT: ReadonlySet<string> = new Set();

const uid = () => crypto.randomUUID();
const isMove = (e: KeyboardEvent) => (isMac ? e.ctrlKey && e.metaKey && !e.altKey : e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey);
const isMod = (e: KeyboardEvent) => (isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
const isKindToggle = (e: KeyboardEvent) =>
  e.code === 'KeyL' && ((isMod(e) && e.shiftKey && !e.altKey) || (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey));
const onlyAlt = (e: KeyboardEvent) => e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey;
const planKey = (e: KeyboardEvent): 'today' | 'tomorrow' | null => {
  if (!onlyAlt(e)) return null;
  return e.code === 'KeyT' ? 'today' : e.code === 'KeyM' ? 'tomorrow' : null;
};
/** ⌥1–⌥9 set a priority and ⌥0 clears it (§5.4), matched by `event.code`. */
const priorityKey = (e: KeyboardEvent): number | null | undefined => {
  const m = onlyAlt(e) ? /^Digit(\d)$/.exec(e.code) : null;
  if (!m) return undefined;
  return m[1] === '0' ? null : Number(m[1]);
};
const isDueKey = (e: KeyboardEvent) => onlyAlt(e) && e.code === 'KeyD';

/**
 * The items list as one continuous document (§5.4, D-70): rows are separate textareas, but the caret, selection, undo,
 * and keys move across them like one Apple Notes note.
 */
export function ItemsEditor({ project, settings, now }: Props) {
  const days = settings.archiveDoneAfterDays;
  const rows = useMemo(() => documentRows(project, now, days), [project, now, days]);
  const archived = useMemo(() => sortItems(project.items, now, days).archived, [project.items, now, days]);
  const [held, setHeld] = useState<string[] | null>(null);
  const shown = useMemo(() => holdOrder(rows, held), [rows, held]);
  const layoutKey = useMemo(() => shown.map((r) => `${r.id}:${r.indent}`).join(), [shown]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const selected = useMemo(() => new Set(selection ? rangeIds(shown, selection.anchor, selection.focus) : []), [selection, shown]);
  const [slash, setSlash] = useState<Slash | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const ctx = usePlanContext();
  // One object per pill kind, so memoized rows with a pill skip re-rendering while another row is typed in.
  const pills = useMemo<Record<ShownPlan, PlanView>>(
    () => ({
      today: { plan: 'today', label: pillLabel('today', ctx) },
      tomorrow: { plan: 'tomorrow', label: pillLabel('tomorrow', ctx) },
      address: { plan: 'address', label: pillLabel('address', ctx) },
    }),
    [ctx],
  );
  const pillFor = useCallback(
    (item: Item): PlanView | null => {
      const p = effectivePlan(item, ctx).plan;
      return p === 'none' ? null : pills[p];
    },
    [ctx, pills],
  );
  // Ranks are board-wide (§7); this card only re-renders when its own rows' numbers change.
  const rankKey = useBoard((s) => {
    if (!s.board) return '';
    const all = boardRanks(s.board, ctx);
    return project.items
      .filter((i) => all.has(i.id))
      .map((i) => `${i.id}:${all.get(i.id)}`)
      .join();
  });
  const rankOf = useMemo(() => new Map(rankKey ? rankKey.split(',').map((kv) => [kv.split(':')[0]!, Number(kv.split(':')[1])]) : []), [rankKey]);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [kept, setKept] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map());

  const listRef = useRef<HTMLUListElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, RowElements>());
  const pendingFocus = useRef<FocusTarget | null>(null);
  const goalX = useRef<number | null>(null);
  const lastCaret = useRef(new Map<string, number>());
  const words = useRef(new Map<string, number>());
  const holdTimer = useRef<number | undefined>(undefined);
  /** Plan pills of rows checked during the hold: they fade in place, so the row keeps its height until it sinks. */
  const heldPlans = useRef(new Map<string, PlanView>());
  /** The last inline-token conversion, so ⌘Z right after it can keep those tokens as typed words (M4). */
  const lastConversion = useRef<{ step: Change[]; itemId: string; tokens: string[] } | null>(null);
  const typingRow = useRef<HTMLElement | null>(null);
  const typingTimer = useRef<number | undefined>(undefined);
  const verticalAt = useRef(-Infinity);
  /** Rows created here and still empty, with their creation step: leaving the editor drops them (D-71). */
  const fresh = useRef(new Map<string, Change[]>());

  const latest = useRef({ project, shown, selection, slash, ctx, kept, rankOf, pillFor });
  latest.current = { project, shown, selection, slash, ctx, kept, rankOf, pillFor };

  const caret = useCallback((itemId: string, offset: number): Caret => ({ projectId: latest.current.project.id, itemId, offset }), []);

  const run = useCallback((fn: (b: BoardData, now: string) => BoardData, opts?: CommitOptions) => {
    const { commit, breakGroup } = useBoard.getState();
    if (!opts?.group) breakGroup();
    const step = commit(fn, opts);
    if (!opts?.group) breakGroup();
    return step;
  }, []);

  const applyFocus = useCallback((t: FocusTarget) => {
    const el = els.current.get(t.id);
    if (!el) return false;
    const { textarea } = el;
    const offset = t.offset === 'end' ? textarea.value.length : Math.min(t.offset, textarea.value.length);
    textarea.focus({ preventScroll: true });
    textarea.setSelectionRange(offset, offset);
    lastCaret.current.set(t.id, offset);
    textarea.scrollIntoView({ block: 'nearest' });
    return true;
  }, []);

  /**
   * Focuses a row now, and again right after the render this event causes: a controlled textarea whose value changes
   * moves its caret to the end, and a new row only exists after that render.
   */
  const focusRow = useCallback(
    (id: string, offset: number | 'end') => {
      const t = { id, offset };
      pendingFocus.current = t;
      if (applyFocus(t)) {
        queueMicrotask(() => {
          if (pendingFocus.current === t) pendingFocus.current = null;
        });
      }
    },
    [applyFocus],
  );

  useLayoutEffect(() => {
    const t = pendingFocus.current;
    if (t && applyFocus(t)) pendingFocus.current = null;
  });

  // Undo and redo put the caret back where their change happened.
  const restore = useBoard((s) => s.caretRestore);
  useLayoutEffect(() => {
    if (!restore || restore.caret.projectId !== project.id) return;
    setSelection(null);
    focusRow(restore.caret.itemId, restore.caret.offset);
  }, [restore, project.id, focusRow]);

  // Jump-to from the rail or ⌘K (§8, §9): open Archived if the item is there, then scroll to the row and flash it.
  const jump = useUi((s) => s.jump);
  useEffect(() => {
    if (!jump || !('itemId' in jump) || jump.projectId !== project.id || jump.seq <= jumpedSeq) return;
    const { itemId } = jump;
    if (!showArchived && archived.some((i) => i.id === itemId)) {
      setShowArchived(true);
      return;
    }
    const row = wrapRef.current?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(itemId)}"]`);
    if (!row) return;
    jumpedSeq = jump.seq;
    revealAndFlash(row);
  }, [jump, project.id, archived, showArchived]);

  useEffect(
    () => () => {
      window.clearTimeout(holdTimer.current);
      window.clearTimeout(typingTimer.current);
    },
    [],
  );

  const selectRows = useCallback((anchor: string, focus: string) => {
    setSlash(null);
    setSelection({ anchor, focus });
    listRef.current?.focus({ preventScroll: true });
  }, []);

  const startHold = useCallback((ids: string[]) => {
    const { shown: list, pillFor: pillOf } = latest.current;
    for (const id of ids) {
      const item = list.find((r) => r.id === id);
      const plan = item && pillOf(item);
      if (plan) heldPlans.current.set(id, plan);
    }
    setHeld((h) => h ?? list.map((r) => r.id));
    window.clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => {
      heldPlans.current.clear();
      setHeld(null);
    }, SINK_HOLD_MS);
  }, []);

  const toggleDone = useCallback(
    (ids: string[], done: boolean) => {
      if (done) startHold(ids);
      completeItems(latest.current.project.id, ids, done);
    },
    [startHold],
  );

  /** New row after `afterId` (or at the end), focused, remembered as fresh until it gets text. */
  const createRow = useCallback(
    (afterId: string | null, kind: ItemKind, indent: Item['indent'], from?: Caret) => {
      const pid = latest.current.project.id;
      const id = uid();
      const step = run((b, t) => insertItems(b, pid, afterId, [newItem(id, kind, '', indent, t)], t), {
        ...(from && { caretBefore: from }),
        caretAfter: caret(id, 0),
      });
      if (step) fresh.current.set(id, step);
      focusRow(id, 0);
    },
    [run, caret, focusRow],
  );

  /** §5.4 "+ Add item" and clicks below the last row: reuse an empty last row, or add one of the last used kind. */
  const appendRow = useCallback(() => {
    const last = latest.current.shown.at(-1);
    if (last && last.text === '' && !last.done) focusRow(last.id, 0);
    else createRow(latest.current.shown.filter((r) => !r.done).at(-1)?.id ?? null, getLastKind(), 0);
  }, [createRow, focusRow]);

  const kindChanged = useCallback(
    (ids: string[], fn: (b: BoardData, pid: string, t: string) => BoardData, at?: Caret) => {
      const pid = latest.current.project.id;
      const step = run((b, t) => fn(b, pid, t), at && { caretBefore: at, caretAfter: at });
      const first = step && findItem(useBoard.getState().board as BoardData, pid, ids[0]!);
      if (first) setLastKind(first.kind);
    },
    [run],
  );

  const chooseSlash = useCallback(
    (item: Item, option: SlashOption) => {
      const { project: p, ctx: c } = latest.current;
      setSlash(null);
      run(
        (b, t) => {
          const cleared = editText(b, p.id, item.id, '', t);
          if (option.kind) return setKind(cleared, p.id, [item.id], option.kind, t);
          if (option.plan) return planFor(cleared, p.id, [item.id], option.plan, c, t);
          return cleared;
        },
        { caretBefore: caret(item.id, 1), caretAfter: caret(item.id, 0) },
      );
      if (option.kind) setLastKind(option.kind);
      focusRow(item.id, 0);
      if (option.due) setOverlay({ type: 'due', itemId: item.id });
    },
    [run, caret, focusRow],
  );

  /** Tokens the user kept as plain words in a row (clicked, or ⌘Z right after they converted). */
  const keep = useCallback((itemId: string, tokens: string[]) => {
    setKept((m) => new Map(m).set(itemId, new Set([...(m.get(itemId) ?? []), ...tokens])));
  }, []);

  /**
   * Inline tokens become chips (§5.4): the row loses the token text and gains the plan, priority, or due date, as its
   * own undo step after the typing. Returns where the caret at `at` ends up.
   */
  const convertTokens = useCallback(
    (itemId: string, value: string, tokens: Token[], at: number): number => {
      const { project: p, ctx: c } = latest.current;
      const { text, caret: to } = stripTokens(value, tokens, at);
      const step = run((b, t) => applyTokenEffects(b, p.id, itemId, text, combineEffects(tokens), c, t), {
        caretBefore: caret(itemId, at),
        caretAfter: caret(itemId, to),
      });
      if (step) lastConversion.current = { step, itemId, tokens: tokens.map((t) => t.text.toLowerCase()) };
      return to;
    },
    [run, caret],
  );

  /** Hides the row's hover actions while its text is being typed (M4). */
  const markTyping = useCallback((itemId: string) => {
    const row = els.current.get(itemId)?.row;
    if (!row) return;
    if (typingRow.current && typingRow.current !== row) delete typingRow.current.dataset.typing;
    typingRow.current = row;
    row.dataset.typing = '';
    window.clearTimeout(typingTimer.current);
    typingTimer.current = window.setTimeout(() => delete row.dataset.typing, TYPING_IDLE_MS);
  }, []);

  const stopTyping = useCallback(() => {
    if (!typingRow.current) return;
    delete typingRow.current.dataset.typing;
    typingRow.current = null;
    window.clearTimeout(typingTimer.current);
  }, []);

  const planRows = useCallback(
    (ids: string[], plan: 'today' | 'tomorrow', at?: Caret) => {
      const { project: p, ctx: c } = latest.current;
      run((b, t) => togglePlan(b, p.id, ids, plan, c, t), at && { caretBefore: at, caretAfter: at });
    },
    [run],
  );

  const prioritize = useCallback(
    (itemId: string, n: number | null, at?: Caret) => {
      const { project: p, ctx: c } = latest.current;
      run((b, t) => setPriority(b, { projectId: p.id, itemId }, n, c, t), at && { caretBefore: at, caretAfter: at });
    },
    [run],
  );

  // Selection-mode actions run on every selected row (D-70).
  const onListKey = useCallback(
    (e: KeyboardEvent<HTMLUListElement>) => {
      const { selection: sel, shown: list, project: p } = latest.current;
      if (e.target !== listRef.current || !sel || e.nativeEvent.isComposing) return;
      const ids = rangeIds(list, sel.anchor, sel.focus);
      const focusIdx = list.findIndex((r) => r.id === sel.focus);
      const at = ids[0] ? caret(ids[0], 0) : undefined;
      const plan = planKey(e);
      const step = (dir: -1 | 1) => list[Math.max(0, Math.min(list.length - 1, focusIdx + dir))]?.id ?? sel.focus;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setSelection(null);
      } else if (e.key === 'Enter' && !e.shiftKey && !isMod(e)) {
        e.preventDefault();
        setSelection(null);
        focusRow(sel.focus, 'end');
      } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && isMove(e)) {
        e.preventDefault();
        run((b, t) => moveItems(b, p.id, ids, e.key === 'ArrowUp' ? -1 : 1, t), at && { caretBefore: at, caretAfter: at });
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = step(e.key === 'ArrowUp' ? -1 : 1);
        setSelection(e.shiftKey ? { anchor: sel.anchor, focus: next } : { anchor: next, focus: next });
      } else if (isKindToggle(e)) {
        e.preventDefault();
        kindChanged(ids, (b, pid, t) => toggleCheckBullet(b, pid, ids, t), at);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        run((b, t) => indentItems(b, p.id, ids, e.shiftKey ? -1 : 1, t), at && { caretBefore: at, caretAfter: at });
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && !isMod(e)) {
        e.preventDefault();
        removeSelected(ids);
      } else if (plan) {
        e.preventDefault();
        planRows(ids, plan, at);
      } else if (isMod(e) && e.code === 'KeyA') {
        e.preventDefault();
        const first = list[0];
        const last = list.at(-1);
        if (first && last) setSelection({ anchor: first.id, focus: last.id });
      }
    },
    [run, caret, focusRow, kindChanged, planRows],
  );

  /** Deletes rows (one undo step) and puts the caret at the end of the row before them, or the start of the one after. */
  const removeSelected = (ids: string[]) => {
    const { shown: list, project: p } = latest.current;
    const firstIdx = list.findIndex((r) => r.id === ids[0]);
    const lastIdx = list.findIndex((r) => r.id === ids.at(-1));
    const before = list[firstIdx - 1];
    const after = list[lastIdx + 1];
    const target = before ? caret(before.id, before.text.length) : after ? caret(after.id, 0) : undefined;
    run((b, t) => deleteItems(b, p.id, ids, t), { caretBefore: caret(ids[0]!, 0), ...(target && { caretAfter: target }) });
    setSelection(null);
    if (target) focusRow(target.itemId, target.offset);
  };

  const onCopy = (e: ClipboardEvent<HTMLUListElement>, cut: boolean) => {
    const { selection: sel, shown: list } = latest.current;
    if (e.target !== listRef.current || !sel) return;
    const ids = rangeIds(list, sel.anchor, sel.focus);
    e.preventDefault();
    e.clipboardData.setData('text/plain', rowsAsText(list.filter((r) => ids.includes(r.id))));
    if (cut) removeSelected(ids);
  };

  const api = useMemo<RowApi>(
    () => ({
      register: (id, el) => {
        if (el) els.current.set(id, el);
        else els.current.delete(id);
      },

      onFocus: (item) => {
        if (latest.current.selection) setSelection(null);
        if (latest.current.slash && latest.current.slash.itemId !== item.id) setSlash(null);
      },

      onSelect: (e, item) => {
        lastCaret.current.set(item.id, e.currentTarget.selectionStart);
        // The ↑/↓ goal column only lasts across consecutive vertical moves.
        if (performance.now() - verticalAt.current > 150) goalX.current = null;
      },

      onRowMouseDown: (e, item) => {
        goalX.current = null;
        useBoard.getState().breakGroup();
        const { selection: sel } = latest.current;
        if (e.shiftKey) {
          const focusedRow = document.activeElement?.closest<HTMLElement>('[data-item-id]')?.dataset.itemId;
          const anchor = sel?.anchor ?? focusedRow;
          if (anchor) {
            e.preventDefault();
            selectRows(anchor, item.id);
            return;
          }
        }
        // Clicks in the row's padding or gutter (not on its text or checkbox) put the caret at the end of the row.
        if (e.target === e.currentTarget) {
          e.preventDefault();
          focusRow(item.id, 'end');
        }
      },

      onToggle: (item) => toggleDone([item.id], !item.done),

      onPlan: (item, plan) => planRows([item.id], plan),

      onPill: (item) => {
        const { project: p, ctx: c } = latest.current;
        run((b, t) => clearPlan(b, p.id, [item.id], c, t));
      },

      onDue: (item) => {
        setSlash(null);
        setOverlay({ type: 'due', itemId: item.id });
      },

      onBadge: (item, anchor) => setOverlay({ type: 'priority', itemId: item.id, anchor }),

      onContextMenu: (e, item) => {
        if (item.done) return;
        e.preventDefault();
        setSlash(null);
        setOverlay({ type: 'menu', itemId: item.id, point: { x: e.clientX, y: e.clientY } });
      },

      onRowPointerDown: (e, item) => {
        if (e.pointerType !== 'touch' || item.done || !e.isPrimary) return;
        longPress(e, (point) => {
          setSlash(null);
          setOverlay({ type: 'menu', itemId: item.id, point });
        });
      },

      // §5.4: clicking a highlighted token before it converts keeps it as plain words.
      onTextClick: (e, item) => {
        const ta = e.currentTarget;
        if (ta.selectionStart !== ta.selectionEnd || !/[!@]/.test(item.text)) return;
        const { ctx: c, kept: k } = latest.current;
        const at = ta.selectionStart;
        const hit = findTokens(item.text, c, k.get(item.id)).find((t) => at > t.start && at < t.end);
        if (hit) keep(item.id, [hit.text.toLowerCase()]);
      },

      onKind: (item, kind) => kindChanged([item.id], (b, pid, t) => setKind(b, pid, [item.id], kind, t)),

      onPaste: (e, item) => {
        const lines = pastedLines(e.clipboardData.getData('text/plain'));
        if (lines.length < 2) return;
        e.preventDefault();
        const pid = latest.current.project.id;
        const ta = e.currentTarget;
        const ids = lines.slice(1).map(uid);
        const lastId = ids.at(-1)!;
        const offset = lines.at(-1)!.length;
        run((b, t) => pasteLines(b, pid, item.id, ta.selectionStart, ta.selectionEnd, lines, ids, t), {
          caretBefore: caret(item.id, ta.selectionStart),
          caretAfter: caret(lastId, offset),
        });
        focusRow(lastId, offset);
      },

      onChange: (e, item) => {
        const ta = e.currentTarget;
        const value = ta.value;
        const native = e.nativeEvent as InputEvent;
        const pid = latest.current.project.id;
        const before = lastCaret.current.get(item.id) ?? item.text.length;
        const after = ta.selectionStart;
        goalX.current = null;
        if (value !== '') fresh.current.delete(item.id);
        markTyping(item.id);

        if (!native.isComposing) {
          const md = native.data === ' ' ? markdownKind(value) : null;
          if (md && after === value.length - md.text.length) {
            run((b, t) => setKind(editText(b, pid, item.id, md.text, t), pid, [item.id], md.kind, t), {
              caretBefore: caret(item.id, before),
              caretAfter: caret(item.id, 0),
            });
            setLastKind(md.kind);
            focusRow(item.id, 0);
            return;
          }
          const current = latest.current.slash;
          if (value.startsWith('/') && (current?.itemId === item.id || (item.text === '' && value === '/'))) {
            const query = value.slice(1);
            setSlash(/\s/.test(query) || slashOptions(query).length === 0 ? null : { itemId: item.id, query, active: 0 });
          } else if (current?.itemId === item.id) {
            setSlash(null);
          }
        }

        const charBefore = value.charAt(after - (native.data?.length ?? 0) - 1);
        const group = typingGroup(item.id, native.inputType ?? 'insertText', native.data ?? null, charBefore, words.current.get(item.id) ?? 0);
        words.current.set(item.id, group.word);
        lastCaret.current.set(item.id, after);
        useBoard.getState().commit((b, t) => editText(b, pid, item.id, value, t), {
          group: group.key,
          caretBefore: caret(item.id, before),
          caretAfter: caret(item.id, after),
        });

        // A space right after a complete token turns it into a chip (§5.4). "@may" waits, since "@may 12" may follow.
        if (!native.isComposing && native.data === ' ' && /[!@]/.test(value)) {
          const { ctx: c, kept: k } = latest.current;
          const token = findTokens(value, c, k.get(item.id)).find((t) => t.end === after - 1 && !isOpenEnded(t));
          if (token) focusRow(item.id, convertTokens(item.id, value, [token], after));
        }
      },

      onKeyDown: (e, item) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        const ta = e.currentTarget;
        const { shown: list, project: p, slash: menu, ctx: c, kept: k } = latest.current;
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const collapsed = start === end;
        const len = ta.value.length;
        const idx = list.findIndex((r) => r.id === item.id);
        const prev = list[idx - 1];
        const next = list[idx + 1];
        const plain = !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey;
        const here = caret(item.id, start);
        const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
        if (vertical) verticalAt.current = performance.now();
        else goalX.current = null;

        if (menu?.itemId === item.id) {
          const options = slashOptions(menu.query);
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const n = options.length;
            setSlash({ ...menu, active: (menu.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n });
            return;
          }
          if ((e.key === 'Enter' || e.key === 'Tab') && plain) {
            e.preventDefault();
            const option = options[menu.active];
            if (option) chooseSlash(item, option);
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setSlash(null);
            return;
          }
        }

        if (isMod(e) && !e.altKey && e.code === 'KeyZ') {
          e.preventDefault();
          const { undo, redo, breakGroup, past } = useBoard.getState();
          breakGroup();
          // ⌘Z right after tokens converted turns the chips back into the typed words, which then stay plain.
          const conv = lastConversion.current;
          if (!e.shiftKey && conv && past.at(-1) === conv.step) {
            keep(conv.itemId, conv.tokens);
            lastConversion.current = null;
          }
          if (e.shiftKey) redo();
          else undo();
          return;
        }

        if (e.key === 'Enter' && plain) {
          e.preventDefault();
          // Committing the row turns its remaining tokens into chips first (§5.4).
          const tokens = /[!@]/.test(ta.value) ? findTokens(ta.value, c, k.get(item.id)) : [];
          let from = start;
          let to = end;
          let row: Pick<Item, 'kind' | 'text'> = item;
          if (tokens.length > 0) {
            to = stripTokens(ta.value, tokens, end).caret;
            from = convertTokens(item.id, ta.value, tokens, start);
            row = { kind: item.kind, text: stripTokens(ta.value, tokens, 0).text };
            if (row.text === '') {
              focusRow(item.id, 0);
              return;
            }
          }
          if (enterAction(row) === 'exit-list') {
            run((b, t) => setKind(b, p.id, [item.id], 'text', t), { caretBefore: here, caretAfter: here });
            return;
          }
          const id = uid();
          const step = run((b, t) => splitItem(b, p.id, item.id, from, to, id, t), { caretBefore: caret(item.id, from), caretAfter: caret(id, 0) });
          if (step && row.text.slice(to) === '') fresh.current.set(id, step);
          focusRow(id, 0);
          return;
        }

        if (e.key === 'Backspace' && plain && collapsed && start === 0) {
          const action = backspaceAction(item, prev !== undefined);
          if (action === 'none') return;
          e.preventDefault();
          if (action === 'to-text') {
            run((b, t) => setKind(b, p.id, [item.id], 'text', t), { caretBefore: here, caretAfter: here });
          } else if (action === 'merge' && prev) {
            const at = caret(prev.id, prev.text.length);
            run((b, t) => mergeInto(b, p.id, item.id, prev.id, t), { caretBefore: here, caretAfter: at });
            focusRow(prev.id, at.offset);
          } else {
            const target = prev ? caret(prev.id, prev.text.length) : next ? caret(next.id, 0) : undefined;
            run((b, t) => deleteItems(b, p.id, [item.id], t), { caretBefore: here, ...(target && { caretAfter: target }) });
            fresh.current.delete(item.id);
            if (target) focusRow(target.itemId, target.offset);
          }
          return;
        }

        if (e.key === 'Delete' && plain && collapsed && start === len && next) {
          e.preventDefault();
          run((b, t) => mergeInto(b, p.id, next.id, item.id, t), { caretBefore: here, caretAfter: here });
          focusRow(item.id, len);
          return;
        }

        if (e.key === 'Tab' && !e.altKey && !e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          run((b, t) => indentItems(b, p.id, [item.id], e.shiftKey ? -1 : 1, t), { caretBefore: here, caretAfter: here });
          return;
        }

        if (vertical && isMove(e)) {
          e.preventDefault();
          run((b, t) => moveItems(b, p.id, [item.id], e.key === 'ArrowUp' ? -1 : 1, t), { caretBefore: here, caretAfter: here });
          focusRow(item.id, start);
          return;
        }

        if (isKindToggle(e)) {
          e.preventDefault();
          kindChanged([item.id], (b, pid, t) => toggleCheckBullet(b, pid, [item.id], t), here);
          return;
        }

        const plan = planKey(e);
        if (plan) {
          e.preventDefault();
          planRows([item.id], plan, here);
          return;
        }

        if (isDueKey(e)) {
          e.preventDefault();
          setSlash(null);
          setOverlay({ type: 'due', itemId: item.id });
          return;
        }

        const n = priorityKey(e);
        if (n !== undefined) {
          e.preventDefault();
          prioritize(item.id, n, here);
          return;
        }

        if (e.key === 'Escape' && plain) {
          e.preventDefault();
          e.stopPropagation();
          selectRows(item.id, item.id);
          return;
        }

        const mirror = els.current.get(item.id)?.mirror;
        if (vertical && e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
          const up = e.key === 'ArrowUp';
          const neighbour = up ? prev : next;
          if (neighbour && (up ? start === 0 : end === len)) {
            e.preventDefault();
            selectRows(item.id, neighbour.id);
          }
          return;
        }

        if (vertical && plain && collapsed && mirror) {
          const up = e.key === 'ArrowUp';
          const neighbour = up ? prev : next;
          const target = neighbour && els.current.get(neighbour.id);
          if (!target || !(up ? onFirstLine(mirror, start) : onLastLine(mirror, start, len))) return;
          e.preventDefault();
          goalX.current ??= caretPoint(mirror, start).x;
          const offset = offsetAtX(target.mirror, neighbour.text.length, goalX.current, up ? 'last' : 'first');
          useBoard.getState().breakGroup();
          applyFocus({ id: neighbour.id, offset });
          return;
        }

        if (plain && collapsed && e.key === 'ArrowLeft' && start === 0 && prev) {
          e.preventDefault();
          focusRow(prev.id, 'end');
        } else if (plain && collapsed && e.key === 'ArrowRight' && start === len && next) {
          e.preventDefault();
          focusRow(next.id, 0);
        }
      },
    }),
    [],
  );

  // Leaving the editor drops rows that were created here and never got text, with their creation step (D-71).
  const onBlurCapture = (e: FocusEvent) => {
    const to = e.relatedTarget as Node | null;
    if (to && wrapRef.current?.contains(to)) return;
    setSelection(null);
    setSlash(null);
    const pid = latest.current.project.id;
    const { board, commit, forgetStep } = useBoard.getState();
    for (const [id, created] of fresh.current) {
      fresh.current.delete(id);
      const item = board && findItem(board, pid, id);
      if (!item || item.text !== '' || useBoard.getState().past.at(-1) !== created) continue;
      const removal = commit((b, t) => deleteItems(b, pid, [id], t));
      if (removal) forgetStep(removal);
      forgetStep(created);
    }
  };

  /** Clicks on the editor's empty space below the last row put the caret there (§5.4, D-70). */
  const onWrapMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget && e.target !== listRef.current) return;
    const last = listRef.current?.lastElementChild;
    if (last && e.clientY < last.getBoundingClientRect().bottom) {
      const row = [...(listRef.current?.children ?? [])].find((li) => e.clientY <= li.getBoundingClientRect().bottom);
      const id = (row as HTMLElement | undefined)?.dataset.itemId;
      if (id) {
        e.preventDefault();
        focusRow(id, 'end');
      }
      return;
    }
    e.preventDefault();
    appendRow();
  };

  const overlayItem = overlay ? shown.find((r) => r.id === overlay.itemId) : undefined;
  const closeOverlay = useCallback(() => {
    setOverlay((o) => {
      if (o) queueMicrotask(() => focusRow(o.itemId, lastCaret.current.get(o.itemId) ?? 'end'));
      return null;
    });
  }, [focusRow]);
  const pickDue = (due: string | null) => {
    if (!overlay) return;
    const { itemId } = overlay;
    run((b, t) => setDue(b, project.id, [itemId], due, ctx, t));
    closeOverlay();
  };
  const pickPriority = (n: number | null) => {
    if (overlay) prioritize(overlay.itemId, n);
    closeOverlay();
  };
  const menuAction = (action: RowAction) => {
    if (!overlay || !overlayItem) return;
    if (action === 'due') return setOverlay({ type: 'due', itemId: overlay.itemId });
    if (action === 'delete') {
      setOverlay(null);
      removeSelected([overlay.itemId]);
      return;
    }
    planRows([overlay.itemId], action);
    closeOverlay();
  };
  const menuPlan = overlayItem ? effectivePlan(overlayItem, ctx).plan : 'none';

  const slashItem = slash ? shown.find((r) => r.id === slash.itemId) : undefined;
  const slashAnchor = slash ? els.current.get(slash.itemId)?.textarea : undefined;

  return (
    <div ref={wrapRef} className={styles.editor} onMouseDown={onWrapMouseDown} onMouseMove={stopTyping} onBlurCapture={onBlurCapture}>
      <ul
        ref={listRef}
        className={styles.rows}
        tabIndex={-1}
        aria-label="Items"
        onKeyDown={onListKey}
        onCopy={(e) => onCopy(e, false)}
        onCut={(e) => onCopy(e, true)}
      >
        <AnimatePresence initial={false} mode="popLayout">
          {shown.map((item) => {
            const info = effectivePlan(item, ctx);
            const due = item.due === null ? null : dueChip(item.due, ctx);
            return (
              <ItemRow
                key={item.id}
                item={item}
                api={api}
                selected={selected.has(item.id)}
                plan={(info.plan === 'none' ? null : pills[info.plan]) ?? (held && heldPlans.current.get(item.id)) ?? null}
                later={info.later && laterLabel(info.later, ctx)}
                dueTone={due?.tone ?? null}
                dueLabel={due?.label ?? null}
                rank={rankOf.get(item.id) ?? null}
                prioritized={isPrioritized(info.plan)}
                tomorrowLabel={pills.tomorrow.label}
                ctx={ctx}
                kept={kept.get(item.id) ?? NO_KEPT}
                layoutKey={layoutKey}
              />
            );
          })}
        </AnimatePresence>
      </ul>
      <span className="sr-only" aria-live="polite">
        {selected.size > 0 ? `${selected.size} ${selected.size === 1 ? 'row' : 'rows'} selected` : ''}
      </span>
      <button type="button" className={styles.add} onMouseDown={(e) => e.preventDefault()} onClick={appendRow}>
        <Plus size={14} strokeWidth={2} aria-hidden="true" />
        Add item
      </button>
      {archived.length > 0 && (
        <div className={styles.archive}>
          <button
            type="button"
            className={`${styles.archiveToggle} tabular`}
            aria-expanded={showArchived}
            onClick={() => setShowArchived((v) => !v)}
          >
            <ChevronRight size={12} strokeWidth={2} aria-hidden="true" />
            Archived · {archived.length}
          </button>
          {showArchived && (
            <ul className={styles.archivedRows} aria-label="Archived items">
              {archived.map((item) => (
                <li key={item.id} className={styles.row} data-kind={item.kind} data-done="" data-item-id={item.id}>
                  <span className={styles.markerSlot}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked="true"
                      aria-label={item.text || 'Empty item'}
                      className={styles.check}
                      onClick={() => toggleDone([item.id], false)}
                    >
                      <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
                        <path className={styles.tick} d="M5.5 9.2l2.3 2.3 4.7-4.9" pathLength={1} />
                      </svg>
                    </button>
                  </span>
                  <span className={styles.archivedText}>{item.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <Deferred when={overlay?.type === 'due'}>
        <DatePicker
          anchor={overlay?.type === 'due' ? (els.current.get(overlay.itemId)?.row ?? null) : null}
          open={overlay?.type === 'due' && !!overlayItem}
          value={overlayItem?.due ?? null}
          ctx={ctx}
          onPick={pickDue}
          onClose={closeOverlay}
        />
      </Deferred>
      <Deferred when={overlay?.type === 'priority'}>
        <PriorityMenu
          anchor={overlay?.type === 'priority' ? overlay.anchor : null}
          open={overlay?.type === 'priority' && !!overlayItem}
          rank={overlayItem ? (rankOf.get(overlayItem.id) ?? null) : null}
          onPick={pickPriority}
          onClose={closeOverlay}
        />
      </Deferred>
      <Deferred when={overlay?.type === 'menu'}>
        <RowMenu
          anchor={overlay?.type === 'menu' ? (els.current.get(overlay.itemId)?.textarea ?? null) : null}
          point={overlay?.type === 'menu' ? overlay.point : null}
          open={overlay?.type === 'menu' && !!overlayItem}
          plan={menuPlan === 'today' || menuPlan === 'tomorrow' ? menuPlan : 'other'}
          rank={overlayItem ? (rankOf.get(overlayItem.id) ?? null) : null}
          onAction={menuAction}
          onPriority={pickPriority}
          onClose={closeOverlay}
        />
      </Deferred>
      {slash && slashItem && slashAnchor && (
        <SlashMenu
          anchor={slashAnchor}
          query={slash.query}
          active={slash.active}
          onHover={(active) => setSlash({ ...slash, active })}
          onChoose={(o) => chooseSlash(slashItem, o)}
        />
      )}
    </div>
  );
}
