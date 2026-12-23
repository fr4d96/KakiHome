import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { monthKeyOf, monthName, shiftMonth } from '../lib/dates';
import { CalIcon } from './CalIcon';
import { defaultFilters, filterActivity } from '../lib/activity';
import { averageDays, budgetFor, budgetProgress, compareToLastMonth, monthEntries, sum } from '../lib/totals';
import type { Entry, Prefs } from '../lib/types';
import { money, rm } from '../format';
import { entryRows } from './EntryGroups';
import { monthRun, moodLine } from '../lib/game';
import { ReportBanner, RunRow } from './GameCards';

type Props = {
  entries: Entry[];
  prefs: Pick<Prefs, 'budgets' | 'defaultBudget' | 'hideAmounts'>;
  month: string;
  now: Date;
  onMonth: (key: string) => void;
  onEdit: (id: string) => void;
  onAdd: () => void;
  onSeeAll: () => void;
  /** Open the monthly limit sheet (set or change). */
  onPlan: () => void;
  /** Tap the month name: open the calendar. */
  onCalendar: () => void;
  /** Hide or show the amounts on screen (the eye beside the total). */
  onToggleHide: () => void;
  /** Game layer (see lib/game.ts). Quests live behind the Quests button in the page row. */
  game: {
    /** Last month, when its report is waiting to be opened. */
    report: string | null;
    onOpen: (month: string) => void;
  };
};

const PAGE = 40;
const Amt = ({ children }: { children: ReactNode }) => <span className="sensitive">{children}</span>;

/** KakiBudget's Home: a compact month summary, then the month's expenses by day. */
export function HomeView({ entries, prefs, month, now, onMonth, onEdit, onAdd, onSeeAll, onPlan, game, onCalendar, onToggleHide }: Props) {
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => { setLimit(PAGE); }, [month]);
  const currentMonth = monthKeyOf(now);
  const list = useMemo(() => monthEntries(entries, month), [entries, month]);
  const history = useMemo(() => filterActivity(entries, defaultFilters(), month), [entries, month]);
  const total = sum(list);
  const progress = budgetProgress(total, budgetFor(prefs, month));
  const cmp = compareToLastMonth(entries, month, now);
  const days = averageDays(month, now);
  const avg = total / days;
  const monthLabel = month === currentMonth ? 'This month' : monthName(month, true);
  const rows = entryRows(history.slice(0, limit), true, now, onEdit);
  const run = useMemo(() => monthRun(entries, prefs, month, now), [entries, prefs, month, now]);


  return (
    <div className="b-home">
      <div className="b-monthbar">
        <button className="icon-btn b-mini" aria-label="Previous month" disabled={month === '0001-01'} onClick={() => onMonth(shiftMonth(month, -1))}>
          <span aria-hidden="true">‹</span>
        </button>
        <div className="b-month-label">
          <button className="b-month-btn" onClick={onCalendar} aria-label={`${monthLabel}, open calendar`}><b>{monthLabel}</b><CalIcon day={month === currentMonth ? now.getDate() : null} /></button>
          {month !== currentMonth && <button className="b-link" onClick={() => onMonth(currentMonth)}>Back to this month</button>}
        </div>
        <button className="icon-btn b-mini" aria-label="Next month" disabled={month === '9999-12'} onClick={() => onMonth(shiftMonth(month, 1))}>
          <span aria-hidden="true">›</span>
        </button>
      </div>

      {game.report && <ReportBanner month={game.report} onOpen={() => game.onOpen(game.report!)} />}

      <section className="b-card b-mini-sum" aria-label="Month summary">
        {run && <RunRow run={run} line={moodLine(run, rm)} />}
        <div className="b-mini-top">
          <p className="b-money sensitive"><span className="b-cur">RM</span>{money(total)}</p>
          <button className="icon-btn b-hide" onClick={onToggleHide} aria-pressed={prefs.hideAmounts} aria-label={prefs.hideAmounts ? 'Show amounts on screen' : 'Hide amounts on screen'}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
              <circle cx="12" cy="12" r="3" />
              {prefs.hideAmounts && <path d="M4 4l16 16" />}
            </svg>
          </button>
          {cmp.deltaPct !== null && (
            <span className={`b-badge${cmp.deltaPct <= 0 ? '' : ' up'}`} title={cmp.label}>
              {cmp.deltaPct <= 0 ? '↓' : '↑'} <Amt>{money(Math.abs(cmp.deltaPct)).replace(/\.00$/, '')}%</Amt>
            </span>
          )}
        </div>
        <p className="b-foot">
          {cmp.deltaPct !== null ? `${cmp.label}${cmp.deltaPct <= 0 ? ' · a little lighter' : ''}` : list.length ? `${list.length} recorded moment${list.length === 1 ? '' : 's'}` : 'A fresh start. A little more possibility.'}
        </p>
        {progress ? (
          <div className="b-budget">
            <div className="b-track" role="progressbar" aria-label="Monthly budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(progress.pct))} aria-valuetext={`${Math.round(progress.pct)} percent of monthly budget used`}>
              <div className={`b-fill${progress.over ? ' over' : run?.mood === 'close' ? ' close' : ''}`} style={{ width: `${Math.min(100, progress.pct)}%` }} />
              {run && !run.finished && <span className="g-pace" style={{ left: `${(run.pace / run.limit) * 100}%` }} title="Pace: where spending would be if spread evenly over the month" />}
            </div>
            <div className="b-budget-scale">
              <span><b><Amt>{rm(Math.abs(progress.left))}</Amt></b> {progress.left >= 0 ? 'left to spend' : 'over your plan'}</span>
              <button className="b-link b-plan-btn" onClick={onPlan} aria-label="Edit monthly spending limit">Your plan ✎</button>
            </div>
          </div>
        ) : (
          <p className="b-foot"><button className="b-link" onClick={onPlan}>Set a monthly limit ↗</button></p>
        )}
        <p className="b-foot">About <Amt>{rm(avg)}</Amt> a day{month === currentMonth ? ` over ${days} day${days === 1 ? '' : 's'}` : ''}</p>
      </section>

      <div className="b-head b-histhead">
        <h2>Your expenses</h2>
        <button className="b-link" onClick={onSeeAll}>Search and filters ›</button>
      </div>
      <section className="b-card b-activity-list">
        {rows.length === 0 ? (
          <div className="b-empty-box">
            <p className="b-empty-ico" aria-hidden="true">🌱</p>
            <p><b>A fresh page in your story.</b></p>
            <p>Add a little thing you spent on, or pick another month.</p>
            <button className="b-btn" onClick={onAdd}>＋ Add an expense</button>
          </div>
        ) : (
          <ul className="b-list">{rows}</ul>
        )}
      </section>
      {history.length > limit && (
        <button className="b-btn b-more" onClick={() => setLimit(limit + PAGE)}>Show more ({history.length - limit} remaining)</button>
      )}
    </div>
  );
}
