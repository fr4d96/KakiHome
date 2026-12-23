import { loadBudgetState } from './lib/store';
import { coinsEarned } from './lib/game';

/** KakiBudget's Animations switch is off: the change of home keeps still too. Never throws. */
export function budgetCalm(): boolean {
  try { return !!loadBudgetState().prefs.reduceMotion; } catch { return false; }
}

/** Coins KakiBudget has earned from real saved data (never the sample), for the shared wallet. Never throws. */
export function budgetCoins(now: Date = new Date()): number {
  try {
    const s = loadBudgetState();
    if (s.dataBlocked) return 0;
    return coinsEarned(s.data.entries, s.prefs, now);
  } catch {
    return 0;
  }
}
