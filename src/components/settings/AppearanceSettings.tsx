import { Category } from './Category';
import { setTheme } from '../../logic/ops';
import type { Settings } from '../../logic/schema';
import { useBoard } from '../../store/board';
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
    <Category id="appearance" title="Appearance" summary={THEMES.find(t => t.value === theme)!.label} >
      <div className={css.segments} role="radiogroup" aria-labelledby="settings-appearance">
        {THEMES.map((t) => (
          <label key={t.value} className={css.segment}>
            <input type="radio" name="theme" value={t.value} checked={theme === t.value} onChange={() => pick(t.value)} />
            <span>{t.label}</span>
          </label>
        ))}
      </div>
    </Category>
  );
}
