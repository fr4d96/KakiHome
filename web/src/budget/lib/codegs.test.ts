import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SYNC_KEY, SheetSync, type FetchFn } from './sheet';
import type { FixedCost, QrCode } from './types';

// Runs the real Apps Script (`docs/apps-script/Code.gs`) against a pretend spreadsheet: no Google account, no network.
// Cells behave like Google Sheets: at most 50,000 characters, and a leading apostrophe marks text (it is not stored).

const SOURCE = readFileSync(new URL('../../../../docs/apps-script/Code.gs', import.meta.url), 'utf8');
const KEY = 'secret';
const CELL_MAX = 50000;

class FakeSheet {
  grid: string[][] = [];
  constructor(public name: string) {}
  getDataRange() { return { getValues: () => (this.grid.length ? this.grid.map((r) => [...r]) : [['']]) }; }
  clearContents() { this.grid = []; }
  getMaxRows() { return Math.max(this.grid.length, 1000); }
  getMaxColumns() { return Math.max(0, ...this.grid.map((r) => r.length), 26); }
  setFrozenRows() {}
  getRange(row: number, col: number, rows: number, cols: number) {
    return {
      setNumberFormat: () => {},
      setFontWeight: () => {},
      setValues: (values: unknown[][]) => {
        expect(values.length).toBe(rows);
        values.forEach((line, r) => {
          expect(line.length).toBe(cols);
          line.forEach((v, c) => {
            let s = String(v);
            if (s.length > CELL_MAX) throw new Error(`Your input contains more than the maximum of ${CELL_MAX} characters in a single cell.`);
            if (s.startsWith("'")) s = s.slice(1);
            else if (/^[=+]/.test(s)) throw new Error('Formula written: ' + s.slice(0, 20));
            const rr = row - 1 + r;
            while (this.grid.length <= rr) this.grid.push([]);
            this.grid[rr][col - 1 + c] = s;
          });
        });
        const width = Math.max(...this.grid.map((l) => l.length));
        this.grid.forEach((l) => { for (let i = 0; i < width; i++) if (l[i] === undefined) l[i] = ''; });
      },
    };
  }
}

function load() {
  const sheets = new Map<string, FakeSheet>();
  const ss = {
    getSheetByName: (n: string) => sheets.get(n) ?? null,
    insertSheet: (n: string) => { const s = new FakeSheet(n); sheets.set(n, s); return s; },
    getSpreadsheetTimeZone: () => 'Asia/Kuala_Lumpur',
    getId: () => 'sheet-1',
  };
  const props = new Map<string, string>([['SECRET_KEY', KEY]]);
  let uuid = 0;
  const g = {
    SpreadsheetApp: { getActive: () => ss, flush: () => {}, getUi: () => { throw new Error('no UI'); } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => { props.set(k, v); }, deleteProperty: (k: string) => { props.delete(k); } }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text: string) => ({ text, setMimeType() { return this; } }) },
    Utilities: {
      getUuid: () => `00000000-0000-0000-0000-${String(++uuid).padStart(12, '0')}`,
      DigestAlgorithm: { MD5: 'md5' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (_a: string, text: string) => [...createHash('md5').update(text).digest()],
      base64Encode: (bytes: number[]) => Buffer.from(bytes).toString('base64'),
      formatDate: (d: Date) => d.toISOString().slice(0, 10),
    },
  };
  const script = new Function(...Object.keys(g), SOURCE + '\nreturn { doPost, showSecretKey };')(...Object.values(g)) as { doPost: (e: unknown) => { text: string }; showSecretKey: () => void };
  const doPost = script.doPost;
  const post = (body: Record<string, unknown>) => JSON.parse(doPost({ postData: { contents: JSON.stringify({ key: KEY, ...body }) } }).text);
  return { post, sheets, props, ss, script, g };
}

const img = (chars: number) => 'data:image/jpeg;base64,' + '+/AB'.repeat(Math.ceil(chars / 4)).slice(0, chars);

