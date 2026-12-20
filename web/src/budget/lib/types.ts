/** Data shapes shared with KakiBudget (app.js) so its backups and the Google Sheet keep working. */

/** One spending record. `amount` is signed: a negative amount is a refund. `date` is YYYY-MM-DD, YYYY-MM or YYYY. */
export type Entry = {
  id: string;
  date: string;
  amount: number;
  category: string;
  description: string;
  note: string;
};

/** Funds received (all-time, not tied to a month). */
export type Fund = { id: string; description: string; amount: number };

/** A bill paid every month. `dueDay` is 1-31, or null when there is no fixed day. Paid status lives in entries (see fixed.ts). */
export type FixedCost = {
  id: string; name: string;
  /** The monthly amount. When `varies`, only the usual amount (an estimate; 0 = not known). */
  amount: number;
  category: string; dueDay: number | null;
  /** The bill changes every month (e.g. electricity): its amount is asked for when it is ticked off. */
  varies?: boolean;
};

/** One move in a savings jar. `amount` is signed: positive = money added, negative = spent from the jar. `date` is YYYY-MM-DD. */
export type JarMove = { id: string; date: string; amount: number; note: string };

/** A savings jar: a pot of money with an optional goal. Its balance is the sum of its moves; moves are never expenses. */
export type Jar = {
  id: string; name: string; emoji: string;
  /** A #rrggbb colour for the liquid. */
  color: string;
  goal: number | null;
  /** YYYY-MM-DD the jar was made. */
  created: string;
  moves: JarMove[];
};

/** What `house-spending-tracker.v1` holds. */
export type BudgetRecords = { entries: Entry[]; funds: Fund[] };

/** `kakibudget.preferences.v2`. Unknown fields (e.g. KakiBudget's `accent`) are kept, never dropped. */
export type Prefs = {
  started: boolean;
  /** Monthly limit used when a month has no override (kept in the Sheet's Settings tab). */
  defaultBudget: number | null;
  /** Per-month limits keyed YYYY-MM (kept in the Sheet's Settings tab); `null` means "no limit this month" even if a default exists. */
  budgets: Record<string, number | null>;
  hideAmounts: boolean;
  /** true = animations off. */
  reduceMotion: boolean;
  /** Monthly fixed costs (Internet, Astro...). */
  fixedCosts?: FixedCost[];
  /** Categories the user added for the picker (names only; past expenses keep theirs). Kept in the Sheet's Settings tab. */
  savedCategories?: string[];
  /** The jar shown in the card at the top of the Jars page (kept in the Sheet's Settings tab). */
  pinnedJar?: string;
  /** Savings jars. Device-only: never written as expenses and never sent to the Google Sheet. */
  jars?: Jar[];
} & Record<string, unknown>;

/** A payment QR code image (`kakibudget.qr.v1`). `image` is a data: URL. */
export type QrCode = { id: string; label: string; note: string; image: string };

export type BudgetData = BudgetRecords;

export const DEFAULT_CATEGORIES = [
  'Electricity', 'Water', 'Internet (Unifi)', 'Astro', 'Coway', 'Phone (Hotlink)', 'Grocery',
  'Food ordering', '家用', 'Supplements', 'Medical', 'Transport', 'Other',
];

/** More categories offered in the picker. Kept apart from DEFAULT_CATEGORIES, which is shared with the old KakiBudget. */
export const EXTRA_CATEGORIES = [
  'Rent', 'Insurance', 'Loan', 'Car', 'Shopping', 'Entertainment', 'Subscriptions', 'Personal care', 'Education', 'Gifts', 'Pets', 'Travel',
];

export const STORAGE_KEY = 'house-spending-tracker.v1';
export const PREFS_KEY = 'kakibudget.preferences.v2';
export const QR_KEY = 'kakibudget.qr.v1';

export const emptyPrefs = (): Prefs => ({
  started: false, defaultBudget: null, budgets: {}, hideAmounts: false, reduceMotion: false,
});
