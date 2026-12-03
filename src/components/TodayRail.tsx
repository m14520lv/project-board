import { Sun } from 'lucide-react';
import { memo, useState, type UIEvent } from 'react';
import { formatLeftCount, formatRailDate, toISODate } from '../logic/format';
import styles from './TodayRail.module.css';

const GLASS_AFTER_PX = 4;

interface TodayRailProps {
  now: Date;
  id?: string;
  hidden?: boolean;
  touch?: boolean;
}

export const TodayRail = memo(TodayRailView);

function TodayRailView({ now, id, hidden, touch }: TodayRailProps) {
  const [scrolled, setScrolled] = useState(false);
  const left = formatLeftCount(0);

  const onScroll = (e: UIEvent<HTMLElement>) => setScrolled(e.currentTarget.scrollTop > GLASS_AFTER_PX);

  return (
    <aside id={id} className={styles.rail} aria-labelledby="rail-title" hidden={hidden} onScroll={onScroll}>
      <div className={styles.header} data-scrolled={scrolled ? '' : undefined}>
        <h2 id="rail-title" className={styles.title}>
          Today
        </h2>
        <div className={styles.meta}>
          <time className="tabular" dateTime={toISODate(now)}>
            {formatRailDate(now)}
          </time>
          {left && <span className="tabular">{left}</span>}
        </div>
      </div>

      <div className={styles.empty}>
        <SunriseIllustration />
        <p className={styles.emptyText}>
          Nothing planned yet. {touch ? 'Tap any task, then' : 'Hover any task and tap'}{' '}
          <Sun size={13} strokeWidth={1.75} className={styles.inlineIcon} aria-hidden="true" />
          <span className="sr-only">the sun</span>.
        </p>
      </div>
    </aside>
  );
}

function SunriseIllustration() {
  return (
    <svg className={styles.illustration} width="56" height="40" viewBox="0 0 56 40" fill="none" aria-hidden="true">
      <path d="M8 34h40" strokeLinecap="round" />
      <path d="M18 34a10 10 0 0 1 20 0" strokeLinecap="round" />
      <path d="M28 14v-6M16.7 18.7l-4.2-4.2M39.3 18.7l4.2-4.2M12 26H6M50 26h-6" strokeLinecap="round" />
    </svg>
  );
}
