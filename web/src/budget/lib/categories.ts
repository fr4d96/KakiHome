import { DEFAULT_CATEGORIES, EXTRA_CATEGORIES, type Entry } from './types';

const key = (name: string): string => name.trim().toLowerCase();

/** Everyday categories first when use is tied (e.g. a new user with no expenses yet). */
const STARTER = ['Grocery', 'Food ordering', 'Transport', '家用', 'Electricity', 'Water', 'Internet (Unifi)', 'Phone (Hotlink)', 'Medical', 'Shopping'].map(key);
const starterRank = (name: string): number => { const i = STARTER.indexOf(key(name)); return i < 0 ? STARTER.length : i; };

/**
 * Every category the picker offers: the built-in ones, the extras, the user's saved ones and any already used.
 * De-duplicated ignoring case (the first spelling wins), most-used first (by number of entries), then everyday ones, then A to Z.
 */
export function pickableCategories(entries: Entry[], prefs: { savedCategories?: string[] }): string[] {
  const counts = new Map<string, number>();
  for (const e of entries) {
    const k = key(e.category);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const seen = new Set<string>();
  const names: string[] = [];
  for (const raw of [...DEFAULT_CATEGORIES, ...EXTRA_CATEGORIES, ...(prefs.savedCategories ?? []), ...entries.map((e) => e.category)]) {
    const name = raw.trim();
    if (!name || seen.has(key(name))) continue;
    seen.add(key(name));
    names.push(name);
  }
  return names.sort((a, b) => (counts.get(key(b)) ?? 0) - (counts.get(key(a)) ?? 0) || starterRank(a) - starterRank(b) || a.localeCompare(b));
}

/** Whether a name is one of the built-in categories (these cannot be removed). */
export function isBuiltInCategory(name: string): boolean {
  return [...DEFAULT_CATEGORIES, ...EXTRA_CATEGORIES].some((c) => key(c) === key(name));
}

/** The saved list with `name` added (trimmed; ignored when empty, too long or already there ignoring case). */
export function addSavedCategory(list: string[], name: string): string[] {
  const n = name.trim();
  if (!n || n.length > 100 || list.some((c) => key(c) === key(n))) return list;
  return [...list, n].slice(-200);
}

/** The saved list without `name` (ignoring case). Past expenses keep their category. */
export function removeSavedCategory(list: string[], name: string): string[] {
  return list.filter((c) => key(c) !== key(name));
}

/** Whether saving an expense with this category should add it to the saved list (a new name nobody offers yet). */
export function isNewCategory(entries: Entry[], prefs: { savedCategories?: string[] }, name: string): boolean {
  const n = key(name);
  return !!n && !pickableCategories(entries, prefs).some((c) => key(c) === n);
}
