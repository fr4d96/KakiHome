import { useEffect, useMemo, useState } from 'react';
import { PanelSheet } from '../../components/PanelSheet';
import { rm } from '../format';
import { billDays, calendarWeeks, compactAmount, dayTotals, entriesOn, shadeLevel, undatedEntries } from '../lib/calendar';
import { MONTHS_LONG, monthName, pad, shiftMonth } from '../lib/dates';
import { sum } from '../lib/totals';
import type { Entry, FixedCost } from '../lib/types';

type Props = {
  open: boolean;
  onClose: () => void;
  month: string;
  currentMonth: string;
  now: Date;
  entries: Entry[];
  fixedCosts: FixedCost[];
  hideAmounts: boolean;
  onMonth: (key: string) => void;
  /** Add an expense dated on this day (YYYY-MM-DD). */
  onAddOn: (day: string) => void;
  /** Open the full list of one day's expenses (YYYY-MM-DD). */
  onOpenDay: (day: string) => void;
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const BILL_ICON = { paid: '✓', due: '', late: '!' } as const;
const BILL_WORD = { paid: 'paid', due: 'due', late: 'overdue' } as const;

/** The month as a calendar: spending per day, bill due days, tap a day for its total. Opened from the month name. */
export function CalendarSheet({ open, onClose, month, currentMonth, now, entries, fixedCosts, hideAmounts, onMonth, onAddOn, onOpenDay }: Props) {
  const today = month === currentMonth ? now.getDate() : null;
  const [picked, setPicked] = useState<number | null>(today);
  // A new month (or reopening) starts on today, or nothing picked.
  useEffect(() => { if (open) setPicked(month === currentMonth ? now.getDate() : null); }, [open, month]); // eslint-disable-line react-hooks/exhaustive-deps

  const weeks = useMemo(() => calendarWeeks(month), [month]);
  const totals = useMemo(() => dayTotals(entries, month), [entries, month]);
  const bills = useMemo(() => billDays(fixedCosts, entries, month, now), [fixedCosts, entries, month, now]);
  const undated = useMemo(() => undatedEntries(entries, month), [entries, month]);
  const max = Math.max(0, ...[...totals.values()].map((t) => t.total));
  const future = (d: number) => month > currentMonth || (month === currentMonth && d > now.getDate());

  const dayKey = picked ? `${month}-${pad(picked)}` : null;
  const dayList = dayKey ? entriesOn(entries, dayKey) : [];
  const dayBills = picked ? bills.get(picked) ?? [] : [];
  const [y, m] = month.split('-').map(Number);
  const dayTitle = picked ? new Date(y, m - 1, picked).toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short' }) : '';

  return (
    <PanelSheet open={open} onClose={onClose} label={`Calendar, ${monthName(month, true)}`}>
      <section className="card panel b-cal">
        <div className="b-cal-head">
          <button className="icon-btn b-mini" aria-label="Previous month" disabled={month === '0001-01'} onClick={() => onMonth(shiftMonth(month, -1))}>
            <span aria-hidden="true">‹</span>
          </button>
          <label className="b-cal-title">
            <b>{MONTHS_LONG[m - 1]} {y}</b>
            <input type="month" value={month} min="0001-01" max="9999-12" aria-label="Jump to a month" onChange={(ev) => ev.target.value.length === 7 && onMonth(ev.target.value)} />
          </label>
          <button className="icon-btn b-mini" aria-label="Next month" disabled={month === '9999-12'} onClick={() => onMonth(shiftMonth(month, 1))}>
            <span aria-hidden="true">›</span>
          </button>
        </div>
        {month !== currentMonth && <p className="b-cal-back"><button className="b-link" onClick={() => onMonth(currentMonth)}>Back to this month</button></p>}

        <div className="b-cal-grid" role="grid" aria-label={`${monthName(month, true)}, spending by day`}>
          <div className="b-cal-row b-cal-wk" role="row">
            {WEEKDAYS.map((w) => <span key={w} role="columnheader" aria-label={w}>{w.slice(0, 1)}</span>)}
          </div>
          {weeks.map((week, i) => (
            <div className="b-cal-row" role="row" key={i}>
              {week.map((d, j) => {
                if (!d) return <span key={j} className="b-cal-cell empty" role="gridcell" />;
                const t = totals.get(d);
                const marks = bills.get(d) ?? [];
                const worst = marks.find((b) => b.state === 'late') ?? marks.find((b) => b.state === 'due') ?? marks[0];
                const level = hideAmounts ? 0 : shadeLevel(t?.total ?? 0, max);
                const label = [
                  new Date(y, m - 1, d).toLocaleDateString('en-MY', { weekday: 'long', day: 'numeric', month: 'long' }),
                  t ? `${t.count} expense${t.count === 1 ? '' : 's'}${hideAmounts ? '' : `, ${rm(t.total)}`}` : 'no expenses',
                  ...marks.map((b) => `${b.item.name} ${b.state === 'paid' ? 'paid' : b.state === 'late' ? 'overdue' : 'due'}`),
                ].join(', ');
                return (
                  <button
                    key={j} role="gridcell" aria-selected={picked === d} aria-label={label}
                    className={`b-cal-cell lv${level}${picked === d ? ' on' : ''}${today === d ? ' today' : ''}${future(d) ? ' future' : ''}`}
                    onClick={() => { if (picked === d && t && t.count > 0) onOpenDay(`${month}-${pad(d)}`); else setPicked(d); }}
                  >
                    <span className="b-cal-day">{d}</span>
                    {t && (hideAmounts ? <i className="b-cal-dot" aria-hidden="true" /> : <small>{compactAmount(t.total)}</small>)}
                    {worst && <em className={`b-cal-bill ${worst.state}`} aria-hidden="true">{BILL_ICON[worst.state]}</em>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="b-cal-legend" aria-hidden="true">
          <span><em className="b-cal-bill due" /> bill due</span>
          <span><em className="b-cal-bill paid">✓</em> paid</span>
          <span><em className="b-cal-bill late">!</em> overdue</span>
          {undated.length > 0 && <span className="b-cal-undated">No date: {undated.length} · <b className="sensitive">{rm(sum(undated))}</b></span>}
        </div>

        {picked && dayKey ? (
          <div className="b-cal-daybox">
            <div className="b-head">
              <div>
                <h2>{dayTitle}</h2>
                {dayList.length ? (
                  <button className="b-cal-daylink" onClick={() => onOpenDay(dayKey)}>
                    {dayList.length} expense{dayList.length === 1 ? '' : 's'} · <b className="sensitive">{rm(sum(dayList))}</b> <span aria-hidden="true">›</span>
                  </button>
                ) : <p>Nothing spent</p>}
              </div>
              <button className="b-btn b-small" onClick={() => onAddOn(dayKey)}>＋ Add</button>
            </div>
            {dayBills.length > 0 && (
              <p className="b-cal-billline">
                {dayBills.map((b) => (
                  <span key={b.item.id} className={`b-cal-billtag ${b.state}`}>📌 {b.item.name} {BILL_WORD[b.state]}</span>
                ))}
              </p>
            )}
          </div>
        ) : (
          <p className="b-foot b-cal-hint">Tap a day to see what you spent.</p>
        )}
      </section>
    </PanelSheet>
  );
}
