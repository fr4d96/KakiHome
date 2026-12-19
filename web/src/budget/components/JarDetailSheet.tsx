import type { CSSProperties } from 'react';
import { PanelSheet } from '../../components/PanelSheet';
import { dateLabel } from '../lib/dates';
import { rm } from '../format';
import { balance, biggestBalance, fillLevel, goalReached, groupMoves, percent, progress } from '../lib/jars';
import type { Jar, JarMove } from '../lib/types';
import { JarArt } from './JarArt';
import { goalText } from './JarsView';

type Props = {
  open: boolean;
  onClose: () => void;
  jar: Jar | null;
  /** Every jar, to size a jar that has no goal. */
  jars: Jar[];
  drop: { id: string; n: number } | null;
  onAdd: () => void;
  onSpend: () => void;
  onEdit: () => void;
  /** Whether this jar is the one pinned to the top of the Jars page. */
  pinned: boolean;
  onPin: () => void;
  onMove: (move: JarMove) => void;
};

/** One jar up close: the big jar, its balance, the two big buttons and the history by month. */
export function JarDetailSheet({ open, onClose, jar, jars, drop, onAdd, onSpend, onEdit, pinned, onPin, onMove }: Props) {
  const bal = jar ? balance(jar) : 0;
  const groups = jar ? groupMoves(jar) : [];
  const p = jar ? progress(jar) : null;
  return (
    <PanelSheet open={open} onClose={onClose} label={jar ? `${jar.name} jar` : 'Jar'}>
      {jar && (
        <section className="card panel b-entry jr-detail" style={{ '--jar': jar.color } as CSSProperties}>
          <div className="panel-head">
            <div>
              <p className="b-eyebrow">SAVINGS JAR</p>
              <h3>{jar.name}</h3>
            </div>
            <span className="jr-headbtns">
              <button className={'icon-btn jr-pin' + (pinned ? ' on' : '')} onClick={onPin} aria-pressed={pinned} aria-label={pinned ? `Unpin ${jar.name} from the top` : `Pin ${jar.name} to the top`}><span aria-hidden="true">📌</span></button>
              <button className="icon-btn" onClick={onEdit} aria-label={`Edit ${jar.name}`}><span aria-hidden="true">✎</span></button>
            </span>
          </div>

          <div className="jr-big">
            <JarArt color={jar.color} emoji={jar.emoji} fill={fillLevel(jar, biggestBalance(jars))} width={150} drop={drop?.id === jar.id ? drop.n : 0} reached={goalReached(jar)} />
            <b className="jr-bigbal sensitive">{rm(bal)}</b>
            <span className="jr-goal">{goalText(jar)}</span>
            {p !== null && (
              <div className="b-track jr-track" role="img" aria-label={`${percent(jar)} percent of the goal`}>
                <div className="jr-trackfill" style={{ width: `${Math.round(p * 100)}%`, background: jar.color }} />
              </div>
            )}
            {jar.goal && !goalReached(jar) && <small className="jr-togo"><span className="sensitive">{rm(jar.goal - bal)}</span> to go</small>}
          </div>

          <div className="jr-actions">
            <button className="jr-act add" onClick={onAdd}>＋ Add money</button>
            <button className="jr-act spend" onClick={onSpend} disabled={bal <= 0}>− Spend</button>
          </div>

          <h4 className="jr-histhead">History</h4>
          {groups.length ? groups.map((g) => (
            <div key={g.month} className="jr-month">
              <p className="b-group"><span>{g.label}</span><span className={'sensitive ' + (g.net < 0 ? 'jr-minus' : 'jr-plus')}>{g.net < 0 ? '−' : '+'}{rm(Math.abs(g.net))}</span></p>
              <ul className="b-list">
                {g.items.map(({ move, total }) => (
                  <li key={move.id}>
                    <button className="b-row b-tap" onClick={() => onMove(move)} aria-label={`${move.amount < 0 ? 'Spent' : 'Added'} ${rm(Math.abs(move.amount))} on ${dateLabel(move.date, true)}${move.note ? `, ${move.note}` : ''}. Tap to edit.`}>
                      <span className="b-icon jr-moveico" aria-hidden="true">{move.amount < 0 ? '🛍️' : '🪙'}</span>
                      <span className="b-row-main">
                        <b>{move.note || (move.amount < 0 ? 'Spent' : 'Added')}</b>
                        <small>{dateLabel(move.date)}</small>
                      </span>
                      <span className="b-row-end">
                        <b className={'sensitive ' + (move.amount < 0 ? 'jr-minus' : 'jr-plus')}>{move.amount < 0 ? '−' : '+'}{rm(Math.abs(move.amount))}</b>
                        <small className="sensitive">{rm(total)}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )) : <p className="b-foot">Nothing here yet. Tap Add money to put the first coins in.</p>}
        </section>
      )}
    </PanelSheet>
  );
}
