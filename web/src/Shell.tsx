import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import App from './App';
import HomeChooser from './components/HomeChooser';
import { UpdatePrompt } from './components/UpdatePrompt';
import { activeHome, isFirstRun, setLast, useHome, type HomeName } from './lib/home';
import { canTransition, runSwitch, switchStyle } from './lib/switchHome';

// KakiBudget is its own chunk: the water screen's bundle does not grow. It is fetched quietly once the water home has
// settled, and kept here rather than in React.lazy, which shows its empty fallback for a moment even when it is loaded.
type BudgetModule = typeof import('./budget/BudgetHome');
type SummaryModule = typeof import('./budget/summary');
let BudgetHome: BudgetModule['default'] | null = null;
let summary: SummaryModule | null = null;

const loadBudget = async (): Promise<void> => {
  BudgetHome ??= (await import('./budget/BudgetHome')).default;
};
const loadSummary = async (): Promise<SummaryModule> => (summary ??= await import('./budget/summary'));

/** If the chunk can't be downloaded (offline before it was ever cached), show the offline screen, not a blank page. */
const goOffline = () => location.replace('/offline.html');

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
  // Decided once, at startup, before App can write `mizu.v1`. A pay deep link skips the chooser.
  const [firstRun, setFirstRun] = useState(() => isFirstRun() && !/^#\/?(budget\/)?pay$/.test(location.hash));
  const [budgetCoins, setBudgetCoins] = useState(0);

  const [budgetReady, setBudgetReady] = useState(BudgetHome !== null);
  const switching = useRef(false);

  // On the budget home its code is needed now; on water it is fetched ahead, so the first switch is instant too.
  useEffect(() => {
    if (budgetReady) return;
    let alive = true;
    const load = () => loadBudget().then(() => { if (alive) setBudgetReady(true); });
    if (view === 'budget') {
      void load().catch(goOffline);
      return () => { alive = false; };
    }
    const t = setTimeout(() => void load().catch(() => {}), 1500); // failing here is fine: the switch tries again
    return () => { alive = false; clearTimeout(t); };
  }, [view, budgetReady]);

  // Page colours: a green page on the budget home, restored on water. The status bar follows (#bar-tint, index.html).
  // A layout effect: the colour must be right before the switch animation takes its picture of the new home.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (view === 'budget') {
      root.dataset.home = 'budget';
    } else {
      delete root.dataset.home;
    }
    const bar = getComputedStyle(root).getPropertyValue('--bar').trim();
    if (bar) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar);
  }, [view]);

  // Coins earned in KakiBudget. Read through a small module so the budget code stays out of the water bundle.
  useEffect(() => {
    let alive = true;
    void loadSummary().then((m) => {
      if (!alive) return;
      setBudgetCoins(m.budgetCoins()); // KakiBudget's coins join the shop wallet
    }).catch(() => {});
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

  const pick = useCallback(async (h: HomeName) => {
    if (switching.current) return;
    switching.current = true;
    try {
      if (h === 'budget') {
        try { await loadBudget(); } catch { goOffline(); return; }
      }
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches || !!summary?.budgetCalm();
      const style = switchStyle({ supported: canTransition(), calm });
      await runSwitch(h, style, () => {
        setBudgetReady(BudgetHome !== null);
        if (h === 'mizu' && summary) setBudgetCoins(summary.budgetCoins()); // coins just earned, before the water home shows
        setFirstRun(false);
        setLast(h);
      });
    } finally {
      switching.current = false;
    }
  }, []);

  if (firstRun) {
    return (
      <HomeChooser
        onPick={pick}
      />
    );
  }
  if (view === 'budget') {
    if (!BudgetHome) return <div className="home-boot" />;
    return <BudgetHome onPick={pick} />;
  }
  return <App onPickHome={pick} budgetCoins={budgetCoins} />;
}
