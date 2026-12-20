import { useEffect, useState, type FormEvent } from 'react';
import { PanelSheet } from '../../components/PanelSheet';
import { monthName } from '../lib/dates';
import { amountText, limitError } from '../lib/plan';
import { MAX_AMOUNT } from '../lib/util';

type Props = {
  open: boolean;
  onClose: () => void;
  month: string;
  /** The limit in force for this month (own or default), or null. */
  current: number | null;
  sample: boolean;
  onSave: (amount: number, asDefault: boolean) => void;
  onRemove: () => void;
};

/** Set, change or remove the monthly spending limit (KakiBudget's `budgetDialog`). */
export function LimitSheet({ open, onClose, month, current, sample, onSave, onRemove }: Props) {
  const [amount, setAmount] = useState('');
  const [asDefault, setAsDefault] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setAmount(current ? amountText(current) : '');
    setAsDefault(false);
    setError('');
  }, [open, current]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const bad = limitError(amount);
    if (bad) { setError(bad); return; }
    onSave(Number(amount), asDefault);
  };

  return (
    <PanelSheet open={open} onClose={onClose} label="Monthly spending limit">
      <form className="card panel b-entry" onSubmit={submit} autoComplete="off" noValidate>
        <div className="panel-head">
          <div>
            <p className="b-eyebrow">A LITTLE INTENTION</p>
            <h3>A plan, not a restriction.</h3>
          </div>
        </div>
        <p className="b-intro">Choose a comfortable spending limit for <b>{monthName(month, true)}</b>. You can always change it.</p>

        <label className="b-field" htmlFor="b-limit">MONTHLY SPENDING LIMIT</label>
        <div className="b-amount">
          <span>RM</span>
          <input id="b-limit" type="number" step="0.01" min="0.01" max={MAX_AMOUNT} inputMode="decimal" placeholder="5,000.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Monthly spending limit in Malaysian Ringgit" />
        </div>

        <label className="b-check">
          <input type="checkbox" checked={asDefault} onChange={(e) => setAsDefault(e.target.checked)} />
          Use this as the default for other months too
        </label>
        <p className="b-hint">Budgets are saved in your Google Sheet, so every phone on it shares them. They are in JSON backups too.</p>
        {error && <p className="b-error" role="alert">{error}</p>}

        <div className="b-actions">
          <button type="submit" className="primary">Save my plan</button>
        </div>
        {current ? <button type="button" className="b-textbtn" onClick={onRemove}>Remove this month's limit</button> : null}
        {sample && <p className="b-hint b-save-note">Sample mode. Your real data is untouched.</p>}
      </form>
    </PanelSheet>
  );
}
