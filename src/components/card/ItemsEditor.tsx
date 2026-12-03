import { addDays, format, parseISO } from 'date-fns';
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
  planPillLabel,
  rangeIds,
  rowsAsText,
  setDone,
  setKind,
  splitItem,
  toggleCheckBullet,
  togglePlan,
  typingGroup,
} from '../../logic/editor';
import { toISODate } from '../../logic/format';
import type { Change } from '../../logic/history';
import { sortItems } from '../../logic/items';
import type { BoardData, Item, ItemKind, Project, Settings } from '../../logic/schema';
import { nextWorkday } from '../../logic/workdays';
import { caretPoint, offsetAtX, onFirstLine, onLastLine } from '../../lib/caret';
import { isMac } from '../../lib/platform';
import { useBoard, type Caret, type CommitOptions } from '../../store/board';
import { getLastKind, setLastKind } from '../../store/prefs';
import { dur } from '../../styles/motion';
import { useToasts } from '../../store/toasts';
import { ItemRow, type PlanPill, type RowApi, type RowElements } from './ItemRow';
import { SlashMenu, slashOptions, type SlashOption } from './SlashMenu';
import styles from './Items.module.css';

const SINK_HOLD_MS = dur.sinkHold * 1000;

interface Props {
  project: Project;
  settings: Settings;
  now: Date;
}

type Selection = { anchor: string; focus: string };
type Slash = { itemId: string; query: string; active: number };
type FocusTarget = { id: string; offset: number | 'end' };

/** One "Completed · Undo" toast collects quick checks across the board (§5.4). */
let completed: { toastId: number; steps: Change[][] } | null = null;

