import { ExternalLink, RefreshCw } from 'lucide-react';
import { useChat } from '../../assist/chat';
import { AVAILABILITY_TEXT, refreshCalendar, useAiAvailability, useAssist } from '../../assist/engine';
import { useNow } from '../../hooks/useNow';
import { clock } from '../../logic/calendar';
import { reachReason } from '../../logic/reach';
import { formatSynced } from '../../logic/tracker';
import { SUGGESTION_KINDS, type Settings, type SuggestionKind } from '../../logic/schema';
import { isMuted, setKindOff, setMuted, setSuggestionsEnabled, SUGGESTION_LABELS } from '../../logic/suggest';
import { useBoard } from '../../store/board';
import { useTracker } from '../../tracker/engine';
import trackerStyles from '../tracker/Tracker.module.css';
import assist from '../assist/Assist.module.css';
import styles from '../SettingsPanel.module.css';

/**
 * This section shows in Settings and in setup, so it never says "in Settings"; the pairing lives in the tracker section,
 * which is titled with the bridge's name.
 */
const sectionText = (name: string): typeof AVAILABILITY_TEXT => ({
  ...AVAILABILITY_TEXT,
  unpaired: `AI runs through the bridge on your Mac. Connect it under ${name}.`,
  needs_login: `The bridge needs you to sign in again before it can reach the AI. The command is under ${name}.`,
});

const setFlag = (key: 'ai' | 'calendar' | 'chat', value: boolean) =>
  useBoard.getState().commit((b, at) => ({ ...b, settings: { ...b.settings, [key]: value, updatedAt: at } as Settings }));

/**
 * Settings → Assist (§18): AI, the work calendar, chat to-dos, and suggestions. The switches sync with the board; the
 * calendar, chat, and AI themselves come through the bridge on this device.
 */
export function AssistSettings() {
  const now = useNow();
  const settings = useBoard((s) => s.board?.settings);
  const fetchedAt = useBoard((s) => s.board?.calendar?.fetchedAt ?? null);
  const availability = useAiAvailability();
  const calendar = useAssist((s) => s.calendar);
  const connectUrl = useAssist((s) => s.connectUrl);
  const reading = useAssist((s) => s.reading);
  const mode = useBoard((s) => s.mode);
  const connection = useTracker((s) => s.connection);
  const reach = useTracker((s) => s.reach);
  const chat = useChat((s) => s.capability);
  const chatConnectUrl = useChat((s) => s.connectUrl);
  const chatReadAt = useChat((s) => s.readAt);
  if (!settings) return null;
  const name = settings.tracker.name;
  const sug = settings.suggestions;
  const muted = isMuted(sug, now);

  const calendarStatus = !settings.calendar
    ? 'Off. Meetings stay off cards and the rail.'
    : calendar === 'needs_connect'
      ? 'Needs calendar access, one time.'
      : calendar === 'needs_login'
        ? 'The bridge needs you to sign in again.'
        : fetchedAt
          ? formatSynced(fetchedAt, now)
          : 'Reads your work calendar through the bridge on your Mac.';

  // §18.9 why chat to-dos can't run here; a toggle that's already on stays clickable, so it can be turned off.
  const chatBlocked =
    mode === 'demo'
      ? 'Runs through the bridge on your Mac, so it’s off on the demo board.'
      : connection === 'unpaired'
        ? `Needs the bridge on your Mac. Connect it under ${name}.`
        : connection === 'checking'
          ? 'Checking the bridge…'
          : connection === 'offline'
            ? reachReason(reach) === 'bridge not running'
              ? 'The bridge isn’t running on this Mac.'
              : 'This browser can’t reach the bridge.'
            : chat === 'off'
              ? 'This bridge doesn’t offer chat to-dos yet. Update it, then reconnect.'
              : null;
  const chatStatus = !settings.chat
    ? (chatBlocked ?? 'Suggests to-dos from messages you sent or marked with a reaction. Nothing is added until you approve it.')
    : (chatBlocked ??
      (chat === 'needs_connect'
        ? 'Needs chat access, one time.'
        : chat === 'needs_login'
          ? 'The bridge needs you to sign in again.'
          : chatReadAt
            ? formatSynced(chatReadAt, now)
            : 'Reads your sent and marked messages through the bridge on your Mac.'));
  const chatDisabled = !settings.chat && chatBlocked !== null;

  const write = (fn: Parameters<ReturnType<typeof useBoard.getState>['commit']>[0]) => useBoard.getState().commit(fn);

  return (
    <section className={styles.section} aria-labelledby="settings-assist" data-settings-section="assist">
      <h3 id="settings-assist" className={styles.heading}>
        Assist
      </h3>
      <p className={styles.hint}>AI, your work calendar, and chat to-dos run through the bridge on your Mac. Meetings show only their titles and times.</p>
      <div>
        <label className={trackerStyles.toggle}>
          <input type="checkbox" checked={settings.ai} onChange={(e) => setFlag('ai', e.target.checked)} />
          <span>
            AI capture, drafts, and plans
            <span className={trackerStyles.toggleHint}>
              {settings.ai && availability !== 'ready' ? sectionText(name)[availability] : 'Nothing is added until you approve it.'}
            </span>
          </span>
        </label>

        <label className={trackerStyles.toggle}>
          <input type="checkbox" checked={settings.calendar} onChange={(e) => setFlag('calendar', e.target.checked)} />
          <span>
            Work calendar
            <span className={trackerStyles.toggleHint}>
              {calendarStatus}
            </span>
          </span>
        </label>
        {settings.calendar && (calendar === 'needs_connect' || calendar === 'ready') && (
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

        <label className={`${trackerStyles.toggle} ${chatDisabled ? assist.unavailable : ''}`}>
          <input type="checkbox" checked={settings.chat} disabled={chatDisabled} onChange={(e) => setFlag('chat', e.target.checked)} />
          <span>
            Chat to-dos
            <span className={trackerStyles.toggleHint}>{chatStatus}</span>
          </span>
        </label>
        {settings.chat && chat === 'needs_connect' && chatConnectUrl && (
          <div className={`${styles.buttons} ${assist.indent}`}>
            <a className={styles.button} href={chatConnectUrl} target="_blank" rel="noreferrer noopener">
              <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
              Connect chat
            </a>
          </div>
        )}

        <label className={trackerStyles.toggle}>
          <input type="checkbox" checked={sug.enabled} onChange={(e) => write((b, t) => setSuggestionsEnabled(b, e.target.checked, new Date(t)))} />
          <span>
            Suggestions
            <span className={trackerStyles.toggleHint}>
              {sug.enabled && muted && sug.mutedUntil ? `Muted until ${clock(sug.mutedUntil)}.` : 'One quiet row on a card at most. Nothing pops up.'}
            </span>
          </span>
        </label>
        {sug.enabled && muted && (
          <div className={`${styles.buttons} ${assist.indent}`}>
            <button type="button" className={styles.button} onClick={() => write((b, t) => setMuted(b, null, new Date(t)))}>
              Unmute
            </button>
          </div>
        )}
        {sug.enabled && (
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
      </div>
    </section>
  );
}