describe('Code.gs', () => {
  it('older actions answer as before, plus qr.stamp, and never make a QR tab', () => {
    const { post, sheets } = load();
    const put = post({ action: 'put', entry: { id: 'a', date: '2026-12-01', category: 'Grocery', description: 'milk', amount: 5, note: '' } });
    expect(put).toEqual({ ok: true, entries: [{ id: 'a', date: '2026-12-01', category: 'Grocery', description: 'milk', amount: 5, note: '' }], funds: [], qr: { stamp: 'none' }, fixedCosts: [], jars: [], settings: {} });
    expect(post({ action: 'putFund', fund: { id: 'f', description: 'Pay', amount: 100 } }).funds).toEqual([{ id: 'f', description: 'Pay', amount: 100 }]);
    expect(post({ action: 'replace', entries: [], funds: [] })).toMatchObject({ ok: true, entries: [], funds: [] });
    expect(post({ action: 'list' })).toEqual({ ok: true, entries: [], funds: [], qr: { stamp: 'none' }, fixedCosts: [], jars: [], settings: {} });
    expect(post({ action: 'nope' })).toEqual({ ok: false, error: 'Unknown action: nope' });
    expect(post({ action: 'list', key: 'wrong' })).toEqual({ ok: false, error: 'Wrong secret key' });
    expect(sheets.has('QR codes')).toBe(false);
    expect(sheets.has('Fixed costs')).toBe(false);
    expect(sheets.has('Jars')).toBe(false);
    expect(sheets.has('Settings')).toBe(false);
  });

  it('a real-size picture (95,375 characters) is split over cells under the limit and read back whole', () => {
    const { post, sheets } = load();
    const big = img(95375);
    const r = post({ action: 'putQr', code: { id: 'q1', label: '=Auntie', note: '+60 12', image: big } });
    expect(r).toMatchObject({ ok: true, entries: [], funds: [], qr: { prev: 'none' } });
    expect(r.qr.stamp).not.toBe('none');
    expect(r.qrCodes).toBeUndefined(); // pictures only come with listQr
    const tab = sheets.get('QR codes')!.grid;
    expect(tab[0]).toEqual(['id', 'label', 'note', 'updated', 'image', 'image2', 'image3']);
    expect(tab[1].slice(4).every((c) => c.length <= CELL_MAX)).toBe(true);
    const list = post({ action: 'listQr' });
    expect(list.qr.stamp).toBe(r.qr.stamp);
    expect(list.qrCodes).toHaveLength(1);
    expect(list.qrCodes[0]).toMatchObject({ id: 'q1', label: '=Auntie', note: '+60 12', image: big });
    expect(post({ action: 'list' }).qr.stamp).toBe(r.qr.stamp); // unchanged until the codes change
  });

  it('edit, delete and the stamps: prev is the stamp before the change', () => {
    const { post, sheets } = load();
    const a = post({ action: 'putQr', code: { id: 'q1', label: 'One', note: '', image: img(100000) } });
    const b = post({ action: 'putQr', code: { id: 'q2', label: 'Two', note: '', image: img(200) } });
    expect(b.qr.prev).toBe(a.qr.stamp);
    const c = post({ action: 'putQr', code: { id: 'q1', label: 'One again', note: '', image: img(300) } });
    expect(sheets.get('QR codes')!.grid[0]).toEqual(['id', 'label', 'note', 'updated', 'image']); // fewer cells needed now
    const d = post({ action: 'delQr', id: 'q2' });
    expect(d.qr.prev).toBe(c.qr.stamp);
    expect(post({ action: 'listQr' }).qrCodes.map((q: { label: string }) => q.label)).toEqual(['One again']);
    post({ action: 'delQr', id: 'q1' });
    expect(post({ action: 'listQr' }).qrCodes).toEqual([]);
  });

  it('refuses bad codes with a "Bad QR code" error and changes nothing', () => {
    const { post } = load();
    expect(post({ action: 'putQr', code: { id: 'x', label: ' ', image: img(10) } })).toEqual({ ok: false, error: 'Bad QR code: give it a label.' });
    expect(post({ action: 'putQr', code: { id: 'x', label: 'X', image: 'https://evil.example/x.png' } }).error).toMatch(/^Bad QR code/);
    expect(post({ action: 'putQr', code: { id: 'x', label: 'X', image: img(1000001) } }).error).toMatch(/^Bad QR code/);
    expect(post({ action: 'listQr' }).qrCodes).toEqual([]);
  });
});

