import { Category } from './Category';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { syncChatNow, useChat } from '../../assist/chat';
import { AVAILABILITY_TEXT, refreshCalendar, useAiAvailability, useAssist } from '../../assist/engine';
import { useOffNetworkText } from '../../assist/network';
import { useNow } from '../../hooks/useNow';
import { deviceUnavailableText } from '../../lib/platform';
import { clock } from '../../logic/calendar';
import { pausedText } from '../../logic/chatPrivacy';
import { chatCheckedText, chatSyncText } from '../../logic/chatSync';
import { reachReason } from '../../logic/reach';
import { formatSynced } from '../../logic/tracker';
import { SUGGESTION_KINDS, type Settings, type SuggestionKind } from '../../logic/schema';
import { isMuted, setKindOff, setMuted, setSuggestionsEnabled, SUGGESTION_LABELS } from '../../logic/suggest';
import { useBoard } from '../../store/board';
import { useTracker } from '../../tracker/engine';
import trackerStyles from '../tracker/Tracker.module.css';
import assist from '../assist/Assist.module.css';
import styles from '../SettingsPanel.module.css';
import { ChatPrivacyControls } from './ChatPrivacy';
import { ExplainedToggle } from './Explainer';

/**
 * This section shows in Settings and in setup, so it never says "in Settings"; the pairing lives in the tracker section,
 * which is titled with the bridge's name.
 */
const sectionText = (name: string): typeof AVAILABILITY_TEXT => ({
  ...AVAILABILITY_TEXT,
  unpaired: `AI runs through the bridge on your Mac. Connect it under ${name}.`,
  needs_login: `The bridge needs you to sign in again before it can reach the AI. The command is under ${name}.`,
});

/** D-166 why the bridge's switches can't run on this device, or null on a Mac (and on the demo, which says its own). */
const useUnavailable = (): string | null => (useBoard((s) => s.mode) === 'demo' ? null : deviceUnavailableText());

const setFlag = (key: 'ai' | 'calendar' | 'chat', value: boolean) =>
  useBoard.getState().commit((b, at) => ({ ...b, settings: { ...b.settings, [key]: value, updatedAt: at } as Settings }));

/**
 * Settings → Assist (§18): AI, the work calendar, chat to-dos, and suggestions. The switches sync with the board; the
 * calendar, chat, and AI themselves come through the bridge on this device. Each switch is its own component, so the
 * first-run tour shows the very same ones.
 */
export function AssistSettings() {
  const settings = useBoard((s) => s.board?.settings);
  const demo = useBoard((s) => s.mode === 'demo');
  const connection = useTracker((s) => s.connection);
  if (!settings) return null;
  const enabled = [settings.ai && 'AI', settings.calendar && 'Calendar', settings.chat && 'Chat'].filter(Boolean);
  const available = demo || connection === 'connected';
  const services = available ? enabled.join(' · ') : enabled.length ? 'Bridge needed' : '';
  const summary = [services, settings.suggestions.enabled && 'Suggestions'].filter(Boolean).join(' · ');
  return (
    <Category id="assist" title="Assist" summary={summary || 'Off'}>
      <p className={styles.hint}>AI, your work calendar, and chat to-dos run through the bridge, like {settings.tracker.name}. Meetings show only their titles and times.</p>
      <div>
        <AiToggle />
        <CalendarToggle />
        <ChatToggle />
        <SuggestionsToggle />
      </div>
    </Category>
  );
}

export function AiToggle() {
  const settings = useBoard((s) => s.board?.settings);
  const availability = useAiAvailability();
  const offNetwork = useOffNetworkText('ai');
  const unavailable = useUnavailable();
  if (!settings) return null;
  // A switch that's already on stays clickable, so a board a Mac set up can turn it off here.
  const disabled = unavailable !== null && !settings.ai;
  return (
    <ExplainedToggle topic="ai">
      <label className={`${trackerStyles.toggle} ${disabled ? assist.unavailable : ''}`}>
        <input type="checkbox" checked={settings.ai} disabled={disabled} onChange={(e) => setFlag('ai', e.target.checked)} />
        <span>
          AI capture, drafts, and plans
          <span className={trackerStyles.toggleHint}>
            {unavailable
              ? unavailable
              : settings.ai && availability !== 'ready'
              ? sectionText(settings.tracker.name)[availability]
              : settings.ai && offNetwork
                ? offNetwork
                : 'Nothing is added until you approve it.'}
          </span>
        </span>
      </label>
    </ExplainedToggle>
  );
}

