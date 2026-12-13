import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PanelSheet } from '../../components/PanelSheet';
import { displayCategory } from '../format';
import { amountText } from '../lib/plan';
import type { FixedCost } from '../lib/types';
import { MAX_AMOUNT } from '../lib/util';

export type FixedCostInput = { id?: string; name: string; amount: number; category: string; dueDay: number | null; varies: boolean };

type Props = {
  open: boolean;
  onClose: () => void;
  /** The item being edited, or null to add one. */
  item: FixedCost | null;
  categories: string[];
  sample: boolean;
  onSave: (input: FixedCostInput, wasEdit: boolean) => string | void;
  /** Removes the item from the list only; past payments stay. */
  onDelete: (item: FixedCost) => void;
};

/** Add or edit one fixed cost (a bill paid every month). */
export function FixedCostSheet({ open, onClose, item, categories, sample, onSave, onDelete }: Props) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Other');
  const [day, setDay] = useState('');
  const [varies, setVaries] = useState(false);
  const [error, setError] = useState('');
  const saved = useRef(false);

  useEffect(() => {
    if (!open) return;
    setName(item?.name ?? '');
    setAmount(item && item.amount > 0 ? amountText(item.amount) : '');
    setVaries(item?.varies === true);
    setCategory(item?.category ?? 'Other');
    setDay(item?.dueDay ? String(item.dueDay) : '');
    setError('');
    saved.current = false;
  }, [open, item]);

  const options = categories.includes(category) ? categories : [category, ...categories];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (saved.current) return;
    const value = Number(amount);
    const dueDay = day.trim() === '' ? null : Number(day);
    if (!name.trim()) { setError('Give it a name, like Internet or Phone plan.'); return; }
    const blank = amount.trim() === '';
    if (varies ? !blank && (!Number.isFinite(value) || value < 0 || value > MAX_AMOUNT) : blank || !Number.isFinite(value) || value <= 0 || value > MAX_AMOUNT) {
      setError(varies ? 'The usual amount must be a number, or left empty.' : 'Enter the monthly amount, more than zero.'); return;
    }
    if (dueDay !== null && (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)) { setError('The due day must be between 1 and 31, or left empty.'); return; }
    const refused = onSave({ id: item?.id, name: name.trim(), amount: blank ? 0 : value, category, dueDay, varies }, !!item);
    if (refused) setError(refused);
    else saved.current = true;
  };

  return (
    <PanelSheet open={open} onClose={onClose} label={item ? 'Edit fixed cost' : 'Add a fixed cost'}>
      <form className="card panel b-entry" onSubmit={submit} autoComplete="off" noValidate>
        <div className="panel-head">
          <div>
            <p className="b-eyebrow">PAID EVERY MONTH</p>
            <h3>{item ? 'Edit fixed cost' : 'Add a fixed cost'}</h3>
          </div>
        </div>

        <label className="b-field" htmlFor="b-fixed-name">Name</label>
        <input id="b-fixed-name" className="b-input" type="text" maxLength={100} placeholder="Internet, Astro, Phone plan..." value={name} onChange={(e) => setName(e.target.value)} />

        <p className="b-field" id="b-fixed-kind">Amount</p>
        <div className="b-seg" role="group" aria-labelledby="b-fixed-kind">
          <button type="button" className={varies ? '' : 'on'} aria-pressed={!varies} onClick={() => setVaries(false)}>Same every month</button>
          <button type="button" className={varies ? 'on' : ''} aria-pressed={varies} onClick={() => setVaries(true)}>Changes monthly</button>
        </div>

        <label className="b-field" htmlFor="b-fixed-amount">{varies ? 'USUAL AMOUNT (OPTIONAL)' : 'AMOUNT EACH MONTH'}</label>
        <div className="b-amount">
          <span>RM</span>
          <input id="b-fixed-amount" type="number" step="0.01" min="0" max={MAX_AMOUNT} inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={varies ? 'Usual monthly amount in Malaysian Ringgit, optional' : 'Monthly amount in Malaysian Ringgit'} />
        </div>
        {varies && <p className="b-hint">Like electricity or water. When you tick it off, you enter what the bill came to that month.</p>}

        <label className="b-field" htmlFor="b-fixed-cat">Category</label>
        <select id="b-fixed-cat" className="b-input" value={category} onChange={(e) => setCategory(e.target.value)}>
          {options.map((c) => <option key={c} value={c}>{displayCategory(c)}</option>)}
        </select>

        <label className="b-field" htmlFor="b-fixed-day">Due day (optional)</label>
        <input id="b-fixed-day" className="b-input" type="number" min="1" max="31" step="1" inputMode="numeric" placeholder="1 to 31" value={day} onChange={(e) => setDay(e.target.value)} />

        <p className="b-hint">Tick it off each month and it is saved as a normal expense. Removing it here keeps past payments.</p>
        {error && <p className="b-error" role="alert">{error}</p>}

        <div className="b-actions">
          <button type="submit" className="primary">{item ? 'Save changes' : 'Save fixed cost'}</button>
          {item && <button type="button" className="b-btn" onClick={() => onDelete(item)}>Remove from list</button>}
        </div>
        {sample && <p className="b-hint b-save-note">Sample mode. Your real data is untouched.</p>}
      </form>
    </PanelSheet>
  );
}
