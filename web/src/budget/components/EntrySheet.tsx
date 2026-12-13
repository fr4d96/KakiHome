import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PanelSheet } from '../../components/PanelSheet';
import { amountText } from '../lib/plan';
import { precisionOf, validDate, type Precision } from '../lib/dates';
import type { EntryInput } from '../lib/store';
import type { Entry } from '../lib/types';
import { round, MAX_AMOUNT } from '../lib/util';
import { categoryStyle, displayCategory, rm } from '../format';
import { deleteEntryMessage, entrySaveNote } from '../lib/more';

type Props = {
  open: boolean;
  onClose: () => void;
  /** The record being edited, or null to add one. */
  entry: Entry | null;
  /** Date offered for a new record (app.js `defaultDate`). */
  defaultDate: string;
  /** Every category the picker offers, most used first (lib/categories.ts `pickableCategories`). */
  categories: string[];
  /** A category name the user typed that is new: add it to the saved list. */
  onSaveCategory: (name: string) => void;
  /** Fields to start a new record with (a QR code's "Log this order"). */
  prefill?: { category: string; description: string } | null;
  sample: boolean;
  /** A Google Sheet is connected (changes are sent to it). */
  connected?: boolean;
  /** Returns an error text when the save was refused (storage full or blocked): the form then stays open. */
  onSave: (input: EntryInput, wasEdit: boolean) => string | void;
  onDelete: (entry: Entry) => void;
};

/** Chips shown before "More...". */
const TOP_CATEGORIES = 8;

/** Move a date between "exact day", "month only" and "year only" (app.js `setDatePrecision`). */
function convertDate(old: string, to: Precision): string {
  if (to === 'year') return old.slice(0, 4);
  const month = old.length >= 7 ? old.slice(0, 7) : old + '-01';
  if (to === 'month') return month;
  return old.length === 10 ? old : month + '-01';
}

