import { useState, type CSSProperties } from 'react';
import { monthName } from '../lib/dates';
import { budgetFor, budgetProgress, categoryTotals, fundsTotal, monthEntries, sum } from '../lib/totals';
import type { Entry, Fund, Prefs } from '../lib/types';
import { rm } from '../format';
import { CategoryList } from './CategoryList';
import { MonthBar } from './MonthBar';

type Props = {
  entries: Entry[];
  funds: Fund[];
  prefs: Pick<Prefs, 'budgets' | 'defaultBudget'>;
  month: string;
  currentMonth: string;
  /** Today's day of the month. */
  today: number;
  /** Funds are saved with the spending data; they are locked while that data needs attention. */
  locked: boolean;
  onMonth: (key: string) => void;
  onCalendar: () => void;
  onLimit: () => void;
  onCategory: (key: string) => void;
  onAddFund: () => void;
  onEditFund: (fund: Fund) => void;
  onDeleteFund: (fund: Fund) => void;
};

/** KakiBudget's Plan: the monthly limit, the month by category, and funds received (all time). */
export function PlanView({ entries, funds, prefs, month, currentMonth, today, locked, onMonth, onCalendar, onLimit, onCategory, onAddFund, onEditFund, onDeleteFund }: Props) {
  const list = monthEntries(entries, month);
  const total = sum(list);
  const progress = budgetProgress(total, budgetFor(prefs, month));
  const groups = categoryTotals(list);
  const pct = progress ? progress.pct : 0;
  const [tab, setTab] = useState<'plan' | 'categories' | 'funds'>('plan');
  const tabs = [
    { id: 'plan', label: '🎯 Plan' },
    { id: 'categories', label: '📊 Categories' },
    { id: 'funds', label: '💰 Funds' },
  ] as const;

  return (
    <div className="b-plan">
      <MonthBar month={month} currentMonth={currentMonth} today={today} onMonth={onMonth} onCalendar={onCalendar} />

      <div className="b-seg b-tabs" role="tablist" aria-label="Plan">
        {tabs.map((t) => (
          <button key={t.id} role="tab" id={`b-ptab-${t.id}`} aria-controls={`b-ppanel-${t.id}`} aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>

      {tab === 'plan' && (
      <section className="b-card b-plancard" role="tabpanel" id="b-ppanel-plan" aria-labelledby="b-ptab-plan">
        {progress ? (
          <>
            <p className="b-eyebrow">{monthName(month, true).toUpperCase()} · YOUR PLAN</p>
            <h2>{progress.left >= 0 ? 'Room to breathe.' : 'Time for a little reset.'}</h2>
            <div
              className="b-ring"
              style={{ '--progress': `${Math.min(100, pct)}%`, '--ring-color': pct > 100 ? '#b77b57' : '#0f6e56' } as CSSProperties}
              role="img"
              aria-label={`${Math.round(pct)} percent of budget used`}
            >
              <div>
                <b>{Math.round(pct)}<span>%</span></b>
                <small>of your plan used</small>
              </div>
            </div>
            <p className="b-remaining"><b className="sensitive">{rm(Math.abs(progress.left))}</b> {progress.left >= 0 ? 'left for this month.' : 'above your monthly plan.'}</p>
            <div className="b-details">
              <div><span>Spent so far</span><b className="sensitive">{rm(total)}</b></div>
              <div><span>Your monthly limit</span><b className="sensitive">{rm(progress.budget)}</b></div>
            </div>
            <button className="b-btn b-wide" onClick={onLimit}>✎ Adjust my plan</button>
          </>
        ) : (
          <>
            <p className="b-eyebrow">{monthName(month, true).toUpperCase()}</p>
            <h2>A little intention.</h2>
            <div className="b-empty-box">
              <p><b>More room for what matters.</b></p>
              <p>Set a monthly spending limit. See where you stand without sweating every little thing.</p>
              <button className="b-btn" onClick={onLimit}>＋ Make a monthly plan</button>
            </div>
          </>
        )}
      </section>
      )}

      {tab === 'categories' && (
      <section className="b-card" role="tabpanel" id="b-ppanel-categories" aria-labelledby="b-ptab-categories">
        <div className="b-head">
          <div>
            <h2>The full picture</h2>
            <p>Your spending, by category.</p>
          </div>
        </div>
        <CategoryList groups={groups} bars onOpen={onCategory} />
      </section>
      )}

      {tab === 'funds' && (
      <section className="b-card" role="tabpanel" id="b-ppanel-funds" aria-labelledby="b-ptab-funds">
        <div className="b-head">
          <div>
            <h2>A little coming in</h2>
            <p>Funds received · all time, not monthly income.</p>
          </div>
          <button className="b-btn b-small" onClick={onAddFund} disabled={locked}>＋ Add funds</button>
        </div>
        <div className="b-fundtotal">
          <span>Total funds received</span>
          <b className="sensitive">{rm(fundsTotal(funds))}</b>
        </div>
        {funds.length ? (
          <ul className="b-list">
            {funds.map((f) => (
              <li key={f.id} className="b-fund">
                <button className="b-row b-tap" onClick={() => onEditFund(f)} disabled={locked} aria-label={`Edit ${f.description}, ${rm(f.amount)}`}>
                  <span className="b-row-main"><b>{f.description}</b></span>
                  <b className="sensitive b-fund-amt">{rm(f.amount)}</b>
                </button>
                <button className="icon-btn b-trash-sm" onClick={() => onDeleteFund(f)} disabled={locked} aria-label={`Delete ${f.description}`}>
                  <span aria-hidden="true">🗑️</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="b-foot">Nothing here yet. Record a contribution, gift or other funds when they come in.</p>
        )}
        <p className="b-foot">Funds are tracked separately and do not change your monthly spending limit.</p>
      </section>
      )}
    </div>
  );
}
