import { daysInMonth, monthOf, pad } from './dates';
import type { Entry, FixedCost } from './types';
import { round, uid } from './util';

/** The tag that marks an entry as the payment of a fixed cost. Paid status is derived from it, so it syncs with the entries. */
export const fixedTag = (id: string): string => `[fixed:${id}]`;

/** Total of the usual monthly amounts (a bill that varies counts its usual amount). */
export const fixedTotal = (list: FixedCost[]): number => round(list.reduce((s, f) => s + f.amount, 0));

/** The entry that paid this item in the month (YYYY-MM), if any. */
export function paidEntry(item: FixedCost, entries: Entry[], month: string): Entry | undefined {
  const tag = fixedTag(item.id);
  return entries.find((e) => monthOf(e) === month && e.note.includes(tag));
}

export const isPaid = (item: FixedCost, entries: Entry[], month: string): boolean => !!paidEntry(item, entries, month);

/** The most recent payment of this item before the month (YYYY-MM), if any. */
export function lastPaid(item: FixedCost, entries: Entry[], month: string): Entry | undefined {
  const tag = fixedTag(item.id);
  let best: Entry | undefined;
  for (const e of entries) {
    const m = monthOf(e);
    if (m && m < month && e.note.includes(tag) && (!best || e.date > best.date)) best = e;
  }
  return best;
}

/** The amount to expect this month: the fixed amount, or for a bill that varies, last payment, else the usual amount (0 = not known). */
export function expectedAmount(item: FixedCost, entries: Entry[], month: string): number {
  if (!item.varies) return item.amount;
  return lastPaid(item, entries, month)?.amount ?? item.amount;
}

export type FixedStatus = {
  paid: number; total: number;
  /** What was actually paid this month (the entries' amounts). */
  paidAmount: number;
  /** Expected amount of the bills not paid yet. */
  dueAmount: number;
  /** true when the due amount includes a guess for a bill that varies. */
  estimated: boolean;
  /** Unpaid bills that vary and have no amount to guess from. */
  unknown: number;
};

/** How many fixed costs are paid in the month, and the money paid and still due. */
export function fixedStatus(list: FixedCost[], entries: Entry[], month: string): FixedStatus {
  const s: FixedStatus = { paid: 0, total: list.length, paidAmount: 0, dueAmount: 0, estimated: false, unknown: 0 };
  for (const f of list) {
    const p = paidEntry(f, entries, month);
    if (p) { s.paid++; s.paidAmount += p.amount; continue; }
    const want = expectedAmount(f, entries, month);
    s.dueAmount += want;
    if (f.varies) { if (want > 0) s.estimated = true; else s.unknown++; }
  }
  return { ...s, paidAmount: round(s.paidAmount), dueAmount: round(s.dueAmount) };
}

/**
 * The entry to add when marking an item paid. Today's date in the current month, else the due day (or the 1st).
 * `amount` is this month's amount for a bill that varies; it defaults to the item's amount.
 */
export function entryForFixed(item: FixedCost, month: string, today: Date, amount: number = item.amount): Omit<Entry, 'id'> & { id?: string } {
  const todayKey = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const date = todayKey.slice(0, 7) === month
    ? todayKey
    : `${month}-${pad(Math.min(item.dueDay ?? 1, daysInMonth(month)))}`;
  return { id: uid(), date, amount: round(amount), category: item.category, description: item.name, note: fixedTag(item.id) };
}

/** An entry's note for display: the [fixed:<id>] tag becomes a pin so lists stay readable. */
export const noteLabel = (note: string): string => {
  const rest = note.replace(/\s*\[fixed:[^\]]*\]\s*/g, ' ').trim();
  return note.includes('[fixed:') ? (rest ? `📌 Fixed cost · ${rest}` : '📌 Fixed cost') : note;
};

/** How close an unpaid bill is to its due day, in the current month only. */
export function dueSoon(item: FixedCost, month: string, now: Date): { text: string; late: boolean } | null {
  if (!item.dueDay) return null;
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  if (month !== current) return null;
  const days = item.dueDay - now.getDate();
  if (days < 0) return { text: 'Overdue', late: true };
  if (days === 0) return { text: 'Due today', late: true };
  if (days <= 3) return { text: `Due in ${days} day${days === 1 ? '' : 's'}`, late: false };
  return null;
}
