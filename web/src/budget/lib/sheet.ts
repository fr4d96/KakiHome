import { cleanFixedCosts, cleanJars, cleanQrCodes, mergeQr, normalise } from './backup';
import { cleanSettings, hasValue, SETTING_KEYS, type Settings } from './settings';
import type { BudgetAction } from './store';
import type { BudgetRecords, Entry, FixedCost, Fund, Jar, JarMove, QrCode } from './types';

/**
 * Google Sheet sync, ported from KakiBudget's app.js (`api`, `queueOperation`, `flush`, `applyRemote`, connect and
 * disconnect). Framework-free: storage, fetch, the online check and the way records reach the app are all injected.
 *
 * The Google Sheet stays the source of truth. The Apps Script (`Code.gs`) understands list / put / del / putFund /
 * delFund / replace, and since KakiHome 2.2.0 also listQr / putQr / delQr (payment QR codes, `docs/apps-script/Code.gs`).
 * Every request carries the secret `key`; every answer is `{ok, entries, funds}` or `{ok: false, error}`. An updated
 * script adds `qr: {stamp}` to every answer; an older one has no `qr`, and QR codes then simply stay on the device.
 * Since the Sheet-first update every answer also carries `settings` (monthly limits, saved categories, pinned jar: the
 * Settings tab); a script without it is "out of date" and the app pauses saving until it is updated. Other preferences
 * (hide amounts, reduce motion, quests) stay on the device.
 */

/** Same keys as KakiBudget, so values written by either app are understood by the other. */
export const SYNC_KEY = 'house-spending-tracker.sync';
export const QUEUE_KEY = 'house-spending-tracker.queue';
/** KakiHome only: which QR list this device last took from the Sheet, and whether the Sheet's script knows QR codes. */
export const QR_SYNC_KEY = 'kakibudget.qr-sync.v1';
/** KakiHome only: whether the Sheet's script keeps the fixed-costs list, and whether this device has joined its list with it. */
export const FIXED_SYNC_KEY = 'kakibudget.fixed-sync.v1';
/** KakiHome only: whether the Sheet's script keeps savings jars, and whether this device has joined its jars with it. */
export const JARS_SYNC_KEY = 'kakibudget.jars-sync.v1';
/** KakiHome only: whether the Sheet's script keeps the settings (limits, saved categories, pinned jar), and whether this device has joined its settings with it. */
export const SETTINGS_SYNC_KEY = 'kakibudget.settings-sync.v1';
/** Largest image a QR code may have to be kept in the Sheet (Code.gs refuses bigger; it splits images over cells). */
export const QR_SHEET_MAX = 1_000_000;
export const TIMEOUT_MS = 20000;

export type SheetConfig = { url: string; key: string };

/** One request body, minus the `key` (added when sending). */
export type SheetOp =
  | { action: 'list' }
  | { action: 'put'; entry: Entry }
  | { action: 'del'; id: string }
  | { action: 'putFund'; fund: Fund }
  | { action: 'delFund'; id: string }
  | { action: 'replace'; entries: Entry[]; funds: Fund[] }
  | { action: 'listQr' }
  | { action: 'putQr'; code: QrCode }
  | { action: 'delQr'; id: string }
  | { action: 'putFixed'; fixed: FixedCost }
  | { action: 'delFixed'; id: string }
  | { action: 'putJar'; jar: Omit<Jar, 'moves'> }
  | { action: 'delJar'; id: string }
  | { action: 'putJarMove'; jarId: string; move: JarMove }
  | { action: 'delJarMove'; id: string }
  | { action: 'putSettings'; settings: Partial<Settings> };

/** `qr` comes only from an updated Code.gs: the QR tab's fingerprint, and for putQr / delQr the one from before. */
export type SheetResponse = { ok: true; entries: unknown[]; funds?: unknown[]; qr?: { stamp: string; prev?: string }; qrCodes?: unknown[]; fixedCosts?: unknown[]; jars?: unknown[]; settings?: Record<string, unknown> };

/** Does the connected Sheet keep QR codes? 'unknown' until it has answered once. */
export type QrSupport = 'unknown' | 'on' | 'old';

const QR_ACTIONS = new Set(['listQr', 'putQr', 'delQr']);
export const isQrOp = (op: { action: string }): boolean => QR_ACTIONS.has(op.action);
/** A QR request the Sheet will never accept: an old script, or a code it refuses. Dropped instead of retried. */
const permanentQrError = (msg: string): boolean => /^Unknown action|^Bad QR code/.test(msg);
/** Does the connected Sheet keep the fixed-costs list? 'unknown' until it has answered once. */
export type FixedSupport = 'unknown' | 'on' | 'old';

const FIXED_ACTIONS = new Set(['putFixed', 'delFixed']);
export const isFixedOp = (op: { action: string }): boolean => FIXED_ACTIONS.has(op.action);
/** A fixed-cost request the Sheet will never accept: an old script, or a cost it refuses. Dropped instead of retried. */
const permanentFixedError = (msg: string): boolean => /^Unknown action|^Bad fixed cost/.test(msg);
/** Does the connected Sheet keep savings jars? 'unknown' until it has answered once. */
export type JarSupport = 'unknown' | 'on' | 'old';

const JAR_ACTIONS = new Set(['putJar', 'delJar', 'putJarMove', 'delJarMove']);
export const isJarOp = (op: { action: string }): boolean => JAR_ACTIONS.has(op.action);
/** A jar request the Sheet will never accept: an old script, or a jar or move it refuses. Dropped instead of retried. */
const permanentJarError = (msg: string): boolean => /^Unknown action|^Bad jar/.test(msg);
/** Does the connected Sheet keep the settings? 'unknown' until it has answered once. */
export type SettingsSupport = 'unknown' | 'on' | 'old';

