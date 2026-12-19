import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { PanelSheet } from '../../components/PanelSheet';
import { amountText } from '../lib/plan';
import { JAR_COLORS, JAR_EMOJIS } from '../lib/jars';
import type { Jar } from '../lib/types';
import { MAX_AMOUNT } from '../lib/util';
import { JarArt } from './JarArt';

export type JarInput = { id?: string; name: string; emoji: string; color: string; goal: number | null; start: number };

type Props = {
  open: boolean;
  onClose: () => void;
  /** The jar being edited, or null to make a new one. */
  jar: Jar | null;
  sample: boolean;
  onSave: (input: JarInput, wasEdit: boolean) => string | void;
  onDelete: (jar: Jar) => void;
};

/** Make or edit a jar: a name, an emoji, a colour, an optional goal and (for a new jar) a starting amount. */
export function JarSheet({ open, onClose, jar, sample, onSave, onDelete }: Props) {
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState(JAR_EMOJIS[0]);
  const [color, setColor] = useState(JAR_COLORS[0].color);
  const [goal, setGoal] = useState('');
  const [start, setStart] = useState('');
  const [error, setError] = useState('');
  const saved = useRef(false);

  useEffect(() => {
    if (!open) return;
    setName(jar?.name ?? '');
    setEmoji(jar?.emoji ?? JAR_EMOJIS[0]);
    setColor(jar?.color ?? JAR_COLORS[0].color);
    setGoal(jar?.goal ? amountText(jar.goal) : '');
    setStart('');
    setError('');
    saved.current = false;
  }, [open, jar]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (saved.current) return;
    const goalN = goal.trim() === '' ? null : Number(goal);
    const startN = start.trim() === '' ? 0 : Number(start);
    if (!name.trim()) { setError('Give your jar a name, like Bali trip.'); return; }
    if (goalN !== null && (!Number.isFinite(goalN) || goalN <= 0 || goalN > MAX_AMOUNT)) { setError('A goal must be more than zero, or left empty.'); return; }
    if (!Number.isFinite(startN) || startN < 0 || startN > MAX_AMOUNT) { setError('The starting amount must be zero or more.'); return; }
    const refused = onSave({ id: jar?.id, name: name.trim(), emoji, color, goal: goalN, start: startN }, !!jar);
    if (refused) setError(refused);
    else saved.current = true;
  };

  const previewGoal = goal.trim() === '' ? 0 : Number(goal);
  const previewStart = start.trim() === '' ? 0 : Number(start);
  const preview = jar ? 0.5 : previewGoal > 0 && previewStart > 0 ? Math.min(1, previewStart / previewGoal) : previewStart > 0 ? 0.3 : 0;

  return (
    <PanelSheet open={open} onClose={onClose} label={jar ? 'Edit jar' : 'New jar'}>
      <form className="card panel b-entry" onSubmit={submit} autoComplete="off" noValidate>
        <div className="panel-head">
          <div>
            <p className="b-eyebrow">{jar ? 'MAKE IT YOURS' : 'A NEW HOME FOR SAVINGS'}</p>
            <h3>{jar ? 'Edit jar' : 'New jar'}</h3>
          </div>
          <JarArt color={color} emoji={emoji} fill={preview} width={64} />
        </div>

        <label className="b-field" htmlFor="b-jar-name">Name</label>
        <input id="b-jar-name" className="b-input" type="text" maxLength={40} placeholder="Bali trip, New laptop, Rainy day..." value={name} onChange={(e) => setName(e.target.value)} />

        <p className="b-field" id="b-jar-emoji">Pick an icon</p>
        <div className="jr-emojis" role="group" aria-labelledby="b-jar-emoji">
          {JAR_EMOJIS.map((em) => (
            <button key={em} type="button" className={em === emoji ? 'on' : ''} aria-pressed={em === emoji} aria-label={`Icon ${em}`} onClick={() => setEmoji(em)}>
              <span aria-hidden="true">{em}</span>
            </button>
          ))}
        </div>

        <p className="b-field" id="b-jar-color">Colour</p>
        <div className="jr-swatches" role="group" aria-labelledby="b-jar-color">
          {JAR_COLORS.map((c) => (
            <button key={c.color} type="button" className={c.color === color ? 'on' : ''} style={{ '--sw': c.color } as CSSProperties} aria-pressed={c.color === color} aria-label={c.name} onClick={() => setColor(c.color)}>
              <span aria-hidden="true">{c.color === color ? '✓' : ''}</span>
            </button>
          ))}
        </div>

        <label className="b-field" htmlFor="b-jar-goal">GOAL <span>(optional)</span></label>
        <div className="b-amount">
          <span>RM</span>
          <input id="b-jar-goal" type="number" step="0.01" min="0" max={MAX_AMOUNT} inputMode="decimal" placeholder="0.00" value={goal} onChange={(e) => setGoal(e.target.value)} aria-label="Savings goal in Malaysian Ringgit, optional" />
        </div>

        {!jar && (
          <>
            <label className="b-field" htmlFor="b-jar-start">ALREADY IN IT <span>(optional)</span></label>
            <div className="b-amount">
              <span>RM</span>
              <input id="b-jar-start" type="number" step="0.01" min="0" max={MAX_AMOUNT} inputMode="decimal" placeholder="0.00" value={start} onChange={(e) => setStart(e.target.value)} aria-label="Starting amount in Malaysian Ringgit, optional" />
            </div>
          </>
        )}

        <p className="b-hint">Jars are for your own tracking. Money moved in or out is never counted as an expense.</p>
        {error && <p className="b-error" role="alert">{error}</p>}

        <div className="b-actions">
          <button type="submit" className="primary">{jar ? 'Save changes' : 'Create jar'}</button>
          {jar && <button type="button" className="icon-btn b-trash" onClick={() => onDelete(jar)} aria-label={`Delete ${jar.name}`}><span aria-hidden="true">🗑️</span></button>}
        </div>
        {sample && <p className="b-hint b-save-note">Sample mode. Your real data is untouched.</p>}
      </form>
    </PanelSheet>
  );
}
