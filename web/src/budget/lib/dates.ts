import type { Entry } from './types';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export type Precision = 'day' | 'month' | 'year';

export const pad = (n: number): string => String(n).padStart(2, '0');

/** Local YYYY-MM-DD for a Date. */
export const dayKeyOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Milliseconds until the next local midnight. */
export const msToNextDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - d.getTime();
/** Local YYYY-MM for a Date. */
export const monthKeyOf = (d: Date): string => dayKeyOf(d).slice(0, 7);

/** Days in a YYYY-MM month (leap years included). */
export function daysInMonth(key: string): number {
  const date = new Date(0);
  date.setFullYear(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0);
  return date.getDate();
}

/** The same rule as app.js: only YYYY, YYYY-MM or a real YYYY-MM-DD, year 1 to 9999. */
export function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  return y >= 1 && y <= 9999 && (m === undefined || (m >= 1 && m <= 12)) && (d === undefined || (d >= 1 && d <= daysInMonth(value.slice(0, 7))));
}

/**
 * Code.gs `cleanDate_`: trim, and turn a hand-typed day-first `D/M/YYYY` or `DD/MM/YYYY` into YYYY-MM-DD.
 * Everything else is returned trimmed and unchanged (it may still be invalid: check with validDate).
 */
export function normalizeDate(value: unknown): string {
  const s = String(value ?? '').trim();
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s;
}

/** normalizeDate, then validate. Returns the canonical date string or null when invalid. */
export function parseDate(value: unknown): string | null {
  const s = normalizeDate(value);
  return validDate(s) ? s : null;
}

export function precisionOf(date: string): Precision {
  return date.length === 4 ? 'year' : date.length === 7 ? 'month' : 'day';
}

/** The YYYY-MM an entry belongs to, or null for year-only entries. */
export const monthOf = (row: Pick<Entry, 'date'>): string | null => (row.date.length >= 7 ? row.date.slice(0, 7) : null);
/** The YYYY an entry belongs to. */
export const yearOf = (row: Pick<Entry, 'date'>): string => row.date.slice(0, 4);

/** Newest first, then larger amount, then id (app.js `sortNewest`). */
export const sortNewest = (a: Entry, b: Entry): number =>
  b.date.localeCompare(a.date) || b.amount - a.amount || a.id.localeCompare(b.id);

/** "Nov 2026" or "November 2026". */
export function monthName(key: string, long = false): string {
  const names = long ? MONTHS_LONG : MONTHS;
  return `${names[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
}

/** Move a YYYY-MM key by `delta` months (clamped to years 1..9999 like app.js). */
export function shiftMonth(key: string, delta: number): string {
  const n = Math.max(12, Math.min(119999, Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1 + delta));
  return `${String(Math.floor(n / 12)).padStart(4, '0')}-${pad((n % 12) + 1)}`;
}

/** "5 Nov", "5 Nov 2026", "Nov 2026 · month only" or "2025 · year only". */
export function dateLabel(value: string, withYear = false): string {
  if (value.length === 4) return `${value} · year only`;
  if (value.length === 7) return `${monthName(value)} · month only`;
  return `${Number(value.slice(8, 10))} ${MONTHS[Number(value.slice(5, 7)) - 1]}${withYear ? ' ' + value.slice(0, 4) : ''}`;
}

/** "Today" / "Yesterday" / label, relative to `now`. */
export function relativeDate(value: string, now: Date = new Date()): string {
  const today = dayKeyOf(now);
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (value === today) return 'Today';
  if (value === dayKeyOf(y)) return 'Yesterday';
  return dateLabel(value, value.slice(0, 4) !== today.slice(0, 4));
}
