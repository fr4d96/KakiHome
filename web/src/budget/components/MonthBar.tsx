import { monthName, shiftMonth } from '../lib/dates';

type Props = { month: string; currentMonth: string; onMonth: (key: string) => void; /** Tap the month name: open the calendar. */ onCalendar: () => void };

/** Previous / next month, with a way back to this month (same as Home's). */
export function MonthBar({ month, currentMonth, onMonth, onCalendar }: Props) {
  const label = month === currentMonth ? 'This month' : monthName(month, true);
  return (
    <div className="b-monthbar">
      <button className="icon-btn b-mini" aria-label="Previous month" disabled={month === '0001-01'} onClick={() => onMonth(shiftMonth(month, -1))}>
        <span aria-hidden="true">‹</span>
      </button>
      <div className="b-month-label">
        <button className="b-month-btn" onClick={onCalendar} aria-label={`${label}, open calendar`}><b>{label}</b><span aria-hidden="true">📅</span></button>
        {month !== currentMonth && <button className="b-link" onClick={() => onMonth(currentMonth)}>Back to this month</button>}
      </div>
      <button className="icon-btn b-mini" aria-label="Next month" disabled={month === '9999-12'} onClick={() => onMonth(shiftMonth(month, 1))}>
        <span aria-hidden="true">›</span>
      </button>
    </div>
  );
}
