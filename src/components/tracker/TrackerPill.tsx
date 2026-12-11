import { AlertTriangle, ArrowUpRight, Clock, Link2, Plus, RefreshCw, Unlink } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useNow } from '../../hooks/useNow';
import { formatShortDate } from '../../logic/format';
import type { Project, Settings, TrackerTone } from '../../logic/schema';
import { highlightParts, nameRanges } from '../../logic/search';
import { formatSynced, shipTone, trackerRef, type BridgeItem } from '../../logic/tracker';
import { linkItem, refreshItem, searchItems, unlinkItem, useTracker, type Connection } from '../../tracker/engine';
import { Popover } from '../Popover';
import styles from './Tracker.module.css';

/** Short: the bridge caches each word's results, so typing on mostly answers from memory (D-140). */
const SEARCH_DEBOUNCE_MS = 150;

const TONE_WORD: Record<TrackerTone, string> = { on_track: 'On track', at_risk: 'At risk', off_track: 'Off track', unknown: 'No status' };

export const toneWord = (tone: TrackerTone, label: string) => label || TONE_WORD[tone];

export function Dot({ tone }: { tone: TrackerTone }) {
  return <span className={styles.dot} data-tone={tone} aria-hidden="true" />;
}

const canReach = (c: Connection) => c !== 'unpaired';

/** Why the preview shows saved data, when it does. */
const previewNote = (c: Connection): string =>
  c === 'unpaired'
    ? 'Live updates need the bridge on your Mac'
    : c === 'needs_network'
      ? 'Not reachable from this network. Showing saved data'
      : c === 'slow' || c === 'error'
        ? 'Last sync failed. Showing saved data'
        : 'Bridge not reachable';

/**
 * §17.1 the card's tracker pill, right after the title. Unlinked: "+ WT", shown on card hover or focus, and only on a
 * device paired with a bridge. Linked: always visible, "WT 2062" with a status dot; opens the preview.
 */
export function TrackerPill({ project, settings }: { project: Project; settings: Settings }) {
  const connection = useTracker((s) => s.connection);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState<'link' | 'preview' | null>(null);
  const { label, name } = settings.tracker;
  const link = project.tracker;
  const title = project.title || 'Untitled';

  if (!link && !canReach(connection)) return null;

  return (
    <>
      {link ? (
        <button
          ref={setAnchor}
          type="button"
          className={styles.pill}
          data-open={open ? '' : undefined}
          aria-haspopup="dialog"
          aria-expanded={open !== null}
          aria-label={`${label} ${link.id}: ${toneWord(link.cached.status, link.cached.statusLabel)}. Show ${name} details`}
          onClick={() => setOpen((o) => (o ? null : 'preview'))}
        >
          <Dot tone={link.cached.status} />
          <span className="tabular">
            {label} {link.id}
          </span>
        </button>
      ) : (
        <button
          ref={setAnchor}
          type="button"
          className={styles.pill}
          data-reveal
          data-open={open ? '' : undefined}
          aria-haspopup="dialog"
          aria-expanded={open !== null}
          aria-label={`Link ${title} to a ${label} item`}
          onClick={() => setOpen((o) => (o ? null : 'link'))}
        >
          <Plus size={10} strokeWidth={2.5} aria-hidden="true" />
          {label}
        </button>
      )}
      <Popover anchor={anchor} open={open === 'link'} onClose={() => setOpen(null)} label={`Link ${title} to a ${name} item`} className={styles.link}>
        <LinkPanel
          project={project}
          settings={settings}
          onDone={() => {
            setOpen(null);
            anchor?.focus();
          }}
        />
      </Popover>
      {link && (
        <Popover anchor={anchor} open={open === 'preview'} onClose={() => setOpen(null)} label={`${trackerRef(name, link.id)} details`} className={styles.preview}>
          <PreviewPanel project={project} settings={settings} onChangeLink={() => setOpen('link')} onClose={() => setOpen(null)} />
        </Popover>
      )}
    </>
  );
}

/**
 * `query` is the search a result answers: right after typing, the state still holds the previous one for a render.
 * While a new search runs, the last results stay up under the query they answer, so the list doesn't blink.
 */
