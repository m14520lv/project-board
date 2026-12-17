import { ChevronDown, Lock, Pause, Play } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useChat } from '../../assist/chat';
import { useNow } from '../../hooks/useNow';
import { loadAudit, loadChannels, loadPrivacy, pauseChat, resetChatPrivacy, savePrivacy, useChatPrivacy } from '../../assist/chatPrivacy';
import {
  auditHeading,
  auditLines,
  filterChannels,
  PAUSE_CHOICES,
  PAUSE_LABELS,
  privacySummary,
  toggleChannel,
  type ChatChannel,
  type ChatPrivacy,
} from '../../logic/chatPrivacy';
import trackerStyles from '../tracker/Tracker.module.css';
import styles from '../SettingsPanel.module.css';
import css from './ChatPrivacy.module.css';

/**
 * §18.9 Chat to-dos' Pause / Resume and Privacy (D-183), beside Sync now in Settings. The bridge holds the settings;
 * this shows its answers and changes them through it. Nothing here is saved on this device.
 */
export function ChatPrivacyControls({ service }: { service: string }) {
  const pause = useChat((s) => s.pause);
  const saving = useChatPrivacy((s) => s.saving);
  const [open, setOpen] = useState<'pause' | 'privacy' | null>(null);
  const pauseId = useId();
  const privacyId = useId();
  useEffect(() => resetChatPrivacy, []);

  return (
    <>
      {pause ? (
        <button type="button" className={styles.button} onClick={() => void pauseChat('resume')} disabled={saving}>
          <Play size={14} strokeWidth={1.75} aria-hidden="true" />
          Resume
        </button>
      ) : (
        <button type="button" className={styles.button} aria-expanded={open === 'pause'} aria-controls={pauseId} onClick={() => setOpen(open === 'pause' ? null : 'pause')}>
          <Pause size={14} strokeWidth={1.75} aria-hidden="true" />
          Pause
          <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" className={open === 'pause' ? css.flipped : undefined} />
        </button>
      )}
      <button type="button" className={styles.button} aria-expanded={open === 'privacy'} aria-controls={privacyId} onClick={() => setOpen(open === 'privacy' ? null : 'privacy')}>
        <Lock size={14} strokeWidth={1.75} aria-hidden="true" />
        Privacy
        <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" className={open === 'privacy' ? css.flipped : undefined} />
      </button>
      {open === 'pause' && !pause && (
        <div id={pauseId} className={css.panel} role="group" aria-label={`Pause ${service} to-dos`}>
          <p className={css.hint}>Stops checking {service} until then. To-dos already found stay.</p>
          <div className={styles.buttons}>
            {PAUSE_CHOICES.map((choice) => (
              <button
                key={choice}
                type="button"
                className={styles.button}
                disabled={saving}
                onClick={() => {
                  setOpen(null);
                  void pauseChat(choice);
                }}
              >
                {PAUSE_LABELS[choice]}
              </button>
            ))}
          </div>
        </div>
      )}
      {open === 'privacy' && <PrivacyPanel id={privacyId} service={service} />}
    </>
  );
}

