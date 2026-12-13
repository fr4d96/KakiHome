import { describe, expect, it } from 'vitest';
import { backupFileName, backupText, buildBackup, buildQrExport, cleanData, cleanPrefs, cleanQrCodes, csvFileName, makeDemo, mergeQr, normalise, parseBackup, prefsAfterImport, toCsv } from './backup';
import { monthTotal } from './totals';
import { emptyPrefs, type Entry } from './types';

const img = 'data:image/png;base64,iVBORw0KGgo=';
const entries: Entry[] = [
  { id: 'a', date: '2026-11-29', amount: 12.5, category: 'Grocery', description: 'Milk', note: 'x' },
  { id: 'b', date: '2026-11', amount: -3, category: 'Other', description: '', note: '' },
  { id: 'c', date: '2025', amount: 100, category: 'Medical', description: 'Year', note: '' },
];
const funds = [{ id: 'f', description: 'Gift', amount: 50 }];
const prefs = { ...emptyPrefs(), started: true, defaultBudget: 2000, budgets: { '2026-11': 1500, '2026-12': null } };
const qr = [{ id: 'q', label: 'Shop', note: 'n', image: img }];
const NOW = new Date(2026, 11, 11, 9, 0, 0);

describe('backup round trip', () => {
  it('exports in KakiBudget format', () => {
    const b = buildBackup({ entries, funds }, prefs, qr, false, NOW);
    expect(Object.keys(b)).toEqual(['app', 'version', 'exported', 'sample', 'entries', 'funds', 'preferences', 'qrCodes']);
    expect(b).toMatchObject({ app: 'kakibudget', version: 2, sample: false, preferences: { defaultBudget: 2000, budgets: { '2026-11': 1500, '2026-12': null } } });
    expect(b.exported).toBe(NOW.toISOString());
  });
  it('export then parse gives the same data', () => {
    const p = parseBackup(backupText(buildBackup({ entries, funds }, prefs, qr)));
    expect(p.data).toEqual({ entries, funds });
    expect(p.qrCodes).toEqual(qr);
    expect(p.sample).toBe(false);
    expect(prefsAfterImport(emptyPrefs(), p.preferences)).toMatchObject({ started: true, defaultBudget: 2000, budgets: { '2026-11': 1500, '2026-12': null } });
  });
  it('flags sample backups', () => expect(parseBackup(backupText(buildBackup({ entries, funds }, prefs, [], true))).sample).toBe(true));
  it('file names', () => {
    expect(backupFileName(false, NOW)).toBe('kakibudget-backup-2026-12-11.json');
    expect(backupFileName(true, NOW)).toBe('kakibudget-sample-backup-2026-12-11.json');
    expect(csvFileName(false, NOW)).toBe('kakibudget-2026-12-11.csv');
    expect(buildQrExport(qr)).toEqual({ app: 'kakibudget', kind: 'qr-codes', version: 1, qrCodes: qr });
  });
});

