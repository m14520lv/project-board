import { CalendarDays, Check, MoreHorizontal, X } from 'lucide-react';
import { memo, useRef, useState } from 'react';
import { dismiss, mute, runSuggestion, turnOffKind, useCardSuggestion, useNextMeeting } from '../../assist/useAssist';
import { usePlanContext } from '../../hooks/usePlan';
import { formatWhen } from '../../logic/calendar';
import { safePermalink } from '../../logic/chat';
import { linkText } from '../../logic/links';
import type { Suggestion, SuggestionAction } from '../../logic/suggest';
import { openSettings } from '../../store/actions';
import { LinkText } from '../links/LinkText';
import { Popover } from '../Popover';
import { Tooltip } from '../Tooltip';
import menu from '../card/CardMenu.module.css';
import styles from './Assist.module.css';

export const ACTION_LABEL: Record<SuggestionAction['type'], string> = {
  add: 'Add',
  notes: 'Capture',
  status: 'Draft',
  move: 'Move',
  digest: 'Open',
  match: 'Choose',
  chat: 'Add',
  chatDone: 'Mark done',
};

/**
 * §18.9 the chat message a to-do came from ("From Slack thread in #launch-team"), or the one that says it's done, in a
 * new tab. Only an https link is ever an href; without one the words stay as plain text.
 */
export function MessageLink({ action }: { action: SuggestionAction }) {
  if (action.type !== 'chat' && action.type !== 'chatDone') return null;
  const href = action.permalink ? safePermalink(action.permalink) : null;
  if (!href) return <span data-message-link="">{action.source}</span>;
  return (
    <Tooltip content={action.type === 'chat' ? action.context : null}>
      <a className={styles.link} href={href} target="_blank" rel="noopener noreferrer" data-message-link="">
        {action.source}
        <span className="sr-only"> (new tab)</span>
      </a>
    </Tooltip>
  );
}

const hasLink = (a: SuggestionAction) => a.type === 'chat' || a.type === 'chatDone';

/** §18.2 the card's next matched meeting, one gray line. The prep suggestion already names it, so then it steps aside. */
export const CardMeeting = memo(function CardMeeting({ projectId }: { projectId: string }) {
  const ctx = usePlanContext();
  const event = useNextMeeting(projectId);
  const suggestion = useCardSuggestion(projectId);
  if (!event || (suggestion?.kind === 'prep' && suggestion.key.startsWith(`prep:${event.id}:`))) return null;
  const when = formatWhen(event.start, ctx.now);
  return (
    <p className={styles.meeting} data-card-meeting="">
      <CalendarDays size={12} strokeWidth={1.75} aria-hidden="true" />
      <span className={`${styles.meetingText} tabular`}>
        <span className="sr-only">Next meeting: </span>
        {event.title} · {when}
      </span>
    </p>
  );
});

/** §18.4 the card's one suggestion, a faint row after its last item. Nothing happens until it's clicked. */
export const CardSuggestion = memo(function CardSuggestion({ projectId }: { projectId: string }) {
  const s = useCardSuggestion(projectId);
  if (!s) return null;
  return <SuggestionRow s={s} />;
});

function SuggestionRow({ s }: { s: Suggestion }) {
  const ctx = usePlanContext();
  return (
    <div className={styles.suggestion} data-suggestion={s.kind} role="group" aria-label={`Suggestion: ${linkText(s.text)}`}>
      {s.action.type === 'chatDone' ? <Check className={styles.doneMark} size={16} strokeWidth={1.75} aria-hidden="true" /> : <span className={styles.ghost} aria-hidden="true" />}
      <span className={styles.suggestionBody}>
        <span className={styles.suggestionText}>
          <LinkText text={s.text} />
        </span>
        {(s.detail || hasLink(s.action)) && (
          <span className={`${styles.suggestionDetail} tabular`}>
            {hasLink(s.action) && (
              <span className={styles.source}>
                <MessageLink action={s.action} />
                {s.detail && ' ·'}
              </span>
            )}
            {s.detail && hasLink(s.action) && ' '}
            {s.detail}
          </span>
        )}
        {s.note && <span className={styles.suggestionDetail}>{s.note}</span>}
      </span>
      <span className={styles.suggestionActions}>
        <span className={styles.suggestionMore}>
          <Tooltip content="Dismiss">
            <button type="button" className={styles.icon} aria-label="Dismiss suggestion" onClick={() => dismiss(s)}>
              <X size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </Tooltip>
          <SuggestionMenu s={s} />
        </span>
        <button type="button" className={styles.quiet} onClick={() => runSuggestion(s, ctx)}>
          {ACTION_LABEL[s.action.type]}
        </button>
      </span>
    </div>
  );
}

/** ⋯ on any suggestion: mute them all for a while, stop this kind, or open the settings. */
export function SuggestionMenu({ s }: { s: Suggestion }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const pick = (run: () => void) => () => {
    setOpen(false);
    run();
  };
  return (
    <>
      <Tooltip content="More">
        <button
          ref={trigger}
          type="button"
          className={styles.icon}
          aria-label="Suggestion options"
          aria-haspopup="menu"
          aria-expanded={open}
          data-open={open ? '' : undefined}
          onClick={() => setOpen((o) => !o)}
        >
          <MoreHorizontal size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </Tooltip>
      <Popover anchor={trigger.current} open={open} onClose={() => setOpen(false)} label="Suggestion options" role="menu" align="end">
        <button type="button" role="menuitem" className={menu.item} onClick={pick(() => mute('hour'))}>
          Mute suggestions for 1 hour
        </button>
        <button type="button" role="menuitem" className={menu.item} onClick={pick(() => mute('today'))}>
          Mute for today
        </button>
        <button type="button" role="menuitem" className={menu.item} onClick={pick(() => turnOffKind(s))}>
          Don’t suggest this kind
        </button>
        <div className={menu.separator} role="separator" />
        <button type="button" role="menuitem" className={menu.item} onClick={pick(() => openSettings('assist'))}>
          Suggestion settings…
        </button>
      </Popover>
    </>
  );
}
