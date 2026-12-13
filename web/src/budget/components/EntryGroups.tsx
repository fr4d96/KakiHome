import type { ReactElement } from 'react';
import { noteLabel } from '../lib/fixed';
import { dateLabel, relativeDate } from '../lib/dates';
import type { Entry } from '../lib/types';
import { categoryStyle, displayCategory, rm } from '../format';

/** Rows for a list of expenses (Home and Activity share them): optional day headers, tap a row to edit. */
export function entryRows(list: Entry[], grouped: boolean, now: Date, onEdit: (id: string) => void): ReactElement[] {
  const rows: ReactElement[] = [];
  let lastDate: string | null = null;
  for (const e of list) {
    if (grouped && e.date !== lastDate) {
      rows.push(
        <li key={'g' + e.date} className="b-group">
          <span>{relativeDate(e.date, now)}</span>
          <small>{e.date.length === 10 ? e.date.slice(0, 4) : ''}</small>
        </li>,
      );
      lastDate = e.date;
    }
    const c = categoryStyle(e.category);
    rows.push(
      <li key={e.id}>
        <button
          className="b-row b-tap"
          onClick={() => onEdit(e.id)}
          aria-label={`Edit ${e.description || displayCategory(e.category)}, ${rm(e.amount)}, ${dateLabel(e.date, true)}`}
        >
          <span className="b-icon" style={{ background: c.bg, color: c.color }} aria-hidden="true">{c.icon}</span>
          <span className="b-row-main">
            <b>{e.description || displayCategory(e.category)}</b>
            <small>{displayCategory(e.category)}{e.note ? ` · ${noteLabel(e.note)}` : ''}</small>
          </span>
          <span className="b-row-end">
            <b className={`sensitive${e.amount < 0 ? ' refund' : ''}`}>{e.amount < 0 ? '+' : '−'} {rm(Math.abs(e.amount))}</b>
            <small>{e.amount < 0 ? 'Refund · ' : ''}{relativeDate(e.date, now)}</small>
          </span>
        </button>
      </li>,
    );
  }
  return rows;
}
