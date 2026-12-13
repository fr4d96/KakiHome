import { useMemo, type ReactElement } from 'react';
import { noteLabel } from '../lib/fixed';
import { PanelSheet } from '../../components/PanelSheet';
import { dateLabel, monthName, relativeDate } from '../lib/dates';
import { categoryDetail, detailGroup, type CategoryScope } from '../lib/plan';
import { sum } from '../lib/totals';
import type { Entry } from '../lib/types';
import { categoryStyle, displayCategory, rm } from '../format';

type Props = {
  open: boolean;
  onClose: () => void;
  /** Category being shown (kept while the sheet slides away). */
  category: string;
  scope: CategoryScope;
  entries: Entry[];
  month: string;
  now: Date;
  onEdit: (id: string) => void;
  onActivity: () => void;
};

/** Every transaction behind a category total (KakiBudget's `categoryDialog`). Home and Plan: the month; Insights: all time. */
export function CategorySheet({ open, onClose, category, scope, entries, month, now, onEdit, onActivity }: Props) {
  const d = useMemo(() => categoryDetail(entries, category, scope, month), [entries, category, scope, month]);
  const c = categoryStyle(category);

  const rows: ReactElement[] = [];
  let last: string | null = null;
  for (const e of d.list) {
    const g = scope === 'all' ? detailGroup(e) : null;
    if (g && g !== last) {
      rows.push(
        <li key={'g' + g} className="b-group">
          <span>{g.length === 7 ? monthName(g, true) : g}</span>
          <small className="sensitive">{rm(sum(d.list.filter((x) => detailGroup(x) === g)))}</small>
        </li>,
      );
      last = g;
    }
    const k = categoryStyle(e.category);
    rows.push(
      <li key={e.id}>
        <button className="b-row b-tap" onClick={() => onEdit(e.id)} aria-label={`Edit ${e.description || displayCategory(e.category)}, ${rm(e.amount)}, ${dateLabel(e.date, true)}`}>
          <span className="b-icon" style={{ background: k.bg, color: k.color }} aria-hidden="true">{k.icon}</span>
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

  return (
    <PanelSheet open={open} onClose={onClose} label={`${displayCategory(category)} transactions`}>
      <section className="card panel b-entry b-catsheet">
        <div className="b-cathead">
          <span className="b-icon" style={{ background: c.bg, color: c.color }} aria-hidden="true">{c.icon}</span>
          <div>
            <p className="b-eyebrow">{(scope === 'all' ? 'All time' : monthName(month, true)).toUpperCase()}</p>
            <h3>{displayCategory(category)}</h3>
          </div>
        </div>
        <div className="b-catsummary">
          <div><span>Total</span><b className="sensitive">{rm(d.total)}</b></div>
          <div>
            <span>Transactions</span>
            <b>{d.spent}{d.refunds ? <small> + {d.refunds} refund{d.refunds === 1 ? '' : 's'}</small> : null}</b>
          </div>
          <div>
            <span>{d.share === null ? 'Average' : 'Share of spending'}</span>
            <b className={d.share === null ? 'sensitive' : ''}>{d.share === null ? rm(d.average) : `${d.share}%`}</b>
          </div>
        </div>
        {rows.length ? (
          <ul className="b-list b-catlist">{rows}</ul>
        ) : (
          <div className="b-empty-box">
            <p><b>Nothing here any more.</b></p>
            <p>This category has no transactions for this period.</p>
          </div>
        )}
        <button className="b-btn b-wide" onClick={onActivity}>Open in Activity</button>
      </section>
    </PanelSheet>
  );
}
