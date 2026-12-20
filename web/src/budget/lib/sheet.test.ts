import { afterEach, describe, expect, it, vi } from 'vitest';
import { actions, budgetReducer, initialState } from './store';
import { QR_SHEET_MAX, QR_SYNC_KEY, QUEUE_KEY, SYNC_KEY, SheetSync, callSheet, configProblem, moreLabel, opFromAction, readConfig, readQueue, statusLabel, validSyncUrl, type FetchFn, type KV, type SheetOp, FIXED_SYNC_KEY, JARS_SYNC_KEY, JARS_OLD_SCRIPT, SETTINGS_SYNC_KEY, SCRIPT_OUT_OF_DATE } from './sheet';
import type { Settings } from './settings';
import { STORAGE_KEY, type BudgetRecords, type Entry, type FixedCost, type Fund, type Jar, type QrCode } from './types';

// Everything here uses a fake Sheet behind an injected fetch. Nothing reaches the network.

const URL_OK = 'https://script.google.com/macros/s/ABC/exec';
const KEY = 'secret';
const CONF = { url: URL_OK, key: KEY };

const e = (id: string, over: Partial<Entry> = {}): Entry => ({ id, date: '2026-12-01', amount: 10, category: 'Grocery', description: id, note: '', ...over });
const f = (id: string, amount = 100): Fund => ({ id, description: id, amount });

function memStorage(initial: Record<string, string> = {}, opts: { failWrites?: boolean } = {}): KV & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { if (opts.failWrites) throw new Error('blocked'); data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
  };
}

/** A tiny Code.gs: same actions, same answers. `qr: true` is the updated script (QR codes tab, stamps). */
function fakeSheet(start: { entries?: unknown[]; funds?: unknown[]; qr?: boolean; qrCodes?: unknown[]; fixed?: boolean; fixedCosts?: unknown[]; jars?: boolean; jarList?: unknown[]; settings?: boolean; settingsObj?: Record<string, unknown> } = {}, key = KEY) {
  let settingsObj: Record<string, unknown> = { ...(start.settingsObj ?? {}) };
  let entries: any[] = [...(start.entries ?? [])];
  let funds: any[] = [...(start.funds ?? [])];
  let qrCodes: any[] = [...(start.qrCodes ?? [])];
  let fixedCosts: any[] = [...(start.fixedCosts ?? [])];
  let jarList: any[] = JSON.parse(JSON.stringify(start.jarList ?? []));
  let version = 0;
  const calls: any[] = [];
  const inits: RequestInit[] = [];
  const state = { down: false, httpStatus: 200, html: false, failNext: 0 };
  const fetchFn: FetchFn = vi.fn(async (url: string, init: RequestInit) => {
    inits.push(init);
    const req = JSON.parse(String(init.body));
    calls.push({ url, ...req });
    if (state.down) throw new TypeError('Failed to fetch');
    if (state.failNext > 0) { state.failNext--; throw new TypeError('Failed to fetch'); }
    const reply = (body: any) => ({ ok: state.httpStatus === 200, status: state.httpStatus, json: async () => { if (state.html) throw new SyntaxError('<html>'); return body.ok ? { ...body, ...(start.fixed ? { fixedCosts } : {}), ...(start.jars ? { jars: jarList } : {}), ...(start.settings ? { settings: settingsObj } : {}) } : body; } });
    if (req.key !== key) return reply({ ok: false, error: 'Wrong secret key' });
    const upsert = (list: any[], row: any) => { const i = list.findIndex((r) => r.id === row.id); if (i >= 0) list[i] = row; else list.push(row); };
    if (start.jars && /^(putJar|delJar|putJarMove|delJarMove)$/.test(req.action)) {
      if (req.action === 'putJar') {
        if (req.jar?.name === 'REFUSE') return reply({ ok: false, error: 'Bad jar: give it a name.' });
        const at = jarList.findIndex((j) => j.id === req.jar.id);
        if (at >= 0) jarList[at] = { ...req.jar, moves: jarList[at].moves }; else jarList.push({ ...req.jar, moves: [] });
      } else if (req.action === 'delJar') jarList = jarList.filter((j) => j.id !== req.id);
      else if (req.action === 'putJarMove') {
        const jar = jarList.find((j) => j.id === req.jarId);
        if (jar) upsert(jar.moves, req.move);
      } else jarList.forEach((j) => { j.moves = j.moves.filter((m: any) => m.id !== req.id); });
      return reply({ ok: true, entries, funds, ...(start.qr ? { qr: { stamp: 'v' + version } } : {}) });
    }
    if (start.settings && req.action === 'putSettings') {
      if (req.settings?.pinnedJar === 'REFUSE') return reply({ ok: false, error: 'Bad setting: the pinned jar is not valid.' });
      settingsObj = { ...settingsObj, ...req.settings };
      return reply({ ok: true, entries, funds, ...(start.qr ? { qr: { stamp: 'v' + version } } : {}) });
    }
    if (start.fixed && (req.action === 'putFixed' || req.action === 'delFixed')) {
      if (req.action === 'putFixed') {
        if (req.fixed?.name === 'REFUSE') return reply({ ok: false, error: 'Bad fixed cost: give it a name.' });
        upsert(fixedCosts, req.fixed);
      } else fixedCosts = fixedCosts.filter((r) => r.id !== req.id);
      return reply({ ok: true, entries, funds, ...(start.qr ? { qr: { stamp: 'v' + version } } : {}) });
    }
    if (start.qr) {
      const prev = 'v' + version;
      switch (req.action) {
        case 'listQr': return reply({ ok: true, entries, funds, qr: { stamp: prev }, qrCodes });
        case 'putQr':
          if (req.code?.label === 'REFUSE') return reply({ ok: false, error: 'Bad QR code: give it a label.' });
          upsert(qrCodes, req.code); version++; return reply({ ok: true, entries, funds, qr: { stamp: 'v' + version, prev } });
        case 'delQr': qrCodes = qrCodes.filter((q) => q.id !== req.id); version++; return reply({ ok: true, entries, funds, qr: { stamp: 'v' + version, prev } });
      }
    }
    switch (req.action) {
      case 'list': break;
      case 'put': upsert(entries, req.entry); break;
      case 'del': entries = entries.filter((r) => r.id !== req.id); break;
      case 'putFund': upsert(funds, req.fund); break;
      case 'delFund': funds = funds.filter((r) => r.id !== req.id); break;
      case 'replace': entries = [...(req.entries ?? [])]; funds = [...(req.funds ?? [])]; break;
      default: return reply({ ok: false, error: 'Unknown action: ' + req.action });
    }
    return reply(start.qr ? { ok: true, entries, funds, qr: { stamp: 'v' + version } } : { ok: true, entries, funds });
  });
  /** Someone else changed the QR tab (another phone, or by hand). */
  const editQr = (list: any[]) => { qrCodes = list; version++; };
  /** Someone else changed the Fixed costs tab. */
  const editFixed = (list: any[]) => { fixedCosts = list; };
  const editJars = (list: any[]) => { jarList = JSON.parse(JSON.stringify(list)); };
  const editSettings = (o: Record<string, unknown>) => { settingsObj = { ...o }; };
  return { fetchFn, calls, inits, state, editQr, editFixed, editJars, editSettings, get settingsObj() { return settingsObj; }, get jarList() { return jarList; }, get fixedCosts() { return fixedCosts; }, get entries() { return entries; }, get funds() { return funds; }, get qrCodes() { return qrCodes; } };
}

function make(opts: { storage?: ReturnType<typeof memStorage>; sheet?: ReturnType<typeof fakeSheet>; local?: BudgetRecords; online?: boolean; sample?: boolean; qr?: QrCode[]; fixed?: FixedCost[]; jars?: Jar[]; settings?: Settings } = {}) {
  const storage = opts.storage ?? memStorage();
  const sheet = opts.sheet ?? fakeSheet();
  const env = { online: opts.online ?? true, sample: opts.sample ?? false, local: opts.local ?? { entries: [], funds: [] } as BudgetRecords, qr: opts.qr ?? [] as QrCode[], fixed: opts.fixed ?? [] as FixedCost[], jars: opts.jars ?? [] as Jar[], settings: opts.settings ?? { defaultBudget: null, budgets: {}, savedCategories: [], pinnedJar: null } as Settings };
  const appliedSettings: Partial<Settings>[] = [];
  const applied: BudgetRecords[] = [];
  const appliedQr: QrCode[][] = [];
  const sync = new SheetSync({
    storage,
    fetch: sheet.fetchFn,
    isOnline: () => env.online,
    disabled: () => env.sample,
    getRecords: () => env.local,
    applyRecords: (r) => { env.local = r; applied.push(r); },
    getQr: () => env.qr,
    applyQr: (q) => { env.qr = q; appliedQr.push(q); },
    getFixed: () => env.fixed,
    applyFixed: (l) => { env.fixed = l; },
    getJars: () => env.jars,
    applyJars: (l) => { env.jars = l; },
    getSettings: () => env.settings,
    applySettings: (p) => { env.settings = { ...env.settings, ...p }; appliedSettings.push(p); },
  });
  return { sync, storage, sheet, env, applied, appliedQr, appliedSettings };
}

