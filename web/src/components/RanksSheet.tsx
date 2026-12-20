import { useRef } from 'react';
import { useSheetDrag } from '../lib/useSheetDrag';
import { RANKS, xpForLevel } from '../lib/game';
import { SheetTop } from './SheetTop';

const ICONS: Record<string, string> = {
  Puddle: '💧',
  Splash: '💦',
  Stream: '🫧',
  River: '🏞️',
  Lake: '🛶',
  Sea: '🐚',
  Ocean: '🌊',
  'Tide Legend': '👑',
};

type Props = { open: boolean; onClose: () => void; level: number; xp: number };

/** The rank ladder, opened by tapping the XP strip: every rank, the level it starts at, and how close the next one is. */
export function RanksSheet({ open, onClose, level, xp }: Props) {
  const sheetRef = useRef<HTMLDivElement>(null);
  useSheetDrag(sheetRef, open, onClose);
  // Index of the rank you hold now: the last one whose start level you've reached.
  const current = RANKS.reduce((at, [l], i) => (level >= l ? i : at), 0);
  return (
    <div className={`sheet-wrap ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet game-sheet" ref={sheetRef} role="dialog" aria-label="Ranks">
        <SheetTop onClose={onClose} />
        <div className="game-sheet-head">
          <h2>🌊 Ranks</h2>
          <span className="coin-pill">Lv {level}</span>
        </div>
        <p className="ach-intro">
          Every drink earns XP. Level up and your rank grows from a puddle to an ocean. You have <b>{xp.toLocaleString()} XP</b> in total.
        </p>
        <ul className="ach-grid rank-list">
          {RANKS.map(([from, rank], i) => {
            const got = i <= current;
            const need = xpForLevel(from);
            return (
              <li key={rank} className={`ach panel ${got ? 'got' : 'locked'} ${i === current ? 'now' : ''}`} aria-current={i === current ? 'true' : undefined}>
                <span className="ach-medal" aria-hidden="true">
                  {ICONS[rank] ?? '💧'}
                </span>
                <div className="ach-body">
                  <p className="ach-title">
                    {rank}
                    {i === current && <small>YOU</small>}
                  </p>
                  <p className="ach-desc">
                    From level {from}
                    {from > 1 && ` · ${need.toLocaleString()} XP`}
                  </p>
                  {i === current + 1 && (
                    <>
                      <div className="ach-bar" aria-hidden="true">
                        <div style={{ width: `${Math.min(100, (xp / need) * 100)}%` }} />
                      </div>
                      <p className="ach-meta">
                        <span>{(need - xp).toLocaleString()} XP to go</span>
                      </p>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