export function CalendarToggle() {
  const now = useNow();
  const settings = useBoard((s) => s.board?.settings);
  const fetchedAt = useBoard((s) => s.board?.calendar?.fetchedAt ?? null);
  const calendar = useAssist((s) => s.calendar);
  const connectUrl = useAssist((s) => s.connectUrl);
  const reading = useAssist((s) => s.reading);
  const offNetwork = useOffNetworkText('calendar');
  const unavailable = useUnavailable();
  if (!settings) return null;
  const disabled = unavailable !== null && !settings.calendar;
  const calendarStatus = unavailable
    ? unavailable
    : !settings.calendar
    ? 'Off. Meetings stay off cards and the rail.'
    : calendar === 'needs_connect'
      ? 'Needs calendar access, one time.'
      : calendar === 'needs_login'
        ? 'The bridge needs you to sign in again.'
        : offNetwork
          ? offNetwork
          : fetchedAt
            ? formatSynced(fetchedAt, now)
            : 'Reads your work calendar through the bridge on your Mac.';
  return (
    <>
      <ExplainedToggle topic="calendar">
        <label className={`${trackerStyles.toggle} ${disabled ? assist.unavailable : ''}`}>
          <input
            type="checkbox"
            checked={settings.calendar}
            disabled={disabled}
            onChange={(e) => setFlag('calendar', e.target.checked)}
          />
          <span>
            Work calendar
            <span className={trackerStyles.toggleHint}>{calendarStatus}</span>
          </span>
        </label>
      </ExplainedToggle>
      {!unavailable && settings.calendar && (calendar === 'needs_connect' || calendar === 'ready') && (
        <div className={`${styles.buttons} ${assist.indent}`}>
          {calendar === 'needs_connect' && connectUrl && (
            <a className={styles.button} href={connectUrl} target="_blank" rel="noreferrer noopener">
              <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
              Connect calendar
            </a>
          )}
          <button type="button" className={styles.button} onClick={() => void refreshCalendar()} disabled={reading}>
            <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
            {reading ? 'Reading…' : 'Read now'}
          </button>
        </div>
      )}
    </>
  );
}

interface ChatToggleProps {
  /** The tour's own choice, applied when it finishes (§19): shown pre-switched on. Settings passes nothing. */
  checked?: boolean;
  onChange?: (on: boolean) => void;
}

