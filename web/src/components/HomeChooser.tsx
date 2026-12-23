import type { HomeName } from '../lib/home';
import '../home-chooser.css';

type Props = { onPick: (home: HomeName) => void };

/** First launch only: pick which home to open first. Choosing saves it as the last home, which ends first run. */
export default function HomeChooser({ onPick }: Props) {
  return (
    <main className="chooser">
      <div className="chooser-word" aria-hidden="true">
        <span>Kaki</span>
        <span className="care">Home</span>
      </div>
      <h1 className="chooser-h">Where to first?</h1>
      <div className="chooser-cards">
        <button className="chooser-card water" onClick={() => onPick('mizu')}>
          <span className="chooser-emoji" aria-hidden="true">💧</span>
          <span className="chooser-text">
            <b>KakiMizu</b>
            <small>Drink enough water with Mizu, your sea-dragon buddy.</small>
          </span>
        </button>
        <button className="chooser-card money" onClick={() => onPick('budget')}>
          <span className="chooser-emoji" aria-hidden="true">💰</span>
          <span className="chooser-text">
            <b>KakiBudget</b>
            <small>Keep track of what you spend each month.</small>
          </span>
        </button>
      </div>
      <p className="chooser-note">You can switch any time: tap Mizu or Budget at the top.</p>
    </main>
  );
}
