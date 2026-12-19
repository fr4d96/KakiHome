import { describe, expect, it } from 'vitest';
import { cleanJars, demoJars } from './backup';
import { balance, biggestBalance, fillLevel, goalReached, groupMoves, lastMove, monthNet, moveAmountError, percent, progress, totalSaved, withMove, withoutMove } from './jars';
import type { Jar } from './types';

const jar = (over: Partial<Jar> = {}): Jar => ({
  id: 'j', name: 'Trip', emoji: '🏝️', color: '#22c495', goal: 1000, created: '2026-10-01',
  moves: [
    { id: 'a', date: '2026-10-05', amount: 400, note: '' },
    { id: 'b', date: '2026-11-02', amount: -150.5, note: 'Visa' },
    { id: 'c', date: '2026-11-20', amount: 300.25, note: '' },
  ],
  ...over,
});

describe('balances', () => {
  it('sums moves, rounded', () => {
    expect(balance(jar())).toBe(549.75);
    expect(totalSaved([jar(), jar({ moves: [{ id: 'x', date: '2026-11-01', amount: 0.1, note: '' }] })])).toBe(549.85);
  });
  it('nets a month across jars', () => {
    expect(monthNet([jar()], '2026-11')).toBe(149.75);
    expect(monthNet([jar()], '2026-09')).toBe(0);
  });
  it('tracks goal progress', () => {
    expect(progress(jar())).toBeCloseTo(0.54975);
    expect(percent(jar())).toBe(54);
    expect(progress(jar({ goal: null }))).toBeNull();
    expect(goalReached(jar({ goal: 500 }))).toBe(true);
    expect(percent(jar({ goal: 549.76 }))).toBe(99);
  });
  it('fills with a floor and relative to the biggest jar when there is no goal', () => {
    expect(fillLevel(jar({ moves: [] }), 0)).toBe(0);
    expect(fillLevel(jar({ goal: 100000 }), 0)).toBe(0.08);
    expect(fillLevel(jar({ goal: 549.75 }), 0)).toBe(1);
    const small = jar({ goal: null, moves: [{ id: 'x', date: '2026-11-01', amount: 100, note: '' }] });
    expect(fillLevel(small, 400)).toBe(0.25);
    expect(biggestBalance([jar(), small])).toBe(549.75);
  });
});

describe('history', () => {
  it('groups by month, newest first, with running totals', () => {
    const g = groupMoves(jar());
    expect(g.map((x) => [x.month, x.net])).toEqual([['2026-11', 149.75], ['2026-10', 400]]);
    expect(g[0].items.map((i) => [i.move.id, i.total])).toEqual([['c', 549.75], ['b', 249.5]]);
  });
  it('puts deposits before spendings on the same day', () => {
    const j = jar({ moves: [{ id: 's', date: '2026-11-01', amount: -50, note: '' }, { id: 'd', date: '2026-11-01', amount: 80, note: '' }] });
    expect(groupMoves(j)[0].items.map((i) => i.move.id)).toEqual(['s', 'd']);
    expect(groupMoves(j)[0].items.map((i) => i.total)).toEqual([30, 80]);
  });
});

describe('moves', () => {
  it('adds and edits', () => {
    const r = withMove(jar(), { id: 'n', date: '2026-11-25', amount: 10, note: '' });
    expect(r.jar && balance(r.jar)).toBe(559.75);
    const e = withMove(jar(), { id: 'b', date: '2026-11-02', amount: -10, note: '' });
    expect(e.jar && balance(e.jar)).toBe(690.25);
  });
  it('refuses a spend that would go below zero', () => {
    const r = withMove(jar(), { id: 'n', date: '2026-11-25', amount: -600, note: '' });
    expect(r.error).toMatch(/doesn't hold that much/);
    expect(withMove(jar(), { id: 'n', date: '2026-10-01', amount: -10, note: '' }).error).toBeTruthy();
  });
  it('refuses removing a deposit that later spendings rely on', () => {
    expect(withoutMove(jar(), 'a').error).toBeTruthy();
    expect(withoutMove(jar(), 'b').jar?.moves).toHaveLength(2);
  });
  it('checks the typed amount', () => {
    expect(moveAmountError('')).toBeTruthy();
    expect(moveAmountError('0')).toBeTruthy();
    expect(moveAmountError('-3')).toBeTruthy();
    expect(moveAmountError('12.5')).toBe('');
  });
});

describe('cleanJars', () => {
  it('drops junk and fixes the rest', () => {
    const out = cleanJars([
      { id: 'a', name: '  Trip ', emoji: '', color: 'red', goal: -5, created: 'x', moves: [
        { id: 'm', date: '2026-11-01', amount: 10.005, note: ' hi ' },
        { id: 'm', date: '2026-11-02', amount: -3 },
        { id: 'z', date: '2026-11', amount: 5 },
        { id: 'y', date: '2026-11-03', amount: 0 },
        { id: 'w', date: '2026-02-30', amount: 1 },
        'nope',
      ] },
      { id: 'a', name: 'Dup', goal: 50, color: '#ABCDEF' },
      { name: '   ' }, null, 'x',
    ], '2026-12-01');
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ id: 'a', name: 'Trip', emoji: '🫙', color: '#22c495', goal: null, created: '2026-12-01' });
    expect(out[0].moves.map((m) => m.amount)).toEqual([10.01, -3]);
    expect(out[0].moves[0].id).not.toBe(out[0].moves[1].id);
    expect(out[0].moves[0].note).toBe('hi');
    expect(out[1].id).not.toBe('a');
    expect(out[1]).toMatchObject({ color: '#abcdef', goal: 50 });
    expect(cleanJars('nope')).toEqual([]);
  });
  it('sample jars are valid and never overdrawn', () => {
    const jars = demoJars(new Date(2026, 11, 11));
    expect(cleanJars(jars)).toEqual(jars);
    jars.forEach((j) => expect(withMove(j, j.moves[0]).error).toBeUndefined());
    expect(goalReached(jars[2])).toBe(true);
  });
});

describe('jars in the JSON backup', () => {
  it('round-trips through buildBackup and prefsAfterImport', async () => {
    const { buildBackup, prefsAfterImport, demoJars } = await import('./backup');
    const { emptyPrefs } = await import('./types');
    const jars = demoJars(new Date('2026-12-19T12:00:00'));
    const file = buildBackup({ entries: [], funds: [] }, { ...emptyPrefs(), jars }, []);
    const back = prefsAfterImport(emptyPrefs(), JSON.parse(JSON.stringify(file)).preferences);
    expect(back.jars).toEqual(jars);
  });
});

describe('lastMove', () => {
  const mv = (id: string, date: string, amount: number) => ({ id, date, amount, note: '' });
  const jar = (moves: ReturnType<typeof mv>[]): Jar => ({ id: 'j', name: 'J', emoji: '🫙', color: '#22c495', goal: null, created: '2026-12-01', moves });
  it('is null for an empty jar', () => expect(lastMove(jar([]))).toBeNull());
  it('is the newest by date, whatever the stored order', () => {
    expect(lastMove(jar([mv('b', '2026-12-17', 300), mv('a', '2026-12-04', 450)]))?.id).toBe('b');
  });
  it('puts a same-day spend after the deposit', () => {
    expect(lastMove(jar([mv('s', '2026-12-17', -50), mv('d', '2026-12-17', 100)]))?.id).toBe('s');
  });
});
