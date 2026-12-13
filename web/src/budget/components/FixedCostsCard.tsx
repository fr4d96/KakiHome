import { monthName } from '../lib/dates';
import { dueSoon, expectedAmount, fixedStatus, paidEntry } from '../lib/fixed';
import type { Entry, FixedCost } from '../lib/types';
import { rm } from '../format';

type Props = {
  fixedCosts: FixedCost[];
  entries: Entry[];
  month: string;
  now: Date;
  /** Saved with the spending data, so locked while that data needs attention. */
  locked: boolean;
  onAdd: () => void;
  onEdit: (item: FixedCost) => void;
  /** Mark paid (adds the entry, asking the amount if it varies) or unpaid (removes it) for the viewed month. */
  onToggle: (item: FixedCost) => void;
};

const ordinal = (n: number): string => {
  const v = n % 100;
  return n + (['th', 'st', 'nd', 'rd'][(v - 20) % 10] || ['th', 'st', 'nd', 'rd'][v] || 'th');
};

/** The bills paid every month, ticked off month by month. Shown at the top of Activity, for the viewed month. */
export function FixedCostsCard({ fixedCosts, entries, month, now, locked, onAdd, onEdit, onToggle }: Props) {
  const fixed = fixedStatus(fixedCosts, entries, month);
  const left = fixed.total - fixed.paid;
  const approx = fixed.estimated ? '≈ ' : '';
  const due = fixed.dueAmount === 0 && fixed.unknown ? '?' : `${approx}${rm(fixed.dueAmount)}${fixed.unknown ? ' + ?' : ''}`;
  const monthShort = monthName(month, true).split(' ')[0];

  return (
    <section className="b-card b-fixedcard" aria-label="Fixed costs">
      <div className="b-head">
        <div>
          <h2>Fixed costs</h2>
          <p>
            {!fixed.total ? 'Bills you pay every month'
              : left ? `${left} of ${fixed.total} still to pay in ${monthShort}`
              : `All ${fixed.total} paid in ${monthShort} 🎉`}
          </p>
        </div>
        <button className="b-btn b-small" onClick={onAdd} disabled={locked}>＋ Add</button>
      </div>
      {fixed.total > 0 && (
        <div className="b-fundtotal b-fixedtotal">
          <span>{monthShort}{fixed.estimated || fixed.unknown ? ' (about)' : ''}<b className="sensitive">{fixed.unknown && !fixed.paidAmount && !fixed.dueAmount ? '?' : `${approx}${rm(fixed.paidAmount + fixed.dueAmount)}`}</b></span>
          <span>Still due<b className="sensitive">{due}</b></span>
        </div>
      )}
      {fixed.total ? (
        <ul className="b-list">
          {fixedCosts.map((f) => {
            const paidBy = paidEntry(f, entries, month);
            const paid = !!paidBy;
            const want = expectedAmount(f, entries, month);
            const shown = paidBy ? rm(paidBy.amount) : !f.varies ? rm(f.amount) : want > 0 ? `≈ ${rm(want)}` : 'Varies';
            const soon = paid ? null : dueSoon(f, month, now);
            const day = f.dueDay ? ordinal(f.dueDay) : '';
            const sub = [
              soon ? (soon.text === 'Overdue' ? `was due on the ${day}` : '') : day ? `Due on the ${day}` : '',
              paid && f.varies ? 'Changes monthly' : '',
            ].filter(Boolean).join(' · ');
            return (
              <li key={f.id} className={'b-fund b-fixed' + (paid ? ' paid' : '')}>
                <button className={'b-tick' + (paid ? ' on' : '')} onClick={() => onToggle(f)} disabled={locked} aria-pressed={paid} aria-label={`${f.name}: ${paid ? 'paid, tap to undo' : 'not paid, tap to mark paid'}`}>
                  <span aria-hidden="true">{paid ? '✓' : ''}</span>
                </button>
                <button className="b-row b-tap" onClick={() => onEdit(f)} disabled={locked} aria-label={`Edit ${f.name}, ${shown}${soon ? `, ${soon.text}` : ''}`}>
                  <span className="b-row-main">
                    <b>{f.name}</b>
                    {(sub || soon) && <small>{soon && <em className={'b-due' + (soon.late ? ' late' : '')}>{soon.text}</em>}{soon && sub ? ' · ' : ''}{sub}</small>}
                  </span>
                  <b className="sensitive b-fund-amt">{shown}</b>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="b-foot">Add the bills you pay every month, like internet, electricity or your phone plan. Tick them off here as you pay so none get missed.</p>
      )}
    </section>
  );
}