type SearchState =
  | { kind: 'idle' }
  | { kind: 'loading'; query: string; items: BridgeItem[] }
  | { kind: 'done'; query: string; items: BridgeItem[] }
  | { kind: 'error'; query: string; offline: boolean };

/** Search by name as you type, or paste #2062, 2062, or an item link; the bridge resolves all of them (D-111). */
function LinkPanel({ project, settings, onDone }: { project: Project; settings: Settings; onDone: () => void }) {
  const id = useId();
  const [q, setQ] = useState('');
  const [state, setState] = useState<SearchState>({ kind: 'idle' });
  const [active, setActive] = useState(0);
  /** Enter before results arrive: link the first one when they do. */
  const pickFirst = useRef(false);
  const { name, label } = settings.tracker;

  const choose = (item: BridgeItem) => {
    onDone();
    if (project.tracker?.id !== item.id) void linkItem(project.id, item);
  };
  const chooseRef = useRef(choose);
  chooseRef.current = choose;

  useEffect(() => {
    const query = q.trim();
    if (!query) {
      setState({ kind: 'idle' });
      return;
    }
    setState((s) => (s.kind === 'done' || s.kind === 'loading' ? { kind: 'loading', query: s.query, items: s.items } : { kind: 'loading', query: '', items: [] }));
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      searchItems(query, ctrl.signal).then(
        (items) => {
          setActive(0);
          setState({ kind: 'done', query, items });
          if (pickFirst.current && items[0]) chooseRef.current(items[0]);
          pickFirst.current = false;
        },
        (err: unknown) => {
          if (ctrl.signal.aborted) return;
          pickFirst.current = false;
          setState({ kind: 'error', query, offline: err instanceof Error && err.message === 'offline' });
        },
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  const items = state.kind === 'done' || state.kind === 'loading' ? state.items : [];
  const shownQuery = state.kind === 'done' || state.kind === 'loading' ? state.query : '';

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length);
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const query = q.trim();
      const answered = (state.kind === 'done' || state.kind === 'error') && state.query === query;
      const item = answered ? items[active] : undefined;
      if (item) choose(item);
      else if (query && !answered) pickFirst.current = true;
    }
  };

  const activeId = items[active] ? `${id}-${items[active].id}` : undefined;

  return (
    <div>
      <input
        type="text"
        className={styles.search}
        value={q}
        data-autofocus
        placeholder={`Search ${name}, or paste #id or a link`}
        aria-label={`Search ${name}`}
        role="combobox"
        aria-expanded={items.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={activeId}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div
        id={`${id}-list`}
        role="listbox"
        aria-label="Results"
        aria-busy={state.kind === 'loading'}
        className={styles.results}
      >
        {items.map((item, i) => (
          <div
            key={item.id}
            id={`${id}-${item.id}`}
            role="option"
            aria-selected={i === active}
            className={styles.result}
            onPointerEnter={() => setActive(i)}
            onClick={() => choose(item)}
          >
            <span className={`${styles.resultId} tabular`}>#{item.id}</span>
            <span className={styles.resultName}>
              {highlightParts(item.name, nameRanges(shownQuery, item.name)).map((part, j) =>
                part.hit ? (
                  <mark key={j} className={styles.hit}>
                    {part.text}
                  </mark>
                ) : (
                  part.text
                ),
              )}
            </span>
            <span className={styles.resultMeta}>
              <Dot tone={item.status} />
              {toneWord(item.status, item.statusLabel)}
              {item.dri && <span>· {item.dri}</span>}
            </span>
          </div>
        ))}
      </div>
      <p className={styles.note} role="status">
        {state.kind === 'idle' && (project.tracker ? `Linked to ${trackerRef(label, project.tracker.id)}. Pick another to change it.` : 'Type a name, an id like #2062, or paste a link.')}
        {state.kind === 'loading' && 'Searching…'}
        {state.kind === 'done' && items.length === 0 && 'No matches. Every word has to be in the name.'}
        {state.kind === 'error' && (state.offline ? 'The bridge isn’t running on this Mac.' : 'Search didn’t work. Try again in a moment.')}
      </p>
    </div>
  );
}

function PreviewPanel({ project, settings, onChangeLink, onClose }: { project: Project; settings: Settings; onChangeLink: () => void; onClose: () => void }) {
  const now = useNow();
  const connection = useTracker((s) => s.connection);
  const lastSyncAt = useTracker((s) => s.lastSyncAt);
  const syncing = useTracker((s) => s.syncing);
  const [expanded, setExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const textRef = useRef<HTMLParagraphElement>(null);
  const [clamps, setClamps] = useState(false);
  const link = project.tracker!;
  const c = link.cached;
  const { name } = settings.tracker;
  const tone = shipTone(c.shipDate, now, settings);
  const live = connection === 'connected' || connection === 'checking';

  useEffect(() => {
    const el = textRef.current;
    if (el && !expanded) setClamps(el.scrollHeight > el.clientHeight + 1);
  }, [c.latestUpdate?.text, expanded]);

  const refresh = async () => {
    setRefreshing(true);
    await refreshItem(project.id);
    setRefreshing(false);
  };

  const synced = live && lastSyncAt ? formatSynced(lastSyncAt, now) : formatSynced(c.fetchedAt, now);

  return (
    <div>
      <p className={styles.name}>{c.name}</p>
      <div className={styles.facts}>
        <span className={styles.fact}>
          <Dot tone={c.status} />
          {toneWord(c.status, c.statusLabel)}
        </span>
        <span className={styles.fact}>
          <span className={styles.factLabel}>DRI</span>
          {c.dri ?? 'None'}
        </span>
        {c.shipDate && (
          <span className={`${styles.fact} ${styles.ship}`} data-tone={tone}>
            {tone === 'past' ? <AlertTriangle size={11} strokeWidth={2.25} aria-hidden="true" /> : tone === 'soon' ? <Clock size={11} strokeWidth={2.25} aria-hidden="true" /> : null}
            <span className={styles.factLabel}>Ships</span>
            <time dateTime={c.shipDate}>{formatShortDate(`${c.shipDate}T12:00:00`, now)}</time>
            {tone === 'past' && <span>· past</span>}
            {tone === 'soon' && <span>· soon</span>}
          </span>
        )}
      </div>

      <div className={styles.latest}>
        <p className={styles.latestHead}>
          Latest update{c.latestUpdate && ` · ${formatShortDate(c.latestUpdate.createdAt, now)}`}
        </p>
        {c.latestUpdate ? (
          <>
            <p ref={textRef} className={styles.latestText} data-clamped={expanded ? undefined : ''}>
              {c.latestUpdate.text}
            </p>
            {(clamps || expanded) && (
              <button type="button" className={styles.more} aria-expanded={expanded} onClick={() => setExpanded((x) => !x)}>
                {expanded ? 'Show less' : 'Show more'}
              </button>
            )}
          </>
        ) : (
          <p className={styles.latestText}>No updates yet.</p>
        )}
      </div>

      <div role="status">
        <p className={styles.synced}>{synced}</p>
        {!live && <p className={styles.bridgeNote}>{previewNote(connection)}</p>}
      </div>

      <div className={styles.actions}>
        <a className={styles.action} href={link.url} target="_blank" rel="noopener noreferrer">
          Open in {name}
          <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />
        </a>
        {connection !== 'unpaired' && (
          <>
            <button type="button" className={styles.action} disabled={refreshing || syncing} onClick={() => void refresh()}>
              <RefreshCw size={13} strokeWidth={1.75} className={refreshing || syncing ? styles.spin : undefined} aria-hidden="true" />
              Refresh
            </button>
            <button type="button" className={styles.action} onClick={onChangeLink}>
              <Link2 size={13} strokeWidth={1.75} aria-hidden="true" />
              Change link
            </button>
          </>
        )}
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            onClose();
            unlinkItem(project.id);
          }}
        >
          <Unlink size={13} strokeWidth={1.75} aria-hidden="true" />
          Unlink
        </button>
      </div>
    </div>
  );
}
