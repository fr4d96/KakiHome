import { closedMonths } from './game';
import { dayKeyOf, daysInMonth, monthKeyOf, pad, shiftMonth, validDate } from './dates';
import { DEFAULT_JAR_COLOR, DEFAULT_JAR_EMOJI, MAX_JARS, MAX_JAR_MOVES } from './jars';
import { emptyPrefs, type BudgetRecords, type Entry, type FixedCost, type Fund, type Jar, type JarMove, type Prefs, type QrCode } from './types';
import { MAX_AMOUNT, round, uid } from './util';

/** Largest backup file KakiBudget will read. */
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

export type Normalised = BudgetRecords & { skipped: string[] };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * app.js `normalise`: validate and clean entries and funds. Strict (default) throws on the first bad row;
 * lenient skips bad rows and reports them. Accepts `{entries, funds}` or a bare entries array.
 * Dates are accepted as YYYY-MM-DD / YYYY-MM / YYYY only (DD/MM/YYYY is a Sheet-side input rule, see dates.ts).
 */
export function normalise(raw: unknown, lenient = false): Normalised {
  const rawObj = raw as { entries?: unknown; funds?: unknown } | null | undefined;
  const entriesRaw = Array.isArray(raw) ? raw : rawObj?.entries;
  if (!Array.isArray(entriesRaw)) throw new Error('No valid "entries" list was found in the backup.');
  const skipped: string[] = [];
  const seen = new Set<string>();
  const entries: Entry[] = [];
  entriesRaw.forEach((item: unknown, index) => {
    if (!item || typeof item !== 'object') {
      if (lenient) { skipped.push(`Row ${index + 1}: not an expense`); return; }
      throw new Error(`Expense ${index + 1} is not a valid record.`);
    }
    const e = item as Record<string, unknown>;
    const date = String(e.date ?? '').trim();
    const amount = Number(e.amount);
    const error = !validDate(date) ? `invalid date "${date}"`
      : e.amount === null || e.amount === '' || !Number.isFinite(amount) || Math.abs(amount) > MAX_AMOUNT ? 'invalid amount' : '';
    if (error) {
      if (lenient) { skipped.push(`Row ${index + 1}: ${error}`); return; }
      throw new Error(`Expense ${index + 1}: ${error}.`);
    }
    let id = String(e.id || uid());
    if (seen.has(id)) id = uid();
    seen.add(id);
    entries.push({ id, date, amount: round(amount), category: String(e.category || 'Other').trim() || 'Other', description: String(e.description || '').trim(), note: String(e.note || '').trim() });
  });
  const fundIds = new Set<string>();
  const funds: Fund[] = [];
  (Array.isArray(rawObj?.funds) ? (rawObj!.funds as unknown[]) : []).forEach((item, index) => {
    const f = item as Record<string, unknown> | null;
    if (!f || !Number.isFinite(Number(f.amount)) || f.amount === '' || f.amount === null || Math.abs(Number(f.amount)) > MAX_AMOUNT) {
      if (lenient) { skipped.push(`Fund ${index + 1}: invalid amount`); return; }
      throw new Error(`Fund ${index + 1} has an invalid amount.`);
    }
    let id = String(f.id || uid());
    if (fundIds.has(id)) id = uid();
    fundIds.add(id);
    funds.push({ id, description: String(f.description || 'Funds').trim(), amount: round(Number(f.amount)) });
  });
  return { entries, funds, skipped };
}

/** Strict clean of `{entries, funds}`; throws like app.js `cleanData`. */
export function cleanData(raw: unknown): BudgetRecords {
  const { entries, funds } = normalise(raw);
  return { entries, funds };
}

const goodLimit = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT;

