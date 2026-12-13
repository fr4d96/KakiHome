import { useMemo } from 'react';
import { PanelSheet } from '../../components/PanelSheet';
import { rm } from '../format';
import { dayTitleLong, entriesOn } from '../lib/calendar';
import { sortNewest } from '../lib/dates';
import { sum } from '../lib/totals';
import type { Entry } from '../lib/types';
import { entryRows } from './EntryGroups';

type Props = {
  open: boolean;
  onClose: () => void;
  /** YYYY-MM-DD (kept while the sheet slides away). */
  day: string | null;
  entries: Entry[];
  now: Date;
  onEdit: (id: string) => void;
  onAddOn: (day: string) => void;
};

/** Every expense of one day, opened from the calendar. Stacks above the calendar sheet. */
export function DayExpensesSheet({ open, onClose, day, entries, now, onEdit, onAddOn }: Props) {
  const list = useMemo(() => (day ? entriesOn(entries, day).sort(sortNewest) : []), [entries, day]);
  const title = day ? dayTitleLong(day) : '';

  return (
    <PanelSheet open={open} onClose={onClose} label={`Expenses, ${title}`}>
      <section className="card panel b-entry b-daysheet">
        <div className="b-dayhead">
          <p className="b-eyebrow">{title}</p>
          <h3>{list.length} expense{list.length === 1 ? '' : 's'} · <span className="sensitive">{rm(sum(list))}</span></h3>
        </div>
        {list.length ? (
          <ul className="b-list">{entryRows(list, false, now, onEdit)}</ul>
        ) : (
          <div className="b-empty-box"><p><b>Nothing spent on this day.</b></p></div>
        )}
        {day && <button className="b-btn b-wide b-dayact" onClick={() => onAddOn(day)}>＋ Add on this day</button>}
      </section>
    </PanelSheet>
  );
}
