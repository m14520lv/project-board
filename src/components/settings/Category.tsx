import { ChevronRight } from 'lucide-react';
import { useState, type ReactNode, type Ref } from 'react';
import { useUi } from '../../store/ui';
import styles from '../SettingsPanel.module.css';

/** A shortcut to another category already inside the open dialog. */
export function revealCategory(id: string) {
  const button = document.querySelector<HTMLButtonElement>(`[aria-controls="settings-${id}-body"]`);
  if (button?.getAttribute('aria-expanded') === 'false') button.click();
  button?.focus({ preventScroll: true });
  button?.closest('section')?.scrollIntoView({ block: 'start' });
}

/** Keep drafts and in-flight setup steps intact when the section folds. */
export function Category({ id, title, summary, children, embedded, sectionRef }: {
  id: string;
  title: string;
  summary: string;
  children: ReactNode;
  embedded?: boolean;
  sectionRef?: Ref<HTMLElement>;
}) {
  const [open, setOpen] = useState(() => useUi.getState().settingsSection === id);
  const label = `settings-${id}`;
  if (embedded) return <section ref={sectionRef} className={styles.section} aria-label={title} data-settings-section={id}>{children}</section>;
  return (
    <section ref={sectionRef} className={styles.category} aria-labelledby={label} data-settings-section={id}>
      <h3 className={styles.heading} aria-labelledby={label}>
        <button type="button" aria-expanded={open} aria-controls={`${label}-body`}
          className={styles.categoryButton} onClick={() => setOpen(!open)}>
          <span id={label}>{title}</span>
          <span className={styles.summary}>{summary}</span>
          <ChevronRight size={14} aria-hidden="true" className={styles.disclosureIcon}/>
        </button>
      </h3>
      <div id={`${label}-body`} hidden={!open}>
        <div className={styles.section}>{children}</div>
      </div>
    </section>
  );
}
