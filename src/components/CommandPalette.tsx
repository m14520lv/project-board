import type { LucideIcon } from 'lucide-react';
import {
  Archive,
  BellOff,
  CalendarClock,
  Circle,
  CircleCheck,
  CirclePlus,
  Copy,
  Download,
  Folder,
  LogOut,
  NotebookPen,
  Plus,
  Quote,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  SunMoon,
  Type,
} from 'lucide-react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { highlightParts, rankCommands, searchBoard, type Command, type Range, type SearchHit } from '../logic/search';
import { useAiAvailability } from '../assist/engine';
import { mute } from '../assist/useAssist';
import { copyExport, exportBoard, leaveDemo, newProject, openCapture, openQuickAdd, openSettings, showArchived, syncNow, toggleTheme } from '../store/actions';
import { useBoard } from '../store/board';
import { useUi, type JumpTarget } from '../store/ui';
import { dur, easeOut } from '../styles/motion';
import { AskPreview, useAskAi } from './assist/AskAi';
import styles from './CommandPalette.module.css';

interface PaletteCommand extends Command {
  icon: LucideIcon;
  hint?: string;
  /** Only while AI is on in Settings. */
  ai?: boolean;
  /** Only on the demo board. */
  demo?: boolean;
  /** Only once something is typed, so the empty palette stays short (D-180). */
  typed?: boolean;
  run: () => void;
}

const sheet = (kind: 'plan' | 'digest') => () => useUi.getState().openSheet({ kind });

const COMMANDS: readonly PaletteCommand[] = [
  { id: 'new', label: 'New project', keywords: 'add create card', icon: Plus, hint: 'N', run: newProject },
  { id: 'theme', label: 'Toggle theme', keywords: 'dark light mode appearance', icon: SunMoon, run: toggleTheme },
  { id: 'sync', label: 'Sync now', keywords: 'github push pull upload', icon: RefreshCw, run: syncNow },
  { id: 'archived', label: 'Show archived', keywords: 'archive drawer projects restore', icon: Archive, run: showArchived },
  { id: 'export', label: 'Export JSON', keywords: 'backup download save file', icon: Download, run: exportBoard },
  { id: 'copy-board-md', label: 'Copy board as Markdown', keywords: 'export share clipboard md notes doc', typed: true, icon: Copy, run: () => copyExport({ kind: 'board' }, 'markdown') },
  { id: 'copy-board-text', label: 'Copy board as text', keywords: 'export share clipboard plain chat message', typed: true, icon: Type, run: () => copyExport({ kind: 'board' }, 'text') },
  { id: 'copy-today-md', label: 'Copy Today as Markdown', keywords: 'export share clipboard md rail plan standup', typed: true, icon: Copy, run: () => copyExport({ kind: 'today' }, 'markdown') },
  { id: 'copy-today-text', label: 'Copy Today as text', keywords: 'export share clipboard plain chat rail plan standup', typed: true, icon: Type, run: () => copyExport({ kind: 'today' }, 'text') },
  { id: 'quick-add', label: 'New item…', keywords: 'add task todo capture quick inbox', icon: CirclePlus, run: () => openQuickAdd() },
  { id: 'capture', label: 'Capture with AI', keywords: 'ai photo screenshot picture prompt paste import add items', icon: Sparkles, hint: 'C', ai: true, run: openCapture },
  {
    id: 'notes',
    label: 'Meeting notes to items',
    keywords: 'ai action items minutes follow up',
    icon: NotebookPen,
    ai: true,
    run: () => useUi.getState().openSheet({ kind: 'capture', mode: 'notes' }),
  },
  { id: 'plan', label: 'Plan my day', keywords: 'schedule order meetings calendar focus', icon: CalendarClock, run: sheet('plan') },
  { id: 'digest', label: 'Week wrap-up', keywords: 'summary recap friday digest done report', icon: ScrollText, run: sheet('digest') },
  { id: 'mute', label: 'Mute suggestions for an hour', keywords: 'quiet hide snooze silence', icon: BellOff, run: () => mute('hour') },
  { id: 'leave-demo', label: 'Leave demo', keywords: 'exit quit close my own board real', icon: LogOut, demo: true, run: leaveDemo },
  { id: 'settings', label: 'Settings', keywords: 'preferences options sync token import history', icon: Settings, run: () => openSettings() },
];