/** Keep only well-formed fixed costs: finite amount > 0 (>= 0 when it varies), non-empty trimmed name, dueDay 1-31 or null, unique ids. */
export function cleanFixedCosts(raw: unknown): FixedCost[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: FixedCost[] = [];
  for (const item of raw) {
    if (!isObj(item)) continue;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 100) : '';
    const varies = item.varies === true;
    const amount = typeof item.amount === 'number' ? item.amount : varies ? 0 : NaN;
    if (!name || !Number.isFinite(amount) || amount < 0 || (amount === 0 && !varies) || amount > MAX_AMOUNT) continue;
    const day = item.dueDay;
    const dueDay = typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= 31 ? day : null;
    let id = typeof item.id === 'string' && item.id ? item.id : uid();
    if (seen.has(id)) id = uid();
    seen.add(id);
    out.push({ id, name, amount: round(amount), category: String(item.category ?? '').trim().slice(0, 100) || 'Other', dueDay, ...(varies ? { varies } : {}) });
  }
  return out;
}

/** Keep only well-formed jars: a name, a #rrggbb colour, a goal > 0 or null, and moves with a real day, a non-zero amount and unique ids. Ids are kept unique. */
export function cleanJars(raw: unknown, today: string = dayKeyOf(new Date())): Jar[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Jar[] = [];
  for (const item of raw) {
    if (!isObj(item) || out.length >= MAX_JARS) continue;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 40) : '';
    if (!name) continue;
    let id = typeof item.id === 'string' && item.id ? item.id : uid();
    if (seen.has(id)) id = uid();
    seen.add(id);
    const emoji = typeof item.emoji === 'string' && item.emoji.trim() ? [...item.emoji.trim()].slice(0, 4).join('') : DEFAULT_JAR_EMOJI;
    const color = typeof item.color === 'string' && /^#[0-9a-f]{6}$/i.test(item.color) ? item.color.toLowerCase() : DEFAULT_JAR_COLOR;
    const goal = goodLimit(item.goal) ? round(item.goal) : null;
    const created = typeof item.created === 'string' && item.created.length === 10 && validDate(item.created) ? item.created : today;
    const moveIds = new Set<string>();
    const moves: JarMove[] = [];
    for (const m of Array.isArray(item.moves) ? item.moves : []) {
      if (!isObj(m) || moves.length >= MAX_JAR_MOVES) continue;
      const amount = typeof m.amount === 'number' ? round(m.amount) : NaN;
      if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > MAX_AMOUNT) continue;
      if (typeof m.date !== 'string' || m.date.length !== 10 || !validDate(m.date)) continue;
      let mid = typeof m.id === 'string' && m.id ? m.id : uid();
      if (moveIds.has(mid)) mid = uid();
      moveIds.add(mid);
      moves.push({ id: mid, date: m.date, amount, note: typeof m.note === 'string' ? m.note.trim().slice(0, 120) : '' });
    }
    out.push({ id, name, emoji, color, goal, created, moves });
  }
  return out;
}

/** Saved picker categories: strings, trimmed, non-empty, at most 100 characters, no case-insensitive repeats, at most 200. */
export function cleanSavedCategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== 'string') continue;
    const name = v.trim();
    if (!name || name.length > 100 || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
    if (out.length >= 200) break;
  }
  return out;
}

/** app.js `cleanPrefs`: unknown fields are kept so newer settings are never dropped. */
export function cleanPrefs(raw: unknown): Prefs {
  const src = isObj(raw) ? raw : {};
  const out: Prefs = { ...src, started: src.started === true, defaultBudget: null, budgets: {}, hideAmounts: src.hideAmounts === true, reduceMotion: src.reduceMotion === true };
  if (goodLimit(src.defaultBudget)) out.defaultBudget = round(src.defaultBudget);
  if (isObj(src.budgets)) {
    for (const [key, value] of Object.entries(src.budgets)) {
      if (key.length === 7 && validDate(key) && (goodLimit(value) || value === null)) out.budgets[key] = value === null ? null : round(value as number);
    }
  }
  if ('fixedCosts' in src) {
    if (Array.isArray(src.fixedCosts)) out.fixedCosts = cleanFixedCosts(src.fixedCosts);
    else delete out.fixedCosts;
  }
  if ('savedCategories' in src) {
    if (Array.isArray(src.savedCategories)) out.savedCategories = cleanSavedCategories(src.savedCategories);
    else delete out.savedCategories;
  }
  if ('pinnedJar' in src && (typeof src.pinnedJar !== 'string' || !src.pinnedJar)) delete out.pinnedJar;
  if ('jars' in src) {
    if (Array.isArray(src.jars)) out.jars = cleanJars(src.jars);
    else delete out.jars;
  }
  return out;
}