describe('importing old and odd files', () => {
  it('accepts a bare array and rows without id/note, filling them in', () => {
    const p = parseBackup(JSON.stringify([{ date: '2025', category: '', description: ' hi ', amount: '12.345' }]));
    expect(p.data.entries[0]).toMatchObject({ date: '2025', category: 'Other', description: 'hi', amount: 12.35, note: '' });
    expect(p.data.entries[0].id).toBeTruthy();
    expect(p.preferences).toBeNull();
  });
  it('accepts other app names (app.js does not check) and keeps duplicates apart', () => {
    const p = parseBackup(JSON.stringify({ app: 'house-spending-tracker', version: 1, entries: [{ id: 'x', date: '2026-01-01', amount: 1 }, { id: 'x', date: '2026-01-02', amount: 2 }] }));
    expect(new Set(p.data.entries.map((x) => x.id)).size).toBe(2);
    expect(p.data.funds).toEqual([]);
  });
  it('rejects wrong files', () => {
    expect(() => parseBackup('not json')).toThrow(/not valid JSON/);
    expect(() => parseBackup('{"hello":1}')).toThrow(/entries/);
    expect(() => parseBackup('null')).toThrow(/entries/);
    expect(() => parseBackup('{"entries":"x"}')).toThrow(/entries/);
    expect(() => parseBackup('{"entries":[null]}')).toThrow(/Expense 1/);
    expect(() => parseBackup('{"entries":[{"date":"2026-02-30","amount":1}]}')).toThrow(/invalid date/);
    expect(() => parseBackup('{"entries":[{"date":"29/11/2026","amount":1}]}')).toThrow(/invalid date/);
    expect(() => parseBackup('{"entries":[{"date":"2026","amount":""}]}')).toThrow(/invalid amount/);
    expect(() => parseBackup('{"entries":[{"date":"2026","amount":null}]}')).toThrow(/invalid amount/);
    expect(() => parseBackup('{"entries":[{"date":"2026","amount":1e12}]}')).toThrow(/invalid amount/);
    expect(() => parseBackup('{"entries":[],"funds":[{"amount":"x"}]}')).toThrow(/Fund 1/);
    expect(() => parseBackup('{}', 21 * 1024 * 1024)).toThrow(/20 MB/);
  });
  it('lenient mode skips bad rows and says why', () => {
    const r = normalise({ entries: [{ date: '2026', amount: 1 }, { date: 'bad', amount: 1 }, 5], funds: [{ amount: 'q' }] }, true);
    expect(r.entries).toHaveLength(1);
    expect(r.skipped).toEqual(['Row 2: invalid date "bad"', 'Row 3: not an expense', 'Fund 1: invalid amount']);
  });
  it('cleanData drops skipped', () => expect(Object.keys(cleanData({ entries: [] }))).toEqual(['entries', 'funds']));
});

describe('prefs and QR', () => {
  it('cleanPrefs validates limits and keeps unknown fields', () => {
    const p = cleanPrefs({ defaultBudget: -5, budgets: { '2026-11': 10.456, bad: 5, '2026-12': 0, '2027-01': null }, accent: { hex: '#fff' }, extra: 1, hideAmounts: true });
    expect(p).toMatchObject({ defaultBudget: null, budgets: { '2026-11': 10.46, '2027-01': null }, hideAmounts: true, started: false, reduceMotion: false, extra: 1 });
    expect(p.budgets).not.toHaveProperty('bad');
    expect(cleanPrefs('junk')).toEqual(emptyPrefs());
  });
  it('import keeps this device\'s hideAmounts and reduceMotion', () => {
    const cur = { ...emptyPrefs(), hideAmounts: true, reduceMotion: true };
    expect(prefsAfterImport(cur, { defaultBudget: 9, budgets: {}, hideAmounts: false })).toMatchObject({ hideAmounts: true, reduceMotion: true, started: true, defaultBudget: 9 });
    expect(prefsAfterImport(cur, null)).toMatchObject({ started: true, hideAmounts: true });
  });
  it('cleanQrCodes filters bad images and trims', () => {
    const out = cleanQrCodes([{ id: 'a', label: ' A ', image: img }, { id: 'b', label: 'x', image: 'http://x' }, { id: 'c', label: '', image: img }, { id: 'a', label: 'dup', image: img }]);
    expect(out).toHaveLength(2);
    expect(out[0].label).toBe('A');
    expect(out[1].id).not.toBe('a');
    expect(cleanQrCodes({ qrCodes: [{ id: 'z', label: 'Z', image: img }] })).toHaveLength(1);
    expect(cleanQrCodes(null)).toEqual([]);
  });
  it('mergeQr updates by id and never removes', () => {
    const r = mergeQr(qr, [{ ...qr[0], label: 'New' }, { id: 'n', label: 'N', note: '', image: img }]);
    expect(r).toMatchObject({ added: 1, updated: 1 });
    expect(r.next.map((q) => q.label)).toEqual(['New', 'N']);
  });
});

describe('CSV', () => {
  it('matches the app.js format', () => {
    const csv = toCsv([
      { id: '1', date: '2026-11-02', amount: 5, category: 'Food', description: 'He said "hi"', note: '' },
      { id: '2', date: '2025', amount: -1.5, category: 'A', description: '=SUM(A1)', note: '+1' },
    ]);
    expect(csv).toBe('﻿"Date","Category","Description","Amount (RM)","Note"\r\n"2025","A","\'=SUM(A1)",-1.50,"\'+1"\r\n"2026-11-02","Food","He said ""hi""",5.00,""');
  });
  it('header only when empty', () => expect(toCsv([])).toBe('﻿"Date","Category","Description","Amount (RM)","Note"'));
});