export function ChatToggle({ checked, onChange }: ChatToggleProps = {}) {
  const now = useNow();
  const settings = useBoard((s) => s.board?.settings);
  const mode = useBoard((s) => s.mode);
  const connection = useTracker((s) => s.connection);
  const reach = useTracker((s) => s.reach);
  const chat = useChat((s) => s.capability);
  const chatConnectUrl = useChat((s) => s.connectUrl);
  const chatReadAt = useChat((s) => s.readAt);
  const chatFetchedAt = useChat((s) => s.fetchedAt);
  const serviceName = useChat((s) => s.serviceName);
  const service = serviceName ?? 'chat';
  const canSync = useChat((s) => s.canSync);
  const sync = useChat((s) => s.sync);
  const canPrivacy = useChat((s) => s.canPrivacy);
  const pause = useChat((s) => s.pause);
  const offNetwork = useOffNetworkText('chat');
  const unavailable = useUnavailable();
  if (!settings) return null;
  const on = checked ?? settings.chat;
  const name = settings.tracker.name;

  // §18.9 why chat to-dos can't run here; a toggle that's already on stays clickable, so it can be turned off.
  const chatBlocked =
    mode === 'demo'
      ? 'Runs through the bridge on your Mac, so it’s off on the demo board.'
      : unavailable
        ? unavailable
        : connection === 'unpaired'
        ? checked !== undefined
          ? `Starts once the bridge is connected under ${name}.`
          : `Needs the bridge on your Mac. Connect it under ${name}.`
        : connection === 'checking'
          ? 'Checking the bridge…'
          : connection === 'offline'
            ? reachReason(reach) === 'bridge not running'
              ? 'The bridge isn’t running on this Mac.'
              : 'This browser can’t reach the bridge.'
            : chat === 'off'
              ? 'This bridge doesn’t offer chat to-dos yet. Update it, then reconnect.'
              : null;
  const chatStatus = !on
    ? (chatBlocked ?? 'Suggests to-dos from messages you sent or marked with a reaction. Nothing is added until you approve it.')
    : (chatBlocked ??
      (chat === 'needs_connect'
        ? 'Needs chat access, one time.'
        : chat === 'needs_login'
          ? 'The bridge needs you to sign in again.'
          : pause
            ? pausedText(pause, now)
            : (chatSyncText(sync, service, now) ??
            offNetwork ??
            (chatFetchedAt && serviceName
              ? chatCheckedText(chatFetchedAt, serviceName, now)
              : chatReadAt
                ? formatSynced(chatReadAt, now)
                : 'Reads your sent and marked messages through the bridge on your Mac.'))));
  const chatDisabled = !on && chatBlocked !== null && checked === undefined;
  // Settings only (the tour passes `checked`), and only from a bridge that has the route.
  const showSync = checked === undefined && settings.chat && chatBlocked === null && chat === 'ready' && canSync;
  // D-183 Pause and Privacy: Settings only, from a bridge that has them, and not on the demo (chatBlocked says so).
  const showPrivacy = checked === undefined && settings.chat && chatBlocked === null && canPrivacy;
  const checking = sync.phase === 'checking';

  return (
    <>
      <ExplainedToggle topic="chat">
        <label className={`${trackerStyles.toggle} ${chatDisabled ? assist.unavailable : ''}`}>
          <input
            type="checkbox"
            checked={on}
            disabled={chatDisabled}
            onChange={(e) => (onChange ? onChange(e.target.checked) : setFlag('chat', e.target.checked))}
          />
          <span>
            Chat to-dos
            <span className={trackerStyles.toggleHint}>{chatStatus}</span>
          </span>
        </label>
      </ExplainedToggle>
      {settings.chat && chat === 'needs_connect' && chatConnectUrl && (
        <div className={`${styles.buttons} ${assist.indent}`}>
          <a className={styles.button} href={chatConnectUrl} target="_blank" rel="noreferrer noopener">
            <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
            Connect chat
          </a>
        </div>
      )}
      {(showSync || showPrivacy) && (
        <div className={`${styles.buttons} ${assist.indent}`}>
          {showSync && (
            <button type="button" className={styles.button} onClick={() => void syncChatNow()} disabled={checking || pause !== null} aria-busy={checking}>
              <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
              {`Sync ${service} now`}
            </button>
          )}
          {showPrivacy && <ChatPrivacyControls service={service} />}
          {/* The visible line ticks every minute; this says each step once. */}
          <span className="sr-only" aria-live="polite">
            {sync.phase === 'checked' ? `Checked ${service} · ${sync.added > 0 ? `${sync.added} new` : 'nothing new'}` : sync.phase === 'idle' ? '' : chatSyncText(sync, service, now)}
          </span>
        </div>
      )}
    </>
  );
}

/** `kinds: false` leaves out the per-kind list (the tour shows only the master switch). */
export function SuggestionsToggle({ kinds = true }: { kinds?: boolean } = {}) {
  const now = useNow();
  const settings = useBoard((s) => s.board?.settings);
  if (!settings) return null;
  const sug = settings.suggestions;
  const muted = isMuted(sug, now);
  const write = (fn: Parameters<ReturnType<typeof useBoard.getState>['commit']>[0]) => useBoard.getState().commit(fn);
  return (
    <>
      <ExplainedToggle topic="suggestions">
        <label className={trackerStyles.toggle}>
          <input type="checkbox" checked={sug.enabled} onChange={(e) => write((b, t) => setSuggestionsEnabled(b, e.target.checked, new Date(t)))} />
          <span>
            Suggestions
            <span className={trackerStyles.toggleHint}>
              {sug.enabled && muted && sug.mutedUntil ? `Muted until ${clock(sug.mutedUntil)}.` : 'One quiet row on a card at most. Nothing pops up.'}
            </span>
          </span>
        </label>
      </ExplainedToggle>
      {sug.enabled && muted && (
        <div className={`${styles.buttons} ${assist.indent}`}>
          <button type="button" className={styles.button} onClick={() => write((b, t) => setMuted(b, null, new Date(t)))}>
            Unmute
          </button>
        </div>
      )}
      {kinds && sug.enabled && (
        <fieldset className={assist.kinds}>
          <legend className="sr-only">Kinds of suggestions</legend>
          {SUGGESTION_KINDS.map((k: SuggestionKind) => (
            <label key={k} className={trackerStyles.toggle}>
              <input type="checkbox" checked={!sug.off.includes(k)} onChange={(e) => write((b, t) => setKindOff(b, k, !e.target.checked, new Date(t)))} />
              <span>{SUGGESTION_LABELS[k]}</span>
            </label>
          ))}
        </fieldset>
      )}
    </>
  );
}
