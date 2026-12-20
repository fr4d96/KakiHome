import { useRef } from 'react';
import { useSheetDrag } from '../lib/useSheetDrag';
import { LEVEL_COINS, QUEST_COINS, type Badge } from '../lib/achievements';
import { Coin } from './ShopSheet';
import { SheetTop } from './SheetTop';

type Props = { open: boolean; onClose: () => void; badges: Badge[]; coins: number };

/** The trophy case: unlocked badges shine first, locked ones are greyed out with their progress. */
export function AchievementsSheet({ open, onClose, badges, coins }: Props) {
  const sheetRef = useRef<HTMLDivElement>(null);
  useSheetDrag(sheetRef, open, onClose);
  const got = badges.filter((b) => b.unlocked).length;
  // Unlocked first, then the closest to unlocking.
  const sorted = [...badges].sort((a, b) => Number(b.unlocked) - Number(a.unlocked) || b.have / b.target - a.have / a.target);
  return (
    <div className={`sheet-wrap ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet game-sheet" ref={sheetRef} role="dialog" aria-label="Achievements">
        <SheetTop onClose={onClose} />
        <div className="game-sheet-head">
          <h2>🏆 Achievements</h2>
          <span className="coin-pill">
            {got}/{badges.length}
          </span>
        </div>
        <p className="ach-intro">
          Badges only count healthy days: hitting your goal without getting stuffed. Each one pays out <Coin small />, plus {QUEST_COINS} per quest
          and {LEVEL_COINS} per level. You have <b>{coins.toLocaleString()}</b> to spend.
        </p>
        <ul className="ach-grid">
          {sorted.map((b) => (
            <li key={b.id} className={`ach panel ${b.unlocked ? 'got' : 'locked'}`}>
              <span className="ach-medal" aria-hidden="true">
                {b.icon}
              </span>
              <div className="ach-body">
                <p className="ach-title">{b.title}</p>
                <p className="ach-desc">{b.desc}</p>
                <div className="ach-bar" aria-hidden="true">
                  <div style={{ width: `${(b.have / b.target) * 100}%` }} />
                </div>
                <p className="ach-meta">
                  <span>{b.unlocked ? 'Unlocked ✓' : b.progress}</span>
                  <span className="ach-coins">
                    +{b.coins} <Coin small />
                  </span>
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
