import { describe, expect, it } from 'vitest';
import { dateLabel, daysInMonth, monthName, monthOf, msToNextDay, normalizeDate, parseDate, precisionOf, relativeDate, shiftMonth, sortNewest, validDate, yearOf } from './dates';

describe('validDate', () => {
  it('accepts the three precisions', () => {
    for (const d of ['2026-11-29', '2026-11', '2025', '2024-02-29', '0001', '9999-12-31']) expect(validDate(d)).toBe(true);
  });
  it('rejects bad dates', () => {
    for (const d of ['2026-02-30', '2025-02-29', '2026-13', '2026-00', '2026-11-00', '0000', '26-11-01', '2026/11/01', '2026-1-1', '2026-11-1', '', ' 2026', '29/11/2026', 'abc', '20260']) expect(validDate(d)).toBe(false);
    for (const d of [null, undefined, 2026, {}]) expect(validDate(d)).toBe(false);
  });
});

describe('normalizeDate / parseDate', () => {
  it('turns day-first slashes into ISO', () => {
    expect(normalizeDate('29/11/2026')).toBe('2026-11-29');
    expect(normalizeDate(' 5/3/2026 ')).toBe('2026-03-05');
    expect(parseDate('01/02/2026')).toBe('2026-02-01');
  });
  it('leaves everything else trimmed', () => {
    expect(normalizeDate(' 2026-11 ')).toBe('2026-11');
    expect(normalizeDate(null)).toBe('');
    expect(normalizeDate('11/2026')).toBe('11/2026');
  });
  it('rejects invalid after normalising', () => {
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('13/13/2026')).toBeNull();
    expect(parseDate('hello')).toBeNull();
    expect(parseDate('')).toBeNull();
    expect(parseDate('2026-11')).toBe('2026-11');
    expect(parseDate('2025')).toBe('2025');
  });
});

describe('helpers', () => {
  it('precision, month, year', () => {
    expect(precisionOf('2026-11-05')).toBe('day');
    expect(precisionOf('2026-11')).toBe('month');
    expect(precisionOf('2026')).toBe('year');
    expect(monthOf({ date: '2026-11-05' })).toBe('2026-11');
    expect(monthOf({ date: '2026-11' })).toBe('2026-11');
    expect(monthOf({ date: '2026' })).toBeNull();
    expect(yearOf({ date: '2026-11' })).toBe('2026');
  });
  it('daysInMonth handles leap years', () => {
    expect(daysInMonth('2024-02')).toBe(29);
    expect(daysInMonth('2025-02')).toBe(28);
    expect(daysInMonth('2026-12')).toBe(31);
  });
  it('shiftMonth crosses years and clamps', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-11', 3)).toBe('2027-02');
    expect(shiftMonth('0001-01', -5)).toBe('0001-01');
  });
  it('labels', () => {
    expect(monthName('2026-11')).toBe('Nov 2026');
    expect(monthName('2026-11', true)).toBe('November 2026');
    expect(dateLabel('2026-11-05')).toBe('5 Nov');
    expect(dateLabel('2026-11-05', true)).toBe('5 Nov 2026');
    expect(dateLabel('2026-11')).toBe('Nov 2026 · month only');
    expect(dateLabel('2025')).toBe('2025 · year only');
  });
  it('msToNextDay', () => {
    expect(msToNextDay(new Date(2026, 11, 23, 23, 59, 0))).toBe(60_000);
    expect(msToNextDay(new Date(2026, 11, 31, 0, 0, 0))).toBe(86_400_000);
  });
  it('relativeDate', () => {
    const now = new Date(2026, 11, 11);
    expect(relativeDate('2026-12-11', now)).toBe('Today');
    expect(relativeDate('2026-12-10', now)).toBe('Yesterday');
    expect(relativeDate('2026-12-01', now)).toBe('1 Dec');
    expect(relativeDate('2025-12-01', now)).toBe('1 Dec 2025');
  });
  it('sortNewest', () => {
    const e = (id: string, date: string, amount: number) => ({ id, date, amount, category: 'x', description: '', note: '' });
    const list = [e('a', '2026-01-01', 1), e('b', '2026-02-01', 1), e('c', '2026-01-01', 5)];
    expect(list.sort(sortNewest).map((x) => x.id)).toEqual(['b', 'c', 'a']);
  });
});