export const isSettingsOp = (op: { action: string }): boolean => op.action === 'putSettings';
/** A settings request the Sheet will never accept: an old script, or a value it refuses. Dropped instead of retried. */
const permanentSettingsError = (msg: string): boolean => /^Unknown action|^Bad setting/.test(msg);
const isSettingsAnswer = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** A code small and clean enough to keep in the Sheet. */
export const qrSheetable = (q: QrCode): boolean => q.image.length <= QR_SHEET_MAX && cleanQrCodes([q]).length === 1;

export type SyncKind = 'local' | 'idle' | 'ok' | 'busy' | 'warn';
export type SyncStatus = { text: string; kind: SyncKind; detail: string };

export type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type FetchFn = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Shown when the Sheet's Apps Script is older than this app: exactly what to do in the Sheet. Saving waits until it is updated. */
export const SCRIPT_OUT_OF_DATE =
  "Your Sheet's Apps Script is the old version, so saving is paused. In the Sheet: Extensions → Apps Script, " +
  'paste in the new Code.gs and save, then Deploy → Manage deployments → ✎ Edit → Version: New version → Deploy ' +
  '(not "New deployment": that makes a new link). Then tap Check again. Everything is safe on this phone.';
export const JARS_OLD_SCRIPT = SCRIPT_OUT_OF_DATE;

/** app.js `validSyncURL`: https, script.google.com or script.googleusercontent.com, no credentials, no port. */
export function validSyncUrl(value: unknown): boolean {
  try {
    const u = new URL(String(value));
    return u.protocol === 'https:' && ['script.google.com', 'script.googleusercontent.com'].includes(u.hostname) && !u.username && !u.password && !u.port;
  } catch {
    return false;
  }
}

/** Texts shown when the connection form is submitted with a bad link or no key (app.js), or null when fine. */
export function configProblem(conf: SheetConfig): string | null {
  if (!validSyncUrl(conf.url)) return 'The link must be an HTTPS script.google.com or script.googleusercontent.com web app URL.';
  if (!conf.key) return 'Enter your Sheet secret key.';
  return null;
}

/**
 * app.js `api`: POST text/plain (so the browser sends no preflight), no cookies, 20 s timeout. Throws an Error whose
 * message is meant to be shown. Resolves with the validated response.
 */
