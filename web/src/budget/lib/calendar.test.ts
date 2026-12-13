import { describe, expect, it } from 'vitest';
import { billDays, calendarWeeks, compactAmount, dayTitleLong, dayTotals, entriesOn, shadeLevel, undatedEntries } from './calendar';
import { fixedTag } from './fixed';
import type { Entry, FixedCost } from './types';

const e = (id: string, date: string, amount: number, note = ''): Entry => ({ id, date, amount, category: 'Other', description: id, note });

describe('calendarWeeks', () => {
  it('starts on Monday and pads both ends', () => {
    const w = calendarWeeks('2026-12'); // 1 Dec 2026 is a Tuesday
    expect(w[0]).toEqual([null, 1, 2, 3, 4, 5, 6]);
    expect(w[w.length - 1]).toEqual([28, 29, 30, 31, null, null, null]);
    expect(w.every((r) => r.length === 7)).toBe(true);
  });
  it('handles a month starting on Monday and February', () => {
    expect(calendarWeeks('2027-02')[0][0]).toBe(1); // 1 Feb 2027 is a Monday
    expect(calendarWeeks('2027-02')).toHaveLength(4);
    expect(calendarWeeks('2026-02').flat().filter(Boolean)).toHaveLength(28);
  });
});

describe('day totals', () => {
  const list = [e('a', '2026-12-13', 100), e('b', '2026-12-13', 56.4), e('c', '2026-12-01', -20), e('d', '2026-12', 85), e('f', '2026-11-13', 9), e('g', '2026', 5)];
  it('sums exact days in the month only', () => {
    const t = dayTotals(list, '2026-12');
    expect(t.get(13)).toEqual({ total: 156.4, count: 2 });
    expect(t.get(1)).toEqual({ total: -20, count: 1 });
    expect(t.size).toBe(2);
  });
  it('keeps month-only entries aside, and finds a day', () => {
    expect(undatedEntries(list, '2026-12').map((x) => x.id)).toEqual(['d']);
    expect(entriesOn(list, '2026-12-13').map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('shading and short amounts', () => {
  it('shades by share of the biggest day', () => {
    expect([0, -5, 10, 30, 60, 100].map((t) => shadeLevel(t, 100))).toEqual([0, 0, 1, 2, 3, 4]);
    expect(shadeLevel(10, 0)).toBe(0);
  });
  it('shortens amounts', () => {
    expect([12.4, 156.5, 1234, 15600, -20].map(compactAmount)).toEqual(['12', '157', '1.2k', '16k', '−20']);
  });
});

describe('billDays', () => {
  const bill = (id: string, dueDay: number | null): FixedCost => ({ id, name: id, amount: 10, category: 'Other', dueDay });
  const now = new Date(2026, 11, 13);
  it('places bills on their day with paid / due / late', () => {
    const list = [bill('a', 5), bill('b', 5), bill('c', 20), bill('d', null)];
    const m = billDays(list, [e('p', '2026-12-04', 10, fixedTag('b'))], '2026-12', now);
    expect(m.get(5)?.map((x) => [x.item.id, x.state])).toEqual([['a', 'late'], ['b', 'paid']]);
    expect(m.get(20)?.[0].state).toBe('due');
    expect(m.size).toBe(2);
  });
  it('clamps to the month and treats past months as late, future as due', () => {
    expect(billDays([bill('a', 31)], [], '2027-02', now).get(28)?.[0].state).toBe('due');
    expect(billDays([bill('a', 31)], [], '2026-11', now).get(30)?.[0].state).toBe('late');
  });
});

describe('dayTitleLong', () => {
  it('writes the long date in capitals', () => {
    expect(dayTitleLong('2026-12-13')).toMatch(/^SUNDAY,? 13 DECEMBER 2026$/);
    expect(dayTitleLong('2026-12')).toBe('');
  });
});
