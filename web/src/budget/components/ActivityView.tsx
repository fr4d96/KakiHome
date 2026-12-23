import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react';
import { monthName, shiftMonth } from '../lib/dates';
import { CalIcon } from './CalIcon';
import { defaultFilters, filterActivity, hasFilters, usedCategories, type ActivityFilters, type ActivitySort } from '../lib/activity';
import { sum } from '../lib/totals';
import type { Entry } from '../lib/types';
import { displayCategory, rm } from '../format';
import { entryRows } from './EntryGroups';

type Props = {
  entries: Entry[];
  month: string;
  now: Date;
  currentMonth: string;
  filters: ActivityFilters;
  onFilters: (f: ActivityFilters) => void;
  onMonth: (key: string) => void;
  onEdit: (id: string) => void;
  onAdd: () => void;
  /** Tap the month name: open the calendar. */
  onCalendar: () => void;
  /** The fixed costs card for the viewed month, shown above the filters. */
  fixed?: ReactNode;
  /** Fixed costs not paid yet in the viewed month (the tab's badge). */
  fixedLeft?: number;
};

const PAGE = 40;

/** KakiBudget's Activity (app.js `renderActivity`): search, this month / all time, category, sort, tap a row to edit. */
export function ActivityView({ entries, month, now, currentMonth, filters, onFilters, onMonth, onEdit, onAdd, fixed, fixedLeft = 0, onCalendar }: Props) {
  const [limit, setLimit] = useState(PAGE);
  const [tab, setTab] = useState<'expenses' | 'fixed'>('expenses');
  const [showFilters, setShowFilters] = useState(false);
  const set = (patch: Partial<ActivityFilters>) => { setLimit(PAGE); onFilters({ ...filters, ...patch }); };
  // Typing stays instant; the list catches up when the phone is free.
  const query = useDeferredValue(filters.query);
  const effective = useMemo(() => ({ ...filters, query }), [filters.scope, filters.category, filters.sort, query]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => filterActivity(entries, effective, month), [entries, effective, month]);
  const total = useMemo(() => sum(list), [list]);
  const categories = useMemo(() => usedCategories(entries), [entries]);
  useEffect(() => { setLimit(PAGE); }, [month]);
  // A category that no longer exists (deleted records, imports) is dropped, as app.js does.
  useEffect(() => {
    if (filters.category && !categories.includes(filters.category)) onFilters({ ...filters, category: '' });
  }, [categories, filters, onFilters]);

  const visible = list.slice(0, limit);
  const filtered = hasFilters(filters);
  /** Filters folded behind the Filters button (search stays in view). */
  const folded = (filters.scope !== 'month' ? 1 : 0) + (filters.category ? 1 : 0) + (filters.sort !== 'newest' ? 1 : 0);
  const monthLabel = month === currentMonth ? 'This month' : monthName(month, true);
  const grouped = filters.sort !== 'largest';

  const rows = entryRows(visible, grouped, now, onEdit);

  return (
    <div className="b-activity">
      <div className="b-monthbar">
        <button className="icon-btn b-mini" aria-label="Previous month" disabled={month === '0001-01'} onClick={() => onMonth(shiftMonth(month, -1))}>
          <span aria-hidden="true">‹</span>
        </button>
        <div className="b-month-label">
          <button className="b-month-btn" onClick={onCalendar} aria-label={`${monthName(month, true)}, open calendar`}><b>{monthName(month, true)}</b><CalIcon day={month === currentMonth ? now.getDate() : null} /></button>
        </div>
        <button className="icon-btn b-mini" aria-label="Next month" disabled={month === '9999-12'} onClick={() => onMonth(shiftMonth(month, 1))}>
          <span aria-hidden="true">›</span>
        </button>
      </div>
      {month !== currentMonth && (
        <p className="b-back"><button className="b-link" onClick={() => onMonth(currentMonth)}>Back to this month</button></p>
      )}

      {fixed && (
        <div className="b-seg b-tabs" role="tablist" aria-label="Activity">
          <button role="tab" id="b-tab-exp" aria-controls="b-panel-exp" aria-selected={tab === 'expenses'} className={tab === 'expenses' ? 'on' : ''} onClick={() => setTab('expenses')}>🧾 Expenses</button>
          <button role="tab" id="b-tab-fixed" aria-controls="b-panel-fixed" aria-selected={tab === 'fixed'} className={tab === 'fixed' ? 'on' : ''} onClick={() => setTab('fixed')}>
            📌 Fixed costs{fixedLeft > 0 && <span className="b-tabbadge" aria-label={`, ${fixedLeft} still to pay`}>{fixedLeft}</span>}
          </button>
        </div>
      )}

      {fixed && tab === 'fixed' ? (
        <div role="tabpanel" id="b-panel-fixed" aria-labelledby="b-tab-fixed" className="b-tabpanel">{fixed}</div>
      ) : (
      <div role={fixed ? 'tabpanel' : undefined} id="b-panel-exp" aria-labelledby={fixed ? 'b-tab-exp' : undefined} className="b-tabpanel">
      <section className={'b-filters' + (showFilters ? ' b-card' : ' b-filters-bare')}>
        <div className="b-searchrow">
        <input
          className="b-search"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Find a little thing..."
          aria-label="Search expenses by description, category, note or date"
          value={filters.query}
          onChange={(ev) => set({ query: ev.target.value })}
        />
          <button className={'b-btn b-filterbtn' + (showFilters ? ' on' : '')} aria-expanded={showFilters} aria-controls="b-morefilters" onClick={() => setShowFilters(!showFilters)}>
            Filters{folded > 0 && <span className="b-tabbadge">{folded}</span>}
          </button>
        </div>
        {showFilters && (
        <div id="b-morefilters" className="b-morefilters">
        <div className="b-seg" role="group" aria-label="Transaction date range">
          {(['month', 'all'] as const).map((s) => (
            <button key={s} className={filters.scope === s ? 'on' : ''} aria-pressed={filters.scope === s} onClick={() => set({ scope: s })}>
              {s === 'month' ? monthLabel : 'All time'}
            </button>
          ))}
        </div>
        <div className="b-selects">
          <select className="b-select" aria-label="Filter by category" value={filters.category} onChange={(ev) => set({ category: ev.target.value })}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c} value={c}>{displayCategory(c)}</option>)}
          </select>
          <select className="b-select" aria-label="Sort transactions" value={filters.sort} onChange={(ev) => set({ sort: ev.target.value as ActivitySort })}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="largest">Largest first</option>
          </select>
        </div>
        </div>
        )}
      </section>

      <div className="b-summary" aria-live="polite">
        <span>{list.length} record{list.length === 1 ? '' : 's'}{filters.scope === 'all' ? ' · all time' : ''}</span>
        <b className="sensitive">{rm(total)}</b>
      </div>

      <section className="b-card b-activity-list">
        {rows.length === 0 ? (
          <div className="b-empty-box">
            <p className="b-empty-ico" aria-hidden="true">🌱</p>
            <p><b>{filtered ? 'Nothing here just yet.' : 'A fresh page in your story.'}</b></p>
            <p>{filtered ? 'Try a different search or category.' : 'Add a little thing you spent on, or switch to All time to see older records.'}</p>
            {filtered ? (
              <button className="b-btn" onClick={() => set({ query: '', category: '' })}>Clear filters</button>
            ) : (
              <button className="b-btn" onClick={onAdd}>＋ Add an expense</button>
            )}
          </div>
        ) : (
          <ul className="b-list">{rows}</ul>
        )}
      </section>
      {list.length > limit && (
        <button className="b-btn b-more" onClick={() => setLimit(limit + PAGE)}>Show more ({list.length - limit} remaining)</button>
      )}
      </div>
      )}
    </div>
  );
}

export { defaultFilters };