/** Add or edit one expense or refund, as a bottom sheet (KakiBudget's `entryDialog`). */
export function EntrySheet({ open, onClose, entry, defaultDate, categories, onSaveCategory, prefill, sample, connected = false, onSave, onDelete }: Props) {
  const catRow = useRef<HTMLDivElement>(null);
  const [type, setType] = useState<'expense' | 'refund'>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Grocery');
  const [desc, setDesc] = useState('');
  const [note, setNote] = useState('');
  const [precision, setPrecision] = useState<Precision>('day');
  const [date, setDate] = useState('');
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const [allCats, setAllCats] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newCat, setNewCat] = useState('');
  const [catError, setCatError] = useState('');
  const [confirming, setConfirming] = useState(false);
  // Pressing Save twice (or Enter twice) must add one record, not two.
  const saved = useRef(false);

  // Fill the form each time the sheet opens.
  useEffect(() => {
    if (!open) return;
    const d = entry?.date ?? defaultDate;
    const p = precisionOf(d);
    setType(entry && entry.amount < 0 ? 'refund' : 'expense');
    setAmount(entry ? amountText(entry.amount) : '');
    setCategory(entry?.category ?? prefill?.category ?? 'Grocery');
    setDesc(entry?.description ?? prefill?.description ?? '');
    setNote(entry?.note ?? '');
    setPrecision(p);
    setDate(d);
    setMore(p !== 'day' || !!entry?.note);
    setError('');
    setAllCats(false);
    setAdding(false);
    setNewCat('');
    setCatError('');
    setConfirming(false);
    saved.current = false;
  }, [open, entry, defaultDate, prefill]);

  const chosen = category.trim();
  // The first few, always including the one picked; "More..." opens the rest.
  const missing = !!chosen && !categories.some((c) => c.toLowerCase() === chosen.toLowerCase());
  const top = categories.slice(0, TOP_CATEGORIES);
  const shown = [...(missing ? [chosen] : []), ...(allCats ? categories : top)];
  const hidden = categories.length - top.length;
  const isOn = (c: string) => c.toLowerCase() === chosen.toLowerCase();

  const saveNewCat = () => {
    const name = newCat.trim();
    if (!name) { setCatError('Type a name for the category.'); return; }
    if (name.length > 100) { setCatError('Keep it under 100 characters.'); return; }
    const existing = categories.find((c) => c.toLowerCase() === name.toLowerCase());
    setCategory(existing ?? name);
    if (!existing) onSaveCategory(name);
    setAdding(false);
    setNewCat('');
    setCatError('');
  };

  const editing = !!entry;
  const saveLabel = editing ? 'Save changes' : type === 'refund' ? 'Save refund' : 'Save expense';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (saved.current) return;
    const value = Number(amount);
    const when = date.trim();
    if (amount.trim() === '' || !Number.isFinite(value) || value < 0 || value > MAX_AMOUNT) {
      setError('Enter an amount between RM 0.00 and RM 999,999,999.99.');
      return;
    }
    if (!validDate(when)) {
      setError('Choose a valid day, month or four-digit year.');
      return;
    }
    const refused = onSave(
      { id: entry?.id, date: when, amount: round(value) * (type === 'refund' ? -1 : 1), category: category.trim() || 'Other', description: desc.trim(), note: note.trim() },
      editing,
    );
    if (refused) setError(refused);
    else saved.current = true;
  };

  const dateInput =
    precision === 'year' ? (
      <input id="b-date" type="text" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="2026" value={date} onChange={(e) => setDate(e.target.value)} />
    ) : (
      <input id="b-date" type={precision === 'month' ? 'month' : 'date'} value={date} onChange={(e) => setDate(e.target.value)} />
    );

  // In the one-row strip, keep the picked chip in view (e.g. editing an expense with a less-used category).
  useEffect(() => {
    if (!open || allCats) return;
    const row = catRow.current; const on = row?.querySelector<HTMLElement>('button.on');
    if (!row) return;
    row.scrollLeft = 0;
    if (!on) return;
    const r = row.getBoundingClientRect(); const c = on.getBoundingClientRect();
    if (c.left < r.left || c.right > r.right) row.scrollLeft += c.right > r.right ? c.right - r.right + 16 : c.left - r.left - 16;
  }, [open, allCats, category]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <PanelSheet open={open} onClose={onClose} label={editing ? 'Edit expense' : 'Add an expense'}>
      {confirming && entry ? (
        <section className="card panel b-entry">
          <div className="panel-head"><h3>Let this one go?</h3></div>
          <p className="b-confirm-text">
            {deleteEntryMessage(entry.description || entry.category, rm(entry.amount), connected && !sample)}
          </p>
          <div className="b-confirm-actions">
            <button className="b-btn" onClick={() => setConfirming(false)}>Keep it</button>
            <button className="b-btn danger" onClick={() => onDelete(entry)}>Delete expense</button>
          </div>
        </section>
      ) : (
        <form className="card panel b-entry" onSubmit={submit} autoComplete="off" noValidate>
          <div className="panel-head">
            <h3>{editing ? 'A little adjustment' : 'Add an expense'}</h3>
          </div>

          <div className="b-seg" role="group" aria-label="Transaction type">
            {(['expense', 'refund'] as const).map((t) => (
              <button key={t} type="button" className={type === t ? 'on' : ''} aria-pressed={type === t} onClick={() => setType(t)}>
                {t === 'expense' ? 'Expense' : 'Refund'}
              </button>
            ))}
          </div>

          <label className="b-field" htmlFor="b-amount">How much was it?</label>
          <div className="b-amount">
            <span>RM</span>
            <input id="b-amount" type="number" step="0.01" min="0" max={MAX_AMOUNT} inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount in Malaysian Ringgit" />
          </div>

          <label className="b-field" htmlFor="b-desc">What was it for?</label>
          <input id="b-desc" className="b-input" type="text" maxLength={300} placeholder="A coffee, the weekly shop, a little treat..." value={desc} onChange={(e) => setDesc(e.target.value)} />

          <p className="b-field" id="b-cat-label">Category</p>
          <div className={'b-cats' + (allCats ? '' : ' strip')} role="group" aria-labelledby="b-cat-label" ref={catRow}>
            {shown.map((c) => (
              <button key={c} type="button" className={isOn(c) ? 'on' : ''} aria-pressed={isOn(c)} onClick={() => setCategory(c)}>
                <span aria-hidden="true">{categoryStyle(c).icon}</span>
                {displayCategory(c)}
              </button>
            ))}
            {!allCats && hidden > 0 && (
              <button type="button" className="b-cat-more" aria-expanded={false} onClick={() => setAllCats(true)}>More…</button>
            )}
            {allCats && hidden > 0 && (
              <button type="button" className="b-cat-more" aria-expanded={true} onClick={() => setAllCats(false)}>Fewer</button>
            )}
            <button type="button" className="b-cat-add" aria-expanded={adding} onClick={() => { setAdding((a) => !a); setCatError(''); }}>＋ New category</button>
          </div>
          {adding && (
            <div className="b-cat-new">
              <input
                className="b-input" type="text" maxLength={100} placeholder="Name of the new category" aria-label="New category name" autoFocus
                value={newCat} onChange={(e) => setNewCat(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveNewCat(); } }}
              />
              <button type="button" className="b-btn" onClick={saveNewCat}>Save</button>
            </div>
          )}
          {catError && <p className="b-error" role="alert">{catError}</p>}

          <label className="b-field" htmlFor="b-date">Date</label>
          <div className="b-input b-date">{dateInput}</div>

          <button type="button" className="b-more" aria-expanded={more} onClick={() => setMore((m) => !m)}>
            {more ? '− ' : '+ '}A note or a less specific date
          </button>
          {more && (
            <div className="b-more-fields">
              <label className="b-field" htmlFor="b-note">A little note <span>(optional)</span></label>
              <textarea id="b-note" className="b-input" rows={2} maxLength={2000} placeholder="Anything you'd like to remember." value={note} onChange={(e) => setNote(e.target.value)} />
              <label className="b-field" htmlFor="b-precision">How specific is the date?</label>
              <select
                id="b-precision"
                className="b-input"
                value={precision}
                onChange={(e) => {
                  const p = e.target.value as Precision;
                  setDate(convertDate(date || defaultDate, p));
                  setPrecision(p);
                }}
              >
                <option value="day">Exact day</option>
                <option value="month">Month only</option>
                <option value="year">Year only</option>
              </select>
              <p className="b-hint">Older records can keep just a month or year.</p>
            </div>
          )}

          {error && <p className="b-error" role="alert">{error}</p>}

          <div className="b-actions">
            {editing && (
              <button type="button" className="icon-btn b-trash" aria-label="Delete this expense" onClick={() => setConfirming(true)}>
                <span aria-hidden="true">🗑️</span>
              </button>
            )}
            <button type="submit" className="primary">{saveLabel}</button>
          </div>
          <p className="b-hint b-save-note">
            {entrySaveNote(sample, connected)}
          </p>
        </form>
      )}
    </PanelSheet>
  );
}