function PrivacyPanel({ id, service }: { id: string; service: string }) {
  const privacy = useChatPrivacy((s) => s.privacy);
  const loading = useChatPrivacy((s) => s.loading);
  const saving = useChatPrivacy((s) => s.saving);
  const note = useChatPrivacy((s) => s.note);
  useEffect(() => {
    void loadPrivacy().then(() => loadChannels());
  }, []);

  const flag = (key: 'excludeDms' | 'excludeGroupDms' | 'excludePrivate', label: string, hint: string) =>
    privacy && (
      <label className={trackerStyles.toggle}>
        <input type="checkbox" checked={privacy[key]} disabled={saving} onChange={(e) => void savePrivacy({ ...privacy, [key]: e.target.checked })} />
        <span>
          {label}
          <span className={trackerStyles.toggleHint}>{hint}</span>
        </span>
      </label>
    );

  return (
    <div id={id} className={css.panel} role="group" aria-label={`${service} privacy`}>
      <p className={css.hint}>
        {privacy
          ? `${privacySummary(privacy)} Left-out conversations are never read or sent to the AI, and their to-dos are removed.`
          : loading === 'privacy'
            ? 'Asking the bridge…'
            : ''}
      </p>
      {privacy && (
        <>
          <div className={css.flags}>
            {flag('excludeDms', 'Leave out DMs', 'One-to-one messages.')}
            {flag('excludeGroupDms', 'Leave out group DMs', 'Messages with a few people, outside channels.')}
            {flag('excludePrivate', 'Leave out private channels', 'A channel it can’t tell is left out too.')}
          </div>
          <ChannelPicker privacy={privacy} />
          <Audit />
        </>
      )}
      <p className={note?.failed ? styles.error : css.hint} role="status">
        {note?.text ?? ''}
      </p>
    </div>
  );
}

function ChannelPicker({ privacy }: { privacy: ChatPrivacy }) {
  const channels = useChatPrivacy((s) => s.channels);
  const loading = useChatPrivacy((s) => s.loading);
  const saving = useChatPrivacy((s) => s.saving);
  const [query, setQuery] = useState('');
  const searchId = useId();
  const left = new Set(privacy.channels.map((c) => c.id));
  // Left-out channels the bridge hasn't named yet still show, so they can be let back in.
  const unnamed: ChatChannel[] = privacy.channels
    .filter((c) => !channels?.some((x) => x.id === c.id))
    .map((c) => ({ id: c.id, name: c.name ?? 'A channel left out earlier', private: null, excluded: true }));
  const shown = filterChannels([...(channels ?? []), ...unnamed], query);

  return (
    <div className={css.picker}>
      <label className={styles.label} htmlFor={searchId}>
        Leave out channels
      </label>
      <input
        id={searchId}
        type="search"
        className={styles.input}
        placeholder="Search channels"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {channels === null ? (
        <p className={css.hint}>{loading === 'channels' ? 'Finding channels you’ve written in…' : ''}</p>
      ) : shown.length === 0 ? (
        <p className={css.hint}>{query ? 'No channel matches.' : 'No channels yet. They show up after the next check.'}</p>
      ) : (
        <ul className={css.list} aria-label="Channels">
          {shown.map((c) => (
            <li key={c.id}>
              <label className={css.channel}>
                <input type="checkbox" checked={left.has(c.id)} disabled={saving} onChange={(e) => void savePrivacy(toggleChannel(privacy, c, e.target.checked))} />
                <span className={css.name}>#{c.name}</span>
                {c.private && <span className={css.tag}>private</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Audit() {
  const now = useNow();
  const audit = useChatPrivacy((s) => s.audit);
  const loading = useChatPrivacy((s) => s.loading);
  const [open, setOpen] = useState(false);
  const auditId = useId();
  return (
    <div className={css.audit}>
      <button
        type="button"
        className={styles.button}
        aria-expanded={open}
        aria-controls={auditId}
        onClick={() => {
          if (!open) void loadAudit();
          setOpen(!open);
        }}
      >
        What it read
        <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" className={open ? css.flipped : undefined} />
      </button>
      {open && (
        <div id={auditId} className={css.auditBody}>
          {audit === undefined ? (
            <p className={css.hint}>{loading === 'audit' ? 'Asking the bridge…' : ''}</p>
          ) : audit === null ? (
            <p className={css.hint}>Nothing yet. It shows the last check after the next one.</p>
          ) : (
            <>
              <p className={css.auditHeading}>{auditHeading(audit, now)}</p>
              <ul className={css.lines}>
                {auditLines(audit).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {audit.channels.length > 0 && <p className={css.hint}>Read in {audit.channels.map((n) => `#${n}`).join(', ')}</p>}
              <p className={css.hint}>Counts and names only. Message text is never kept.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
