import { loadBudgetState } from './lib/store';
import { monthKeyOf } from './lib/dates';
import { monthTotal } from './lib/totals';
import { rm } from './format';
import { STORAGE_KEY } from './lib/types';
import { coinsEarned } from './lib/game';

/** One line for the title menu ("RM 1,284.50 this month"), read straight from saved data. Never throws. */
export function budgetSummary(now: Date = new Date()): string {
  try {
    const s = loadBudgetState();
    if (s.dataBlocked) return 'Needs attention';
    let stored = false;
    try { stored = localStorage.getItem(STORAGE_KEY) !== null; } catch { /* blocked */ }
    if (!stored && !s.prefs.started) return 'Sample data';
    return `${rm(monthTotal(s.data.entries, monthKeyOf(now)))} this month`;
  } catch {
    return '';
  }
}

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
