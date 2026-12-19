import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PanelSheet } from '../../components/PanelSheet';
import { rm } from '../format';
import { balance, moveAmountError } from '../lib/jars';
import { amountText } from '../lib/plan';
import { validDate } from '../lib/dates';
import type { Jar, JarMove } from '../lib/types';
import { MAX_AMOUNT } from '../lib/util';

export type MoveKind = 'add' | 'spend';
export type MoveInput = { id?: string; kind: MoveKind; amount: number; date: string; note: string };

type Props = {
  open: boolean;
  onClose: () => void;
  jar: Jar | null;
  /** The move being edited, or null for a new one. */
  move: JarMove | null;
  /** Which tab a new move starts on. */
  kind: MoveKind;
  /** Today, YYYY-MM-DD. */
  today: string;
  sample: boolean;
  /** Returns an error text when the move was refused. */
  onSave: (input: MoveInput) => string | void;
  onDelete: (move: JarMove) => string | void;
};

const QUICK = [10, 50, 100, 500];

/** Add money to a jar, spend from it, or edit one of those moves. */
export function JarMoveSheet({ open, onClose, jar, move, kind: startKind, today, sample, onSave, onDelete }: Props) {
  const [kind, setKind] = useState<MoveKind>('add');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const saved = useRef(false);

  useEffect(() => {
    if (!open) return;
    setKind(move ? (move.amount < 0 ? 'spend' : 'add') : startKind);
    setAmount(move ? amountText(move.amount) : '');
    setDate(move?.date ?? today);
    setNote(move?.note ?? '');
    setError('');
    saved.current = false;
  }, [open, move, startKind, today]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (saved.current) return;
    const bad = moveAmountError(amount);
    if (bad) { setError(bad); return; }
    if (Number(amount) > MAX_AMOUNT) { setError('That amount is too large.'); return; }
    if (!validDate(date) || date.length !== 10) { setError('Pick a date.'); return; }
    const refused = onSave({ id: move?.id, kind, amount: Number(amount), date, note: note.trim() });
    if (refused) setError(refused);
    else saved.current = true;
  };

  const spend = kind === 'spend';
  const left = jar ? balance(jar) : 0;
  return (
    <PanelSheet open={open} onClose={onClose} label={move ? 'Edit jar move' : spend ? 'Spend from jar' : 'Add money to jar'}>
      <form className="card panel b-entry" onSubmit={submit} autoComplete="off" noValidate>
        <div className="panel-head">
          <div>
            <p className="b-eyebrow">{jar ? `${jar.emoji} ${jar.name.toUpperCase()}` : 'JAR'}</p>
            <h3>{move ? 'Edit move' : spend ? 'Spend from jar' : 'Add money'}</h3>
          </div>
        </div>

        <div className="b-seg" role="group" aria-label="Kind of move">
          <button type="button" className={spend ? '' : 'on'} aria-pressed={!spend} onClick={() => setKind('add')}>＋ Add money</button>
          <button type="button" className={spend ? 'on' : ''} aria-pressed={spend} onClick={() => setKind('spend')}>− Spend</button>
        </div>

        <label className="b-field" htmlFor="b-jm-amount">AMOUNT</label>
        <div className="b-amount">
          <span>RM</span>
          <input id="b-jm-amount" type="number" step="0.01" min="0" max={MAX_AMOUNT} inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={spend ? 'Amount to spend in Malaysian Ringgit' : 'Amount to add in Malaysian Ringgit'} />
        </div>
        <div className="b-quick">
          {QUICK.map((q) => <button key={q} type="button" onClick={() => setAmount(String(q))}>{q}</button>)}
          {spend && !move && left > 0 && <button type="button" onClick={() => setAmount(amountText(left))}>All</button>}
        </div>
        {spend && jar && <p className="b-hint">In the jar now: <b className="sensitive">{rm(left)}</b></p>}

        <label className="b-field" htmlFor="b-jm-date">Date</label>
        <div className="b-input b-date"><input id="b-jm-date" type="date" value={date} max="9999-12-31" onChange={(e) => setDate(e.target.value)} /></div>

        <label className="b-field" htmlFor="b-jm-note">Note <span>(optional)</span></label>
        <input id="b-jm-note" className="b-input" type="text" maxLength={120} placeholder={spend ? 'What was it for?' : 'Salary, a gift, spare change...'} value={note} onChange={(e) => setNote(e.target.value)} />

        {error && <p className="b-error" role="alert">{error}</p>}

        <div className="b-actions">
          <button type="submit" className="primary">{move ? 'Save changes' : spend ? 'Spend from jar' : 'Add to jar'}</button>
          {move && (
            <button type="button" className="icon-btn b-trash" aria-label="Delete this move" onClick={() => { const bad = onDelete(move); if (bad) setError(bad); }}>
              <span aria-hidden="true">🗑️</span>
            </button>
          )}
        </div>
        {sample && <p className="b-hint b-save-note">Sample mode. Your real data is untouched.</p>}
      </form>
    </PanelSheet>
  );
}
