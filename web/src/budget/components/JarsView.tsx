import { useState, type CSSProperties } from 'react';
import '../jars.css';
import { rm, splitMoney } from '../format';
import { balance, biggestBalance, fillLevel, goalReached, percent, progress, totalSpent } from '../lib/jars';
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
  /** Where jars are kept: 'off' = no Sheet connected, 'local' = connected but not in the Sheet yet, 'sheet' = synced. null in sample mode. */
  sheet: 'off' | 'local' | 'sheet' | null;
  onSend: () => Promise<{ ok: boolean; text: string }>;
  onConnect: () => void;
};

/** A line under a jar: how far it is to the goal. */
export const goalText = (jar: Jar): string => {
  if (!jar.goal) return 'No goal, just saving';
  return goalReached(jar) ? 'Goal reached 🎉' : `${percent(jar)}% of ${rm(jar.goal)}`;
};

/** The Jars page: the pinned jar's progress up top, then every jar drawn as a glass jar that fills up. */
export function JarsView({ jars, pinned, drop, onOpen, onNew, sheet, onSend, onConnect }: Props) {
  if (!jars.length) {
    return (
      <section className="b-card jr-empty" aria-label="Savings jars">
        <JarArt color="#22c495" emoji="🪙" fill={0.45} width={132} className="jr-bob" />
        <h2>Your first jar is waiting</h2>
        <p>Save for a trip, a gift or a rainy day. Put money in, spend from it, and watch it fill up.</p>
        <button className="b-btn jr-cta" onClick={onNew}>＋ Create your first jar</button>
        <SheetCard sheet={sheet} count={0} onSend={onSend} onConnect={onConnect} />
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

      <SheetCard sheet={sheet} count={jars.length} onSend={onSend} onConnect={onConnect} />
    </div>
  );
}

/** The card at the top: one pinned jar's balance, how far it is to the goal and the total spent from it. Tapping it opens the jar. */
function PinnedCard({ jar, biggest, onOpen }: { jar: Jar; biggest: number; onOpen: (jar: Jar) => void }) {
  const bal = balance(jar);
  const { whole, cents } = splitMoney(bal);
  const spent = totalSpent(jar);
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
          <span className={'b-badge' + (spent > 0 ? ' up' : '')}>Total spent <span className="sensitive">{rm(spent)}</span></span>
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

/** Shown until the jars are in the Google Sheet: says they are on this phone only, with the one button that sends them. */
function SheetCard({ sheet, count, onSend, onConnect }: { sheet: Props['sheet']; count: number; onSend: Props['onSend']; onConnect: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Sending can mark the jars as synced before its last check: stay up until that is done, and when it failed.
  if (!sheet || (sheet === 'sheet' && !busy && !error)) return null;
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await onSend();
      if (!r.ok) setError(r.text);
    } finally { setBusy(false); }
  };
  const body = sheet === 'off'
    ? 'Connect your Google Sheet to share jars with the other phones on it.'
    : `Send ${count === 1 ? 'your jar' : count ? `your ${count} jars` : 'them'} to your Google Sheet so the other phones on it see them too. After that, the Sheet keeps them.`;
  return (
    <section className="jr-sheet" aria-label="Jars and your Google Sheet">
      <span className="jr-sheet-ico" aria-hidden="true">☁️</span>
      <div className="jr-sheet-main">
        <b>Jars are on this phone only</b>
        <small>{body}</small>
        {error && <p className="jr-sheet-msg" role="status">{error}</p>}
      </div>
      {sheet === 'off'
        ? <button className="jr-sheet-btn" onClick={onConnect}>Connect</button>
        : <button className="jr-sheet-btn" onClick={() => { void send(); }} disabled={busy} aria-busy={busy}>
            {busy ? 'Sending…' : 'Send to Google Sheet'}
          </button>}
    </section>
  );
}