/** app.js `cleanQrCodes`: only real image data URLs under ~4 MB, with a label. */
export function cleanQrCodes(raw: unknown): QrCode[] {
  const list: unknown[] = Array.isArray(raw) ? raw : Array.isArray((raw as { qrCodes?: unknown } | null)?.qrCodes) ? (raw as { qrCodes: unknown[] }).qrCodes : [];
  const seen = new Set<string>();
  const out: QrCode[] = [];
  for (const item of list) {
    const q = item as Record<string, unknown> | null;
    if (!q || typeof q !== 'object' || typeof q.image !== 'string' || !/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(q.image) || q.image.length >= 4e6 || !String(q.label ?? '').trim()) continue;
    let id = String(q.id || uid());
    if (seen.has(id)) id = uid();
    seen.add(id);
    out.push({ id, label: String(q.label).trim().slice(0, 60), note: String(q.note ?? '').trim().slice(0, 120), image: q.image });
  }
  return out;
}

/** Add incoming codes; ones with an existing id are updated, none are removed (app.js `mergeQrCodes`). */
export function mergeQr(current: QrCode[], incoming: QrCode[]): { next: QrCode[]; added: number; updated: number } {
  const byId = new Map(current.map((c) => [c.id, c]));
  let added = 0;
  for (const c of incoming) {
    if (!byId.has(c.id)) added++;
    byId.set(c.id, c);
  }
  return { next: [...byId.values()], added, updated: incoming.length - added };
}

export type ParsedBackup = {
  data: BudgetRecords;
  /** Preferences found in the backup (limits only, as exported), or null for older backups. */
  preferences: unknown;
  qrCodes: QrCode[];
  /** The file says it is sample data. */
  sample: boolean;
};

/** Parse a backup from JSON text. Throws an Error with a friendly message when it is not usable. */
export function parseBackup(text: string, size = text.length): ParsedBackup {
  if (size > MAX_BACKUP_BYTES) throw new Error('This backup is larger than 20 MB. Split or reduce it before importing.');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('This file is not a KakiBudget backup (it is not valid JSON).'); }
  return parseBackupObject(raw);
}

/** Validate an already-parsed backup object (strict: any bad row rejects the whole file, nothing half-applied). */
export function parseBackupObject(raw: unknown): ParsedBackup {
  const data = cleanData(raw);
  const o = isObj(raw) ? raw : {};
  return { data, preferences: isObj(o.preferences) ? o.preferences : null, qrCodes: cleanQrCodes(o.qrCodes), sample: o.sample === true };
}

/**
 * Prefs after importing a backup (app.js): the backup's limits are applied, `started` becomes true, and the
 * device's own hideAmounts stays. Deviation: reduceMotion also stays (app.js resets it to false by accident,
 * because the backup never carries it).
 */
export function prefsAfterImport(current: Prefs, preferences: unknown): Prefs {
  const keep = { hideAmounts: current.hideAmounts, reduceMotion: current.reduceMotion };
  if (!isObj(preferences)) return { ...current, started: true };
  return { ...current, ...cleanPrefs({ ...preferences, started: true, ...keep }) };
}

export type BackupFile = {
  app: 'kakibudget';
  version: 2;
  exported: string;
  sample: boolean;
  entries: Entry[];
  funds: Fund[];
  preferences: { defaultBudget: number | null; budgets: Record<string, number | null>; gameClosed?: string[]; fixedCosts?: FixedCost[]; savedCategories?: string[]; jars?: Jar[] };
  qrCodes: QrCode[];
};

