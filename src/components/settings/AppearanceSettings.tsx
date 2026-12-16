import { setTheme } from '../../logic/ops';
import type { Settings } from '../../logic/schema';
import { useBoard } from '../../store/board';
import styles from '../SettingsPanel.module.css';
import css from './AppearanceSettings.module.css';

const THEMES: readonly { value: Settings['theme']; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** Settings → Basics → Appearance (§9.1): light, dark, or the system's. Synced with the board, like ⌘K's Toggle theme. */
export function AppearanceSettings() {
  const theme = useBoard((s) => s.board?.settings.theme ?? 'auto');
  const pick = (value: Settings['theme']) => useBoard.getState().commit((b, t) => setTheme(b, value, t));
  return (
    <section className={styles.section} aria-labelledby="settings-appearance" data-settings-section="appearance">
      <h3 id="settings-appearance" className={styles.heading}>
        Appearance
      </h3>
      <div className={css.segments} role="radiogroup" aria-labelledby="settings-appearance">
        {THEMES.map((t) => (
          <label key={t.value} className={css.segment}>
            <input type="radio" name="theme" value={t.value} checked={theme === t.value} onChange={() => pick(t.value)} />
            <span>{t.label}</span>
          </label>
        ))}
      </div>
    </section>
  );
}