interface Option {
  key: string;
  icon: LucideIcon;
  text: string;
  ranges: readonly Range[];
  meta?: string;
  /** `meta` is a keyboard shortcut, not a label. */
  shortcut?: boolean;
  done?: boolean;
  /** Runs inside the palette instead of closing it. */
  stay?: boolean;
  run: () => void;
}

const ASK_MIN_WORDS = 3;

interface Group {
  key: string;
  label: string;
  options: Option[];
}

function jumpTo(target: JumpTarget, archived: boolean) {
  const ui = useUi.getState();
  ui.setView('board');
  if (archived) ui.setArchivedOpen(true);
  ui.jumpTo(target);
}

function hitOption(hit: SearchHit, archived: boolean): Option {
  const base = { key: '', text: hit.text, ranges: hit.match.ranges };
  switch (hit.kind) {
    case 'project':
      return { ...base, key: `p:${hit.projectId}`, icon: Folder, meta: 'Project', run: () => jumpTo({ projectId: hit.projectId, part: 'title' }, archived) };
    case 'status':
      return {
        ...base,
        key: `s:${hit.entryId}`,
        icon: Quote,
        meta: hit.current ? 'Status' : 'Past status',
        run: () => jumpTo({ projectId: hit.projectId, part: 'status' }, archived),
      };
    case 'item':
      return {
        ...base,
        key: `i:${hit.itemId}`,
        icon: hit.done ? CircleCheck : Circle,
        done: hit.done,
        meta: hit.archived ? 'Archived' : hit.done ? 'Done' : undefined,
        run: () => jumpTo({ projectId: hit.projectId, itemId: hit.itemId }, archived),
      };
  }
}

/** ⌘K (§9): a centered glass panel that searches every project, item, and status, and runs app commands. */
export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  // Each opening is a fresh palette, even if the last one is still fading out.
  const opened = useRef({ count: 0, was: false });
  if (open && !opened.current.was) opened.current.count += 1;
  opened.current.was = open;
  return createPortal(<AnimatePresence>{open && <Palette key={opened.current.count} />}</AnimatePresence>, document.body);
}

