import { describe, expect, it } from 'vitest';
import { dueSoon, entryForFixed, expectedAmount, fixedStatus, fixedTag, fixedTotal, isPaid, lastPaid, noteLabel, paidEntry } from './fixed';
import type { Entry, FixedCost } from './types';

const net: FixedCost = { id: 'n1', name: 'Internet', amount: 129, category: 'Internet (Unifi)', dueDay: 5 };
const astro: FixedCost = { id: 'a1', name: 'Astro', amount: 39.9, category: 'Astro', dueDay: null };
const list = [net, astro];
const e = (id: string, date: string, note: string): Entry => ({ id, date, amount: 129, category: 'x', description: 'd', note });

describe('fixed costs', () => {
  it('totals the month', () => {
    expect(fixedTotal(list)).toBe(168.9);
    expect(fixedTotal([])).toBe(0);
  });
  it('derives paid from the tag in that month only', () => {
    const entries = [e('1', '2026-11-05', `Paid ${fixedTag('n1')}`), e('2', '2026-12-02', 'plain')];
    expect(isPaid(net, entries, '2026-11')).toBe(true);
    expect(paidEntry(net, entries, '2026-11')?.id).toBe('1');
    expect(isPaid(net, entries, '2026-12')).toBe(false);
    expect(isPaid(astro, entries, '2026-11')).toBe(false);
  });
  it('ignores year-only entries and other ids', () => {
    expect(isPaid(net, [e('1', '2026', fixedTag('n1')), e('2', '2026-11-01', fixedTag('n10'))], '2026-11')).toBe(false);
  });
  it('gives status', () => {
    expect(fixedStatus(list, [e('1', '2026-11-05', fixedTag('n1'))], '2026-11')).toEqual({ paid: 1, total: 2, paidAmount: 129, dueAmount: 39.9, estimated: false, unknown: 0 });
  });
  it('builds the entry: today in the current month', () => {
    const r = entryForFixed(net, '2026-12', new Date(2026, 11, 13));
    expect(r).toMatchObject({ date: '2026-12-13', amount: 129, category: 'Internet (Unifi)', description: 'Internet', note: '[fixed:n1]' });
  });
  it('builds the entry: due day or 1st in other months, clamped', () => {
    const today = new Date(2026, 11, 13);
    expect(entryForFixed(net, '2026-11', today).date).toBe('2026-11-05');
    expect(entryForFixed(astro, '2026-11', today).date).toBe('2026-11-01');
    expect(entryForFixed({ ...net, dueDay: 31 }, '2026-02', today).date).toBe('2026-02-28');
  });
});

describe('noteLabel', () => {
  it('hides the fixed tag', () => {
    expect(noteLabel('[fixed:abc]')).toBe('📌 Fixed cost');
    expect(noteLabel('paid late [fixed:abc]')).toBe('📌 Fixed cost · paid late');
    expect(noteLabel('plain')).toBe('plain');
  });
});

describe('bills that vary', () => {
  const tnb: FixedCost = { id: 't1', name: 'TNB', amount: 0, category: 'Electricity', dueDay: 20, varies: true };
  const paid = (id: string, date: string, amount: number): Entry => ({ id, date, amount, category: 'Electricity', description: 'TNB', note: fixedTag('t1') });
  const history = [paid('a', '2026-09-20', 150), paid('b', '2026-10-21', 182.4), paid('c', '2026-12-02', 999)];

  it('finds the last payment before the month', () => {
    expect(lastPaid(tnb, history, '2026-11')?.amount).toBe(182.4);
    expect(lastPaid(tnb, history, '2026-09')).toBeUndefined();
  });
  it('expects the last payment, else the usual amount, else 0', () => {
    expect(expectedAmount(tnb, history, '2026-11')).toBe(182.4);
    expect(expectedAmount({ ...tnb, amount: 170 }, [], '2026-11')).toBe(170);
    expect(expectedAmount(tnb, [], '2026-11')).toBe(0);
    expect(expectedAmount({ ...net }, history, '2026-11')).toBe(129);
  });
  it('status counts what was really paid, and flags guesses', () => {
    expect(fixedStatus([tnb, net], history, '2026-12')).toEqual({ paid: 1, total: 2, paidAmount: 999, dueAmount: 129, estimated: false, unknown: 0 });
    expect(fixedStatus([tnb], history, '2026-11')).toMatchObject({ paid: 0, dueAmount: 182.4, estimated: true, unknown: 0 });
    expect(fixedStatus([tnb], [], '2026-11')).toMatchObject({ dueAmount: 0, estimated: false, unknown: 1 });
  });
  it('builds the entry with this month\'s amount', () => {
    expect(entryForFixed(tnb, '2026-11', new Date(2026, 11, 13), 201.456)).toMatchObject({ date: '2026-11-20', amount: 201.46, note: '[fixed:t1]' });
  });
});

describe('dueSoon', () => {
  const now = new Date(2026, 11, 13);
  const bill = (dueDay: number | null): FixedCost => ({ ...net, dueDay });
  it('flags bills near or past their day in the current month', () => {
    expect(dueSoon(bill(10), '2026-12', now)).toEqual({ text: 'Overdue', late: true });
    expect(dueSoon(bill(13), '2026-12', now)).toEqual({ text: 'Due today', late: true });
    expect(dueSoon(bill(14), '2026-12', now)).toEqual({ text: 'Due in 1 day', late: false });
    expect(dueSoon(bill(16), '2026-12', now)).toEqual({ text: 'Due in 3 days', late: false });
    expect(dueSoon(bill(17), '2026-12', now)).toBeNull();
  });
  it('says nothing for other months or bills with no day', () => {
    expect(dueSoon(bill(10), '2026-11', now)).toBeNull();
    expect(dueSoon(bill(null), '2026-12', now)).toBeNull();
  });
});
