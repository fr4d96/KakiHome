import { describe, expect, it } from 'vitest';
import { cleanSettings, hasValue, prefsFromSettings, settingsInPatch, settingsOf } from './settings';
import { emptyPrefs } from './types';

describe('settings helpers', () => {
  it('cleanSettings keeps only well-formed keys', () => {
    expect(cleanSettings({ defaultBudget: 2000, budgets: { '2026-12': 1, bad: 2, '2027-01': null, '2027-02': -5 }, savedCategories: [' Pets ', 3, ''], pinnedJar: 'j' }))
      .toEqual({ defaultBudget: 2000, budgets: { '2026-12': 1, '2027-01': null }, savedCategories: ['Pets'], pinnedJar: 'j' });
    expect(cleanSettings({ defaultBudget: 'x', budgets: [], pinnedJar: 4 })).toEqual({});
    expect(cleanSettings(null)).toEqual({});
    expect(cleanSettings({ defaultBudget: null, pinnedJar: '' })).toEqual({ defaultBudget: null, pinnedJar: null });
  });
  it('maps prefs to settings and back, and a patch to the keys it changes', () => {
    const prefs = { ...emptyPrefs(), defaultBudget: 900, pinnedJar: 'j' };
    const s = settingsOf(prefs);
    expect(s).toEqual({ defaultBudget: 900, budgets: {}, savedCategories: [], pinnedJar: 'j' });
    expect(prefsFromSettings({ pinnedJar: null })).toEqual({ pinnedJar: undefined });
    expect(settingsInPatch({ pinnedJar: undefined, hideAmounts: true })).toEqual({ pinnedJar: null });
    expect(settingsInPatch({ defaultBudget: 5, budgets: { '2026-12': 1 } })).toEqual({ defaultBudget: 5, budgets: { '2026-12': 1 } });
    expect(['defaultBudget', 'budgets', 'savedCategories', 'pinnedJar'].map((k) => hasValue(s, k as 'budgets'))).toEqual([true, false, false, true]);
  });
});