function Palette() {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const board = useBoard((s) => s.board);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const ran = useRef(false);
  const now = useMemo(() => new Date(), []);
  // While it fades out, a closing palette is gone for keyboard, pointer, and screen readers.
  const present = useIsPresent();
  const aiOn = useBoard((s) => s.board?.settings.ai ?? false);
  const demo = useBoard((s) => s.mode === 'demo');
  const aiReady = useAiAvailability() === 'ready';
  const ask = useAskAi(() => {
    ran.current = true;
    useUi.getState().setPaletteOpen(false);
  });
  const asking = ask.state.phase !== 'idle';

  const groups = useMemo<Group[]>(() => {
    const out: Group[] = [];
    for (const g of board ? searchBoard(board, query, now) : []) {
      out.push({
        key: g.project.id,
        label: g.archived ? `${g.project.title || 'Untitled project'} · Archived` : g.project.title || 'Untitled project',
        options: g.hits.map((h) => hitOption(h, g.archived)),
      });
    }
    const words = query.trim().split(/\s+/).filter(Boolean);
    if (aiReady && words.length >= ASK_MIN_WORDS) {
      out.unshift({
        key: 'ask',
        label: 'Ask AI',
        options: [{ key: 'ask', icon: Sparkles, text: `Do it: “${query.trim()}”`, ranges: [], meta: 'Preview first', stay: true, run: () => void ask.start(query.trim()) }],
      });
    }
    const commands = rankCommands(
      COMMANDS.filter((c) => (!c.ai || aiOn) && (!c.demo || demo) && (!c.typed || query.trim() !== '')),
      query,
    );
    if (commands.length > 0) {
      out.push({
        key: 'commands',
        label: 'Commands',
        options: commands.map(({ command, match }) => ({
          key: `c:${command.id}`,
          icon: command.icon,
          text: command.label,
          ranges: match?.ranges ?? [],
          meta: command.hint,
          shortcut: true,
          run: command.run,
        })),
      });
    }
    return out;
  }, [board, query, now, aiOn, demo, aiReady, ask.start]);

  const options = useMemo(() => groups.flatMap((g) => g.options), [groups]);
  const current = Math.min(active, Math.max(0, options.length - 1));

  useLayoutEffect(() => {
    // Safari doesn't focus a clicked button, so a click on the search pill leaves focus on <body>.
    const active = document.activeElement;
    opener.current =
      active instanceof HTMLElement && active !== document.body ? active : document.querySelector<HTMLElement>('[data-search-trigger]');
    input.current?.focus({ preventScroll: true });
  }, []);

  // As soon as it starts closing, focus goes back to where ⌘K was pressed, unless a result or command moved it.
  useLayoutEffect(() => {
    if (!present && !ran.current) opener.current?.focus({ preventScroll: true });
  }, [present]);

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current, options]);

  const close = () => useUi.getState().setPaletteOpen(false);

  const run = (option: Option | undefined) => {
    if (!option) return;
    if (option.stay) return option.run();
    ran.current = true;
    close();
    option.run();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (asking) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        ask.reset();
        input.current?.focus({ preventScroll: true });
      } else if (e.key === 'Enter' && e.target === input.current) {
        e.preventDefault();
        ask.apply();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (options.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + options.length) % options.length);
    } else if (e.key === 'Home' && e.target !== input.current) {
      setActive(0);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(options[current]);
    } else if (e.key === 'Tab') {
      // The input is the only stop; arrows move through results.
      e.preventDefault();
    }
  };

  let index = -1;
  const activeId = options[current] && !asking ? `cmdk-${options[current].key}` : undefined;

  return (
    <>
      <motion.div
        className={styles.backdrop}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: dur.base, ease: easeOut } }}
        exit={{ opacity: 0, transition: { duration: dur.fast, ease: easeOut } }}
        onPointerDown={close}
        aria-hidden="true"
        inert={!present}
      />
      <motion.div
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        inert={!present}
        initial={{ opacity: 0, scale: 0.98, y: -6 }}
        animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: dur.popoverIn, ease: easeOut } }}
        exit={{ opacity: 0, scale: 0.98, transition: { duration: dur.fast, ease: easeOut } }}
        onKeyDown={onKeyDown}
      >
        <div className={styles.field}>
          <Search size={16} strokeWidth={1.75} aria-hidden="true" className={styles.fieldIcon} />
          <input
            ref={input}
            className={styles.input}
            data-voice-field="search"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-list"
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            aria-label="Search projects, items, and commands"
            placeholder="Search projects, items, and commands"
            autoComplete="off"
            spellCheck={false}
            value={query}
            readOnly={asking}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
          />
          <kbd className={styles.esc}>esc</kbd>
        </div>
        {asking && (
          <AskPreview
            state={ask.state}
            onApply={ask.apply}
            onBack={() => {
              ask.reset();
              input.current?.focus({ preventScroll: true });
            }}
          />
        )}
        <div ref={list} id="cmdk-list" className={styles.list} role="listbox" aria-label="Results" hidden={asking}>
          {query.trim() && groups.length === 1 && groups[0]?.key === 'commands' && <p className={styles.empty}>No projects or items match.</p>}
          {query.trim() && groups.length === 0 && <p className={styles.empty}>Nothing matches “{query.trim()}”.</p>}
          {groups.map((g) => (
            <div key={g.key} role="group" aria-labelledby={`cmdk-g-${g.key}`} className={styles.group}>
              <div id={`cmdk-g-${g.key}`} className={styles.groupLabel} role="presentation">
                {g.label}
              </div>
              {g.options.map((o) => {
                index += 1;
                const i = index;
                const Icon = o.icon;
                return (
                  <div
                    key={o.key}
                    id={`cmdk-${o.key}`}
                    role="option"
                    aria-selected={i === current}
                    className={styles.option}
                    data-done={o.done ? '' : undefined}
                    onPointerMove={() => i !== current && setActive(i)}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => run(o)}
                  >
                    <Icon size={15} strokeWidth={1.75} aria-hidden="true" className={styles.optionIcon} />
                    <span className={styles.optionText}>
                      {highlightParts(o.text, o.ranges).map((part, j) =>
                        part.hit ? (
                          <mark key={j} className={styles.hit}>
                            {part.text}
                          </mark>
                        ) : (
                          part.text
                        ),
                      )}
                    </span>
                    {o.meta && <span className={o.shortcut ? `${styles.meta} ${styles.shortcut}` : styles.meta}>{o.meta}</span>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </motion.div>
    </>
  );
}
