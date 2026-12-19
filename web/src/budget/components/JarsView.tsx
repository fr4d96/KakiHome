import type { CSSProperties } from 'react';
import '../jars.css';
import { rm, splitMoney } from '../format';
import { relativeDate } from '../lib/dates';
import { balance, biggestBalance, fillLevel, goalReached, lastMove, percent, progress } from '../lib/jars';
import type { Jar } from '../lib/types';
import { JarArt } from './JarArt';

type Props = {
  jars: Jar[];
  /** The jar pinned to the top card, if any. */
  pinned: Jar | null;
  /** The jar that just got money (coins drop into it). */
  drop: { id: string; n: number } | null;
  onOpen: (jar: Jar) => void;
  onNew: () => void;
};

/** A line under a jar: how far it is to the goal. */
export const goalText = (jar: Jar): string => {
  if (!jar.goal) return 'No goal, just saving';
  return goalReached(jar) ? 'Goal reached 🎉' : `${percent(jar)}% of ${rm(jar.goal)}`;
};

/** The Jars page: the pinned jar's progress up top, then every jar drawn as a glass jar that fills up. */
export function JarsView({ jars, pinned, drop, onOpen, onNew }: Props) {
  if (!jars.length) {
    return (
      <section className="b-card jr-empty" aria-label="Savings jars">
        <JarArt color="#22c495" emoji="🪙" fill={0.45} width={132} className="jr-bob" />
        <h2>Your first jar is waiting</h2>
        <p>Save for a trip, a gift or a rainy day. Put money in, spend from it, and watch it fill up.</p>
        <button className="b-btn jr-cta" onClick={onNew}>＋ Create your first jar</button>
      </section>
    );
  }
  const biggest = biggestBalance(jars);
  return (
    <div className="jr-page">
      {pinned && <PinnedCard jar={pinned} biggest={biggest} onOpen={onOpen} />}

      <ul className="jr-grid" aria-label="Your jars">
        {jars.map((j) => {
          const bal = balance(j);
          const done = goalReached(j);
          return (
            <li key={j.id}>
              <button
                className={'jr-card' + (done ? ' done' : '')}
                style={{ '--jar': j.color } as CSSProperties}
                onClick={() => onOpen(j)}
                aria-haspopup="dialog"
                aria-label={`${j.name}, ${rm(bal)}${j.goal ? `, ${goalReached(j) ? 'goal reached' : `${percent(j)} percent of ${rm(j.goal)}`}` : ''}`}
              >
                <JarArt color={j.color} emoji={j.emoji} fill={fillLevel(j, biggest)} width={92} drop={drop?.id === j.id ? drop.n : 0} reached={done} />
                <b className="jr-name">{j.name}</b>
                <b className="jr-bal sensitive">{rm(bal)}</b>
                <small className="jr-goal">{goalText(j)}</small>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The card at the top: one pinned jar's balance, how far it is to the goal and its latest move. Tapping it opens the jar. */
function PinnedCard({ jar, biggest, onOpen }: { jar: Jar; biggest: number; onOpen: (jar: Jar) => void }) {
  const bal = balance(jar);
  const { whole, cents } = splitMoney(bal);
  const last = lastMove(jar);
  const p = progress(jar);
  const done = goalReached(jar);
  return (
    <button className="b-card jr-hero" style={{ '--jar': jar.color } as CSSProperties} onClick={() => onOpen(jar)} aria-haspopup="dialog"
      aria-label={`Pinned jar ${jar.name}, ${rm(bal)}${jar.goal ? `, ${done ? 'goal reached' : `${percent(jar)} percent of ${rm(jar.goal)}`}` : ''}. Open jar.`}>
      <span className="jr-hero-main">
        <span className="b-eyebrow">📌 PINNED · {jar.name.toUpperCase()}</span>
        <span className="b-money sensitive"><span className="b-cur">RM</span>{whole}<span className="b-cents">{cents}</span></span>
        <span className="b-delta">
          <span className="b-badge jr-badge">{goalText(jar)}</span>
          {last && (
            <span className={'b-badge' + (last.amount < 0 ? ' up' : '')}>
              Last {last.amount < 0 ? 'spent' : 'added'} <span className="sensitive">{rm(Math.abs(last.amount))}</span> · {relativeDate(last.date)}
            </span>
          )}
        </span>
      </span>
      <JarArt color={jar.color} emoji={jar.emoji} fill={fillLevel(jar, biggest)} width={64} reached={done} />
      {p !== null && (
        <span className="jr-hero-foot">
          <span className="b-track jr-track" aria-hidden="true"><span className="jr-trackfill" style={{ width: `${Math.round(p * 100)}%`, background: jar.color }} /></span>
          {!done && jar.goal && <small className="jr-togo"><span className="sensitive">{rm(jar.goal - bal)}</span> to go</small>}
        </span>
      )}
    </button>
  );
}
