import type { HomeName } from '../lib/home';
import '../home-switch.css';

type Props = {
  /** The home on screen now. */
  current: HomeName;
  onPick?: (home: HomeName) => void;
};

const HOMES: { id: HomeName; icon: string; word: string }[] = [
  { id: 'mizu', icon: '💧', word: 'Mizu' },
  { id: 'budget', icon: '💰', word: 'Budget' },
];

/**
 * The switch at the top left of both homes: Mizu | Budget, always in view, one tap to change. It is the same size and in
 * the same spot on both, so while the homes slide past only its thumb moves (home-switch.css names the parts for that).
 */
export function HomeSwitch({ current, onPick }: Props) {
  return (
    <>
      <h1 className="hs-title">{current === 'budget' ? 'KakiBudget' : 'KakiMizu'}</h1>
      <div className="hs" role="group" aria-label="Switch home" data-on={current}>
        <span className="hs-thumb" aria-hidden="true" />
        {HOMES.map((h) => (
          <button
            key={h.id}
            type="button"
            className={`hs-opt hs-${h.id}${h.id === current ? ' on' : ''}`}
            aria-label={`Kaki${h.word}`}
            aria-pressed={h.id === current}
            onClick={() => h.id !== current && onPick?.(h.id)}
          >
            <span className="hs-icon" aria-hidden="true">{h.icon}</span>
            {h.word}
          </button>
        ))}
      </div>
    </>
  );
}
