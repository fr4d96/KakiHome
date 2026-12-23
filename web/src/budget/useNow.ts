import { useEffect, useState } from 'react';
import { dayKeyOf, msToNextDay } from './lib/dates';

/**
 * The current date, renewed when the day changes: at midnight while the app is open, and when it comes back to the
 * front (an installed app can sleep for days, and its timers sleep with it). The same Date is kept within a day.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const check = () => {
      window.clearTimeout(timer);
      const d = new Date();
      setNow((old) => (dayKeyOf(old) === dayKeyOf(d) ? old : d));
      timer = window.setTimeout(check, msToNextDay(d));
    };
    const visible = () => { if (document.visibilityState === 'visible') check(); };
    check();
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pageshow', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pageshow', check);
    };
  }, []);
  return now;
}