/** Connect without asking (device or Sheet is empty, or the choice is made). */
async function connected(opts: Parameters<typeof make>[0] = {}) {
  const m = make(opts);
  m.storage.setItem(SYNC_KEY, JSON.stringify(CONF));
  m.sync.reloadFromStorage();
  return m;
}

afterEach(() => { vi.useRealTimers(); });

describe('url and config rules', () => {
  it('accepts only https Apps Script links without credentials or ports', () => {
    expect(validSyncUrl(URL_OK)).toBe(true);
    expect(validSyncUrl('https://script.googleusercontent.com/macros/echo?x=1')).toBe(true);
    for (const bad of ['http://script.google.com/x', 'https://evil.example/script.google.com', 'https://user:pw@script.google.com/x', 'https://script.google.com:8443/x', 'script.google.com', '', 'https://script.google.com.evil.com/x'])
      expect(validSyncUrl(bad)).toBe(false);
  });
  it('form messages match app.js', () => {
    expect(configProblem({ url: 'nope', key: 'k' })).toBe('The link must be an HTTPS script.google.com or script.googleusercontent.com web app URL.');
    expect(configProblem({ url: URL_OK, key: '' })).toBe('Enter your Sheet secret key.');
    expect(configProblem(CONF)).toBeNull();
  });
  it('reads the saved connection and queue the way app.js does', () => {
    expect(readConfig(memStorage())).toBeNull();
    expect(readConfig(memStorage({ [SYNC_KEY]: '{"url":1,"key":"k"}' }))).toBeNull();
    expect(readConfig(memStorage({ [SYNC_KEY]: 'not json' }))).toBeNull();
    expect(readConfig(memStorage({ [SYNC_KEY]: JSON.stringify(CONF) }))).toEqual(CONF);
    expect(readQueue(memStorage({ [QUEUE_KEY]: '{"a":1}' }))).toEqual([]);
    expect(readQueue(memStorage({ [QUEUE_KEY]: '[{"action":"del","id":"x"},null,7]' }))).toEqual([{ action: 'del', id: 'x' }]);
    expect(readQueue(null)).toEqual([]);
  });
});

