import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PanelSheet } from '../../components/PanelSheet';
import { rm } from '../format';
import { monthName } from '../lib/dates';
import { amountText } from '../lib/plan';
import type { FixedCost } from '../lib/types';
import { MAX_AMOUNT } from '../lib/util';

type Props = {
  open: boolean;
  onClose: () => void;
  /** The bill that varies, being ticked off. */
  item: FixedCost | null;
  month: string;
  /** Pre-filled amount (last payment, else the usual amount; 0 = none). */
  suggested: number;
  /** Last month's payment, shown as a hint. */
  last: number | null;
  sample: boolean;
  onPay: (item: FixedCost, amount: number) => string | void;
};

/** Ticking off a fixed cost whose amount changes: ask what it came to this month. */
export function FixedPaySheet({ open, onClose, item, month, suggested, last, sample, onPay }: Props) {
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const saved = useRef(false);

  useEffect(() => {
    if (!open) return;
    setAmount(suggested > 0 ? amountText(suggested) : '');
    setError('');
    saved.current = false;
  }, [open, item, suggested]);

  if (!item) return null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (saved.current) return;
    const value = Number(amount);
    if (amount.trim() === '' || !Number.isFinite(value) || value <= 0 || value > MAX_AMOUNT) { setError('Enter what the bill came to, more than zero.'); return; }
    const refused = onPay(item, value);
    if (refused) setError(refused);
    else saved.current = true;
  };

  return (
    <PanelSheet open={open} onClose={onClose} label={`Pay ${item.name}`}>
      <form className="card panel b-entry" onSubmit={submit} autoComplete="off" noValidate>
        <div className="panel-head">
          <div>
            <p className="b-eyebrow">{monthName(month, true).toUpperCase()} · FIXED COST</p>
            <h3>How much was {item.name}?</h3>
          </div>
        </div>

        <label className="b-field" htmlFor="b-fixedpay-amount">THIS MONTH'S AMOUNT</label>
        <div className="b-amount">
          <span>RM</span>
          <input id="b-fixedpay-amount" type="number" step="0.01" min="0" max={MAX_AMOUNT} inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={`${item.name} this month, in Malaysian Ringgit`} />
        </div>
        <p className="b-hint">
          {last !== null ? <>Last time: <b className="sensitive">{rm(last)}</b>. </> : null}
          It is saved as an expense for {monthName(month, true)}.
        </p>
        {error && <p className="b-error" role="alert">{error}</p>}

        <div className="b-actions">
          <button type="submit" className="primary">✓ Mark as paid</button>
        </div>
        {sample && <p className="b-hint b-save-note">Sample mode. Your real data is untouched.</p>}
      </form>
    </PanelSheet>
  );
}
