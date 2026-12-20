import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import App from './App';
import HomeChooser from './components/HomeChooser';
import { UpdatePrompt } from './components/UpdatePrompt';
import { activeHome, isFirstRun, setLast, useHome, type HomeName } from './lib/home';
import { dayKey, inUnit, parseState, readSaved, totalFor, unitLabel } from './lib/store';

// KakiBudget is its own chunk: the water screen's bundle does not grow. If that chunk can't be downloaded (opened
// offline before it was ever cached), show the offline screen rather than a blank page.
const BudgetHome = lazy(() =>
  import('./budget/BudgetHome').catch(() => {
    location.replace('/offline.html');
    return new Promise<never>(() => {}); // keep the loading screen up while the page changes
  }),
);

const BUDGET_THEME = '#0f6e56';
/** KakiMizu's colour, as in index.html and the manifest. index.html may already have switched the tag to green. */
const WATER_THEME = '#3346d3';

/** "1,250 / 2,000 ml" for the title menu while the budget home is showing. */
function waterSummary(): string {
  try {
    const st = parseState(readSaved());
    if (!st) return '';
    const s = st.settings;
    const goal = inUnit(s.goal, s);
    return `${inUnit(totalFor(st, dayKey()), s).toLocaleString()} / ${goal.toLocaleString()} ${unitLabel(goal, s)}`;
  } catch {
    return '';
  }
}

/**
 * Picks which home is on screen. Only one is mounted at a time: the water App unmounts while on budget (phone stays
 * cool) and loads its state fresh from storage when it comes back. Its celebration code compares against the XP it
 * had at mount, so coming back replays nothing.
 */
export default function Shell() {
  return (
    <>
      <Homes />
      <UpdatePrompt />
    </>
  );
}

function Homes() {
  const home = useHome();
  const view: HomeName = activeHome(home);
  const [swapped, setSwapped] = useState(false);
  // Decided once, at startup, before App can write `mizu.v1`. A pay deep link skips the chooser.
  const [firstRun, setFirstRun] = useState(() => isFirstRun() && !/^#\/?(budget\/)?pay$/.test(location.hash));
  const [budgetSummary, setBudgetSummary] = useState('');
  const [budgetCoins, setBudgetCoins] = useState(0);

  // Page colours: a green page and status bar on the budget home, restored on water.
  useEffect(() => {
    const root = document.documentElement;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (view === 'budget') {
      root.dataset.home = 'budget';
      if (meta) meta.content = BUDGET_THEME;
    } else {
      delete root.dataset.home;
      if (meta) meta.content = WATER_THEME;
    }
  }, [view]);

  // The water title menu shows this month's spending. Read through a small module so the budget code stays out of the water bundle.
  useEffect(() => {
    if (view !== 'mizu') return;
    let alive = true;
    void import('./budget/summary').then((m) => {
      if (!alive) return;
      setBudgetSummary(m.budgetSummary());
      setBudgetCoins(m.budgetCoins()); // KakiBudget's coins join the shop wallet
    });
    return () => {
      alive = false;
    };
  }, [view]);

  // `#budget/pay` (or the old KakiBudget `#pay`): open the budget home. It opens the Pay sheet itself.
  useEffect(() => {
    const onHash = () => {
      if (/^#\/?(budget\/)?pay$/.test(location.hash)) setLast('budget');
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const pick = useCallback((h: HomeName) => {
    setSwapped(true);
    setLast(h);
  }, []);

  if (firstRun) {
    return (
      <HomeChooser
        onPick={(h) => {
          pick(h);
          setFirstRun(false);
        }}
      />
    );
  }
  if (view === 'budget') {
    return (
      <Suspense fallback={<div className="home-boot" />}>
        <BudgetHome onPick={pick} swapped={swapped} waterSummary={waterSummary()} />
      </Suspense>
    );
  }
  return <App titleMenu={{ budgetSummary, onPick: pick, swapped }} budgetCoins={budgetCoins} />;
}