describe('request client', () => {
  it('posts text/plain with the key and no cookies', async () => {
    const sheet = fakeSheet({ entries: [e('a')] });
    const out = await callSheet(sheet.fetchFn, { action: 'list' }, CONF);
    expect(out.entries).toHaveLength(1);
    expect(sheet.calls[0]).toEqual({ url: URL_OK, action: 'list', key: KEY });
    const init = sheet.inits[0];
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('omit');
    expect(init.headers).toEqual({ 'Content-Type': 'text/plain;charset=utf-8' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
  it('wrong key shows the Sheet message', async () => {
    const sheet = fakeSheet();
    await expect(callSheet(sheet.fetchFn, { action: 'list' }, { url: URL_OK, key: 'nope' })).rejects.toThrow('Wrong secret key');
  });
  it('wrong link: refuses to send', async () => {
    const sheet = fakeSheet();
    await expect(callSheet(sheet.fetchFn, { action: 'list' }, { url: 'https://example.com/exec', key: KEY })).rejects.toThrow('Use a valid HTTPS Google Apps Script web app link.');
    await expect(callSheet(sheet.fetchFn, { action: 'list' }, null)).rejects.toThrow('Use a valid HTTPS Google Apps Script web app link.');
    expect(sheet.fetchFn).not.toHaveBeenCalled();
  });
  it('HTTP errors, non-JSON pages, ok:false and missing lists', async () => {
    const s1 = fakeSheet(); s1.state.httpStatus = 404;
    await expect(callSheet(s1.fetchFn, { action: 'list' }, CONF)).rejects.toThrow('The Sheet returned HTTP 404. Check your deployment.');
    const s2 = fakeSheet(); s2.state.html = true;
    await expect(callSheet(s2.fetchFn, { action: 'list' }, CONF)).rejects.toThrow('That link did not return tracker data. Check your Apps Script deployment and access settings.');
    const noMessage: FetchFn = async () => ({ ok: true, status: 200, json: async () => ({ ok: false }) });
    await expect(callSheet(noMessage, { action: 'list' }, CONF)).rejects.toThrow('The Sheet could not complete this request.');
    const noList: FetchFn = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
    await expect(callSheet(noList, { action: 'list' }, CONF)).rejects.toThrow('The Sheet response is missing its expenses list.');
    const nul: FetchFn = async () => ({ ok: true, status: 200, json: async () => null });
    await expect(callSheet(nul, { action: 'list' }, CONF)).rejects.toThrow('The Sheet could not complete this request.');
  });
  it('times out after 20 seconds', async () => {
    vi.useFakeTimers();
    const hang: FetchFn = (_u, init) => new Promise((_res, rej) => {
      init.signal!.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
    const p = callSheet(hang, { action: 'list' }, CONF);
    const check = expect(p).rejects.toThrow('The connection timed out. Your local changes are still here.');
    await vi.advanceTimersByTimeAsync(19999);
    await vi.advanceTimersByTimeAsync(1);
    await check;
  });
  it('network failure passes the browser message through', async () => {
    const sheet = fakeSheet(); sheet.state.down = true;
    await expect(callSheet(sheet.fetchFn, { action: 'list' }, CONF)).rejects.toThrow('Failed to fetch');
  });
});

describe('actions to requests', () => {
  it('maps record actions and ignores device-only ones', () => {
    const entry = e('a');
    const fund = f('x');
    expect(opFromAction(actions.putEntry(entry))).toEqual({ action: 'put', entry });
    expect(opFromAction(actions.delEntry('a'))).toEqual({ action: 'del', id: 'a' });
    expect(opFromAction(actions.putFund(fund))).toEqual({ action: 'putFund', fund });
    expect(opFromAction(actions.delFund('x'))).toEqual({ action: 'delFund', id: 'x' });
    expect(opFromAction(actions.replaceAll({ entries: [entry], funds: [fund] }))).toEqual({ action: 'replace', entries: [entry], funds: [fund] });
    expect(opFromAction(actions.reset())).toEqual({ action: 'replace', entries: [], funds: [] });
    expect(opFromAction(actions.setPrefs({ hideAmounts: true, defaultBudget: 500 }))).toBeNull();
    expect(opFromAction(actions.putQr({ label: 'x', note: '', image: 'data:' }))).toBeNull();
    expect(opFromAction(actions.delQr('q'))).toBeNull();
  });
});

describe('queue and flush', () => {
  it('queues put / del / putFund / delFund, sends them in order, empties the queue and takes the Sheet copy', async () => {
    const m = await connected({ sheet: fakeSheet({ entries: [e('old')] }) });
    const a = e('a'), fd = f('fund1');
    m.env.online = false;
    m.sync.queueAction(actions.putEntry(a));
    m.sync.queueAction(actions.putFund(fd));
    m.sync.queueAction(actions.delEntry('old'));
    m.sync.queueAction(actions.delFund('nothing'));
    await m.sync.flush();
    expect(m.sheet.calls).toHaveLength(0);
    expect(m.sync.getSnapshot().status).toMatchObject({ text: '4 changes waiting', kind: 'warn' });
    expect(JSON.parse(m.storage.getItem(QUEUE_KEY)!)).toHaveLength(4);

    m.env.online = true;
    await m.sync.flush();
    expect(m.sheet.calls.map((c) => c.action)).toEqual(['put', 'putFund', 'del', 'delFund']);
    expect(m.sheet.calls.every((c) => c.key === KEY && c.url === URL_OK)).toBe(true);
    expect(m.sync.waiting).toBe(0);
    expect(JSON.parse(m.storage.getItem(QUEUE_KEY)!)).toEqual([]);
    expect(m.sync.getSnapshot().status).toMatchObject({ text: 'Synced with Sheets', kind: 'ok' });
    expect(m.env.local).toEqual({ entries: [a], funds: [fd] }); // local now equals the Sheet
  });

  it('works through the real reducer: actions are queued as the app dispatches them', async () => {
    const m = await connected();
    let s = initialState();
    for (const a of [actions.putEntry({ date: '2026-12-02', amount: 5, category: 'Food', description: 'x', note: '' }), actions.setPrefs({ hideAmounts: true })]) {
      s = budgetReducer(s, a);
      m.sync.queueAction(a);
    }
    await vi.waitFor(() => expect(m.sync.waiting).toBe(0));
    expect(m.sheet.calls.map((c) => c.action)).toEqual(['put']);
    expect(m.sheet.entries[0]).toEqual(s.data.entries[0]);
  });

  it('a failure keeps the queue and the next flush resumes at the failed request', async () => {
    const m = await connected();
    m.sheet.state.down = true;
    m.sync.queueAction(actions.putEntry(e('a')));
    m.sync.queueAction(actions.putEntry(e('b')));
    await vi.waitFor(() => expect(m.sync.getSnapshot().syncing).toBe(false));
    expect(m.sync.waiting).toBe(2);
    expect(m.sync.getSnapshot().status).toEqual({ text: '2 changes waiting', kind: 'warn', detail: 'Failed to fetch' });
    expect(JSON.parse(m.storage.getItem(QUEUE_KEY)!)).toHaveLength(2);
    expect(m.applied).toHaveLength(0); // nothing replaced locally

    m.sheet.state.down = false;
    m.sheet.calls.length = 0;
    await m.sync.flush();
    expect(m.sheet.calls.map((c) => (c.entry as Entry).id)).toEqual(['a', 'b']);
    expect(m.sync.waiting).toBe(0);
  });

  it('stops at the first failure: later changes wait behind it, and a single waiting change is singular', async () => {
    const m = await connected();
    m.env.online = false;
    m.sync.queueAction(actions.putEntry(e('a')));
    await m.sync.flush();
    expect(m.sync.getSnapshot().status.text).toBe('1 change waiting');
    m.env.online = true;
    m.sheet.state.failNext = 1;
    await m.sync.flush();
    expect(m.sync.getSnapshot().status).toMatchObject({ text: '1 change waiting', kind: 'warn' });
    expect(m.sheet.calls).toHaveLength(1);
  });

  it('an empty queue and no Sheet reply: "Sheet not reachable"', async () => {
    const m = await connected();
    m.sheet.state.down = true;
    await m.sync.flush();
    expect(m.sync.getSnapshot().status).toEqual({ text: 'Sheet not reachable', kind: 'warn', detail: 'Failed to fetch' });
  });

  it('wrong key on a saved connection is reported and nothing is lost', async () => {
    const m = make({ storage: memStorage({ [SYNC_KEY]: JSON.stringify({ url: URL_OK, key: 'old-key' }), [QUEUE_KEY]: JSON.stringify([{ action: 'del', id: 'z' }]) }) });
    await m.sync.flush();
    expect(m.sync.getSnapshot().status).toEqual({ text: '1 change waiting', kind: 'warn', detail: 'Wrong secret key' });
    expect(m.sync.waiting).toBe(1);
  });

  it('with nothing waiting, flush pulls: the Sheet replaces local expenses and funds', async () => {
    const m = await connected({ sheet: fakeSheet({ entries: [e('s1'), e('s2')], funds: [f('g')] }), local: { entries: [e('mine')], funds: [] } });
    await m.sync.flush();
    expect(m.sheet.calls.map((c) => c.action)).toEqual(['list']);
    expect(m.env.local.entries.map((x) => x.id)).toEqual(['s1', 's2']);
    expect(m.env.local.funds.map((x) => x.id)).toEqual(['g']);
  });

  it('offline with nothing waiting says so, and never sends', async () => {
    const m = await connected({ online: false });
    await m.sync.flush();
    expect(m.sync.getSnapshot().status).toEqual({ text: 'Offline · saved locally', kind: 'warn', detail: '' });
    m.sync.wentOffline();
    expect(m.sheet.fetchFn).not.toHaveBeenCalled();
  });

  it('the offline queue survives a reload and is sent when back online', async () => {
    const storage = memStorage({ [SYNC_KEY]: JSON.stringify(CONF) });
    const first = make({ storage, online: false });
    first.sync.queueAction(actions.putEntry(e('a')));
    first.sync.queueAction(actions.putFund(f('g')));
    first.sync.queueAction(actions.delEntry('b'));
    await first.sync.flush();
    // "Reload": a new engine on the same storage.
    const second = make({ storage, sheet: first.sheet });
    expect(second.sync.waiting).toBe(3);
    expect(second.sync.connection).toEqual(CONF);
    expect(second.sync.getSnapshot().status.text).toBe('Connection ready');
    await second.sync.flush();
    expect(first.sheet.calls.map((c) => c.action)).toEqual(['put', 'putFund', 'del']);
    expect(second.sync.waiting).toBe(0);
    expect(JSON.parse(storage.getItem(QUEUE_KEY)!)).toEqual([]);
  });

  it('a replace clears everything waiting before it', async () => {
    const m = await connected({ online: false });
    m.sync.queueAction(actions.putEntry(e('a')));
    m.sync.queueAction(actions.delEntry('b'));
    m.sync.queueAction(actions.replaceAll({ entries: [e('c')], funds: [] }));
    m.sync.queueAction(actions.putEntry(e('d')));
    const q = JSON.parse(m.storage.getItem(QUEUE_KEY)!) as SheetOp[];
    expect(q.map((o) => o.action)).toEqual(['replace', 'put']);
    m.env.online = true;
    await m.sync.flush();
    expect(m.sheet.entries.map((x) => x.id)).toEqual(['c', 'd']);
  });

  it('a change made while a send is in flight is sent in the same run, before the pull is applied', async () => {
    const m = await connected();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const inner = m.sheet.fetchFn;
    let n = 0;
    (m.sync as any).o.fetch = async (u: string, i: RequestInit) => { if (n++ === 0) await gate; return inner(u, i); };
    m.sync.queueAction(actions.putEntry(e('a')));
    m.sync.queueAction(actions.putEntry(e('b'))); // queued while the first is on its way
    release();
    await vi.waitFor(() => expect(m.sync.getSnapshot().status.text).toBe('Synced with Sheets'));
    expect(m.sheet.entries.map((x) => x.id)).toEqual(['a', 'b']);
    expect(m.applied).toHaveLength(1);
    expect(m.applied[0].entries.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('skipped Sheet rows are reported (and dropped locally), with detail for the hover', async () => {
    const m = await connected({
      sheet: fakeSheet({
        entries: [e('ok'), { id: 'bad1', date: 'someday', amount: 4 }, { id: 'bad2', date: '2026-12-03', amount: 'x' }],
        funds: [f('g'), { id: 'badfund', description: 'x', amount: '' }],
      }),
    });
    await m.sync.flush();
    const st = m.sync.getSnapshot().status;
    expect(st.text).toBe('Synced · 3 rows skipped');
    expect(st.kind).toBe('warn');
    expect(st.detail).toBe('Row 2: invalid date "someday"; Row 3: invalid amount; Fund 2: invalid amount');
    expect(m.env.local.entries.map((x) => x.id)).toEqual(['ok']);
    // one skipped row: singular
    const one = await connected({ sheet: fakeSheet({ entries: [{ id: 'q', date: '', amount: 1 }] }) });
    await one.sync.flush();
    expect(one.sync.getSnapshot().status.text).toBe('Synced · 1 row skipped');
  });

  it('if the connection changes mid-send, the old run stops and the new connection syncs', async () => {
    const m = await connected();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const inner = m.sheet.fetchFn;
    let n = 0;
    (m.sync as any).o.fetch = async (u: string, i: RequestInit) => { if (n++ === 0) await gate; return inner(u, i); };
    m.sync.queueAction(actions.putEntry(e('a')));
    m.storage.setItem(SYNC_KEY, JSON.stringify({ url: 'https://script.google.com/macros/s/OTHER/exec', key: KEY }));
    m.sync.reloadFromStorage(); // another tab connected a different Sheet
    release();
    await vi.waitFor(() => expect(m.sync.getSnapshot().status.text).toBe('Synced with Sheets'));
    expect(m.sheet.calls.some((c) => c.url.endsWith('/OTHER/exec'))).toBe(true);
  });

  it('persisting the queue can fail: changes still go to the Sheet', async () => {
    const storage = memStorage({ [SYNC_KEY]: JSON.stringify(CONF) }, { failWrites: true });
    const m = make({ storage });
    m.sync.queueAction(actions.putEntry(e('a')));
    await vi.waitFor(() => expect(m.sheet.calls).toHaveLength(1));
    await vi.waitFor(() => expect(m.sync.getSnapshot().syncing).toBe(false));
    expect(m.sheet.entries).toHaveLength(1);
  });

  it('blocked storage on read starts disconnected and empty', () => {
    const broken: KV = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
    const sync = new SheetSync({ storage: broken, fetch: fakeSheet().fetchFn, isOnline: () => true, disabled: () => false, getRecords: () => ({ entries: [], funds: [] }), applyRecords: () => {} });
    expect(sync.connection).toBeNull();
    expect(sync.waiting).toBe(0);
    expect(sync.disconnect()).toBe('Could not update browser storage.');
  });
});

describe('sample mode and not connected', () => {
  it('sample mode never queues or sends', async () => {
    const m = await connected({ sample: true });
    m.sync.queueAction(actions.putEntry(e('a')));
    m.sync.queueAction(actions.reset());
    await m.sync.flush();
    expect(m.sync.waiting).toBe(0);
    expect(m.storage.getItem(QUEUE_KEY)).toBeNull();
    expect(m.sheet.fetchFn).not.toHaveBeenCalled();
    expect(statusLabel(m.sync.getSnapshot(), true)).toBe('Sample playground');
    expect(moreLabel(m.sync.getSnapshot(), true)).toBe('Switch to your tracker before connecting.');
  });
  it('not connected: nothing is queued or sent, and the line says it is saved here', async () => {
    const m = make();
    m.sync.queueAction(actions.putEntry(e('a')));
    await m.sync.flush();
    expect(m.sync.waiting).toBe(0);
    expect(m.sheet.fetchFn).not.toHaveBeenCalled();
    expect(statusLabel(m.sync.getSnapshot(), false)).toBe('Saved on this device');
    expect(moreLabel(m.sync.getSnapshot(), false)).toBe('Optional. Keep your devices in step.');
  });
});

describe('connect', () => {
  it('rejects a bad link or empty key before any request', async () => {
    const m = make();
    expect(await m.sync.inspect({ url: 'http://x', key: 'k' })).toMatchObject({ kind: 'error', message: expect.stringContaining('HTTPS script.google.com') });
    expect(await m.sync.inspect({ url: URL_OK, key: '  ' })).toEqual({ kind: 'error', message: 'Enter your Sheet secret key.' });
    expect(m.sheet.fetchFn).not.toHaveBeenCalled();
  });
  it('wrong key / unreachable Sheet: "Could not connect: ..." and nothing saved', async () => {
    const m = make({ local: { entries: [e('a')], funds: [] } });
    expect(await m.sync.inspect({ url: URL_OK, key: 'wrong' })).toEqual({ kind: 'error', message: 'Could not connect: Wrong secret key' });
    m.sheet.state.down = true;
    expect(await m.sync.inspect(CONF)).toEqual({ kind: 'error', message: 'Could not connect: Failed to fetch' });
    expect(m.storage.getItem(SYNC_KEY)).toBeNull();
    expect(m.sync.connection).toBeNull();
  });
  it('empty Sheet and data on this device: uploads it with replace', async () => {
    const local = { entries: [e('a'), e('b')], funds: [f('g')] };
    const m = make({ local });
    const check = await m.sync.inspect({ url: ` ${URL_OK} `, key: ` ${KEY} ` }); // trimmed like app.js
    expect(check).toMatchObject({ kind: 'ready', keep: 'browser' });
    if (check.kind !== 'ready') throw new Error();
    expect(m.sync.finishConnect(check.conf, check.keep, check.remote)).toBeNull();
    await vi.waitFor(() => expect(m.sync.getSnapshot().status.text).toBe('Synced with Sheets'));
    expect(m.sheet.calls.map((c) => c.action)).toEqual(['list', 'replace', ]);
    expect(m.sheet.entries).toEqual(local.entries);
    expect(m.sheet.funds).toEqual(local.funds);
    expect(JSON.parse(m.storage.getItem(SYNC_KEY)!)).toEqual(CONF);
    expect(m.sync.waiting).toBe(0);
  });
  it('empty device and data in the Sheet: pulls it, with no write to the Sheet', async () => {
    const m = make({ sheet: fakeSheet({ entries: [e('s1')], funds: [f('g')] }) });
    const check = await m.sync.inspect(CONF);
    expect(check).toMatchObject({ kind: 'ready', keep: 'sheet' });
    if (check.kind !== 'ready') throw new Error();
    expect(m.sync.finishConnect(check.conf, check.keep, check.remote)).toBeNull();
    expect(m.env.local).toEqual({ entries: [e('s1')], funds: [f('g')] });
    expect(m.sheet.calls.map((c) => c.action)).toEqual(['list']);
    expect(m.sync.getSnapshot().status.text).toBe('Synced with Sheets');
    expect(m.sync.connection).toEqual(CONF);
  });
  it('both empty: connects and uploads an empty replace (as app.js)', async () => {
    const m = make();
    const check = await m.sync.inspect(CONF);
    if (check.kind !== 'ready') throw new Error();
    expect(check.keep).toBe('browser');
    m.sync.finishConnect(check.conf, check.keep);
    await vi.waitFor(() => expect(m.sheet.calls.map((c) => c.action)).toEqual(['list', 'replace']));
  });
  it('both have data: asks, with the counts, and changes nothing until chosen', async () => {
    const m = make({ sheet: fakeSheet({ entries: [e('s1'), e('s2')], funds: [] }), local: { entries: [e('a')], funds: [f('g'), f('h')] } });
    const check = await m.sync.inspect(CONF);
    expect(check).toMatchObject({ kind: 'choice', sheet: { entries: 2, funds: 0 }, device: { entries: 1, funds: 2 } });
    if (check.kind !== 'choice') throw new Error();
    expect(check.text).toBe('Your Sheet has 2 expenses and 0 funds; this browser has 1 expenses and 2 funds. Choose one complete copy for both. The other copy will be replaced. Download a backup first if needed.');
    expect(m.sync.connection).toBeNull();
    expect(m.storage.getItem(SYNC_KEY)).toBeNull();
    expect(m.sheet.calls.map((c) => c.action)).toEqual(['list']);
    expect(m.applied).toHaveLength(0);

    // choose the Sheet copy
    expect(m.sync.finishConnect(check.conf, 'sheet', check.remote)).toBeNull();
    expect(m.env.local.entries.map((x) => x.id)).toEqual(['s1', 's2']);
    expect(m.env.local.funds).toEqual([]);
  });
  it('both have data, keep this device: the Sheet is replaced by it', async () => {
    const local = { entries: [e('a')], funds: [f('g')] };
    const m = make({ sheet: fakeSheet({ entries: [e('s1'), e('s2')] }), local });
    const check = await m.sync.inspect(CONF);
    if (check.kind !== 'choice') throw new Error();
    m.sync.finishConnect(check.conf, 'browser');
    await vi.waitFor(() => expect(m.sync.getSnapshot().status.text).toBe('Synced with Sheets'));
    expect(m.sheet.entries).toEqual(local.entries);
    expect(m.sheet.funds).toEqual(local.funds);
    expect(m.sheet.calls.map((c) => c.action)).toEqual(['list', 'replace']);
  });
  it('connect drops any old queue, and can fail to save the connection without changing anything', async () => {
    const m = make({ storage: memStorage({ [QUEUE_KEY]: JSON.stringify([{ action: 'del', id: 'old' }]) }, { failWrites: true }), sheet: fakeSheet({ entries: [e('s1')] }) });
    const check = await m.sync.inspect(CONF);
    if (check.kind !== 'ready') throw new Error();
    expect(m.sync.finishConnect(check.conf, check.keep, check.remote)).toBe('Could not save this connection: blocked');
    expect(m.sync.connection).toBeNull();
    expect(m.applied).toHaveLength(0);
  });
  it('the Sheet copy keeps skipped-row reporting', async () => {
    const m = make({ sheet: fakeSheet({ entries: [e('s1'), { id: 'x', date: 'bad', amount: 1 }] }) });
    const check = await m.sync.inspect(CONF);
    if (check.kind !== 'ready') throw new Error();
    m.sync.finishConnect(check.conf, check.keep, check.remote);
    expect(m.sync.getSnapshot().status).toMatchObject({ text: 'Synced · 1 row skipped', kind: 'warn' });
  });
});

describe('disconnect', () => {
  it('clears the connection and the queue but keeps the records, and stops syncing', async () => {
    const local = { entries: [e('a')], funds: [f('g')] };
    const m = await connected({ local, online: false });
    m.storage.setItem(STORAGE_KEY, JSON.stringify(local));
    m.sync.queueAction(actions.putEntry(e('z')));
    expect(m.sync.waiting).toBe(1);
    expect(m.sync.disconnect()).toBeNull();
    expect(m.storage.getItem(SYNC_KEY)).toBeNull();
    expect(m.storage.getItem(QUEUE_KEY)).toBeNull();
    expect(m.storage.getItem(STORAGE_KEY)).not.toBeNull(); // records untouched
    expect(m.env.local).toEqual(local);
    expect(m.sync.connection).toBeNull();
    expect(m.sync.getSnapshot()).toMatchObject({ connected: false, waiting: 0, status: { text: 'Saved on this device', kind: 'local' } });
    m.env.online = true;
    m.sync.queueAction(actions.putEntry(e('after')));
    await m.sync.flush();
    expect(m.sheet.fetchFn).not.toHaveBeenCalled();
  });
  it('a send in flight when disconnecting does not touch the device afterwards', async () => {
    const m = await connected();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const inner = m.sheet.fetchFn;
    (m.sync as any).o.fetch = async (u: string, i: RequestInit) => { await gate; return inner(u, i); };
    m.sync.queueAction(actions.putEntry(e('a')));
    m.sync.disconnect();
    release();
    await vi.waitFor(() => expect(m.sync.getSnapshot().syncing).toBe(false));
    expect(m.applied).toHaveLength(0);
    expect(m.sync.getSnapshot().status.text).toBe('Saved on this device');
  });
});

describe('listeners', () => {
  it('notifies subscribers and gives stable snapshots until something changes', async () => {
    const m = await connected({ online: false });
    const seen = vi.fn();
    const off = m.sync.subscribe(seen);
    const s1 = m.sync.getSnapshot();
    expect(m.sync.getSnapshot()).toBe(s1);
    m.sync.queueAction(actions.putEntry(e('a')));
    expect(seen).toHaveBeenCalled();
    expect(m.sync.getSnapshot()).not.toBe(s1);
    off();
    seen.mockClear();
    m.sync.wentOffline();
    expect(seen).not.toHaveBeenCalled();
  });
});

describe('QR codes in the Sheet', () => {
  const img = (n = 1) => 'data:image/jpeg;base64,' + 'QUJD'.repeat(n);
  const q = (id: string, over: Partial<QrCode> = {}): QrCode => ({ id, label: 'Seller ' + id, note: '', image: img(), ...over });
  const actionsSent = (sheet: ReturnType<typeof fakeSheet>) => sheet.calls.map((c) => c.action);

  it('first sync with an updated script: joins both lists, uploads the codes only on this device', async () => {
    const sheet = fakeSheet({ qr: true, qrCodes: [q('s1'), q('both', { label: 'Sheet copy' })] });
    const m = await connected({ sheet, qr: [q('both', { label: 'Phone copy' }), q('p1')] });
    await m.sync.flush();
    expect(actionsSent(sheet)).toEqual(['list', 'listQr', 'putQr']);
    expect(sheet.qrCodes.map((c) => c.id).sort()).toEqual(['both', 'p1', 's1']);
    // The Sheet's copy wins for a code on both; nothing on the phone is lost.
    expect(m.env.qr.map((c) => c.id).sort()).toEqual(['both', 'p1', 's1']);
    expect(m.env.qr.find((c) => c.id === 'both')!.label).toBe('Sheet copy');
    expect(m.sync.getSnapshot().qr).toBe('on');
    expect(JSON.parse(m.storage.getItem(QR_SYNC_KEY)!)).toEqual({ stamp: 'v1', support: 'on' });
  });

  it('downloads the QR list only when the Sheet says it changed', async () => {
    const sheet = fakeSheet({ qr: true, qrCodes: [q('s1')] });
    const m = await connected({ sheet });
    await m.sync.flush();
    sheet.calls.length = 0;
    await m.sync.flush();
    expect(actionsSent(sheet)).toEqual(['list']); // nothing new: no big download
    sheet.editQr([q('s1'), q('s2')]);
    await m.sync.flush();
    expect(actionsSent(sheet)).toEqual(['list', 'list', 'listQr']);
    expect(m.env.qr.map((c) => c.id)).toEqual(['s1', 's2']);
  });

  it('a code deleted in the Sheet (another phone) is removed here too', async () => {
    const sheet = fakeSheet({ qr: true, qrCodes: [q('a'), q('b')] });
    const m = await connected({ sheet });
    await m.sync.flush();
    sheet.editQr([q('a')]);
    await m.sync.flush();
    expect(m.env.qr.map((c) => c.id)).toEqual(['a']);
  });

  it('own adds, edits and deletes go through the queue without downloading the list again', async () => {
    const sheet = fakeSheet({ qr: true });
    const m = await connected({ sheet });
    await m.sync.flush();
    sheet.calls.length = 0;
    m.env.qr = [q('n1')];
    m.sync.putQr(q('n1'));
    await vi.waitFor(() => expect(m.sync.getSnapshot().syncing).toBe(false));
    m.env.qr = [];
    m.sync.delQr('n1');
    await vi.waitFor(() => expect(sheet.calls.length).toBe(2));
    await vi.waitFor(() => expect(m.sync.getSnapshot().syncing).toBe(false));
    expect(actionsSent(sheet)).toEqual(['putQr', 'delQr']);
    expect(sheet.qrCodes).toEqual([]);
    expect(m.sync.waiting).toBe(0);
  });

  it('a QR change made offline waits in the queue with the expenses, in order', async () => {
    const sheet = fakeSheet({ qr: true });
    const m = await connected({ sheet });
    await m.sync.flush();
    m.env.online = false;
    m.sync.putQr(q('x'));
    m.sync.queueAction(actions.putEntry({ date: '2026-12-02', amount: 5, category: 'Grocery', description: 'milk', note: '' }));
    expect(m.sync.waiting).toBe(2);
    expect(readQueue(m.storage).map((o) => o.action)).toEqual(['putQr', 'put']);
    m.env.online = true;
    sheet.calls.length = 0;
    await m.sync.flush();
    expect(actionsSent(sheet)).toEqual(['putQr', 'put']);
    expect(sheet.qrCodes.map((c) => c.id)).toEqual(['x']);
  });

  it('importing a backup (replace) does not drop QR codes waiting to be sent', async () => {
    const sheet = fakeSheet({ qr: true });
    const m = await connected({ sheet, online: false });
    m.sync.putQr(q('x'));
    m.sync.queueAction(actions.replaceAll({ entries: [e('a')], funds: [] }));
    expect(readQueue(m.storage).map((o) => o.action)).toEqual(['putQr', 'replace']);
  });

  it('QR codes are real in sample mode: their changes are queued and sent once sample mode ends', async () => {
    const sheet = fakeSheet({ qr: true });
    const m = await connected({ sheet, sample: true });
    m.sync.putQr(q('x'));
    expect(m.sync.waiting).toBe(1);
    await m.sync.flush();
    expect(sheet.calls).toEqual([]);
    m.env.sample = false;
    await m.sync.flush();
    expect(sheet.qrCodes.map((c) => c.id)).toEqual(['x']);
  });

  it('an old script (no QR support): codes stay here, nothing QR is sent, expenses still sync', async () => {
    const sheet = fakeSheet({ entries: [e('a')] });
    const m = await connected({ sheet, qr: [q('p1')] });
    m.sync.putQr(q('p1'));
    m.sync.queueAction(actions.delEntry('a'));
    await vi.waitFor(() => expect(m.sync.waiting).toBe(0));
    await vi.waitFor(() => expect(m.sync.getSnapshot().syncing).toBe(false));
    // The putQr got "Unknown action" and was dropped; the del behind it went through.
    expect(actionsSent(sheet)).toEqual(['putQr', 'del']);
    expect(sheet.entries).toEqual([]);
    expect(m.sync.getSnapshot().status.kind).toBe('ok');
    expect(m.sync.getSnapshot().qr).toBe('old');
    expect(m.env.qr.map((c) => c.id)).toEqual(['p1']);
    sheet.calls.length = 0;
    m.sync.putQr(q('p2'));
    expect(m.sync.waiting).toBe(0); // not even queued any more
  });

  it('an old script found by a plain list also turns QR sync off', async () => {
    const m = await connected({ sheet: fakeSheet() });
    await m.sync.flush();
    expect(m.sync.getSnapshot().qr).toBe('old');
    expect(m.sheet.calls.map((c) => c.action)).toEqual(['list']);
  });

  it('after the script is updated, the next sync turns QR sync on and uploads this device\'s codes', async () => {
    const storage = memStorage({ [QR_SYNC_KEY]: JSON.stringify({ stamp: null, support: 'old' }) });
    const sheet = fakeSheet({ qr: true });
    const m = await connected({ sheet, storage, qr: [q('p1')] });
    await m.sync.flush();
    expect(m.sync.getSnapshot().qr).toBe('on');
    expect(sheet.qrCodes.map((c) => c.id)).toEqual(['p1']);
  });

  it('a code the Sheet refuses is dropped instead of blocking the queue; oversize codes are never sent', async () => {
    const sheet = fakeSheet({ qr: true });
    const m = await connected({ sheet, online: false });
    m.sync.putQr(q('bad', { label: 'REFUSE' }));
    m.sync.putQr(q('nolabel', { label: '' }));
    m.sync.putQr(q('huge', { image: img(Math.ceil(QR_SHEET_MAX / 4)) }));
    m.sync.putQr(q('ok'));
    expect(readQueue(m.storage).map((o) => (o as { code: QrCode }).code.id)).toEqual(['bad', 'ok']);
    m.env.online = true;
    await m.sync.flush();
    expect(m.sync.waiting).toBe(0);
    expect(sheet.qrCodes.map((c) => c.id)).toEqual(['ok']);
  });

  it('a network failure on a QR request keeps it queued to retry', async () => {
    const sheet = fakeSheet({ qr: true });
    const m = await connected({ sheet });
    await m.sync.flush();
    sheet.state.down = true;
    m.sync.putQr(q('x'));
    await vi.waitFor(() => expect(m.sync.getSnapshot().syncing).toBe(false));
    expect(m.sync.waiting).toBe(1);
    sheet.state.down = false;
    await m.sync.flush();
    expect(sheet.qrCodes.map((c) => c.id)).toEqual(['x']);
  });

  it('connect keeping the Sheet copy joins the QR lists straight away', async () => {
    const sheet = fakeSheet({ qr: true, entries: [e('a')], qrCodes: [q('s1')] });
    const m = make({ sheet, qr: [q('p1')] });
    const check = await m.sync.inspect(CONF);
    if (check.kind !== 'ready') throw new Error(check.kind);
    m.sync.finishConnect(check.conf, check.keep, check.remote);
    await vi.waitFor(() => expect(sheet.qrCodes.length).toBe(2));
    await vi.waitFor(() => expect(m.sync.getSnapshot().syncing).toBe(false));
    expect(m.env.qr.map((c) => c.id).sort()).toEqual(['p1', 's1']);
  });

  it('disconnect forgets what it knew about the Sheet\'s QR codes', async () => {
    const sheet = fakeSheet({ qr: true });
    const m = await connected({ sheet });
    await m.sync.flush();
    m.sync.disconnect();
    expect(m.storage.getItem(QR_SYNC_KEY)).toBeNull();
    expect(m.sync.getSnapshot().qr).toBe('unknown');
  });
});

describe('fixed costs in the Sheet', () => {
  const fc = (id: string, over: Partial<FixedCost> = {}): FixedCost => ({ id, name: 'Bill ' + id, amount: 50, category: 'Bills', dueDay: 5, ...over });
  const sent = (sheet: ReturnType<typeof fakeSheet>) => sheet.calls.map((c) => c.action);

  it('an old script: fixed costs stay on the device, nothing fixed is sent or queued', async () => {
    const sheet = fakeSheet({ entries: [e('a')] });
    const m = await connected({ sheet, fixed: [fc('r')] });
    m.sync.putFixed(fc('r')); // queued before the first answer: the Sheet says "Unknown action", it is dropped
    await vi.waitFor(() => expect(m.sync.getSnapshot().syncing).toBe(false));
    await vi.waitFor(() => expect(m.sync.waiting).toBe(0));
    expect(m.sync.getSnapshot().fixed).toBe('old');
    expect(m.env.fixed.map((x) => x.id)).toEqual(['r']);
    sheet.calls.length = 0;
    m.sync.putFixed(fc('s'));
    m.sync.delFixed('r');
    expect(m.sync.waiting).toBe(0);
    await m.sync.flush();
    expect(sent(sheet)).toEqual(['list']);
    expect(JSON.parse(m.storage.getItem(FIXED_SYNC_KEY)!)).toEqual({ support: 'old', merged: false });
  });

  it('first sync with an updated script joins both lists (device wins) and uploads device-only items', async () => {
    const sheet = fakeSheet({ fixed: true, fixedCosts: [fc('s1'), fc('both', { name: 'Sheet copy' })] });
    const m = await connected({ sheet, fixed: [fc('both', { name: 'Phone copy' }), fc('p1')] });
    await m.sync.flush();
    expect(sent(sheet)).toEqual(['list', 'putFixed', 'putFixed']);
    expect(sheet.fixedCosts.map((x) => x.id).sort()).toEqual(['both', 'p1', 's1']);
    expect(sheet.fixedCosts.find((x) => x.id === 'both').name).toBe('Phone copy');
    expect(m.env.fixed.map((x) => x.id).sort()).toEqual(['both', 'p1', 's1']);
    expect(m.sync.getSnapshot()).toMatchObject({ fixed: 'on', waiting: 0, status: { kind: 'ok' } });
    expect(JSON.parse(m.storage.getItem(FIXED_SYNC_KEY)!)).toEqual({ support: 'on', merged: true });
  });

  it('later pulls replace the device list with the Sheet\'s, and queue nothing', async () => {
    const sheet = fakeSheet({ fixed: true, fixedCosts: [fc('a')] });
    const m = await connected({ sheet, fixed: [fc('a')] });
    await m.sync.flush();
    sheet.editFixed([fc('a', { amount: 75 }), fc('b')]);
    sheet.calls.length = 0;
    await m.sync.flush();
    expect(sent(sheet)).toEqual(['list']);
    expect(m.env.fixed.map((x) => [x.id, x.amount])).toEqual([['a', 75], ['b', 50]]);
    sheet.editFixed([]);
    await m.sync.flush();
    expect(m.env.fixed).toEqual([]);
    expect(m.sync.waiting).toBe(0);
  });

  it('save, delete and undo go through the queue, in order, and wait offline', async () => {
    const sheet = fakeSheet({ fixed: true });
    const m = await connected({ sheet });
    await m.sync.flush();
    m.env.online = false;
    m.sync.putFixed(fc('x'));
    m.sync.queueAction(actions.delEntry('nothing'));
    m.sync.delFixed('x');
    m.sync.putFixed(fc('x', { name: 'Back' }));
    expect(m.sync.waiting).toBe(4);
    m.env.online = true;
    sheet.calls.length = 0;
    await m.sync.flush();
    expect(sent(sheet)).toEqual(['putFixed', 'del', 'delFixed', 'putFixed', ]);
    expect(sheet.fixedCosts.map((x) => x.name)).toEqual(['Back']);
  });

  it('a refused fixed cost is dropped and does not block the queue; sample mode queues nothing', async () => {
    const sheet = fakeSheet({ fixed: true });
    const m = await connected({ sheet, online: false });
    m.sync.putFixed(fc('bad', { name: 'REFUSE' }));
    m.sync.putFixed(fc('ok'));
    m.env.online = true;
    await m.sync.flush();
    expect(m.sync.waiting).toBe(0);
    expect(sheet.fixedCosts.map((x) => x.id)).toEqual(['ok']);
    expect(m.sync.getSnapshot().fixed).toBe('on');
    m.env.sample = true;
    m.sync.putFixed(fc('s'));
    expect(m.sync.waiting).toBe(0);
  });

  it('a network failure keeps the fixed cost queued to retry', async () => {
    const sheet = fakeSheet({ fixed: true });
    const m = await connected({ sheet });
    await m.sync.flush();
    sheet.state.down = true;
    m.sync.putFixed(fc('x'));
    await vi.waitFor(() => expect(m.sync.getSnapshot().syncing).toBe(false));
    expect(m.sync.waiting).toBe(1);
    sheet.state.down = false;
    await m.sync.flush();
    expect(sheet.fixedCosts.map((x) => x.id)).toEqual(['x']);
  });

  it('after the script is updated, the next sync merges; disconnect forgets the state', async () => {
    const storage = memStorage({ [FIXED_SYNC_KEY]: JSON.stringify({ support: 'old', merged: false }) });
    const sheet = fakeSheet({ fixed: true });
    const m = await connected({ sheet, storage, fixed: [fc('p1')] });
    await m.sync.flush();
    expect(m.sync.getSnapshot().fixed).toBe('on');
    expect(sheet.fixedCosts.map((x) => x.id)).toEqual(['p1']);
    m.sync.disconnect();
    expect(m.storage.getItem(FIXED_SYNC_KEY)).toBeNull();
    expect(m.sync.getSnapshot().fixed).toBe('unknown');
  });
});

describe('jars in the Sheet', () => {
  const mv = (id: string, amount = 10): Jar['moves'][number] => ({ id, date: '2026-12-01', amount, note: '' });
  const jar = (id: string, over: Partial<Jar> = {}): Jar => ({ id, name: 'Jar ' + id, emoji: '🏝️', color: '#22c495', goal: 100, created: '2026-12-01', moves: [], ...over });
  const fields = ({ moves: _m, ...f }: Jar) => f;
  const sent = (sheet: ReturnType<typeof fakeSheet>) => sheet.calls.map((c) => c.action);

  it('an old script: jars stay on the device, nothing jar is sent or queued', async () => {
    const sheet = fakeSheet({ entries: [e('a')] });
    const m = await connected({ sheet, jars: [jar('r', { moves: [mv('m')] })] });
    m.sync.putJar(jar('r')); // queued before the first answer: the Sheet says "Unknown action", it is dropped
    await vi.waitFor(() => expect(m.sync.getSnapshot().syncing).toBe(false));
    await vi.waitFor(() => expect(m.sync.waiting).toBe(0));
    expect(m.sync.getSnapshot().jars).toBe('old');
    expect(m.env.jars.map((x) => x.id)).toEqual(['r']);
    sheet.calls.length = 0;
    m.sync.putJar(jar('s'));
    m.sync.putJarMove('r', mv('n'));
    m.sync.delJarMove('m');
    m.sync.delJar('r');
    expect(m.sync.waiting).toBe(0);
    await m.sync.flush();
    expect(sent(sheet)).toEqual(['list']);
    expect(JSON.parse(m.storage.getItem(JARS_SYNC_KEY)!)).toEqual({ support: 'old', merged: false });
  });

  it('jars made while the script was old reach the Sheet, and another phone, once the script is updated', async () => {
    const start: { entries: unknown[]; jars: boolean } = { entries: [], jars: false };
    const sheet = fakeSheet(start);
    const partner = await connected({ sheet, jars: [jar('p', { moves: [mv('m', 50)] })] });
    await partner.sync.flush();
    expect(partner.sync.getSnapshot().jars).toBe('old');
    expect(sheet.jarList).toEqual([]);
    start.jars = true; // the new Code.gs is deployed
    await partner.sync.flush();
    expect(partner.sync.getSnapshot().jars).toBe('on');
    expect(sheet.jarList.map((j) => j.id)).toEqual(['p']);
    expect(sheet.jarList[0].moves.map((x: any) => x.id)).toEqual(['m']);
    const me = await connected({ sheet, jars: [] });
    await me.sync.flush();
    expect(me.env.jars.map((x) => x.id)).toEqual(['p']);
    expect(me.env.jars[0].moves.map((x) => x.amount)).toEqual([50]);
  });

  it('Send to Google Sheet: an old script says exactly what to do and sends nothing', async () => {
    const sheet = fakeSheet({ entries: [] });
    const m = await connected({ sheet, jars: [jar('p', { moves: [mv('m')] })] });
    const r = await m.sync.exportJars();
    expect(r).toEqual({ ok: false, text: JARS_OLD_SCRIPT });
    expect(m.sync.getSnapshot().jars).toBe('old');
    expect(sent(sheet).every((a) => a === 'list')).toBe(true);
    expect(m.env.jars.map((x) => x.id)).toEqual(['p']);
  });

  it('Send to Google Sheet: after the script is updated it uploads every jar, checks them, and syncs from then on', async () => {
    const start: { entries: unknown[]; jars: boolean; jarList: unknown[] } = { entries: [], jars: false, jarList: [] };
    const sheet = fakeSheet(start);
    const m = await connected({ sheet, jars: [jar('p', { moves: [mv('m', 50)] }), jar('q')] });
    await m.sync.flush();
    expect(m.sync.getSnapshot().jars).toBe('old');
    start.jars = true;
    const r = await m.sync.exportJars();
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/^2 jars in your Google Sheet/);
    expect(sheet.jarList.map((j) => j.id).sort()).toEqual(['p', 'q']);
    expect(m.sync.getSnapshot()).toMatchObject({ jars: 'on', waiting: 0 });
    // From then on a change goes straight to the Sheet.
    m.sync.putJarMove('q', mv('n', 5));
    await vi.waitFor(() => expect(sheet.jarList.find((j) => j.id === 'q').moves).toHaveLength(1));
  });

  it('Send to Google Sheet: not connected, or sample mode, sends nothing and says why', async () => {
    const m = make({ jars: [jar('p')] });
    expect(await m.sync.exportJars()).toEqual({ ok: false, text: 'Connect your Google Sheet first: Settings → Google Sheets.' });
  });

  it('first sync joins jars by id and moves by move id (device wins) and uploads device-only items', async () => {
    const sheet = fakeSheet({ jars: true, jarList: [jar('s1', { moves: [mv('x')] }), jar('both', { name: 'Sheet copy', moves: [mv('a'), mv('only-sheet')] })] });
    const m = await connected({ sheet, jars: [jar('both', { name: 'Phone copy', moves: [mv('a'), mv('only-phone')] }), jar('p1', { moves: [mv('p')] })] });
    await m.sync.flush();
    expect(sent(sheet)).toEqual(['list', 'putJar', 'putJarMove', 'putJar', 'putJarMove']);
    expect(sheet.jarList.map((j) => j.id).sort()).toEqual(['both', 'p1', 's1']);
    const both = sheet.jarList.find((j) => j.id === 'both');
    expect(both.name).toBe('Phone copy');
    expect(both.moves.map((x: any) => x.id).sort()).toEqual(['a', 'only-phone', 'only-sheet']);
    const local = m.env.jars.find((j) => j.id === 'both')!;
    expect(local.moves.map((x) => x.id).sort()).toEqual(['a', 'only-phone', 'only-sheet']);
    expect(m.env.jars.map((x) => x.id).sort()).toEqual(['both', 'p1', 's1']);
    expect(m.sync.getSnapshot()).toMatchObject({ jars: 'on', waiting: 0, status: { kind: 'ok' } });
    expect(JSON.parse(m.storage.getItem(JARS_SYNC_KEY)!)).toEqual({ support: 'on', merged: true });
  });

  it('later pulls replace the device jars with the Sheet\'s, and queue nothing', async () => {
    const sheet = fakeSheet({ jars: true, jarList: [jar('a', { moves: [mv('m')] })] });
    const m = await connected({ sheet, jars: [jar('a', { moves: [mv('m')] })] });
    await m.sync.flush();
    sheet.editJars([jar('a', { moves: [mv('m'), mv('m2', -5)] }), jar('b')]);
    sheet.calls.length = 0;
    await m.sync.flush();
    expect(sent(sheet)).toEqual(['list']);
    expect(m.env.jars.map((x) => [x.id, x.moves.length])).toEqual([['a', 2], ['b', 0]]);
    sheet.editJars([]);
    await m.sync.flush();
    expect(m.env.jars).toEqual([]);
    expect(m.sync.waiting).toBe(0);
  });

  it('jar and move changes go through the queue in order', async () => {
    const sheet = fakeSheet({ jars: true });
    const m = await connected({ sheet });
    await m.sync.flush();
    sheet.calls.length = 0;
    m.sync.putJar(jar('j'));
    m.sync.putJarMove('j', mv('m1'));
    m.sync.delJarMove('m1');
    await vi.waitFor(() => expect(m.sync.waiting).toBe(0));
    expect(sent(sheet).slice(0, 3)).toEqual(['putJar', 'putJarMove', 'delJarMove']);
    expect(sheet.jarList.map((j) => [j.id, j.moves.length])).toEqual([['j', 0]]);
    expect(sheet.calls[0].jar).toEqual(fields(jar('j')));
    m.sync.delJar('j');
    await vi.waitFor(() => expect(m.sync.waiting).toBe(0));
    expect(sheet.jarList).toEqual([]);
  });

  it('a refused jar is dropped and does not block the queue; sample mode queues nothing', async () => {
    const sheet = fakeSheet({ jars: true });
    const m = await connected({ sheet, online: false });
    m.sync.putJar(jar('bad', { name: 'REFUSE' }));
    m.sync.putJar(jar('ok'));
    m.env.online = true;
    await m.sync.flush();
    expect(m.sync.waiting).toBe(0);
    expect(sheet.jarList.map((x) => x.id)).toEqual(['ok']);
    expect(m.sync.getSnapshot().jars).toBe('on');
    m.env.sample = true;
    m.sync.putJar(jar('s'));
    m.sync.putJarMove('ok', mv('z'));
    expect(m.sync.waiting).toBe(0);
  });

  it('after the script is updated, the next sync merges; disconnect forgets the state', async () => {
    const storage = memStorage({ [JARS_SYNC_KEY]: JSON.stringify({ support: 'old', merged: false }) });
    const sheet = fakeSheet({ jars: true });
    const m = await connected({ sheet, storage, jars: [jar('p1', { moves: [mv('m')] })] });
    await m.sync.flush();
    expect(m.sync.getSnapshot().jars).toBe('on');
    expect(sheet.jarList.map((x) => [x.id, x.moves.length])).toEqual([['p1', 1]]);
    m.sync.disconnect();
    expect(m.storage.getItem(JARS_SYNC_KEY)).toBeNull();
    expect(m.sync.getSnapshot().jars).toBe('unknown');
  });
});

describe('settings sync (limits, saved categories, pinned jar)', () => {
  const dev = (over: Partial<Settings> = {}): Settings => ({ defaultBudget: null, budgets: {}, savedCategories: [], pinnedJar: null, ...over });
  const settingsCalls = (sheet: ReturnType<typeof fakeSheet>) => sheet.calls.filter((c) => c.action === 'putSettings');

  it('an old script (no settings in its answers) is noted, and nothing is sent', async () => {
    const sheet = fakeSheet({ jars: true, fixed: true });
    const m = await connected({ sheet, settings: dev({ defaultBudget: 2000 }) });
    await m.sync.flush();
    expect(m.sync.getSnapshot().settings).toBe('old');
    m.sync.putSettings({ defaultBudget: 1 });
    expect(m.sync.waiting).toBe(0);
    expect(settingsCalls(sheet)).toEqual([]);
    expect(JSON.parse(m.storage.getItem(SETTINGS_SYNC_KEY)!)).toEqual({ support: 'old', merged: false });
  });

  it('"Unknown action" for putSettings turns it into old and drops the request', async () => {
    const sheet = fakeSheet({ jars: true, fixed: true });
    const m = await connected({ sheet, online: false });
    m.sync.putSettings({ pinnedJar: 'j' });
    expect(m.sync.waiting).toBe(1);
    m.env.online = true;
    await m.sync.flush();
    expect(m.sync.getSnapshot().settings).toBe('old');
    expect(m.sync.waiting).toBe(0);
  });

  it('first sync: the Sheet\'s keys replace the device\'s, device-only keys are uploaded once', async () => {
    const sheet = fakeSheet({ jars: true, fixed: true, settings: true, settingsObj: { defaultBudget: 3000, savedCategories: ['Gym'] } });
    const m = await connected({ sheet, settings: dev({ defaultBudget: 999, budgets: { '2026-12': 1500 }, savedCategories: ['Pets'], pinnedJar: 'j1' }) });
    await m.sync.flush();
    expect(m.appliedSettings[0]).toEqual({ defaultBudget: 3000, savedCategories: ['Gym'] });
    expect(m.env.settings).toEqual(dev({ defaultBudget: 3000, budgets: { '2026-12': 1500 }, savedCategories: ['Gym'], pinnedJar: 'j1' }));
    const ups = settingsCalls(sheet);
    expect(ups).toHaveLength(1);
    expect(ups[0].settings).toEqual({ budgets: { '2026-12': 1500 }, pinnedJar: 'j1' });
    expect(sheet.settingsObj).toMatchObject({ defaultBudget: 3000, budgets: { '2026-12': 1500 }, pinnedJar: 'j1' });
    expect(m.sync.getSnapshot()).toMatchObject({ settings: 'on', waiting: 0 });
    expect(JSON.parse(m.storage.getItem(SETTINGS_SYNC_KEY)!)).toEqual({ support: 'on', merged: true });
  });

  it('first sync with nothing on the device uploads nothing and takes the Sheet\'s values', async () => {
    const sheet = fakeSheet({ jars: true, fixed: true, settings: true, settingsObj: { budgets: { '2027-01': null }, pinnedJar: 'x' } });
    const m = await connected({ sheet });
    await m.sync.flush();
    expect(settingsCalls(sheet)).toEqual([]);
    expect(m.env.settings).toEqual(dev({ budgets: { '2027-01': null }, pinnedJar: 'x' }));
  });

  it('later pulls replace the device\'s values with the Sheet\'s and queue nothing', async () => {
    const sheet = fakeSheet({ jars: true, fixed: true, settings: true, settingsObj: { defaultBudget: 100 } });
    const m = await connected({ sheet });
    await m.sync.flush();
    sheet.editSettings({ defaultBudget: 250, savedCategories: ['A', 'B'], pinnedJar: 'p' });
    sheet.calls.length = 0;
    await m.sync.flush();
    expect(m.sync.waiting).toBe(0);
    expect(sheet.calls.map((c) => c.action)).toEqual(['list']);
    expect(m.env.settings).toEqual(dev({ defaultBudget: 250, savedCategories: ['A', 'B'], pinnedJar: 'p' }));
    // A device-only value that is not in the Sheet is not uploaded after the first merge.
    m.env.settings = { ...m.env.settings, budgets: { '2026-12': 5 } };
    await m.sync.flush();
    expect(settingsCalls(sheet)).toEqual([]);
  });

  it('a change goes through the queue; sample mode queues nothing; a refused one is dropped', async () => {
    const sheet = fakeSheet({ jars: true, fixed: true, settings: true });
    const m = await connected({ sheet });
    await m.sync.flush();
    m.sync.putSettings({ defaultBudget: 1800, pinnedJar: 'j' });
    await vi.waitFor(() => expect(m.sync.waiting).toBe(0));
    expect(sheet.settingsObj).toEqual({ defaultBudget: 1800, pinnedJar: 'j' });
    m.sync.putSettings({ pinnedJar: 'REFUSE' });
    await vi.waitFor(() => expect(m.sync.waiting).toBe(0));
    expect(m.sync.getSnapshot().settings).toBe('on');
    m.env.sample = true;
    m.sync.putSettings({ defaultBudget: 5 });
    expect(m.sync.waiting).toBe(0);
  });

  it('offline: changes wait in the queue and are sent when back online', async () => {
    const sheet = fakeSheet({ jars: true, fixed: true, settings: true });
    const m = await connected({ sheet, online: false });
    m.sync.putSettings({ savedCategories: ['Pets'] });
    expect(m.sync.waiting).toBe(1);
    m.env.online = true;
    await m.sync.flush();
    expect(sheet.settingsObj).toEqual({ savedCategories: ['Pets'] });
  });

  it('recheck flips old to on once the script has fixed costs, jars and settings; stays old until then', async () => {
    const start: { jars: boolean; fixed: boolean; settings: boolean } = { jars: true, fixed: true, settings: false };
    const sheet = fakeSheet(start);
    const m = await connected({ sheet, settings: dev({ defaultBudget: 700 }) });
    await m.sync.flush();
    expect(m.sync.getSnapshot().settings).toBe('old');
    expect(await m.sync.recheck()).toEqual({ ok: false, text: SCRIPT_OUT_OF_DATE });
    expect(m.sync.getSnapshot().settings).toBe('old');
    start.settings = true;
    const r = await m.sync.recheck();
    expect(r.ok).toBe(true);
    expect(m.sync.getSnapshot()).toMatchObject({ fixed: 'on', jars: 'on', settings: 'on' });
    expect(sheet.settingsObj).toEqual({ defaultBudget: 700 }); // the device's limit joined the Sheet
  });

  it('recheck: not connected, sample or offline say why and send nothing', async () => {
    expect((await make().sync.recheck()).ok).toBe(false);
    const m = await connected({ online: false });
    expect(await m.sync.recheck()).toMatchObject({ ok: false, text: expect.stringMatching(/offline/) });
    expect(m.sheet.calls).toEqual([]);
    const s = await connected({ sample: true });
    expect((await s.sync.recheck()).text).toMatch(/Sample/);
  });

  it('connecting to an old script marks settings old; disconnect forgets the state', async () => {
    const sheet = fakeSheet({ jars: true, fixed: true });
    const m = make({ sheet });
    const check = await m.sync.inspect(CONF);
    if (check.kind !== 'ready') throw new Error('expected ready');
    expect(m.sync.finishConnect(check.conf, check.keep, check.remote)).toBeNull();
    await vi.waitFor(() => expect(m.sync.getSnapshot().settings).toBe('old'));
    m.sync.disconnect();
    expect(m.storage.getItem(SETTINGS_SYNC_KEY)).toBeNull();
    expect(m.sync.getSnapshot().settings).toBe('unknown');
  });
});