describe('Code.gs fixed costs', () => {
  const cost = { id: 'f1', name: '=Rent', amount: 1200, category: 'Housing', dueDay: 1 };

  it('every answer carries fixedCosts; the tab is only made by the first write', () => {
    const { post, sheets } = load();
    expect(post({ action: 'list' }).fixedCosts).toEqual([]);
    expect(post({ action: 'putFund', fund: { id: 'f', description: 'Pay', amount: 1 } }).fixedCosts).toEqual([]);
    expect(sheets.has('Fixed costs')).toBe(false);
    const r = post({ action: 'putFixed', fixed: cost });
    expect(r).toMatchObject({ ok: true, entries: [], qr: { stamp: 'none' } });
    expect(r.fixedCosts).toHaveLength(1);
    expect(sheets.get('Fixed costs')!.grid[0]).toEqual(['id', 'name', 'amount', 'category', 'dueDay', 'varies', 'updated']);
    expect(post({ action: 'put', entry: { id: 'a', date: '2026-12-01', category: 'X', description: 'x', amount: 1, note: '' } }).fixedCosts).toHaveLength(1);
  });

  it('put upserts and reads back whole (formula-looking text, varies, no due day); del removes by id', () => {
    const { post } = load();
    post({ action: 'putFixed', fixed: cost });
    post({ action: 'putFixed', fixed: { id: 'f2', name: 'Electricity', amount: 0, category: 'Bills', dueDay: null, varies: true } });
    let list = post({ action: 'list' }).fixedCosts;
    expect(list.map((f: { id: string }) => f.id)).toEqual(['f1', 'f2']);
    expect(list[0]).toMatchObject({ id: 'f1', name: '=Rent', amount: 1200, category: 'Housing', dueDay: 1, varies: false });
    expect(list[1]).toMatchObject({ id: 'f2', amount: 0, dueDay: null, varies: true });
    post({ action: 'putFixed', fixed: { ...cost, amount: 1300 } });
    list = post({ action: 'list' }).fixedCosts;
    expect(list).toHaveLength(2);
    expect(list[0].amount).toBe(1300);
    expect(post({ action: 'delFixed', id: 'f1' }).fixedCosts.map((f: { id: string }) => f.id)).toEqual(['f2']);
    expect(post({ action: 'delFixed', id: 'nope' }).fixedCosts).toHaveLength(1);
  });

  it('refuses bad fixed costs with a "Bad fixed cost" error and changes nothing', () => {
    const { post } = load();
    expect(post({ action: 'putFixed', fixed: { ...cost, name: ' ' } }).error).toMatch(/^Bad fixed cost/);
    expect(post({ action: 'putFixed', fixed: { ...cost, amount: 0 } }).error).toMatch(/^Bad fixed cost/);
    expect(post({ action: 'putFixed', fixed: { ...cost, amount: -5 } }).error).toMatch(/^Bad fixed cost/);
    expect(post({ action: 'putFixed', fixed: { ...cost, dueDay: 32 } }).error).toMatch(/^Bad fixed cost/);
    expect(post({ action: 'putFixed', fixed: { ...cost, dueDay: 2.5 } }).error).toMatch(/^Bad fixed cost/);
    expect(post({ action: 'putFixed' }).error).toMatch(/^Bad fixed cost/);
    expect(post({ action: 'list' }).fixedCosts).toEqual([]);
  });
});