describe('sample data', () => {
  it('is valid, has 12 months and passes the strict parser', () => {
    const d = makeDemo(NOW);
    expect(d.entries).toHaveLength(12 * 24);
    expect(d.funds).toHaveLength(2);
    expect(cleanData(d).entries).toHaveLength(288);
    expect(monthTotal(d.entries, '2026-12')).toBe(2846.9);
    expect(monthTotal(d.entries, '2026-11')).toBe(3471.83);
  });
});

describe('fixed costs in backups', () => {
  const fx = { id: 'x', name: ' Internet ', amount: 129, category: 'Internet (Unifi)', dueDay: 5 };
  it('cleanPrefs drops bad items', () => {
    const p = cleanPrefs({ fixedCosts: [fx, { ...fx, id: 'y', amount: 0 }, { ...fx, id: 'z', name: '  ' }, { ...fx, id: 'w', amount: NaN }, null, { ...fx, id: 'v', dueDay: 40 }] });
    expect(p.fixedCosts).toEqual([{ ...fx, name: 'Internet' }, { ...fx, id: 'v', name: 'Internet', dueDay: null }]);
    expect(cleanPrefs({ fixedCosts: 'nope' }).fixedCosts).toBeUndefined();
  });
  it('round trips through a backup', () => {
    const withFixed = { ...prefs, fixedCosts: [{ ...fx, name: 'Internet' }] };
    const p = parseBackup(backupText(buildBackup({ entries, funds }, withFixed, qr)));
    expect(prefsAfterImport(emptyPrefs(), p.preferences).fixedCosts).toEqual([{ ...fx, name: 'Internet' }]);
    expect(buildBackup({ entries, funds }, prefs, qr).preferences).not.toHaveProperty('fixedCosts');
  });
  it('keeps bills that vary, with or without a usual amount', () => {
    const p = cleanPrefs({ fixedCosts: [{ ...fx, id: 'a', amount: 0, varies: true }, { ...fx, id: 'b', amount: undefined, varies: true }, { ...fx, id: 'c', amount: -1, varies: true }, { ...fx, id: 'd', varies: 'yes' }] });
    expect(p.fixedCosts?.map((f) => [f.id, f.amount, f.varies])).toEqual([['a', 0, true], ['b', 0, true], ['d', 129, undefined]]);
  });
  it('keeps the current list when the backup has none', () => {
    const cur = { ...emptyPrefs(), fixedCosts: [{ ...fx, name: 'Internet' }] };
    expect(prefsAfterImport(cur, { defaultBudget: 10, budgets: {} }).fixedCosts).toHaveLength(1);
  });
});

describe('saved categories in backups', () => {
  it('cleans the list', () => {
    const p = cleanPrefs({ savedCategories: [' Gym ', 'gym', '', 3, null, 'x'.repeat(101), 'Spa'] });
    expect(p.savedCategories).toEqual(['Gym', 'Spa']);
    expect(cleanPrefs({ savedCategories: Array.from({ length: 300 }, (_, i) => 'c' + i) }).savedCategories).toHaveLength(200);
    expect(cleanPrefs({ savedCategories: 'nope' }).savedCategories).toBeUndefined();
  });
  it('round trips through a backup and is left out when empty', () => {
    const withCats = { ...prefs, savedCategories: ['Gym'] };
    const p = parseBackup(backupText(buildBackup({ entries, funds }, withCats, qr)));
    expect(prefsAfterImport(emptyPrefs(), p.preferences).savedCategories).toEqual(['Gym']);
    expect(buildBackup({ entries, funds }, prefs, qr).preferences).not.toHaveProperty('savedCategories');
    expect(buildBackup({ entries, funds }, { ...prefs, savedCategories: [] }, qr).preferences).not.toHaveProperty('savedCategories');
  });
  it('keeps the current list when the backup has none', () => {
    const cur = { ...emptyPrefs(), savedCategories: ['Gym'] };
    expect(prefsAfterImport(cur, { defaultBudget: 10, budgets: {} }).savedCategories).toEqual(['Gym']);
  });
});
