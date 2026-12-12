import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { SYNC_WHY } from '../../logic/backup';
import styles from './Backup.module.css';

/** §2.5 "Highly recommended": a word and an icon in the warning color, no fill, meta size. */
export function RecommendedTag() {
  return (
    <span className={styles.tag} data-recommended="">
      <ShieldCheck size={12} strokeWidth={2} aria-hidden="true" />
      Highly recommended
    </span>
  );
}

/** The one plain sentence on why, with a warning icon. `inherit` takes the surrounding text's size (the tour's body). */
export function SyncWhy({ inherit = false }: { inherit?: boolean }) {
  return (
    <p className={styles.why} data-inherit={inherit ? '' : undefined}>
      <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
      <span>{SYNC_WHY}</span>
    </p>
  );
}