/** Build the backup object in KakiBudget's exact format (key order matches app.js). */
export function buildBackup(data: BudgetRecords, prefs: Prefs, qrCodes: QrCode[], sample = false, now: Date = new Date()): BackupFile {
  return {
    app: 'kakibudget', version: 2, exported: now.toISOString(), sample,
    entries: data.entries, funds: data.funds,
    preferences: { defaultBudget: prefs.defaultBudget, budgets: prefs.budgets, ...(closedMonths(prefs).length ? { gameClosed: closedMonths(prefs) } : {}), ...(cleanFixedCosts(prefs.fixedCosts).length ? { fixedCosts: cleanFixedCosts(prefs.fixedCosts) } : {}), ...(cleanSavedCategories(prefs.savedCategories).length ? { savedCategories: cleanSavedCategories(prefs.savedCategories) } : {}), ...(cleanJars(prefs.jars ?? []).length ? { jars: cleanJars(prefs.jars ?? []) } : {}) },
    qrCodes,
  };
}

/** The pretty-printed JSON text KakiBudget writes. */
export const backupText = (file: unknown): string => JSON.stringify(file, null, 2);

/** The QR-only share file. */
export const buildQrExport = (qrCodes: QrCode[]) => ({ app: 'kakibudget', kind: 'qr-codes', version: 1, qrCodes });

/** YYYY-MM-DD in local time, as in KakiBudget file names. */
export const stamp = (now: Date = new Date()): string => dayKeyOf(now);
export const backupFileName = (sample: boolean, now?: Date): string => `kakibudget-${sample ? 'sample-' : ''}backup-${stamp(now)}.json`;
export const csvFileName = (sample: boolean, now?: Date): string => `kakibudget-${sample ? 'sample-' : ''}${stamp(now)}.csv`;
export const qrFileNameExport = (now?: Date): string => `kakibudget-qr-codes-${stamp(now)}.json`;