describe('the app against the real Code.gs', () => {
  it('two phones: a code added on one reaches the other, a delete follows, expenses keep syncing', async () => {
    const { post } = load();
    const fetchFn: FetchFn = async (_url, init) => ({ ok: true, status: 200, json: async () => post(JSON.parse(String(init.body))) });
    const phone = (qr: QrCode[]) => {
      const mem = new Map([[SYNC_KEY, JSON.stringify({ url: 'https://script.google.com/macros/s/X/exec', key: KEY })]]);
      const env = { qr, records: { entries: [], funds: [] } as never };
      const sync = new SheetSync({
        storage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, v); }, removeItem: (k) => { mem.delete(k); } },
        fetch: fetchFn, isOnline: () => true, disabled: () => false,
        getRecords: () => env.records, applyRecords: (r) => { env.records = r as never; },
        getQr: () => env.qr, applyQr: (q) => { env.qr = q; },
      });
      return { sync, env };
    };
    const code: QrCode = { id: 'q1', label: 'Nasi lemak', note: 'before 9am', image: img(87867) };
    const a = phone([code]);
    await a.sync.flush(); // first sync: uploads the phone's code
    const b = phone([]);
    await b.sync.flush();
    expect(b.env.qr).toEqual([code]);
    a.env.qr = [];
    a.sync.delQr('q1');
    await new Promise((r) => setTimeout(r, 0));
    await b.sync.flush();
    expect(b.env.qr).toEqual([]);
    expect(b.sync.getSnapshot()).toMatchObject({ qr: 'on', waiting: 0, status: { kind: 'ok' } });
  });

  it('two phones: fixed costs added on one reach the other, a delete follows', async () => {
    const { post } = load();
    const fetchFn: FetchFn = async (_url, init) => ({ ok: true, status: 200, json: async () => post(JSON.parse(String(init.body))) });
    const phone = (fixed: FixedCost[]) => {
      const mem = new Map([[SYNC_KEY, JSON.stringify({ url: 'https://script.google.com/macros/s/X/exec', key: KEY })]]);
      const env = { fixed, records: { entries: [], funds: [] } as never };
      const sync = new SheetSync({
        storage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, v); }, removeItem: (k) => { mem.delete(k); } },
        fetch: fetchFn, isOnline: () => true, disabled: () => false,
        getRecords: () => env.records, applyRecords: (r) => { env.records = r as never; },
        getFixed: () => env.fixed, applyFixed: (l) => { env.fixed = l; },
      });
      return { sync, env };
    };
    const rent: FixedCost = { id: 'r', name: 'Rent', amount: 1200, category: 'Housing', dueDay: 1 };
    const a = phone([rent]);
    await a.sync.flush();
    const b = phone([]);
    await b.sync.flush();
    expect(b.env.fixed).toEqual([rent]);
    a.env.fixed = [];
    a.sync.delFixed('r');
    await new Promise((r) => setTimeout(r, 0));
    await b.sync.flush();
    expect(b.env.fixed).toEqual([]);
    expect(b.sync.getSnapshot()).toMatchObject({ fixed: 'on', waiting: 0 });
  });

  it('jars: two tabs made by the first write, moves nested in every answer, bad ones refused or skipped', () => {
    const { post, sheets } = load();
    expect(post({ action: 'list' }).jars).toEqual([]);
    expect(sheets.has('Jars')).toBe(false);
    const jar = { id: 'j1', name: 'Bali', emoji: '🏝️', color: '#4FB8FF', goal: 5000, created: '2026-12-01' };
    const r = post({ action: 'putJar', jar });
    expect(r.jars).toMatchObject([{ id: 'j1', name: 'Bali', emoji: '🏝️', color: '#4fb8ff', goal: 5000, moves: [] }]);
    expect(sheets.get('Jars')!.grid[0]).toEqual(['id', 'name', 'emoji', 'color', 'goal', 'created', 'updated']);
    post({ action: 'putJarMove', jarId: 'j1', move: { id: 'm1', date: '2026-12-02', amount: 100, note: 'start' } });
    const spent = post({ action: 'putJarMove', jarId: 'j1', move: { id: 'm2', date: '2026-12-03', amount: -30.5, note: '=sneaky' } });
    expect(sheets.get('Jar moves')!.grid[0]).toEqual(['id', 'jarId', 'date', 'amount', 'note', 'updated']);
    expect(spent.jars[0].moves).toEqual([
      { id: 'm1', date: '2026-12-02', amount: 100, note: 'start' },
      { id: 'm2', date: '2026-12-03', amount: -30.5, note: '=sneaky' },
    ]);
    expect(post({ action: 'putJar', jar: { ...jar, name: 'Bali 2027', goal: '' } }).jars[0]).toMatchObject({ name: 'Bali 2027', goal: null });
    expect(post({ action: 'putJar', jar: { ...jar, name: '  ' } }).error).toMatch(/^Bad jar/);
    expect(post({ action: 'putJarMove', jarId: 'j1', move: { id: 'x', date: 'soon', amount: 5 } }).error).toMatch(/^Bad jar/);
    expect(post({ action: 'putJarMove', jarId: 'j1', move: { id: 'x', date: '2026-12-03', amount: 0 } }).error).toMatch(/^Bad jar/);
    // A hand-typed bad row, and a move whose jar is gone, are left out.
    sheets.get('Jar moves')!.grid.push(['h1', 'j1', 'not a date', '5', '', ''], ['h2', 'ghost', '2026-12-04', '5', '', '']);
    expect(post({ action: 'list' }).jars[0].moves.map((m: { id: string }) => m.id)).toEqual(['m1', 'm2']);
    expect(post({ action: 'delJarMove', id: 'm2' }).jars[0].moves).toHaveLength(1);
    expect(post({ action: 'delJar', id: 'j1' }).jars).toEqual([]);
    expect(sheets.get('Jar moves')!.grid.flat()).not.toContain('m1');
  });

  it('settings: every answer carries them, the tab is made by the first write, a patch only touches its keys', () => {
    const { post, sheets } = load();
    expect(post({ action: 'list' }).settings).toEqual({});
    expect(post({ action: 'putFund', fund: { id: 'f', description: 'Pay', amount: 1 } }).settings).toEqual({});
    expect(sheets.has('Settings')).toBe(false);
    const r = post({ action: 'putSettings', settings: { defaultBudget: 2000, budgets: { '2026-12': 2500, '2027-01': null }, savedCategories: ['Pets', ' Gym '], pinnedJar: 'j1' } });
    expect(r).toMatchObject({ ok: true, settings: { defaultBudget: 2000, budgets: { '2026-12': 2500, '2027-01': null }, savedCategories: ['Pets', 'Gym'], pinnedJar: 'j1' } });
    expect(sheets.get('Settings')!.grid[0]).toEqual(['key', 'value', 'updated']);
    expect(sheets.get('Settings')!.grid).toHaveLength(5);
    const patched = post({ action: 'putSettings', settings: { pinnedJar: null, defaultBudget: 1800.456 } });
    expect(patched.settings).toEqual({ defaultBudget: 1800.46, budgets: { '2026-12': 2500, '2027-01': null }, savedCategories: ['Pets', 'Gym'], pinnedJar: null });
    expect(post({ action: 'put', entry: { id: 'a', date: '2026-12-01', category: 'X', description: 'x', amount: 1, note: '' } }).settings.defaultBudget).toBe(1800.46);
    expect(post({ action: 'list' }).settings.savedCategories).toEqual(['Pets', 'Gym']);
    expect(post({ action: 'replace', entries: [], funds: [] }).settings.pinnedJar).toBeNull(); // data actions leave settings alone
  });

  it('settings: bad values are refused with "Bad setting" and nothing is written', () => {
    const { post, sheets } = load();
    for (const settings of [
      { defaultBudget: -1 }, { defaultBudget: 'lots' }, { budgets: [] }, { budgets: { December: 5 } }, { budgets: { '2026-12': 'x' } },
      { savedCategories: 'Pets' }, { savedCategories: [1] }, { pinnedJar: 5 }, { nope: 1 }, { defaultBudget: 5, pinnedJar: 7 },
    ]) {
      const r = post({ action: 'putSettings', settings });
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/^Bad setting/);
    }
    expect(post({ action: 'putSettings' }).error).toMatch(/^Bad setting/);
    expect(sheets.has('Settings')).toBe(false);
  });

  it('settings: hand-typed rows that make no sense are skipped, unknown keys ignored', () => {
    const { post, sheets } = load();
    post({ action: 'putSettings', settings: { defaultBudget: 900 } });
    sheets.get('Settings')!.grid.push(['budgets', 'not json', ''], ['whatever', '1', ''], ['pinnedJar', '"j9"', '']);
    expect(post({ action: 'list' }).settings).toEqual({ defaultBudget: 900, pinnedJar: 'j9' });
  });

  it('a copied Sheet never shares the original key: Show secret key makes a fresh one when the stored Sheet id differs', () => {
    const { props, ss, script, g } = load();
    const ui = { alert: (_t: string, body: string) => { shown.push(body); }, ButtonSet: { OK: 'ok' } };
    const shown: string[] = [];
    (g.SpreadsheetApp as any).getUi = () => ui;
    props.set('SHEET_ID', 'template-sheet'); // what a copy would carry along
    script.showSecretKey();
    expect(props.get('SECRET_KEY')).not.toBe(KEY);
    expect(props.get('SHEET_ID')).toBe(ss.getId());
    expect(shown[0]).toContain(props.get('SECRET_KEY'));
  });

  it('an older deployment with no stored Sheet id keeps its key', () => {
    const { props, script, g } = load();
    (g.SpreadsheetApp as any).getUi = () => ({ alert: () => {}, ButtonSet: { OK: 'ok' } });
    script.showSecretKey();
    expect(props.get('SECRET_KEY')).toBe(KEY);
    expect(props.get('SHEET_ID')).toBe('sheet-1');
  });

  it('requests with the original key are refused in a copied Sheet', () => {
    const { post, props } = load();
    props.set('SHEET_ID', 'template-sheet');
    expect(post({ action: 'list' }).error).toMatch(/^No secret key yet/);
  });
});
