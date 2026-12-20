import { useState, type CSSProperties } from 'react';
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

/** Where the jars live, and the one button that puts them in the Google Sheet (or checks again). */
function SheetCard({ sheet, count, onSend, onConnect }: { sheet: Props['sheet']; count: number; onSend: Props['onSend']; onConnect: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  if (!sheet) return null;
  const send = async () => {
    setBusy(true);
    setResult(null);
    try { setResult(await onSend()); } finally { setBusy(false); }
  };
  const title = sheet === 'sheet' ? 'Jars live in your Google Sheet' : sheet === 'local' ? 'Jars are on this phone only' : 'Jars are on this phone only';
  const body = sheet === 'sheet'
    ? 'Every jar change goes to the "Jars" and "Jar moves" tabs, so everyone on this Sheet sees the same jars.'
    : sheet === 'local'
      ? `Send ${count === 1 ? 'your jar' : count ? `your ${count} jars` : 'them'} to your Google Sheet so the other phones on it see them too. After that, the Sheet keeps them.`
      : 'Connect your Google Sheet to share jars with the other phones on it.';
  return (
    <section className={'jr-sheet' + (sheet === 'sheet' ? ' on' : '')} aria-label="Jars and your Google Sheet">
      <span className="jr-sheet-ico" aria-hidden="true">{sheet === 'sheet' ? '✅' : '☁️'}</span>
      <div className="jr-sheet-main">
        <b>{title}</b>
        <small>{body}</small>
        {result && <p className={'jr-sheet-msg' + (result.ok ? ' ok' : '')} role="status">{result.text}</p>}
      </div>
      {sheet === 'off'
        ? <button className="jr-sheet-btn" onClick={onConnect}>Connect</button>
        : <button className="jr-sheet-btn" onClick={() => { void send(); }} disabled={busy} aria-busy={busy}>
            {busy ? 'Sending…' : sheet === 'sheet' ? 'Sync now' : 'Send to Google Sheet'}
          </button>}
    </section>
  );
}
