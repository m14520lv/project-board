import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CalendarDays, ChevronRight } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { memo, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type UIEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { MOBILE_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { usePlanContext } from '../hooks/usePlan';
import { formatLeftCount, formatRailDate } from '../logic/format';
import { linkText } from '../logic/links';
import { tomorrowName, type PlanContext } from '../logic/plan';
import { MARK, railDrop, railModel, railOrder, zoneAt, type RailModel, type RailRow, type Zone } from '../logic/rail';
import type { BoardData } from '../logic/schema';
import { ranks } from '../logic/schedule';
import { useBoard } from '../store/board';
import { completeItems } from '../store/complete';
import { useUi } from '../store/ui';
import { dur, springLayout } from '../styles/motion';
import itemStyles from './card/Items.module.css';
import { LinkText } from './links/LinkText';
import { planStyles, PriorityBadge } from './plan/Plan';
import { RailDay, RailSuggestions } from './assist/RailAssist';
import styles from './TodayRail.module.css';

const GLASS_AFTER_PX = 4;
/** A pointer must travel this far before a press becomes a drag, so clicks still jump to the item. */
const DRAG_DISTANCE_PX = 4;

const EMPTY: RailModel = { address: [], numbered: [], unnumbered: [], tomorrow: [], done: [], left: 0 };

let cache: { board: BoardData; ctx: PlanContext; model: RailModel } | null = null;
function railFor(board: BoardData | null, ctx: PlanContext): RailModel {
  if (!board) return EMPTY;
  if (cache?.board !== board || cache.ctx !== ctx) cache = { board, ctx, model: railModel(board, ctx) };
  return cache.model;
}

/** Everything the rail shows, flattened, so typing in an item that isn't in the rail doesn't re-render it. */
function signature(m: RailModel): unknown[] {
  const out: unknown[] = [m.left];
  for (const [section, rows] of Object.entries(m)) {
    if (!Array.isArray(rows)) continue;
    out.push(section);
    for (const r of rows) out.push(r.item, r.rank, r.project.title, r.project.color);
  }
  return out;
}

interface TodayRailProps {
  id?: string;
  hidden?: boolean;
  touch?: boolean;
}

/** The Today rail (§8): Address, Today (numbered, a hairline, then unnumbered), Tomorrow, and Done today. */
export const TodayRail = memo(function TodayRail({ id, hidden, touch }: TodayRailProps) {
  const ctx = usePlanContext();
  const sig = useBoard(useShallow((s) => signature(railFor(s.board, ctx))));
  // `sig` stands for the rail's content; the model itself comes from the cache.
  const model = useMemo(() => railFor(useBoard.getState().board, ctx), [sig, ctx]);
  const order = useMemo(() => railOrder(model), [model]);
  const orderRef = useRef(order);
  orderRef.current = order;
  const rows = useMemo(() => new Map([...model.address, ...model.numbered, ...model.unnumbered, ...model.tomorrow].map((r) => [r.item.id, r])), [model]);
  const [scrolled, setScrolled] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [doneOpen, setDoneOpen] = useState(false);
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const reduced = useReducedMotion() ?? false;
  const tomorrowLabel = tomorrowName(ctx);

  // A drop already shows rows where they land; skipping that render's layout animation avoids a second slide.
  const orderKey = order.join();
  const layoutDep = useRef(orderKey);
  const dropped = useRef(false);
  const moved = useRef(false);
  /** Where keyboard arrows have moved the dragged row to, as an index into `order`. */
  const step = useRef(-1);
  if (dropped.current) dropped.current = false;
  else layoutDep.current = orderKey;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE_PX } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: (event, args) => stepCoordinates(event, args, orderRef.current, step),
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );

  const textOf = (id: UniqueIdentifier) => linkText(rows.get(String(id))?.item.text ?? '') || 'Untitled item';
  const zoneName: Record<Zone, string> = { address: 'Address', numbered: 'Today, numbered', unnumbered: 'Today, without a number', tomorrow: tomorrowLabel };
  /** Where the dragged row would land if dropped now, with the number it would get. */
  const where = (activeId: UniqueIdentifier, overId: UniqueIdentifier) => {
    const row = rows.get(String(activeId));
    const to = order.indexOf(String(overId));
    const board = useBoard.getState().board;
    if (!row || to === -1 || !board) return 'its place';
    const next = arrayMove(order, order.indexOf(row.item.id), to);
    const { zone } = zoneAt(next, to);
    const projected = railDrop(board, { projectId: row.project.id, itemId: row.item.id }, next, ctx, new Date().toISOString());
    const rank = ranks(projected, ctx).get(row.item.id);
    return rank && zone !== 'tomorrow' ? `${zoneName[zone]}, as number ${rank}` : zoneName[zone];
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${textOf(active.id)}. Arrow keys move it, Space drops it, Escape cancels.`,
    onDragOver: ({ active, over }) => {
      // The first "over" is the row itself; announcing it would talk over "Picked up".
      if (over?.id === active.id && !moved.current) return undefined;
      moved.current = true;
      return over ? `${textOf(active.id)} is over ${where(active.id, over.id)}.` : `${textOf(active.id)} is no longer over a list.`;
    },
    onDragEnd: ({ active, over }) => {
      const target = dropTarget(over);
      return target ? `Dropped ${textOf(active.id)} in ${where(active.id, target)}.` : `Dropped ${textOf(active.id)}.`;
    },
    onDragCancel: ({ active }) => `Cancelled. ${textOf(active.id)} is back where it was.`,
  };

  const onDragStart = ({ active, activatorEvent }: DragStartEvent) => {
    moved.current = false;
    step.current = activatorEvent instanceof globalThis.KeyboardEvent ? order.indexOf(String(active.id)) : -1;
    setDragging(String(active.id));
  };
  /** A keyboard drop lands where the arrows went, even if collision detection hasn't caught up with the last press. */
  const dropTarget = (over: DragEndEvent['over']): UniqueIdentifier | null => (step.current !== -1 ? (order[step.current] ?? null) : (over?.id ?? null));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    const row = rows.get(String(active.id));
    const target = dropTarget(over);
    if (!row || target === null || target === active.id) return;
    const next = arrayMove(order, order.indexOf(String(active.id)), order.indexOf(String(target)));
    const { commit, breakGroup } = useBoard.getState();
    breakGroup();
    dropped.current = true;
    if (!commit((b, t) => railDrop(b, { projectId: row.project.id, itemId: row.item.id }, next, ctx, t))) dropped.current = false;
    breakGroup();
  };

  const jump = (row: RailRow) => {
    const ui = useUi.getState();
    if (isMobile) ui.setView('board');
    ui.jumpTo({ projectId: row.project.id, itemId: row.item.id });
  };

  const left = formatLeftCount(model.left);
  const today = model.numbered.length + model.unnumbered.length;
  const empty = model.left === 0 && model.tomorrow.length === 0;
  const renderRow = (row: RailRow) => (
    <RailItem key={row.item.id} row={row} layoutDep={layoutDep.current} reduced={reduced} onJump={jump} />
  );

  return (
    <aside id={id} className={styles.rail} aria-labelledby="rail-title" hidden={hidden} onScroll={(e: UIEvent<HTMLElement>) => setScrolled(e.currentTarget.scrollTop > GLASS_AFTER_PX)}>
      <div className={styles.header} data-scrolled={scrolled ? '' : undefined} data-tour="rail-head">
        <h2 id="rail-title" className={styles.title}>
          Today
        </h2>
        <div className={styles.meta}>
          <time className="tabular" dateTime={ctx.today}>
            {formatRailDate(ctx.now)}
          </time>
          {left && <span className="tabular">{left}</span>}
        </div>
      </div>
      <RailDay openToday={today + model.address.length} />

      {empty && model.done.length === 0 ? (
        <div className={styles.empty}>
          <SunriseIllustration />
          <p className={styles.emptyText}>
            Nothing planned yet. {touch ? 'Tap any task, then' : 'Hover any task and tap'}{' '}
            <CalendarDays size={13} strokeWidth={1.75} className={styles.inlineIcon} aria-hidden="true" />
            <span className="sr-only">the calendar</span> and pick Today.
          </p>
        </div>
      ) : (
        <div className={styles.sections} data-dragging={dragging ? '' : undefined}>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            accessibility={{ announcements, screenReaderInstructions: { draggable: 'Press Space to pick up an item, arrow keys to move it, Space to drop it, or Escape to cancel. Press Enter to show it on the board.' } }}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onDragCancel={() => setDragging(null)}
          >
            <SortableContext items={order} strategy={verticalListSortingStrategy}>
              <ul className={styles.list} aria-label="Planned items">
                <AnimatePresence initial={false}>
                  {model.address.length > 0 && (
                    <li key="address" className={styles.label} data-tone="address" aria-hidden="true">
                      Address
                    </li>
                  )}
                  {model.address.map(renderRow)}
                  <Marker key={MARK.today} id={MARK.today} className={styles.label} show={today > 0 || !!dragging}>
                    Today
                  </Marker>
                  {model.numbered.map(renderRow)}
                  <Marker key={MARK.divider} id={MARK.divider} className={styles.divider} show={(model.numbered.length > 0 && model.unnumbered.length > 0) || !!dragging} />
                  {model.unnumbered.map(renderRow)}
                  <Marker key={MARK.tomorrow} id={MARK.tomorrow} className={styles.label} tone="tomorrow" show={model.tomorrow.length > 0 || !!dragging}>
                    {tomorrowLabel}
                  </Marker>
                  {model.tomorrow.map(renderRow)}
                </AnimatePresence>
              </ul>
            </SortableContext>
          </DndContext>

          {model.done.length > 0 && (
            <div className={styles.done}>
              <button type="button" className={`${styles.doneToggle} tabular`} aria-expanded={doneOpen} onClick={() => setDoneOpen((v) => !v)}>
                <ChevronRight size={12} strokeWidth={2} aria-hidden="true" />
                Done today · {model.done.length}
              </button>
              {doneOpen && (
                <ul className={styles.doneList} aria-label="Done today">
                  {model.done.map((row) => (
                    <li key={row.item.id} className={styles.doneRow}>
                      <Check row={row} />
                      <button type="button" className={styles.doneText} onClick={() => jump(row)}>
                        {row.item.text ? <LinkText text={row.item.text} inert /> : 'Untitled item'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <RailSuggestions />
        </div>
      )}
      {empty && model.done.length === 0 && <RailSuggestions />}
    </aside>
  );
});

/**
 * ↑/↓ step one place at a time through the rail's order, markers included. dnd-kit's default getter jumps by geometry
 * and can't land on the thin divider between rows of a different height.
 */
function stepCoordinates(
  event: globalThis.KeyboardEvent,
  args: Parameters<KeyboardCoordinateGetter>[1],
  order: readonly string[],
  step: { current: number },
) {
  const { collisionRect, droppableRects } = args.context;
  if (event.code !== 'ArrowUp' && event.code !== 'ArrowDown') return undefined;
  event.preventDefault();
  const to = step.current + (event.code === 'ArrowDown' ? 1 : -1);
  const target = order[to];
  const rect = target === undefined ? undefined : droppableRects.get(target);
  if (step.current === -1 || !rect || !collisionRect) return args.currentCoordinates;
  step.current = to;
  return { x: args.currentCoordinates.x, y: rect.top + rect.height / 2 - collisionRect.height / 2 };
}

/** A zone boundary in the sortable order: a section label or the numbered/unnumbered hairline. Never draggable. */
function Marker({ id, className, tone, show, children }: { id: string; className?: string; tone?: string; show: boolean; children?: string }) {
  const { setNodeRef, transform, transition } = useSortable({ id, disabled: { draggable: true, droppable: false } });
  return (
    <li
      ref={setNodeRef}
      className={className}
      data-tone={tone}
      data-hidden={show ? undefined : ''}
      aria-hidden="true"
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {children}
    </li>
  );
}

function Check({ row }: { row: RailRow }) {
  const { item, project } = row;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={item.done}
      aria-label={linkText(item.text) || 'Untitled item'}
      className={itemStyles.check}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        completeItems(project.id, [item.id], !item.done);
      }}
    >
      <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
        <path className={itemStyles.tick} d="M5.5 9.2l2.3 2.3 4.7-4.9" pathLength={1} />
      </svg>
    </button>
  );
}

interface ItemProps {
  row: RailRow;
  layoutDep: string;
  reduced: boolean;
  onJump: (row: RailRow) => void;
}

/** A rail row (§8): badge, checkbox, text (up to 2 lines), and the project tag. Focus it and press Space to drag. */
const RailItem = memo(function RailItem({ row, layoutDep, reduced, onJump }: ItemProps) {
  const { item, project, rank, plan } = row;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    attributes: { role: 'group', roleDescription: 'draggable item' },
  });
  const lift = isDragging && !reduced ? 1.02 : 1;
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform && { ...transform, scaleX: lift, scaleY: lift }),
    transition: reduced ? undefined : transition,
  };
  const dot = project.color ? ({ '--dot': `var(--pastel-${project.color})` } as CSSProperties) : undefined;
  const name = project.title || 'Untitled';
  const label = [plan === 'address' ? 'Address' : null, rank ? `priority ${rank}` : null, linkText(item.text) || 'Untitled item', name].filter(Boolean).join(', ');

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' && !isDragging) {
      e.preventDefault();
      onJump(row);
      return;
    }
    listeners?.onKeyDown?.(e);
  };

  return (
    <motion.li layout="position" layoutDependency={layoutDep} transition={{ layout: springLayout }} exit={{ opacity: 0, transition: { duration: dur.fast } }} className={styles.item}>
      <div
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        onKeyDown={onKeyDown}
        aria-label={label}
        className={styles.row}
        data-item-id={item.id}
        data-plan={plan}
        data-dragging={isDragging ? '' : undefined}
        style={style}
        onClick={(e: MouseEvent) => {
          if ((e.target as HTMLElement).closest('button')) return;
          onJump(row);
        }}
      >
        {plan === 'address' && <span className={planStyles.addressBar} aria-hidden="true" />}
        <span className={styles.badgeSlot}>
          <PriorityBadge rank={rank} readOnly />
        </span>
        <Check row={row} />
        <span className={styles.body}>
          <span className={styles.text}>{item.text ? <LinkText text={item.text} inert /> : 'Untitled item'}</span>
          <span className={styles.tag} style={dot} data-color={project.color ? '' : undefined}>
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.project}>{name}</span>
          </span>
        </span>
      </div>
    </motion.li>
  );
});

function SunriseIllustration() {
  return (
    <svg className={styles.illustration} width="56" height="40" viewBox="0 0 56 40" fill="none" aria-hidden="true">
      <path d="M8 34h40" strokeLinecap="round" />
      <path d="M18 34a10 10 0 0 1 20 0" strokeLinecap="round" />
      <path d="M28 14v-6M16.7 18.7l-4.2-4.2M39.3 18.7l4.2-4.2M12 26H6M50 26h-6" strokeLinecap="round" />
    </svg>
  );
}
