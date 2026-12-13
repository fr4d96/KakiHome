import { useMemo } from 'react';
import { monthName } from '../lib/dates';
import { categoryTotals, insights, yearRow, yearTotals } from '../lib/totals';
import type { Entry } from '../lib/types';
import { rm } from '../format';
import { CategoryList } from './CategoryList';
import { RhythmCards } from './RhythmCards';

type Props = {
  entries: Entry[];
  /** The selected month: its year is the one shown as "YYYY total". */
  month: string;
  now: Date;
  hideAmounts: boolean;
  onMonth: (key: string) => void;
  onBack: () => void;
  onCategory: (key: string) => void;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** KakiBudget's Insights (opened from Settings): all-time and yearly totals, a year-by-year table and the all-time category mix. */
export function InsightsView({ entries, month, now, hideAmounts, onMonth, onBack, onCategory }: Props) {
  const s = useMemo(() => insights(entries, month, now), [entries, month, now]);
  const years = useMemo(() => yearTotals(entries).map(yearRow), [entries]);
  const groups = useMemo(() => categoryTotals(entries), [entries]);

  return (
    <div className="b-insights">
      <p className="b-back"><button className="b-link" onClick={onBack}>‹ Back to Home</button></p>
      <header className="b-pagehead">
        <p>TAKE A STEP BACK</p>
        <h2>See the bigger picture.</h2>
        <span>Your spending, with a little perspective.</span>
      </header>

      <RhythmCards entries={entries} month={month} now={now} hideAmounts={hideAmounts} onMonth={onMonth} />

      <div className="b-stats">
        <article className="b-card b-stat first">
          <small>All-time spending</small>
          <b className="sensitive">{rm(s.allTime)}</b>
          <p>{plural(s.count, 'record')}{s.firstMonth ? ` · since ${monthName(s.firstMonth)}` : ''}</p>
        </article>
        <article className="b-card b-stat">
          <small>{s.year} total</small>
          <b className="sensitive">{rm(s.yearTotal)}</b>
          <p>{plural(s.yearCount, 'record')}{s.yearOnlyCount ? ` · includes ${s.yearOnlyCount} year-only` : ''}</p>
        </article>
        <article className="b-card b-stat">
          <small>Monthly average</small>
          <b className="sensitive">{rm(s.spanMonths ? s.monthlyAverage : 0)}</b>
          <p>{s.spanMonths ? `${s.spanMonths} calendar months, including empty months. Year-only records excluded.` : 'Add expenses to start seeing your average.'}</p>
        </article>
      </div>

      <section className="b-card">
        <div className="b-head">
          <div>
            <h2>A year at a time</h2>
            <p>The longer view of your spending.</p>
          </div>
        </div>
        <table className="b-years">
          <thead>
            <tr><th>Year</th><th>Months</th><th>Monthly avg.</th><th>Total</th></tr>
          </thead>
          <tbody>
            {years.length ? (
              years.map((y) => (
                <tr key={y.year}>
                  <td>{y.year}</td>
                  <td>{y.months}</td>
                  <td className="sensitive">{y.average === null ? '—' : rm(y.average)}</td>
                  <td className="sensitive">{rm(y.total)}</td>
                </tr>
              ))
            ) : (
              <tr><td colSpan={4}>Your bigger picture starts with your first expense.</td></tr>
            )}
          </tbody>
        </table>
        <p className="b-foot">Yearly averages use recorded months only. Year-only expenses are included in totals, not monthly averages.</p>
      </section>

      <section className="b-card">
        <div className="b-head">
          <div>
            <h2>Your all-time mix</h2>
            <p>Every category, from the beginning.</p>
          </div>
        </div>
        <CategoryList groups={groups} bars onOpen={onCategory} />
      </section>
    </div>
  );
}
