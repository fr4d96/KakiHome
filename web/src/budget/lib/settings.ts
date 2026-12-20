import type { Prefs } from './types';

/**
 * The preferences that live in the Google Sheet (its "Settings" tab), so every phone shares them: the monthly limits,
 * the categories the user saved and the pinned jar. Everything else in `Prefs` stays on the device.
 * `null` means "none" (no default limit, nothing pinned).
 */
export type Settings = {
  defaultBudget: number | null;
  budgets: Record<string, number | null>;
  savedCategories: string[];
  pinnedJar: string | null;
};

export const SETTING_KEYS: (keyof Settings)[] = ['defaultBudget', 'budgets', 'savedCategories', 'pinnedJar'];
const MAX_AMOUNT = 999999999.99;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const money = (v: unknown): v is number => typeof v === 'number' && isFinite(v) && v >= 0 && v <= MAX_AMOUNT;

/** What the Sheet sent, kept only where it is well formed (a bad key is left out, not repaired). */
export function cleanSettings(raw: unknown): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (!isObj(raw)) return out;
  if (raw.defaultBudget === null || money(raw.defaultBudget)) out.defaultBudget = raw.defaultBudget;
  if (isObj(raw.budgets)) {
    const budgets: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(raw.budgets)) if (/^\d{4}-\d{2}$/.test(k) && (v === null || money(v))) budgets[k] = v;
    out.budgets = budgets;
  }
  if (Array.isArray(raw.savedCategories)) {
    out.savedCategories = raw.savedCategories.filter((c): c is string => typeof c === 'string' && c.trim() !== '').map((c) => c.trim().slice(0, 100));
  }
  if (raw.pinnedJar === null || typeof raw.pinnedJar === 'string') out.pinnedJar = raw.pinnedJar === '' ? null : raw.pinnedJar;
  return out;
}

/** This device's values for the four settings (what the Sheet would hold). */
export function settingsOf(prefs: Prefs): Settings {
  return {
    defaultBudget: typeof prefs.defaultBudget === 'number' ? prefs.defaultBudget : null,
    budgets: prefs.budgets ?? {},
    savedCategories: prefs.savedCategories ?? [],
    pinnedJar: prefs.pinnedJar ?? null,
  };
}

/** Only the settings a prefs patch changes, in the shape the Sheet takes. */
export function settingsInPatch(patch: Partial<Prefs>): Partial<Settings> {
  const out: Partial<Settings> = {};
  if ('defaultBudget' in patch) out.defaultBudget = typeof patch.defaultBudget === 'number' ? patch.defaultBudget : null;
  if ('budgets' in patch) out.budgets = patch.budgets ?? {};
  if ('savedCategories' in patch) out.savedCategories = patch.savedCategories ?? [];
  if ('pinnedJar' in patch) out.pinnedJar = patch.pinnedJar ?? null;
  return out;
}

/** The prefs patch that makes this device match some settings from the Sheet. */
export function prefsFromSettings(s: Partial<Settings>): Partial<Prefs> {
  const out: Partial<Prefs> = {};
  if ('defaultBudget' in s) out.defaultBudget = s.defaultBudget ?? null;
  if ('budgets' in s) out.budgets = s.budgets ?? {};
  if ('savedCategories' in s) out.savedCategories = s.savedCategories ?? [];
  if ('pinnedJar' in s) out.pinnedJar = s.pinnedJar ?? undefined;
  return out;
}

/** Does this device hold a value worth uploading for the key (an empty limit list or no pin is just "nothing")? */
export function hasValue(s: Settings, key: keyof Settings): boolean {
  switch (key) {
    case 'defaultBudget': return s.defaultBudget !== null;
    case 'budgets': return Object.keys(s.budgets).length > 0;
    case 'savedCategories': return s.savedCategories.length > 0;
    default: return s.pinnedJar !== null;
  }
}