/** CSV text cell: quoted, with formula-like text prefixed by ' to stop spreadsheet formula injection. */
const textCell = (value: unknown): string => {
  let s = String(value ?? '');
  if (/^[\s]*[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};

/** CSV export (app.js): BOM, CRLF, rows sorted by date text, amounts to 2 decimals. */
export function toCsv(entries: Entry[]): string {
  const headers = ['Date', 'Category', 'Description', 'Amount (RM)', 'Note'].map(textCell).join(',');
  const rows = [...entries].sort((a, b) => a.date.localeCompare(b.date))
    .map((e) => [textCell(e.date), textCell(e.category), textCell(e.description), e.amount.toFixed(2), textCell(e.note)].join(','));
  return '﻿' + [headers, ...rows].join('\r\n');
}

/**
 * Sample data (in memory only, never saved): 12 months ending at the current month, 24 records a month.
 * Same recipe as app.js `makeDemo`.
 */
export function makeDemo(now: Date = new Date()): BudgetRecords {
  const source: [string, string, number, number, string][] = [
    ['Village Grocer', 'Grocery', 156.40, 0, 'The usual favourites.'],
    ['Nasi lemak & kopi', 'Food ordering', 12.50, 0, 'A good start to the day.'],
    ['Grab ride home', 'Transport', 18, 1, ''],
    ['Coffee with a friend', 'Food ordering', 24, 1, 'Worth every sip.'],
    ['The weekly grocery run', 'Grocery', 268.50, 2, ''],
    ['Unifi home internet', 'Internet (Unifi)', 129, 4, ''],
    ['TNB electricity', 'Electricity', 189, 5, ''],
    ['Jaya Grocer', 'Grocery', 188.60, 6, ''],
    ['Family dinner', 'Food ordering', 86, 6, 'Sunday catch-ups.'],
    ['Petrol top-up', 'Transport', 80, 8, ''],
    ['Coway water filter', 'Coway', 79, 8, ''],
    ['Household contribution', '家用', 450, 10, ''],
    ['Lunch delivery', 'Food ordering', 38, 10, ''],
    ['Weekend essentials', 'Grocery', 128.40, 11, ''],
    ['Phone top-up', 'Phone (Hotlink)', 60, 12, ''],
    ['Health supplements', 'Supplements', 120, 13, ''],
    ['Water bill', 'Water', 38.60, 13, ''],
    ['A visit to the clinic', 'Medical', 135, 14, ''],
    ['Astro subscription', 'Astro', 39.90, 16, ''],
    ['Grab to town', 'Transport', 25, 18, ''],
    ['Pasar pagi', 'Grocery', 132.50, 20, 'Fresh fruit and vegetables.'],
    ['Dinner delivered', 'Food ordering', 52, 21, ''],
    ['A few things for home', 'Other', 165, 22, ''],
    ['Pantry restock', 'Grocery', 231.50, 24, ''],
  ];
  const targets = [2471.20, 2680.50, 2399, 3054.10, 2715.75, 2840.30, 3018.20, 2634.80, 3192.50, 2980.40, 3471.83, 2846.90];
  const currentMonth = monthKeyOf(now);
  const entries: Entry[] = [];
  for (let index = 0; index < 12; index++) {
    const key = shiftMonth(currentMonth, index - 11);
    let total = 0;
    const lastDay = index === 11 ? now.getDate() : Math.min(now.getDate(), daysInMonth(key));
    source.forEach((r, i) => {
      const amount = i === source.length - 1 ? round(targets[index] - total) : round((r[2] * targets[index]) / 2846.90);
      total = round(total + amount);
      entries.push({ id: `sample-${key}-${i}`, date: `${key}-${pad(Math.max(1, lastDay - r[3]))}`, amount, category: r[1], description: r[0], note: r[4] });
    });
  }
  return { entries, funds: [{ id: 'sample-fund-1', description: 'Household contributions', amount: 6000 }, { id: 'sample-fund-2', description: 'Sold an old bookshelf', amount: 180 }] };
}

/** A few example jars for sample mode, with moves dated back from `now`. */
export function demoJars(now: Date = new Date()): Jar[] {
  const ago = (days: number): string => dayKeyOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));
  const mv = (jar: string, i: number, days: number, amount: number, note: string): JarMove => ({ id: `sample-jar-${jar}-${i}`, date: ago(days), amount, note });
  return [
    { id: 'sample-jar-bali', name: 'Bali trip', emoji: '🏝️', color: '#4fb8ff', goal: 5000, created: ago(95), moves: [
      mv('bali', 1, 95, 1000, 'Kick-off'), mv('bali', 2, 62, 600, 'Bonus'), mv('bali', 3, 34, 500, ''), mv('bali', 4, 15, 450, 'Sold the old camera'), mv('bali', 5, 6, -120, 'Travel insurance'), mv('bali', 6, 2, 300, 'Salary top-up'),
    ] },
    { id: 'sample-jar-safety', name: 'Safety net', emoji: '🛟', color: '#22c495', goal: 10000, created: ago(210), moves: [
      mv('safety', 1, 210, 5000, 'Starting amount'), mv('safety', 2, 150, 1200, ''), mv('safety', 3, 90, 1200, ''), mv('safety', 4, 40, -350, 'Car repair'), mv('safety', 5, 20, 1500, ''), mv('safety', 6, 4, 400, ''),
    ] },
    { id: 'sample-jar-console', name: 'New console', emoji: '🎮', color: '#a78bfa', goal: 2000, created: ago(70), moves: [
      mv('console', 1, 70, 800, ''), mv('console', 2, 38, 700, ''), mv('console', 3, 9, 500, 'Done!'),
    ] },
    { id: 'sample-jar-mochi', name: 'Mochi treats', emoji: '🐶', color: '#ffb81f', goal: null, created: ago(50), moves: [
      mv('mochi', 1, 50, 150, ''), mv('mochi', 2, 28, -45, 'Vet visit'), mv('mochi', 3, 5, 60, ''),
    ] },
  ];
}

export const demoPrefs = (): Prefs => ({ ...emptyPrefs(), defaultBudget: 5000, jars: demoJars() });