export async function callSheet(fetchFn: FetchFn, body: SheetOp, conf: SheetConfig | null, timeoutMs = TIMEOUT_MS): Promise<SheetResponse> {
  if (!conf || !validSyncUrl(conf.url)) throw new Error('Use a valid HTTPS Google Apps Script web app link.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(conf.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...body, key: conf.key }),
      signal: controller.signal,
      credentials: 'omit',
    });
    if (!res.ok) throw new Error(`The Sheet returned HTTP ${res.status}. Check your deployment.`);
    let out: { ok?: unknown; error?: unknown; entries?: unknown } | null;
    try { out = await res.json(); } catch { throw new Error('That link did not return tracker data. Check your Apps Script deployment and access settings.'); }
    if (!out || out.ok !== true) throw new SheetError((out?.error as string) || 'The Sheet could not complete this request.');
    if (!Array.isArray(out.entries)) throw new Error('The Sheet response is missing its expenses list.');
    return out as SheetResponse;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw new Error('The connection timed out. Your local changes are still here.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** An `{ok: false, error}` answer from the script itself (as opposed to a network or HTTP failure). */
export class SheetError extends Error {}

/** Which Sheet request (if any) a store action produces. Device-only actions (limits, hide amounts, QR) give null. */
export function opFromAction(a: BudgetAction): SheetOp | null {
  switch (a.type) {
    case 'entry/put': return { action: 'put', entry: a.entry };
    case 'entry/del': return { action: 'del', id: a.id };
    case 'fund/put': return { action: 'putFund', fund: a.fund };
    case 'fund/del': return { action: 'delFund', id: a.id };
    case 'replace': return { action: 'replace', entries: a.data.entries, funds: a.data.funds }; // import a backup
    case 'reset': return { action: 'replace', entries: [], funds: [] };                          // start a fresh page
    default: return null;
  }
}

/** Saved connection, or null (app.js: both fields must be strings). */
export function readConfig(storage: Pick<Storage, 'getItem'> | null): SheetConfig | null {
  try {
    const raw = storage?.getItem(SYNC_KEY);
    const v = raw == null ? null : JSON.parse(raw);
    return v && typeof v.url === 'string' && typeof v.key === 'string' ? { url: v.url, key: v.key } : null;
  } catch { return null; }
}

/** Saved queue of changes waiting to be sent (oldest first). */
export function readQueue(storage: Pick<Storage, 'getItem'> | null): SheetOp[] {
  try {
    const raw = storage?.getItem(QUEUE_KEY);
    const v = raw == null ? [] : JSON.parse(raw);
    return Array.isArray(v) ? v.filter((op) => op && typeof op === 'object' && typeof op.action === 'string') : [];
  } catch { return []; }
}

type FixedSyncState = { support: FixedSupport; merged: boolean };
const FIXED_FRESH: FixedSyncState = { support: 'unknown', merged: false };

/** What this device knows about the Sheet's fixed costs. */
export function readFixedSync(storage: Pick<Storage, 'getItem'> | null): FixedSyncState {
  try {
    const raw = storage?.getItem(FIXED_SYNC_KEY);
    const v = raw == null ? null : JSON.parse(raw);
    const support = v?.support === 'on' || v?.support === 'old' ? v.support : 'unknown';
    return { support, merged: support === 'on' && v?.merged === true };
  } catch { return { ...FIXED_FRESH }; }
}

type JarSyncState = { support: JarSupport; merged: boolean };
const JARS_FRESH: JarSyncState = { support: 'unknown', merged: false };

/** What this device knows about the Sheet's jars. */
export function readJarsSync(storage: Pick<Storage, 'getItem'> | null): JarSyncState {
  try {
    const raw = storage?.getItem(JARS_SYNC_KEY);
    const v = raw == null ? null : JSON.parse(raw);
    const support = v?.support === 'on' || v?.support === 'old' ? v.support : 'unknown';
    return { support, merged: support === 'on' && v?.merged === true };
  } catch { return { ...JARS_FRESH }; }
}

/** A jar without its moves (what putJar carries). */
const jarFields = (j: Jar): Omit<Jar, 'moves'> => ({ id: j.id, name: j.name, emoji: j.emoji, color: j.color, goal: j.goal, created: j.created });

type SettingsSyncState = { support: SettingsSupport; merged: boolean };
const SETTINGS_FRESH: SettingsSyncState = { support: 'unknown', merged: false };

/** What this device knows about the Sheet's settings. */
export function readSettingsSync(storage: Pick<Storage, 'getItem'> | null): SettingsSyncState {
  try {
    const raw = storage?.getItem(SETTINGS_SYNC_KEY);
    const v = raw == null ? null : JSON.parse(raw);
    const support = v?.support === 'on' || v?.support === 'old' ? v.support : 'unknown';
    return { support, merged: support === 'on' && v?.merged === true };
  } catch { return { ...SETTINGS_FRESH }; }
}

type QrSyncState = { stamp: string | null; support: QrSupport };
const QR_FRESH: QrSyncState = { stamp: null, support: 'unknown' };

/** What this device knows about the Sheet's QR codes. */
export function readQrSync(storage: Pick<Storage, 'getItem'> | null): QrSyncState {
  try {
    const raw = storage?.getItem(QR_SYNC_KEY);
    const v = raw == null ? null : JSON.parse(raw);
    return {
      stamp: typeof v?.stamp === 'string' ? v.stamp : null,
      support: v?.support === 'on' || v?.support === 'old' ? v.support : 'unknown',
    };
  } catch { return { ...QR_FRESH }; }
}

const SAVED_HERE: SyncStatus = { text: 'Saved on this device', kind: 'local', detail: '' };
const READY: SyncStatus = { text: 'Connection ready', kind: 'idle', detail: '' };

export type Counts = { entries: number; funds: number };

/** What happens on "Connect my Sheet" once the Sheet has been read. */
export type ConnectCheck =
  | { kind: 'error'; message: string }
  /** The Sheet is empty (upload this device) or this device is empty (pull the Sheet). Nothing to ask. */
  | { kind: 'ready'; keep: 'sheet' | 'browser'; conf: SheetConfig; remote: Remote }
  /** Both have data: the user chooses which complete copy to keep. */
  | { kind: 'choice'; conf: SheetConfig; remote: Remote; sheet: Counts; device: Counts; text: string };

/** The Sheet's answer, cleaned the way app.js does (`normalise(remote, true)`). */
export type Remote = BudgetRecords & { skipped: string[]; qr?: SheetResponse['qr']; fixedCosts?: unknown[]; jars?: unknown[]; settings?: Record<string, unknown> };

export type SheetSyncOptions = {
  storage: KV | null;
  fetch: FetchFn;
  /** `navigator.onLine`. */
  isOnline: () => boolean;
  /** Sample data or unreadable saved data: never queue, send or pull (app.js `isDemo`). */
  disabled: () => boolean;
  /** The records on this device right now (for counts, and for uploading on connect). */
  getRecords: () => BudgetRecords;
  /** Replace this device's expenses and funds with the Sheet's. Only called with records from the Sheet. */
  applyRecords: (records: BudgetRecords) => void;
  /** The payment QR codes on this device (real ones, kept even in sample mode). */
  getQr?: () => QrCode[];
  /** Replace this device's QR codes with the Sheet's (must not queue anything). */
  applyQr?: (codes: QrCode[]) => void;
  /** The fixed costs on this device right now. */
  getFixed?: () => FixedCost[];
  /** Replace this device's fixed costs with the Sheet's (must not queue anything). */
  applyFixed?: (list: FixedCost[]) => void;
  /** The savings jars on this device right now. */
  getJars?: () => Jar[];
  /** Replace this device's jars with the Sheet's (must not queue anything). */
  applyJars?: (list: Jar[]) => void;
  /** This device's limits, saved categories and pinned jar right now. */
  getSettings?: () => Settings;
  /** Replace those on this device with the Sheet's (must not queue anything). Only the keys given. */
  applySettings?: (s: Partial<Settings>) => void;
  timeoutMs?: number;
};

export type SyncSnapshot = { connected: boolean; status: SyncStatus; waiting: number; syncing: boolean; qr: QrSupport; fixed: FixedSupport; jars: JarSupport; settings: SettingsSupport };

/** The sync engine. Subscribe with `subscribe` / `getSnapshot` (works with `useSyncExternalStore`). */
export class SheetSync {
  private conf: SheetConfig | null;
  private queue: SheetOp[];
  private qr: QrSyncState;
  private fixed: FixedSyncState;
  private jars: JarSyncState;
  private settings: SettingsSyncState;
  private syncing = false;
  private status: SyncStatus;
  private snap: SyncSnapshot;
  private listeners = new Set<() => void>();

  constructor(private o: SheetSyncOptions) {
    this.conf = readConfig(o.storage);
    this.queue = readQueue(o.storage);
    this.qr = readQrSync(o.storage);
    this.fixed = readFixedSync(o.storage);
    this.jars = readJarsSync(o.storage);
    this.settings = readSettingsSync(o.storage);
    this.status = this.conf ? READY : SAVED_HERE;
    this.snap = this.makeSnap();
  }

  // ---- state for the UI ----
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = (): SyncSnapshot => this.snap;
  get connection(): SheetConfig | null { return this.conf; }
  get waiting(): number { return this.queue.length; }

  private makeSnap(): SyncSnapshot {
    return { connected: !!this.conf, status: this.status, waiting: this.queue.length, syncing: this.syncing, qr: this.qr.support, fixed: this.fixed.support, jars: this.jars.support, settings: this.settings.support };
  }
  private emit() {
    this.snap = this.makeSnap();
    this.listeners.forEach((fn) => fn());
  }
  private setStatus(text: string, kind: SyncKind, detail = '') {
    this.status = { text, kind, detail };
    this.emit();
  }

  // ---- queue ----
  private saveQueue(): boolean {
    try {
      this.o.storage?.setItem(QUEUE_KEY, JSON.stringify(this.queue));
      return true;
    } catch {
      this.setStatus('Changes saved locally; queue needs attention', 'warn', 'The browser could not persist the sync queue. Download a backup.');
      return false;
    }
  }

  private setQr(next: Partial<QrSyncState>) {
    this.qr = { ...this.qr, ...next };
    try { this.o.storage?.setItem(QR_SYNC_KEY, JSON.stringify(this.qr)); } catch { /* only costs one extra download */ }
  }

  private setFixed(next: Partial<FixedSyncState>) {
    this.fixed = { ...this.fixed, ...next };
    try { this.o.storage?.setItem(FIXED_SYNC_KEY, JSON.stringify(this.fixed)); } catch { /* only costs one more merge */ }
  }

  /** The Sheet answered without `fixedCosts`: its script predates them. They stay on this device; nothing is sent. */
  private fixedOld() {
    this.queue = this.queue.filter((op) => !isFixedOp(op));
    this.saveQueue();
    this.setFixed({ support: 'old', merged: false });
  }

  private setJars(next: Partial<JarSyncState>) {
    this.jars = { ...this.jars, ...next };
    try { this.o.storage?.setItem(JARS_SYNC_KEY, JSON.stringify(this.jars)); } catch { /* only costs one more merge */ }
  }

  private setSettings(next: Partial<SettingsSyncState>) {
    this.settings = { ...this.settings, ...next };
    try { this.o.storage?.setItem(SETTINGS_SYNC_KEY, JSON.stringify(this.settings)); } catch { /* only costs one more merge */ }
  }

  /** The Sheet answered without `settings`: its script predates them. They stay on this device; nothing is sent. */
  private settingsOld() {
    this.queue = this.queue.filter((op) => !isSettingsOp(op));
    this.saveQueue();
    this.setSettings({ support: 'old', merged: false });
  }

  /** The Sheet answered without `jars`: its script predates them. They stay on this device; nothing is sent. */
  private jarsOld() {
    this.queue = this.queue.filter((op) => !isJarOp(op));
    this.saveQueue();
    this.setJars({ support: 'old', merged: false });
  }

  /** The Sheet answered without `qr`: its script predates QR codes. They stay on this device; nothing QR is sent. */
  private qrOld() {
    this.queue = this.queue.filter((op) => !isQrOp(op));
    this.saveQueue();
    this.setQr({ stamp: null, support: 'old' });
  }

  /**
   * Queue one request (a `replace` supersedes every expense and fund change waiting, not QR ones) and start sending.
   * No-op when not connected. QR codes are real even in sample mode, so QR requests are queued then too (sent later).
   */
  queueOperation(op: SheetOp): void {
    if (!this.conf) return;
    const qrOp = isQrOp(op);
    const fixedOp = isFixedOp(op);
    const jarOp = isJarOp(op);
    const settingsOp = isSettingsOp(op);
    if (settingsOp && (this.settings.support === 'old' || this.o.disabled())) return;
    if (fixedOp && (this.fixed.support === 'old' || this.o.disabled())) return;
    if (jarOp && (this.jars.support === 'old' || this.o.disabled())) return;
    if (qrOp ? this.qr.support === 'old' : !fixedOp && !jarOp && !settingsOp && this.o.disabled()) return;
    if (op.action === 'putQr' && !qrSheetable(op.code)) return;
    if (op.action === 'replace') this.queue = this.queue.filter((x) => isQrOp(x) || isFixedOp(x) || isJarOp(x) || isSettingsOp(x));
    this.queue.push(clone(op));
    this.saveQueue();
    this.emit();
    void this.flush();
  }

  /** Queue what a store action means for the Sheet (nothing for device-only actions). */
  queueAction(a: BudgetAction): void {
    const op = opFromAction(a);
    if (op) this.queueOperation(op);
  }

  /** A QR code was added or changed on this device (also: imported, restored after undo). */
  putQr(code: QrCode): void { this.queueOperation({ action: 'putQr', code }); }
  /** A QR code was deleted on this device. */
  delQr(id: string): void { this.queueOperation({ action: 'delQr', id }); }

  /** A fixed cost was added or changed on this device (also: restored after undo). */
  putFixed(fixed: FixedCost): void { this.queueOperation({ action: 'putFixed', fixed }); }
  /** A fixed cost was deleted on this device. */
  delFixed(id: string): void { this.queueOperation({ action: 'delFixed', id }); }

  /** Ask the script again right now (even if it was old before) and note what it keeps. Returns its answer. */
  private async askScript(conf: SheetConfig): Promise<SheetResponse | null> {
    const res = await callSheet(this.o.fetch, { action: 'list' }, conf, this.o.timeoutMs);
    if (this.conf !== conf) return null;
    if (!Array.isArray(res.fixedCosts)) { if (this.fixed.support !== 'old') this.fixedOld(); } else if (this.fixed.support !== 'on') this.setFixed({ support: 'on', merged: false });
    if (!Array.isArray(res.jars)) { if (this.jars.support !== 'old') this.jarsOld(); } else if (this.jars.support !== 'on') this.setJars({ support: 'on', merged: false });
    if (!isSettingsAnswer(res.settings)) { if (this.settings.support !== 'old') this.settingsOld(); } else if (this.settings.support !== 'on') this.setSettings({ support: 'on', merged: false });
    this.emit();
    return res;
  }

  /** Why a check cannot run right now, or null. */
  private cannotCheck(what: string): string | null {
    if (!this.conf) return 'Connect your Google Sheet first: Settings → Google Sheets.';
    if (this.o.disabled()) return `Sample ${what} are never sent to your Sheet. Tap "Make it yours" first.`;
    if (!this.o.isOnline()) return `You're offline. Your ${what} are safe on this phone; try again when you're back online.`;
    return null;
  }

  /**
   * "Check again" after the Sheet's script was updated: ask it afresh and, when it now knows fixed costs, jars and
   * settings, flip 'old' to 'on' so saving is allowed again (and join this device's data with the Sheet). Never throws.
   */
  async recheck(): Promise<{ ok: boolean; text: string }> {
    const conf = this.conf;
    const blocked = this.cannotCheck('changes');
    if (!conf || blocked) return { ok: false, text: blocked ?? '' };
    while (this.syncing) await new Promise((r) => setTimeout(r, 50));
    try {
      const res = await this.askScript(conf);
      if (!res) return { ok: false, text: 'The Sheet connection changed. Try again.' };
      if (this.fixed.support === 'old' || this.jars.support === 'old' || this.settings.support === 'old') return { ok: false, text: SCRIPT_OUT_OF_DATE };
      await this.flush();
      return { ok: true, text: 'Your Sheet is up to date. You can save again.' };
    } catch (err) {
      return { ok: false, text: 'Could not reach your Sheet: ' + (err as Error).message + '. Everything is safe on this phone.' };
    }
  }

  /**
   * "Send jars to Google Sheet": ask the script again right now (even if it was old before), join this device's jars
   * with the Sheet's, upload what the Sheet lacks, then read the Sheet back and check every jar is there.
   * From then on the Sheet is the jars' home, as for every synced jar. Never throws.
   */
  async exportJars(): Promise<{ ok: boolean; text: string }> {
    const conf = this.conf;
    const blocked = this.cannotCheck('jars');
    if (!conf || blocked) return { ok: false, text: blocked ?? '' };
    while (this.syncing) await new Promise((r) => setTimeout(r, 50));
    try {
      const res = await this.askScript(conf);
      if (!res) return { ok: false, text: 'The Sheet connection changed. Try again.' };
      if (!Array.isArray(res.jars)) return { ok: false, text: SCRIPT_OUT_OF_DATE };
      this.setJars({ merged: false }); // join both lists again, whatever happened before
      this.emit();
      await this.flush();
      const check = await callSheet(this.o.fetch, { action: 'list' }, conf, this.o.timeoutMs);
      const there = new Set(cleanJars(check.jars).map((j) => j.id));
      const local = this.o.getJars?.() ?? [];
      const missing = local.filter((j) => !there.has(j.id));
      if (missing.length) {
        const why = this.status.kind === 'warn' && this.status.detail ? ` (${this.status.detail})` : '';
        return { ok: false, text: `${plural(missing.length, 'jar')} did not reach your Sheet yet${why}. Your jars are safe on this phone; try again.` };
      }
      const n = there.size;
      return { ok: true, text: n ? `${plural(n, 'jar')} in your Google Sheet. From now on, jar changes go straight to it.` : 'Your Google Sheet is ready for jars. New jars go straight to it.' };
    } catch (err) {
      return { ok: false, text: 'Could not reach your Sheet: ' + (err as Error).message + '. Your jars are safe on this phone.' };
    }
  }

  /** A limit, the saved categories or the pinned jar changed on this device (only the keys that changed). */
  putSettings(settings: Partial<Settings>): void { this.queueOperation({ action: 'putSettings', settings }); }

  /** A jar was added or changed on this device (its fields only; moves go one by one). */
  putJar(jar: Jar): void { this.queueOperation({ action: 'putJar', jar: jarFields(jar) }); }
  /** A jar was deleted on this device (the Sheet drops its moves too). */
  delJar(id: string): void { this.queueOperation({ action: 'delJar', id }); }
  /** A deposit or spending was added or changed in a jar on this device. */
  putJarMove(jarId: string, move: JarMove): void { this.queueOperation({ action: 'putJarMove', jarId, move }); }
  /** A deposit or spending was deleted on this device. */
  delJarMove(id: string): void { this.queueOperation({ action: 'delJarMove', id }); }

  // ---- sending ----
  private applyRemote(remote: Remote) {
    const { skipped } = remote;
    this.o.applyRecords({ entries: remote.entries, funds: remote.funds });
    this.setStatus(
      skipped.length ? `Synced · ${plural(skipped.length, 'row')} skipped` : 'Synced with Sheets',
      skipped.length ? 'warn' : 'ok',
      skipped.join('; '),
    );
  }

  private waitingText() {
    return this.queue.length ? `${plural(this.queue.length, 'change')} waiting` : '';
  }

  /**
   * Send what is waiting, oldest first, one request at a time; each success leaves the queue. When nothing is left,
   * the Sheet's latest answer (or a `list` if nothing was waiting) replaces this device's expenses and funds.
   * A failure keeps the queue and tries again next time (start, `online`, page visible, or the next change).
   */
  async flush(): Promise<void> {
    const conf = this.conf;
    if (!conf || this.syncing || this.o.disabled()) return;
    if (!this.o.isOnline()) {
      this.setStatus(this.queue.length ? this.waitingText() : 'Offline · saved locally', 'warn');
      return;
    }
    this.syncing = true;
    this.setStatus('Syncing with Sheets', 'busy');
    try {
      for (;;) {
        let out: SheetResponse | null = null;
        while (this.queue.length) {
          const op = this.queue[0];
          let res: SheetResponse | null = null;
          try {
            res = await callSheet(this.o.fetch, op, conf, this.o.timeoutMs);
          } catch (err) {
            // An old script, or a code / fixed cost / jar it refuses: that request can never succeed, so it must not hold up the rest.
            const fixedOp = isFixedOp(op);
            const jarOp = isJarOp(op);
            const settingsOp = isSettingsOp(op);
            const permanent = fixedOp ? permanentFixedError : jarOp ? permanentJarError : settingsOp ? permanentSettingsError : permanentQrError;
            if (!(err instanceof SheetError) || !(fixedOp || jarOp || settingsOp || isQrOp(op)) || !permanent(err.message)) throw err;
            if (this.conf !== conf) return;
            if (/^Unknown action/.test(err.message)) { if (fixedOp) this.fixedOld(); else if (jarOp) this.jarsOld(); else if (settingsOp) this.settingsOld(); else this.qrOld(); }
            else if (this.queue[0] === op) { this.queue.shift(); this.saveQueue(); }
            this.emit();
            continue;
          }
          if (this.conf !== conf) return;
          if (this.queue[0] === op) { this.queue.shift(); this.saveQueue(); this.emit(); }
          out = res;
          this.noteQr(res, op);
          this.noteFixed(res);
          this.noteJars(res);
          this.noteSettings(res);
        }
        if (!out) {
          out = await callSheet(this.o.fetch, { action: 'list' }, conf, this.o.timeoutMs);
          if (this.conf !== conf) return;
          this.noteQr(out, { action: 'list' });
          this.noteFixed(out);
          this.noteJars(out);
          this.noteSettings(out);
        }
        if (this.queue.length) continue;
        // The Sheet's QR codes changed since this device last took them: fetch them (only then: they are big).
        if (this.qr.support === 'on' && out.qr && out.qr.stamp !== this.qr.stamp) {
          const list = await callSheet(this.o.fetch, { action: 'listQr' }, conf, this.o.timeoutMs);
          if (this.conf !== conf) return;
          out = list;
          if (this.queue.length) continue; // a change made meanwhile goes first; its answer says whether to look again
          if (!this.takeQr(list)) continue; // codes only on this device were queued for upload: send them first
        }
        if (!this.takeFixed(out)) continue; // fixed costs only on this device were queued for upload: send them first
        if (!this.takeJars(out)) continue; // jars or moves only on this device were queued for upload: send them first
        if (!this.takeSettings(out)) continue; // settings only on this device were queued for upload: send them first
        this.applyRemote(normalise(out, true));
        break;
      }
    } catch (err) {
      if (this.conf === conf) this.setStatus(this.queue.length ? this.waitingText() : 'Sheet not reachable', 'warn', (err as Error).message);
    } finally {
      this.syncing = false;
      this.emit();
      if (this.conf && this.conf !== conf && !this.o.disabled()) queueMicrotask(() => { void this.flush(); });
    }
  }

  /** Learn from an answer whether the script keeps fixed costs. */
  private noteFixed(res: SheetResponse) {
    if (!Array.isArray(res.fixedCosts)) { if (this.fixed.support !== 'old') this.fixedOld(); return; }
    if (this.fixed.support !== 'on') this.setFixed({ support: 'on', merged: false });
  }

  /**
   * Take the Sheet's fixed costs (the Sheet is the source of truth, like expenses). The first time with this Sheet,
   * both lists are joined by id (this device wins on the same id) and what the Sheet lacks or has differently is
   * queued for upload; returns false when it queued any. Never queues anything on later pulls.
   */
  private takeFixed(res: SheetResponse): boolean {
    if (this.fixed.support !== 'on' || !Array.isArray(res.fixedCosts)) return true;
    const remote = cleanFixedCosts(res.fixedCosts);
    const local = this.o.getFixed?.() ?? [];
    if (!this.fixed.merged) {
      const ids = new Set(local.map((f) => f.id));
      const joined = [...local, ...remote.filter((f) => !ids.has(f.id))];
      const theirs = new Map(remote.map((f) => [f.id, JSON.stringify(f)]));
      const mine = local.filter((f) => theirs.get(f.id) !== JSON.stringify(f));
      this.setFixed({ merged: true });
      if (JSON.stringify(joined) !== JSON.stringify(local)) this.o.applyFixed?.(joined);
      if (mine.length) {
        for (const fixed of mine) this.queue.push(clone({ action: 'putFixed', fixed }));
        this.saveQueue();
        this.emit();
        return false;
      }
      return true;
    }
    if (JSON.stringify(remote) !== JSON.stringify(local)) this.o.applyFixed?.(remote);
    return true;
  }

  /** Learn from an answer whether the script keeps savings jars. */
  private noteJars(res: SheetResponse) {
    if (!Array.isArray(res.jars)) { if (this.jars.support !== 'old') this.jarsOld(); return; }
    if (this.jars.support !== 'on') this.setJars({ support: 'on', merged: false });
  }

  /**
   * Take the Sheet's jars (the Sheet is the source of truth). The first time with this Sheet, both lists are joined
   * (jars by id, moves by move id; this device wins on the same id) and what the Sheet lacks or has differently is
   * queued for upload; returns false when it queued any. Never queues anything on later pulls.
   */
  private takeJars(res: SheetResponse): boolean {
    if (this.jars.support !== 'on' || !Array.isArray(res.jars)) return true;
    const remote = cleanJars(res.jars);
    const local = this.o.getJars?.() ?? [];
    if (!this.jars.merged) {
      const theirs = new Map(remote.map((j) => [j.id, j]));
      const ours = new Set(local.map((j) => j.id));
      const ups: SheetOp[] = [];
      const joined: Jar[] = local.map((j) => {
        const r = theirs.get(j.id);
        const rMoves = new Map((r?.moves ?? []).map((m) => [m.id, JSON.stringify(m)]));
        if (!r || JSON.stringify(jarFields(r)) !== JSON.stringify(jarFields(j))) ups.push({ action: 'putJar', jar: jarFields(j) });
        for (const m of j.moves) if (rMoves.get(m.id) !== JSON.stringify(m)) ups.push({ action: 'putJarMove', jarId: j.id, move: m });
        const mine = new Set(j.moves.map((m) => m.id));
        return r ? { ...j, moves: [...j.moves, ...r.moves.filter((m) => !mine.has(m.id))] } : j;
      });
      for (const r of remote) if (!ours.has(r.id)) joined.push(r);
      this.setJars({ merged: true });
      if (JSON.stringify(joined) !== JSON.stringify(local)) this.o.applyJars?.(joined);
      if (ups.length) {
        for (const op of ups) this.queue.push(clone(op));
        this.saveQueue();
        this.emit();
        return false;
      }
      return true;
    }
    if (JSON.stringify(remote) !== JSON.stringify(local)) this.o.applyJars?.(remote);
    return true;
  }

  /** Learn from an answer whether the script keeps the settings. */
  private noteSettings(res: SheetResponse) {
    if (!isSettingsAnswer(res.settings)) { if (this.settings.support !== 'old') this.settingsOld(); return; }
    if (this.settings.support !== 'on') this.setSettings({ support: 'on', merged: false });
  }

  /**
   * Take the Sheet's settings (the Sheet is the source of truth). The first time with this Sheet, the Sheet's keys
   * replace this device's and the keys the Sheet lacks keep this device's value, which is queued for upload (one
   * `putSettings`); returns false when it queued one. On later pulls the Sheet's values replace this device's, and
   * nothing is ever queued.
   */
  private takeSettings(res: SheetResponse): boolean {
    if (this.settings.support !== 'on' || !isSettingsAnswer(res.settings)) return true;
    const remote = cleanSettings(res.settings);
    const local = this.o.getSettings?.() ?? null;
    if (!local) return true;
    const changed: Partial<Settings> = {};
    for (const k of SETTING_KEYS) if (k in remote && JSON.stringify(remote[k]) !== JSON.stringify(local[k])) (changed as Record<string, unknown>)[k] = remote[k];
    if (!this.settings.merged) {
      const up: Partial<Settings> = {};
      for (const k of SETTING_KEYS) if (!(k in remote) && hasValue(local, k)) (up as Record<string, unknown>)[k] = local[k];
      this.setSettings({ merged: true });
      if (Object.keys(changed).length) this.o.applySettings?.(changed);
      if (Object.keys(up).length) {
        this.queue.push(clone({ action: 'putSettings', settings: up } as SheetOp));
        this.saveQueue();
        this.emit();
        return false;
      }
      return true;
    }
    if (Object.keys(changed).length) this.o.applySettings?.(changed);
    return true;
  }

  /** Learn from an answer whether the script keeps QR codes, and keep step with our own QR changes. */
  private noteQr(res: SheetResponse, op: SheetOp) {
    const qr = res.qr && typeof res.qr.stamp === 'string' ? res.qr : null;
    if (!qr) { if (!isQrOp(op) && this.qr.support !== 'old') this.qrOld(); return; }
    if (this.qr.support !== 'on') this.setQr({ support: 'on', stamp: null });
    // Our own put / del on top of the list this device already has: the new list is ours, nothing to download.
    if ((op.action === 'putQr' || op.action === 'delQr') && this.qr.stamp !== null && qr.prev === this.qr.stamp) this.setQr({ stamp: qr.stamp });
  }

  /**
   * Take the Sheet's QR codes. The first time with this Sheet (or after its script was updated), codes that are only
   * on this device are kept and queued for upload instead of being dropped; returns false when it queued any.
   */
  private takeQr(res: SheetResponse): boolean {
    const stamp = res.qr?.stamp ?? null;
    const remote = cleanQrCodes(Array.isArray(res.qrCodes) ? res.qrCodes : []);
    const local = this.o.getQr?.() ?? [];
    if (this.qr.stamp === null) {
      const ids = new Set(remote.map((q) => q.id));
      const mine = local.filter((q) => !ids.has(q.id) && qrSheetable(q));
      const merged = mergeQr(local.filter((q) => !ids.has(q.id)), remote).next;
      this.setQr({ stamp });
      if (JSON.stringify(merged) !== JSON.stringify(local)) this.o.applyQr?.(merged);
      if (mine.length) {
        for (const code of mine) this.queue.push(clone({ action: 'putQr', code }));
        this.saveQueue();
        this.emit();
        return false;
      }
      return true;
    }
    this.setQr({ stamp });
    if (JSON.stringify(remote) !== JSON.stringify(local)) this.o.applyQr?.(remote);
    return true;
  }

  /** The browser went offline (app.js `offline` listener). */
  wentOffline(): void {
    if (this.conf) this.setStatus(this.queue.length ? this.waitingText() : 'Offline · saved locally', 'warn');
  }

  /** Another tab changed the saved connection or queue (app.js `storage` listener). */
  reloadFromStorage(only?: 'queue'): void {
    this.queue = readQueue(this.o.storage);
    if (only !== 'queue') {
      this.conf = readConfig(this.o.storage);
      this.qr = readQrSync(this.o.storage);
      this.fixed = readFixedSync(this.o.storage);
      this.jars = readJarsSync(this.o.storage);
      this.settings = readSettingsSync(this.o.storage);
      this.status = this.conf ? READY : SAVED_HERE;
    }
    this.emit();
  }

  // ---- connect / disconnect ----
  /** Read the Sheet and decide: upload this device, pull the Sheet, or ask. Changes nothing yet. */
  async inspect(input: SheetConfig): Promise<ConnectCheck> {
    const conf = { url: input.url.trim(), key: input.key.trim() };
    const problem = configProblem(conf);
    if (problem) return { kind: 'error', message: problem };
    try {
      const res = await callSheet(this.o.fetch, { action: 'list' }, conf, this.o.timeoutMs);
      const remote: Remote = { ...normalise(res, true), qr: res.qr, fixedCosts: res.fixedCosts, jars: res.jars, settings: res.settings };
      const local = this.o.getRecords();
      const sheet = { entries: remote.entries.length, funds: remote.funds.length };
      const device = { entries: local.entries.length, funds: local.funds.length };
      const remoteCount = sheet.entries + sheet.funds;
      const localCount = device.entries + device.funds;
      if (remoteCount && localCount) {
        return {
          kind: 'choice', conf, remote, sheet, device,
          text: `Your Sheet has ${sheet.entries} expenses and ${sheet.funds} funds; this browser has ${device.entries} expenses and ${device.funds} funds. Choose one complete copy for both. The other copy will be replaced. Download a backup first if needed.`,
        };
      }
      return { kind: 'ready', keep: remoteCount ? 'sheet' : 'browser', conf, remote };
    } catch (err) {
      return { kind: 'error', message: 'Could not connect: ' + (err as Error).message };
    }
  }

  /**
   * Save the connection and make both sides the same: keep 'sheet' (this device takes the Sheet's copy) or
   * keep 'browser' (the Sheet gets a full `replace` from this device). Returns an error text, or null on success.
   * The connection is written first, so a blocked storage changes nothing.
   */
  finishConnect(conf: SheetConfig, keep: 'sheet' | 'browser', remote?: Remote): string | null {
    try {
      this.o.storage?.setItem(SYNC_KEY, JSON.stringify({ url: conf.url, key: conf.key }));
    } catch (err) {
      return 'Could not save this connection: ' + (err as Error).message;
    }
    try {
      this.conf = { url: conf.url, key: conf.key };
      this.queue = [];
      this.saveQueue();
      this.setSettings({ ...SETTINGS_FRESH }); // settings are joined on the next sync too
      this.setJars({ ...JARS_FRESH }); // jars are joined by id on the next sync too
      this.setFixed({ ...FIXED_FRESH }); // fixed costs are joined by id on the next sync, like QR codes
      this.setQr({ ...QR_FRESH }); // QR codes are merged, not chosen: the next sync joins both lists
      if (keep === 'sheet' && remote) {
        this.applyRemote(remote);
        // An updated script: join the QR lists now. An old one: QR codes stay here, and there is nothing to send.
        if (!remote.fixedCosts) this.fixedOld();
        if (!remote.jars) this.jarsOld();
        if (!isSettingsAnswer(remote.settings)) this.settingsOld();
        if (remote.qr || remote.fixedCosts || remote.jars || remote.settings) void this.flush(); else this.qrOld();
      } else {
        this.setStatus('Connection ready', 'idle');
        const { entries, funds } = this.o.getRecords();
        this.queueOperation({ action: 'replace', entries, funds });
      }
      return null;
    } catch (err) {
      return 'Could not save this connection: ' + (err as Error).message;
    }
  }

  /** Stop syncing. Records stay; unsent changes are dropped from the queue. Returns an error text, or null. */
  disconnect(): string | null {
    try {
      this.o.storage?.removeItem(SYNC_KEY);
      this.o.storage?.removeItem(QUEUE_KEY);
      this.o.storage?.removeItem(QR_SYNC_KEY);
      this.o.storage?.removeItem(FIXED_SYNC_KEY);
      this.o.storage?.removeItem(JARS_SYNC_KEY);
      this.o.storage?.removeItem(SETTINGS_SYNC_KEY);
    } catch {
      return 'Could not update browser storage.';
    }
    this.conf = null;
    this.queue = [];
    this.qr = { ...QR_FRESH };
    this.fixed = { ...FIXED_FRESH };
    this.jars = { ...JARS_FRESH };
    this.settings = { ...SETTINGS_FRESH };
    this.setStatus('Saved on this device', 'local');
    return null;
  }
}

/** The one line shown in the chip and in More (app.js `storage-label` / `settingsSyncLabel`). */
export function statusLabel(snap: SyncSnapshot, sample: boolean): string {
  if (sample) return 'Sample playground';
  return snap.connected ? snap.status.text : 'Saved on this device';
}

/** Status text with its detail, as shown at the top of the connection sheet (app.js `syncStatus`). */
export function statusLong(snap: SyncSnapshot): string {
  return snap.connected
    ? snap.status.text + (snap.status.detail ? ' · ' + snap.status.detail : '')
    : 'Your data is saved on this device. Connect your existing KakiBudget Apps Script to sync expenses, funds and QR codes.';
}

/** The More-page row sub-text (app.js `settingsSyncLabel`). */
export function moreLabel(snap: SyncSnapshot, sample: boolean): string {
  if (sample) return 'Switch to your tracker before connecting.';
  return snap.connected ? snap.status.text : 'Optional. Keep your devices in step.';
}