const uid = () => crypto.randomUUID();
const isMove = (e: KeyboardEvent) => (isMac ? e.ctrlKey && e.metaKey && !e.altKey : e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey);
const isMod = (e: KeyboardEvent) => (isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
const isKindToggle = (e: KeyboardEvent) =>
  e.code === 'KeyL' && ((isMod(e) && e.shiftKey && !e.altKey) || (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey));
const planKey = (e: KeyboardEvent): 'today' | 'tomorrow' | null => {
  if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return null;
  return e.code === 'KeyT' ? 'today' : e.code === 'KeyM' ? 'tomorrow' : null;
};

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

  const today = toISODate(now);
  const tomorrow = nextWorkday(now, settings);
  const tomorrowName = tomorrow === toISODate(addDays(now, 1)) ? null : format(parseISO(tomorrow), 'EEE');
  // One object per pill kind, so memoized rows with a pill skip re-rendering while another row is typed in.
  const pills = useMemo<Record<PlanPill['plan'], PlanPill>>(
    () => ({ today: { plan: 'today', label: 'Do today' }, tomorrow: { plan: 'tomorrow', label: tomorrowName ? `Do ${tomorrowName}` : 'Do tomorrow' } }),
    [tomorrowName],
  );
  const pill = (p: PlanPill | null) => p && pills[p.plan];

  const listRef = useRef<HTMLUListElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, RowElements>());
  const pendingFocus = useRef<FocusTarget | null>(null);
  const goalX = useRef<number | null>(null);
  const lastCaret = useRef(new Map<string, number>());
  const words = useRef(new Map<string, number>());
  const holdTimer = useRef<number | undefined>(undefined);
  /** Plan pills of rows checked during the hold: they fade in place, so the row keeps its height until it sinks. */
  const heldPlans = useRef(new Map<string, PlanPill>());
  const verticalAt = useRef(-Infinity);
  /** Rows created here and still empty, with their creation step: leaving the editor drops them (D-71). */
  const fresh = useRef(new Map<string, Change[]>());

  const latest = useRef({ project, shown, selection, slash, today, tomorrow, tomorrowName });
  latest.current = { project, shown, selection, slash, today, tomorrow, tomorrowName };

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

  useEffect(() => () => window.clearTimeout(holdTimer.current), []);

  const selectRows = useCallback((anchor: string, focus: string) => {
    setSlash(null);
    setSelection({ anchor, focus });
    listRef.current?.focus({ preventScroll: true });
  }, []);

  const startHold = useCallback((ids: string[]) => {
    const { shown: list, today: d0, tomorrow: d1 } = latest.current;
    for (const id of ids) {
      const item = list.find((r) => r.id === id);
      const plan = item && planPillLabel(item, d0, d1, latest.current.tomorrowName);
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
      const pid = latest.current.project.id;
      if (done) startHold(ids);
      const step = run((b, t) => setDone(b, pid, ids, done, t));
      if (!step || !done) return;
      const toasts = useToasts.getState();
      const steps = completed && toasts.toasts.some((t) => t.id === completed?.toastId) ? [...completed.steps, step] : [step];
      const undo = {
        label: 'Undo',
        run: () => {
          const { revert } = useBoard.getState();
          for (const s of [...steps].reverse()) revert(s);
          completed = null;
        },
      };
      const message = steps.length === 1 ? 'Completed' : `${steps.length} completed`;
      if (completed && steps.length > 1 && toasts.update(completed.toastId, message, undo)) completed.steps = steps;
      else completed = { toastId: toasts.show(message, undo), steps };
    },
    [run, startHold],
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
      const { project: p, today: d0, tomorrow: d1 } = latest.current;
      setSlash(null);
      run(
        (b, t) => {
          const cleared = editText(b, p.id, item.id, '', t);
          if (option.kind) return setKind(cleared, p.id, [item.id], option.kind, t);
          return togglePlan(cleared, p.id, [item.id], option.plan === 'today' ? d0 : d1, t);
        },
        { caretBefore: caret(item.id, 1), caretAfter: caret(item.id, 0) },
      );
      if (option.kind) setLastKind(option.kind);
      focusRow(item.id, 0);
    },
    [run, caret, focusRow],
  );

  // Selection-mode actions run on every selected row (D-70).
  const onListKey = useCallback(
    (e: KeyboardEvent<HTMLUListElement>) => {
      const { selection: sel, shown: list, project: p, today: d0, tomorrow: d1 } = latest.current;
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
        run((b, t) => togglePlan(b, p.id, ids, plan === 'today' ? d0 : d1, t), at && { caretBefore: at, caretAfter: at });
      } else if (isMod(e) && e.code === 'KeyA') {
        e.preventDefault();
        const first = list[0];
        const last = list.at(-1);
        if (first && last) setSelection({ anchor: first.id, focus: last.id });
      }
    },
    [run, caret, focusRow, kindChanged],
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
      },

      onKeyDown: (e, item) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        const ta = e.currentTarget;
        const { shown: list, project: p, slash: menu, today: d0, tomorrow: d1 } = latest.current;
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
          const { undo, redo, breakGroup } = useBoard.getState();
          breakGroup();
          if (e.shiftKey) redo();
          else undo();
          return;
        }

        if (e.key === 'Enter' && plain) {
          e.preventDefault();
          if (enterAction(item) === 'exit-list') {
            run((b, t) => setKind(b, p.id, [item.id], 'text', t), { caretBefore: here, caretAfter: here });
            return;
          }
          const id = uid();
          const step = run((b, t) => splitItem(b, p.id, item.id, start, end, id, t), { caretBefore: here, caretAfter: caret(id, 0) });
          if (step && item.text.slice(end) === '') fresh.current.set(id, step);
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
          run((b, t) => togglePlan(b, p.id, [item.id], plan === 'today' ? d0 : d1, t), { caretBefore: here, caretAfter: here });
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

  const slashItem = slash ? shown.find((r) => r.id === slash.itemId) : undefined;
  const slashAnchor = slash ? els.current.get(slash.itemId)?.textarea : undefined;

  return (
    <div ref={wrapRef} className={styles.editor} onMouseDown={onWrapMouseDown} onBlurCapture={onBlurCapture}>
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
          {shown.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              api={api}
              selected={selected.has(item.id)}
              plan={pill(planPillLabel(item, today, tomorrow, tomorrowName)) ?? (held && heldPlans.current.get(item.id)) ?? null}
              layoutKey={layoutKey}
            />
          ))}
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
