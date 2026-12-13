import { daysInMonth, pad } from './dates';
import { paidEntry } from './fixed';
import type { Entry, FixedCost } from './types';
import { round } from './util';

/** Weeks of the month (YYYY-MM), Monday first: day numbers, null for the blanks before the 1st and after the last day. */
export function calendarWeeks(month: string): (number | null)[][] {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  first.setFullYear(y); // years below 100
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const cells: (number | null)[] = [...Array(lead).fill(null)];
  for (let d = 1; d <= daysInMonth(month); d++) cells.push(d);
  while (cells.length % 7) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export type DayTotal = { total: number; count: number };

/** Spending per day of the month, keyed by day number. Only exact-day entries count. */
export function dayTotals(entries: Entry[], month: string): Map<number, DayTotal> {
  const out = new Map<number, DayTotal>();
  const prefix = month + '-';
  for (const e of entries) {
    if (e.date.length !== 10 || !e.date.startsWith(prefix)) continue;
    const day = Number(e.date.slice(8));
    const t = out.get(day) ?? { total: 0, count: 0 };
    t.total = round(t.total + e.amount);
    t.count++;
    out.set(day, t);
  }
  return out;
}

/** Entries of the month with no day (date is just YYYY-MM): they cannot go on the grid. */
export const undatedEntries = (entries: Entry[], month: string): Entry[] => entries.filter((e) => e.date === month);

/** Entries on one exact day (YYYY-MM-DD). */
export const entriesOn = (entries: Entry[], day: string): Entry[] => entries.filter((e) => e.date === day);

/** "SUNDAY, 13 DECEMBER 2026" for a YYYY-MM-DD day (empty string if it is not a full date). */
export function dayTitleLong(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('en-MY', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(/^(\w+),?/, '$1,').toUpperCase();
}

/** 0 (nothing) to 4 (the month's biggest day), for shading. Refund-only days are 0. */
export function shadeLevel(total: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (total <= 0 || max <= 0) return 0;
  const r = total / max;
  return r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.25 ? 2 : 1;
}

/** Short amount for a small cell: 12, 156, 1.2k, 15k. */
export function compactAmount(n: number): string {
  const a = Math.abs(n);
  const s = a >= 10000 ? `${Math.round(a / 1000)}k` : a >= 1000 ? `${(Math.round(a / 100) / 10).toString()}k` : String(Math.round(a));
  return n < 0 ? `−${s}` : s;
}

export type BillMark = { item: FixedCost; state: 'paid' | 'due' | 'late' };

/** Fixed costs by their due day in the month (clamped to the month's length). Late = unpaid and the day has passed. */
export function billDays(list: FixedCost[], entries: Entry[], month: string, now: Date): Map<number, BillMark[]> {
  const out = new Map<number, BillMark[]>();
  const last = daysInMonth(month);
  const todayMonth = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  for (const item of list) {
    if (!item.dueDay) continue;
    const day = Math.min(item.dueDay, last);
    const paid = !!paidEntry(item, entries, month);
    const past = month < todayMonth || (month === todayMonth && day < now.getDate());
    const mark: BillMark = { item, state: paid ? 'paid' : past ? 'late' : 'due' };
    out.set(day, [...(out.get(day) ?? []), mark]);
  }
  return out;
}
