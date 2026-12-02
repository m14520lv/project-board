import { useEffect, useState } from 'react';

const TICK_MS = 60_000;

/** Current time, refreshed every 60 s and when the tab becomes visible, so derived dates roll over at midnight (§4). */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const refresh = () => setNow(new Date());
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const id = window.setInterval(refresh, TICK_MS);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return now;
}
