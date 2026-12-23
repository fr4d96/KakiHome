import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { BugReportSheet } from '../components/BugReportSheet';
import { HomeSwitch } from '../components/HomeSwitch';
import type { HomeName } from '../lib/home';
import './budget.css';
import { EntrySheet } from './components/EntrySheet';
import { ActivityView } from './components/ActivityView';
import { HomeView } from './components/HomeView';
import { PlanView } from './components/PlanView';
import { JarsView } from './components/JarsView';
import { JarSheet, type JarInput } from './components/JarSheet';
import { JarDetailSheet } from './components/JarDetailSheet';
import { JarMoveSheet, type MoveInput, type MoveKind } from './components/JarMoveSheet';
import { MAX_JARS, balance, goalReached, withMove, withoutMove } from './lib/jars';
import { InsightsView } from './components/InsightsView';
import { SettingsSheet } from './components/SettingsSheet';
import { CategoriesSheet } from './components/CategoriesSheet';
import { addSavedCategory, isNewCategory, pickableCategories, removeSavedCategory } from './lib/categories';
import { PaySheet, QrFormSheet, QrViewSheet } from './components/QrSheets';
import { saveQrImage, saveTextFile } from './files';
import { LimitSheet } from './components/LimitSheet';
import { FundSheet } from './components/FundSheet';
import { FixedCostSheet, type FixedCostInput } from './components/FixedCostSheet';
import { FixedPaySheet } from './components/FixedPaySheet';
import { FixedCostsCard } from './components/FixedCostsCard';
import { CalendarSheet } from './components/CalendarSheet';
import { DayExpensesSheet } from './components/DayExpensesSheet';
import { entryForFixed, expectedAmount, fixedStatus, lastPaid, paidEntry } from './lib/fixed';
import { round, uid } from './lib/util';
import { CategorySheet } from './components/CategorySheet';
import { ConfirmSheet, type Confirm } from './components/ConfirmSheet';
import { SyncSheet } from './components/SyncSheet';
import { SheetGateSheet } from './components/SheetGateSheet';
import { usePullToRefresh } from './usePullToRefresh';
import { useHideOnScroll } from './useHideOnScroll';
import { canSave, gateNote, gateState } from './lib/gate';
import { prefsFromSettings, settingsInPatch, settingsOf } from './lib/settings';
import { GameSheet } from './components/GameSheet';
import { CLOSE_COINS, closedMonths, coinsEarned, pendingReport, quests as monthQuests, streak as monthStreak } from './lib/game';
import { QuestsCard } from './components/GameCards';
import { PanelSheet } from '../components/PanelSheet';
import { walletCoins } from './wallet';
import { playSfx } from '../lib/sound';
import { Confetti } from '../components/Confetti';
import { useSheetSync } from './useSheetSync';
import { useNow } from './useNow';
import { moreLabel, readConfig, readQueue } from './lib/sheet';
import { limitPatch, removeLimitPatch, type CategoryScope } from './lib/plan';
import { rm } from './format';
import { backupFileName, backupText, buildBackup, buildQrExport, cleanQrCodes, csvFileName, demoPrefs, makeDemo, MAX_BACKUP_BYTES, mergeQr, parseBackup, prefsAfterImport, qrFileNameExport, toCsv } from './lib/backup';
import { IMPORT_DONE, IMPORT_TITLE, RESET_DONE, RESET_SAMPLE, RESET_SAMPLE_DONE, backupDoneText, deleteFundMessage, importFailed, importIsDestructive, importMessage, isPayHash, motionLabel, motionOn, resetReal, startsInSample, welcomeBack } from './lib/more';
import { MAX_QR_FILE_BYTES, qrImportNote, qrWhere } from './lib/qr';
import { dayKeyOf, daysInMonth, monthKeyOf, monthName, monthOf } from './lib/dates';
import { defaultFilters, type ActivityFilters } from './lib/activity';
import { SAVE_FAILED, actions, budgetReducer, type BudgetAction, initialState, tryWriteRecords, useBudgetStore, type EntryInput, type FundInput } from './lib/store';
import { budgetFor } from './lib/totals';
import { QR_KEY, STORAGE_KEY, type Entry, type Prefs, type FixedCost, type Fund, type Jar, type JarMove, type QrCode } from './lib/types';

/** 'insights' is opened from Settings and is not in the page row. */
type Page = 'home' | 'activity' | 'plan' | 'jars' | 'insights';

const PAGES: { id: Exclude<Page, 'insights'>; icon: string; label: string }[] = [
  { id: 'home', icon: '🏠', label: 'Home' },
  { id: 'activity', icon: '🧾', label: 'Activity' },
  { id: 'jars', icon: '🫙', label: 'Jars' },
  { id: 'plan', icon: '🎯', label: 'Plan' },
];

/** Order of the page row, used to pick the side a new page slides in from. 'insights' opens from Home, so it counts as the far right. */
const PAGE_ORDER: Page[] = ['home', 'activity', 'jars', 'plan', 'insights'];

/** The sample shows only while nothing has ever been saved here (app.js: no stored data, not started). */
function hasStoredData(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) !== null; } catch { return false; }
}
/** A saved Sheet connection or unsent changes also mean "not a new install" (app.js `isDemo`). */
function sheetState(): { connected: boolean; queued: number } {
  try { return { connected: !!readConfig(localStorage), queued: readQueue(localStorage).length }; } catch { return { connected: false, queued: 0 }; }
}

/**
 * Where you were, kept while KakiHome is open: going to the water home unmounts this one, and coming back should land
 * on the same page, month, filters and scroll. A new launch, or a new month, starts fresh.
 */
type Place = { page: Page; month: string; filters: ActivityFilters; scroll: number; asOf: string };
let lastPlace: Place | null = null;

type Toast = { id: number; text: string; detail?: string; undo?: () => void };

type Props = {
  onPick: (home: HomeName) => void;
};

/** The KakiBudget home: header, page row, the Home page, and the Add / edit sheet. */
export default function BudgetHome({ onPick }: Props) {
  const store = useBudgetStore();
  const [sample, setSample] = useState(() => startsInSample({ hasData: hasStoredData(), started: store.state.prefs.started, blocked: store.state.dataBlocked, ...sheetState() }));
  // Sample data lives in memory only and never reaches storage.
  const [demo, demoDispatch] = useReducer(budgetReducer, undefined, () => ({ ...initialState(), data: makeDemo(), prefs: demoPrefs() }));
  const active = sample ? demo : store.state;
  // Google Sheet sync is layered on top: the change is saved here first, then queued for the Sheet.
  // Sample data and device-only changes (limits, hide amounts) never reach it. QR codes go to it when its script knows them.
  const { sync, snap, queueAfterReplace } = useSheetSync({
    records: store.state.data,
    apply: (records) => store.dispatch(actions.replaceAll(records)),
    qr: store.state.qr,
    applyQr: (qr) => store.dispatch({ type: 'external', state: { qr } }),
    fixed: store.state.prefs.fixedCosts ?? [],
    // Straight into prefs, not through `dispatch`: a pull from the Sheet must not be queued back to it.
    applyFixed: (list) => store.dispatch(actions.setPrefs({ fixedCosts: list })),
    jars: store.state.prefs.jars ?? [],
    // Same: a pull from the Sheet is written straight into prefs and never queued back.
    applyJars: (list) => store.dispatch(actions.setPrefs({ jars: list })),
    settings: settingsOf(store.state.prefs),
    // Same: the Sheet's limits, categories and pin are written straight into prefs and never queued back.
    applySettings: (s) => store.dispatch(actions.setPrefs(prefsFromSettings(s))),
    sample,
    blocked: store.state.dataBlocked,
  });
  // Sheet-first: real data is only saved once a Sheet is connected and its script is current. Sample mode is never gated.
  const gate = gateState({ sample, connected: snap.connected, support: snap });
  const realGate = gateState({ sample: false, connected: snap.connected, support: snap });
  const [gateOpen, setGateOpen] = useState(false);
  /** True (and the setup guide opens) when real data may not be saved yet. Call it first in every action that saves. */
  const gated = (): boolean => { if (canSave(gate)) return false; setGateOpen(true); return true; };
  /** Same for data that is real even in sample mode (payment QR codes, an imported backup). */
  const gatedReal = (): boolean => { if (canSave(realGate)) return false; setGateOpen(true); return true; };
  const recheckNow = async () => {
    const r = await sync.recheck();
    if (r.ok) notify(r.text); else setGateOpen(true);
  };
  const mainRef = useRef<HTMLElement>(null);
  /** Pull the page down from the top to sync with the Sheet. The pull itself shows only an icon; a problem goes to the toast. */
  const pullSync = async (): Promise<void> => {
    if (sample || !snap.connected || store.state.dataBlocked) return; // the banner at the top already says why
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { notify("You're offline"); return; }
    if (realGate === 'outdated') {
      const r = await sync.recheck();
      if (!r.ok) setGateOpen(true);
      return;
    }
    await sync.flush();
    const { status } = sync.getSnapshot();
    if (status.kind === 'warn' && !/^Synced/.test(status.text)) notify(status.text, status.detail);
  };
  const pull = usePullToRefresh(mainRef, pullSync);
  const topRef = useRef<HTMLElement>(null);
  const dispatch = (a: BudgetAction) => {
    if (sample) { demoDispatch(a); return; }
    store.dispatch(a);
    sync.queueAction(a);
  };
  const { entries, funds } = active.data;
  const hideAmounts = store.state.prefs.hideAmounts;

  const now = useNow();
  const currentMonth = monthKeyOf(now);
  const [back] = useState(() => (lastPlace?.asOf === currentMonth ? lastPlace : null));
  const [month, setMonth] = useState(back?.month ?? currentMonth);
  // A new month begins while the app is open: move along if it was showing this month.
  const [seenMonth, setSeenMonth] = useState(currentMonth);
  if (seenMonth !== currentMonth) {
    setSeenMonth(currentMonth);
    if (month === seenMonth) setMonth(currentMonth);
  }
  const [page, setPage] = useState<Page>(back?.page ?? 'home');
  const titleHidden = useHideOnScroll(mainRef, topRef, page);
  // Which side the new page comes from: towards the tab you moved to. The previous page lives in a ref, so the first render has none and does not animate.
  // Which side the page slides in from, fixed once per switch: later renders of the same page must not change the class,
  // or the slide would be cut off halfway. The first page does not slide.
  const pageAnim = useRef<{ page: Page; from: 'none' | 'left' | 'right' }>({ page, from: 'none' });
  if (pageAnim.current.page !== page) {
    pageAnim.current = { page, from: PAGE_ORDER.indexOf(page) > PAGE_ORDER.indexOf(pageAnim.current.page) ? 'right' : 'left' };
  }
  const pageFrom = pageAnim.current.from;
  // The glossy bubble under the active tab: measured from the tab button, moved with transform only.
  const tabbarRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [bubble, setBubble] = useState<{ x: number; w: number } | null>(null);
  const [bubbleArmed, setBubbleArmed] = useState(false);
  useLayoutEffect(() => {
    const measure = () => {
      const el = tabRefs.current[page];
      if (el) setBubble((b) => (b && b.x === el.offsetLeft && b.w === el.offsetWidth ? b : { x: el.offsetLeft, w: el.offsetWidth }));
    };
    measure();
    const bar = tabbarRef.current;
    const ro = typeof ResizeObserver !== 'undefined' && bar ? new ResizeObserver(measure) : null;
    if (bar) ro?.observe(bar);
    window.addEventListener('resize', measure);
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure); };
  }, [page]);
  useEffect(() => { const id = requestAnimationFrame(() => setBubbleArmed(true)); return () => cancelAnimationFrame(id); }, []);
  const [filters, setFilters] = useState<ActivityFilters>(back?.filters ?? defaultFilters);
  const place = useRef<Omit<Place, 'scroll'>>({ page, month, filters, asOf: currentMonth });
  useLayoutEffect(() => { place.current = { page, month, filters, asOf: currentMonth }; }, [page, month, filters, currentMonth]);
  useLayoutEffect(() => {
    const el = mainRef.current;
    if (el && back) el.scrollTop = back.scroll;
    return () => { lastPlace = { ...place.current, scroll: el?.scrollTop ?? 0 }; };
  }, [back]);
  const [sheet, setSheet] = useState(false);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [catsOpen, setCatsOpen] = useState(false);
  const [limitOpen, setLimitOpen] = useState(false);
  const [fundOpen, setFundOpen] = useState(false);
  const [fundEditing, setFundEditing] = useState<Fund | null>(null);
  const [fixedOpen, setFixedOpen] = useState(false);
  const [fixedEditing, setFixedEditing] = useState<FixedCost | null>(null);
  const [fixedPaying, setFixedPaying] = useState<FixedCost | null>(null);
  const [fixedPayOpen, setFixedPayOpen] = useState(false);
  const [cat, setCat] = useState<{ key: string; scope: CategoryScope }>({ key: '', scope: 'month' });
  const [catOpen, setCatOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [qrSheet, setQrSheet] = useState<null | 'pay' | 'view' | 'form'>(null);
  const [bugOpen, setBugOpen] = useState(false);
  const [qrId, setQrId] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<{ category: string; description: string } | null>(null);
  /** A day picked in the calendar for a new expense (overrides defaultDate once). */
  const [addDate, setAddDate] = useState<string | null>(null);
  const [calOpen, setCalOpen] = useState(false);
  const [dayOpen, setDayOpen] = useState(false);
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [systemReduced, setSystemReduced] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [toast, setToast] = useState<Toast | null>(null);
  const [gameOpen, setGameOpen] = useState(false);
  const [questsOpen, setQuestsOpen] = useState(false);
  const [gameMonth, setGameMonth] = useState(currentMonth);
  const [coinPop, setCoinPop] = useState<{ id: number; n: number } | null>(null);
  const [confetti, setConfetti] = useState(0);
  const [jarOpen, setJarOpen] = useState(false);
  const [jarEditing, setJarEditing] = useState<Jar | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveEditing, setMoveEditing] = useState<JarMove | null>(null);
  const [moveKind, setMoveKind] = useState<MoveKind>('add');
  /** The jar that just got money: coins drop into it for a moment. */
  const [jarFx, setJarFx] = useState<{ id: string; n: number } | null>(null);
  const toastTimer = useRef(0);
  const sampleRef = useRef(sample);
  sampleRef.current = sample;

  const notify = useCallback((text: string, detail?: string, undo?: () => void) => {
    window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, detail, undo });
    toastTimer.current = window.setTimeout(() => setToast(null), undo ? 7000 : 3500);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const suffix = sample ? ' Sample only; your real data is untouched.' : '';
  const defaultDate = month === currentMonth ? dayKeyOf(now) : month + '-01';

  const openAdd = () => { setEditing(null); setPrefill(null); setAddDate(null); setSheet(true); };
  const openAddOn = (day: string) => { setCalOpen(false); setDayOpen(false); setEditing(null); setPrefill(null); setAddDate(day); setSheet(true); };
  const openCalendar = () => setCalOpen(true);
  const openDay = (day: string) => { setDayKey(day); setDayOpen(true); };
  const dayEdit = (id: string) => { setDayOpen(false); setCalOpen(false); openEdit(id); };
  const openEdit = (id: string) => {
    const e = entries.find((x) => x.id === id);
    if (!e) return;
    setPrefill(null);
    setEditing(e);
    setSheet(true);
  };

  // Real data is written first: if the browser refuses, nothing changes and the form shows why (app.js `commit`).
  const refuses = (action: BudgetAction): boolean => !sample && !tryWriteRecords(budgetReducer(store.state, action).data);

  /** A limit, category or pin change: saved on this device, then queued for the Sheet (never in sample mode). */
  const saveSettings = (patch: Partial<Prefs>) => {
    dispatch(actions.setPrefs(patch));
    if (!sample) sync.putSettings(settingsInPatch(patch));
  };

  // ---- Picker categories: the saved list lives in prefs (lib/categories.ts); a new name typed on an expense joins it ----
  const savedCategories = active.prefs.savedCategories ?? [];
  const pickable = useMemo(() => pickableCategories(entries, active.prefs), [entries, active.prefs]);
  const saveCategory = (name: string) => {
    if (gated()) return;
    const next = addSavedCategory(savedCategories, name);
    if (next !== savedCategories) saveSettings({ savedCategories: next });
  };
  const removeCategory = (name: string) => {
    if (gated()) return;
    saveSettings({ savedCategories: removeSavedCategory(savedCategories, name) });
  };

  const save = (input: EntryInput, wasEdit: boolean): string | void => {
    if (gated()) return gateNote(gate);
    const action = actions.putEntry(input);
    if (refuses(action)) return SAVE_FAILED;
    dispatch(action);
    if (isNewCategory(entries, active.prefs, input.category)) saveCategory(input.category);
    const e = action.type === 'entry/put' ? action.entry : null;
    const m = e ? monthOf(e) : null;
    if (m) setMonth(m);
    // A year-only record has no month to show on Home: jump to Activity, all time (app.js does the same from Home).
    else if (page === 'home') { setFilters((f) => ({ ...f, scope: 'all' })); setPage('activity'); }
    else setFilters((f) => ({ ...f, scope: 'all' }));
    setSheet(false);
    notify(wasEdit ? 'Changes saved' : input.amount < 0 ? 'Refund recorded' : 'Expense added', 'One less thing to remember.' + suffix);
  };

  const remove = (entry: Entry) => {
    if (gated()) return;
    dispatch(actions.delEntry(entry.id));
    setSheet(false);
    const wasSample = sample;
    notify('Expense deleted.' + (sample ? ' · sample only' : ''), undefined, () => {
      if (wasSample !== sampleRef.current) return;
      dispatch(actions.putEntry(entry));
      notify('Expense restored.');
    });
  };

  const locked = store.state.dataBlocked && !sample;
  const limit = budgetFor(active.prefs, month);

  // ---- Game layer (lib/game.ts): derived from the records; only "month logged" marks are stored, in prefs ----
  const gameStreak = useMemo(() => monthStreak(entries, now), [entries, now]);
  const closed = closedMonths(active.prefs);
  const report = pendingReport(entries, active.prefs, now);
  // Coins come from real saved data only (the sample never pays), into KakiHome's one wallet.
  const realEntries = store.state.data.entries;
  const realPrefs = store.state.prefs;
  const budgetEarned = useMemo(() => coinsEarned(realEntries, realPrefs, now), [realEntries, realPrefs, now]);
  const coins = useMemo(() => walletCoins(budgetEarned), [budgetEarned]);
  const prevEarned = useRef(budgetEarned);
  useEffect(() => {
    const gained = budgetEarned - prevEarned.current;
    prevEarned.current = budgetEarned;
    if (gained <= 0) return;
    setCoinPop({ id: Date.now(), n: gained });
    playSfx('coin', 0.1);
  }, [budgetEarned]);
  useEffect(() => {
    if (!coinPop) return;
    const t = window.setTimeout(() => setCoinPop(null), 1300);
    return () => window.clearTimeout(t);
  }, [coinPop]);

  // Quests follow the month on Home (a future month shows this month's).
  const questMonth = month > currentMonth ? currentMonth : month;
  const questList = useMemo(() => monthQuests(entries, active.prefs, questMonth, now), [entries, active.prefs, questMonth, now]);
  const questsDone = questList.filter((q) => q.done).length;

  const openGame = (m: string) => {
    setGameMonth(m);
    setGameOpen(true);
    if (m === report) dispatch(actions.setPrefs({ gameSeen: m }));
  };
  const closeMonth = (m: string) => {
    if (closed.includes(m)) return;
    dispatch(actions.setPrefs({ gameClosed: [...closed, m] }));
    setConfetti(Date.now());
    const name = monthName(m, true).split(' ')[0];
    const paid = sample ? '' : `+${CLOSE_COINS} coins. `;
    notify(`${name} logged ✅`, paid + (m === currentMonth ? `Your report comes when ${name} ends.` : 'Nice and tidy.') + suffix);
  };

  // ---- Savings jars: the list lives in prefs (lib/jars.ts). Moves are never expenses; with a Sheet connected they sync as jar rows ----
  const jars = active.prefs.jars ?? [];
  const jarsRef = useRef(jars);
  jarsRef.current = jars;
  const detailJar = jars.find((j) => j.id === detailId) ?? null;
  const pinnedJar = jars.find((j) => j.id === active.prefs.pinnedJar) ?? null;
  /** Pin a jar to the card at the top of the Jars page, or unpin it. Kept in the Sheet, so every phone shows the same one. */
  const togglePin = (jar: Jar) => {
    if (gated()) return;
    const on = pinnedJar?.id === jar.id;
    saveSettings({ pinnedJar: on ? undefined : jar.id });
    notify(on ? 'Unpinned' : `${jar.name} pinned 📌`, on ? 'The top card is hidden until you pin a jar.' : 'Its progress now shows at the top of Jars.');
  };
  useEffect(() => {
    if (!jarFx) return;
    const t = window.setTimeout(() => setJarFx(null), 2000);
    return () => window.clearTimeout(t);
  }, [jarFx]);
  const celebrate = () => { setConfetti(Date.now()); playSfx('coin', 0.1); };
  const saveJars = (next: Jar[]) => dispatch(actions.setPrefs({ jars: next }));
  const sheetJar = (jar: Jar) => {
    if (sample) return;
    sync.putJar(jar);
    jar.moves.forEach((m) => sync.putJarMove(jar.id, m));
  };

  const openNewJar = () => { setJarEditing(null); setJarOpen(true); };
  const openJar = (jar: Jar) => { setDetailId(jar.id); setDetailOpen(true); };
  const openMove = (kind: MoveKind, move: JarMove | null) => { setMoveKind(kind); setMoveEditing(move); setMoveOpen(true); };

  const saveJar = (input: JarInput, wasEdit: boolean): string | void => {
    if (gated()) return gateNote(gate);
    if (wasEdit) {
      const old = jars.find((j) => j.id === input.id);
      if (!old) return 'That jar is no longer here.';
      const jar: Jar = { ...old, name: input.name, emoji: input.emoji, color: input.color, goal: input.goal };
      saveJars(jars.map((j) => (j.id === jar.id ? jar : j)));
      if (!sample) sync.putJar(jar);
      setJarOpen(false);
      notify('Jar updated', 'Looking good.' + suffix);
      return;
    }
    if (jars.length >= MAX_JARS) return 'That is a lot of jars already. Remove one you no longer need first.';
    const day = dayKeyOf(new Date());
    const jar: Jar = {
      id: uid(), name: input.name, emoji: input.emoji, color: input.color, goal: input.goal, created: day,
      moves: input.start > 0 ? [{ id: uid(), date: day, amount: round(input.start), note: 'Starting amount' }] : [],
    };
    saveJars([...jars, jar]);
    sheetJar(jar);
    setJarOpen(false);
    setPage('jars');
    if (jar.moves.length) setJarFx({ id: jar.id, n: Date.now() });
    if (goalReached(jar)) celebrate();
    notify('Jar created 🫙', (jar.moves.length ? 'Coins dropped in. ' : 'Tap it to add the first coins. ') + suffix.trim());
  };
  const askDeleteJar = (jar: Jar) => {
    if (gated()) return;
    askConfirm({
      title: 'Empty and remove this jar?',
      message: `${jar.name} holds ${rm(balance(jar))} in ${jar.moves.length} ${jar.moves.length === 1 ? 'move' : 'moves'}. Removing it only deletes the jar's own history; nothing is added to or taken from your expenses.${connected && !sample ? '\nIt is also removed from your Google Sheet.' : ''}`,
      accept: 'Delete jar',
      onAccept: () => {
        const before = jarsRef.current;
        const index = before.findIndex((j) => j.id === jar.id);
        if (index < 0) return;
        saveJars(before.filter((j) => j.id !== jar.id));
        if (!sample) sync.delJar(jar.id);
        setJarOpen(false);
        setDetailOpen(false);
        const wasSample = sample;
        notify('Jar removed.' + (sample ? ' · sample only' : ''), undefined, () => {
          if (wasSample !== sampleRef.current) return;
          const now = jarsRef.current;
          if (now.some((j) => j.id === jar.id)) return;
          const next = [...now];
          next.splice(Math.min(index, next.length), 0, jar);
          saveJars(next);
          if (!sampleRef.current) sheetJar(jar);
          notify('Jar restored.');
        });
      },
    });
  };
  const saveMove = (input: MoveInput): string | void => {
    if (gated()) return gateNote(gate);
    const jar = detailJar;
    if (!jar) return 'That jar is no longer here.';
    const move: JarMove = { id: input.id ?? uid(), date: input.date, amount: round(input.kind === 'spend' ? -input.amount : input.amount), note: input.note };
    const r = withMove(jar, move);
    if (!r.jar) return r.error;
    saveJars(jars.map((j) => (j.id === jar.id ? r.jar : j)));
    if (!sample) sync.putJarMove(jar.id, move);
    setMoveOpen(false);
    const reached = !goalReached(jar) && goalReached(r.jar);
    if (move.amount > 0) setJarFx({ id: jar.id, n: Date.now() });
    if (reached) celebrate();
    notify(
      reached ? `${jar.name}: goal reached! 🎉` : input.id ? 'Changes saved' : move.amount > 0 ? 'Coins in the jar 🪙' : 'Spent from the jar',
      `${jar.name} now holds ${rm(balance(r.jar))}.` + suffix,
    );
  };
  const deleteMove = (move: JarMove): string | void => {
    if (gated()) return gateNote(gate);
    const jar = detailJar;
    if (!jar) return;
    const r = withoutMove(jar, move.id);
    if (!r.jar) return r.error;
    saveJars(jars.map((j) => (j.id === jar.id ? r.jar : j)));
    if (!sample) sync.delJarMove(move.id);
    setMoveOpen(false);
    const wasSample = sample;
    notify('Move removed.' + (sample ? ' · sample only' : ''), undefined, () => {
      if (wasSample !== sampleRef.current) return;
      const cur = jarsRef.current.find((j) => j.id === jar.id);
      const back = cur && withMove(cur, move);
      if (!cur || !back?.jar) { notify(back?.error ?? 'That jar is gone.'); return; }
      saveJars(jarsRef.current.map((j) => (j.id === jar.id ? back.jar : j)));
      if (!sampleRef.current) sync.putJarMove(jar.id, move);
      notify('Move restored.');
    });
  };

  // The monthly limits live in the Sheet (its Settings tab); in sample mode they stay in memory.
  const saveLimit = (amount: number, asDefault: boolean) => {
    if (gated()) return;
    saveSettings(limitPatch(active.prefs, month, amount, asDefault));
    setLimitOpen(false);
    notify('Plan saved', 'A little intention, set.' + suffix);
  };
  const removeLimit = () => {
    if (gated()) return;
    saveSettings(removeLimitPatch(active.prefs, month));
    setLimitOpen(false);
    notify("This month's limit has been removed." + (sample ? ' · sample only' : ''));
  };

  const openFund = (fund: Fund | null) => { setFundEditing(fund); setFundOpen(true); };
  const saveFund = (input: FundInput, wasEdit: boolean): string | void => {
    if (gated()) return gateNote(gate);
    const action = actions.putFund(input);
    if (refuses(action)) return SAVE_FAILED;
    dispatch(action);
    setFundOpen(false);
    notify(wasEdit ? 'Changes saved' : 'Funds recorded', 'A little coming in, accounted for.' + suffix);
  };
  const askDeleteFund = (fund: Fund) => {
    if (gated()) return;
    setConfirm({
      title: 'Remove these funds?',
      message: deleteFundMessage(fund.description, rm(fund.amount), connected && !sample),
      accept: 'Delete funds',
      onAccept: () => {
        dispatch(actions.delFund(fund.id));
        setConfirmOpen(false);
        const wasSample = sample;
        notify('Funds removed.' + (sample ? ' · sample only' : ''), undefined, () => {
          if (wasSample !== sampleRef.current) return;
          dispatch(actions.putFund(fund));
          notify('Funds restored.');
        });
      },
    });
    setConfirmOpen(true);
  };

  // ---- Fixed costs: the list lives in prefs; "paid" is an ordinary entry tagged [fixed:<id>] (lib/fixed.ts) ----
  const fixedCosts = active.prefs.fixedCosts ?? [];
  const openFixed = (item: FixedCost | null) => { setFixedEditing(item); setFixedOpen(true); };
  const saveFixed = (input: FixedCostInput, wasEdit: boolean) => {
    if (gated()) return;
    const item: FixedCost = { id: input.id || uid(), name: input.name, amount: round(input.amount), category: input.category, dueDay: input.dueDay, ...(input.varies ? { varies: true } : {}) };
    const next = wasEdit ? fixedCosts.map((f) => (f.id === item.id ? item : f)) : [...fixedCosts, item];
    const action = actions.setPrefs({ fixedCosts: next });
    dispatch(action);
    if (!sample) sync.putFixed(item);
    setFixedOpen(false);
    notify(wasEdit ? 'Changes saved' : 'Fixed cost added', 'One less thing to remember.' + suffix);
  };
  const deleteFixed = (item: FixedCost) => {
    if (gated()) return;
    const before = fixedCosts;
    dispatch(actions.setPrefs({ fixedCosts: before.filter((f) => f.id !== item.id) }));
    if (!sample) sync.delFixed(item.id);
    setFixedOpen(false);
    const wasSample = sample;
    notify('Fixed cost removed.' + (sample ? ' · sample only' : ''), 'Past payments are kept.', () => {
      if (wasSample !== sampleRef.current) return;
      dispatch(actions.setPrefs({ fixedCosts: before }));
      if (!sampleRef.current) sync.putFixed(item);
      notify('Fixed cost restored.');
    });
  };
  const toggleFixed = (item: FixedCost) => {
    if (gated()) return;
    const paid = paidEntry(item, entries, month);
    if (paid) {
      const wasSample = sample;
      dispatch(actions.delEntry(paid.id));
      notify(`${item.name} marked unpaid.` + (sample ? ' · sample only' : ''), undefined, () => {
        if (wasSample !== sampleRef.current) return;
        dispatch(actions.putEntry(paid));
        notify('Payment restored.');
      });
      return;
    }
    if (item.varies) { setFixedPaying(item); setFixedPayOpen(true); return; }
    payFixed(item, item.amount);
  };
  /** Adds this month's payment of a fixed cost; returns an error to show in the pay sheet, if refused. */
  const payFixed = (item: FixedCost, amount: number): string | void => {
    if (gated()) return gateNote(gate);
    if (paidEntry(item, entries, month)) { setFixedPayOpen(false); return; }
    const action = actions.putEntry(entryForFixed(item, month, now, amount));
    if (refuses(action)) { notify(SAVE_FAILED); return SAVE_FAILED; }
    dispatch(action);
    setFixedPayOpen(false);
    notify('Marked as paid', `${item.name} is in your expenses.` + suffix);
  };

  const openCategory = (key: string, scope: CategoryScope) => { setCat({ key, scope }); setCatOpen(true); };
  const categoryEdit = (id: string) => { setCatOpen(false); openEdit(id); };
  const categoryActivity = () => {
    setFilters((f) => ({ ...f, scope: cat.scope, query: '', category: cat.key }));
    setCatOpen(false);
    setPage('activity');
  };

  const askConfirm = (c: Confirm) => {
    setConfirm({ ...c, onAccept: () => { setConfirmOpen(false); c.onAccept(); } });
    setConfirmOpen(true);
  };

  // app.js `useRealTracker`: leave the sample for the real tracker, back on a clean Home.
  const makeItYours = () => {
    setSample(false);
    store.dispatch(actions.setPrefs({ started: true }));
    setMonth(currentMonth);
    setFilters(defaultFilters());
    setPage('home');
    notify(welcomeBack(store.state.data.entries.length > 0));
  };

  const exploreSample = () => {
    if (sample) { makeItYours(); return; }
    demoDispatch(actions.replaceAll(makeDemo(), demoPrefs()));
    setSample(true);
    setMonth(currentMonth);
    setFilters(defaultFilters());
    setPage('home');
    notify('Sample playground. Your real data stays untouched.');
  };

  // app.js: the sync line opens the connection; in sample mode it first offers to switch to the real tracker.
  const openSync = () => {
    if (!sample) { setSyncOpen(true); return; }
    askConfirm({
      title: 'Connect your own story?',
      message: 'Sample data is never synced. Switch to your real tracker before connecting your Google Sheet.',
      accept: 'Use my tracker',
      calm: true,
      onAccept: () => { makeItYours(); setSyncOpen(true); },
    });
  };
  // The sync status lives only in Settings (the Google Sheets row), not on the main screen.
  const dotKind = sample ? 'demo' : snap.connected ? snap.status.kind : 'local';


  // ---- More: backups, CSV, reset ----
  const connected = snap.connected;
  const downloadBackup = async () => {
    const file = buildBackup(active.data, active.prefs, store.state.qr, sample);
    const r = await saveTextFile(backupFileName(sample), backupText(file), 'application/json');
    if (r !== 'cancelled') notify(backupDoneText(sample));
  };
  const exportCsv = async () => {
    await saveTextFile(csvFileName(sample), toCsv(active.data.entries), 'text/csv;charset=utf-8', false);
    notify('Spreadsheet exported.');
  };
  const importBackup = async (file: File) => {
    if (gatedReal()) return;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('This backup is larger than 20 MB. Split or reduce it before importing.');
      const parsed = parseBackup(await file.text(), file.size);
      const info = {
        fileName: file.name, entries: parsed.data.entries.length, funds: parsed.data.funds.length,
        existing: store.state.data.entries.length + store.state.data.funds.length, connected, sampleFile: parsed.sample,
      };
      askConfirm({
        title: IMPORT_TITLE, message: importMessage(info), accept: 'Import backup', calm: !importIsDestructive(info),
        onAccept: () => {
          // Data, budgets and QR codes are restored on this device; with a Sheet connected the data goes to it as a `replace`.
          const prefs = prefsAfterImport(store.state.prefs, parsed.preferences);
          const action = actions.replaceAll(parsed.data, prefs, parsed.qrCodes);
          store.dispatch(action);
          setSample(false);
          queueAfterReplace(action, settingsOf(prefs));
          parsed.qrCodes.forEach((q) => sync.putQr(q));
          setMonth(currentMonth);
          setFilters({ ...defaultFilters(), scope: 'all' });
          setPage('activity');
          notify(IMPORT_DONE);
        },
      });
    } catch (err) {
      notify(importFailed((err as Error).message));
    }
  };
  const askReset = () => {
    if (sample) {
      askConfirm({
        ...RESET_SAMPLE, calm: true,
        onAccept: () => { demoDispatch(actions.replaceAll(makeDemo(), demoPrefs())); setMonth(currentMonth); notify(RESET_SAMPLE_DONE); },
      });
      return;
    }
    if (gated()) return;
    askConfirm({
      ...resetReal(connected),
      onAccept: () => {
        const action = actions.reset();
        store.dispatch(action);
        queueAfterReplace(action, { defaultBudget: null, budgets: {} });
        setMonth(currentMonth);
        setPage('home');
        notify(RESET_DONE);
      },
    });
  };

  // ---- Payment QR codes: kept on this device (the same in sample mode) and in the Sheet when its script knows them ----
  const codes = store.state.qr;
  const codesRef = useRef(codes);
  codesRef.current = codes;
  const qrCode = codes.find((c) => c.id === qrId) ?? null;
  const showQr = (id: string) => { setQrId(id); setQrSheet('view'); };
  const showQrForm = (id: string | null) => { setQrId(id); setQrSheet('form'); };
  const storable = (list: QrCode[]) => {
    try { localStorage.setItem(QR_KEY, JSON.stringify(list)); return true; } catch { return false; }
  };
  const saveQr = (input: { id?: string; label: string; note: string; image: string }): string => {
    if (gatedReal()) return gateNote(realGate);
    const action = actions.putQr(input);
    if (action.type !== 'qr/put') return '';
    const next = input.id && codes.some((c) => c.id === input.id) ? codes.map((c) => (c.id === input.id ? action.code : c)) : [...codes, action.code];
    if (!storable(next)) return 'This browser could not save the QR code. Storage may be full; try a smaller screenshot.';
    store.dispatch(action);
    sync.putQr(action.code);
    setQrSheet(null);
    notify(input.id ? 'QR code updated' : 'QR code added', `${input.label} is one tap away.`);
    return '';
  };
  const askDeleteQr = (q: QrCode) => {
    if (gatedReal()) return;
    askConfirm({
      title: 'Remove this QR code?', message: `Delete the QR code for ${q.label}? This only removes it from KakiBudget.`, accept: 'Delete QR code',
      onAccept: () => {
        const index = codes.findIndex((c) => c.id === q.id);
        if (index < 0) return;
        store.dispatch(actions.delQr(q.id));
        sync.delQr(q.id);
        setQrSheet(null);
        notify('QR code removed.', undefined, () => {
          const now = codesRef.current;
          if (now.some((c) => c.id === q.id)) return;
          const next = [...now];
          next.splice(Math.min(index, next.length), 0, q);
          store.dispatch({ type: 'external', state: { qr: next } });
          sync.putQr(q);
          notify('QR code restored.');
        });
      },
    });
  };
  const saveQrImageNow = async (q: QrCode) => {
    const r = await saveQrImage(q);
    if (r === 'downloaded') notify('QR image saved. Open your bank app and choose it from your gallery.');
    else if (r === 'failed') notify('Could not open the share sheet. Press and hold the QR image to save it instead.');
  };
  const logOrder = (q: QrCode) => {
    setQrSheet(null);
    setEditing(null);
    setPrefill({ category: 'Food ordering', description: q.label });
    setSheet(true);
  };
  const sendQr = async () => {
    if (!codes.length) { notify('There are no QR codes to send yet.'); return; }
    const r = await saveTextFile(qrFileNameExport(), backupText(buildQrExport(codes)), 'application/json');
    if (r !== 'cancelled') notify('QR codes downloaded. Open this file with Import QR codes on the other phone.');
  };
  const importQr = async (file: File) => {
    if (gatedReal()) return;
    try {
      if (file.size > MAX_QR_FILE_BYTES) throw new Error('This file is larger than 20 MB.');
      const incoming = cleanQrCodes(JSON.parse(await file.text()));
      if (!incoming.length) throw new Error('No QR codes were found in this file.');
      const m = mergeQr(codesRef.current, incoming);
      if (!storable(m.next)) throw new Error('Browser storage is full or blocked.');
      store.dispatch({ type: 'external', state: { qr: m.next } });
      incoming.forEach((q) => sync.putQr(q));
      notify(qrImportNote(m.added, m.updated));
    } catch (err) {
      notify('Could not import QR codes: ' + (err as Error).message);
    }
  };

  // The device's reduce-motion setting always wins over the app setting.
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setSystemReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const reduceMotion = store.state.prefs.reduceMotion;
  const animate = motionOn(systemReduced, reduceMotion);

  // `#budget/pay` (and the old `#pay`) opens the Pay sheet; Shell has already picked this home.
  useEffect(() => {
    const open = () => {
      if (!isPayHash(location.hash)) return;
      history.replaceState(null, '', '#budget');
      setPage('home');
      setQrSheet('pay');
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);

  return (
    <div className={`app budget-app${hideAmounts ? ' amounts-hidden' : ''}${animate ? '' : ' motion-off'}${titleHidden ? ' b-title-hidden' : ''}`}>
      <header className="top" ref={topRef} inert={titleHidden}>
        <div className="brand">
          <HomeSwitch current="budget" onPick={onPick} />
        </div>
        <div className="top-actions">
          <button className="icon-btn bug-btn b-quests-btn" onClick={() => setQuestsOpen(true)} aria-haspopup="dialog" aria-label={`Quests, ${questsDone} of ${questList.length} done`}>
            <span aria-hidden="true">📜</span>
            <span className="b-quests-badge" aria-hidden="true">{questsDone}/{questList.length}</span>
          </button>
          <button className="icon-btn" onClick={() => setQrSheet('pay')} aria-label="Show payment QR codes" aria-haspopup="dialog">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <path d="M14 14h3v3h-3zM21 14v.01M14 21h.01M17 21h4v-4" />
            </svg>
          </button>
          <button className="icon-btn bug-btn" onClick={() => setSettingsOpen(true)} aria-label="Settings" aria-haspopup="dialog">
            <span aria-hidden="true">⚙️</span>
          </button>
          <button className="icon-btn bug-btn" onClick={() => setBugOpen(true)} aria-label="Report a bug" aria-haspopup="dialog">
            <span aria-hidden="true">🐞</span>
          </button>
        </div>
      </header>

      <main className="budget-main" ref={mainRef}>
        {sample && (
          <div className="b-demo" role="status">
            <span><i aria-hidden="true" />A fresh look, with sample data</span>
            <button onClick={makeItYours}>Make it yours ↗</button>
          </div>
        )}
        {gate === 'setup' && (
          <div className="b-demo b-gate-banner" role="status">
            <span><i aria-hidden="true" />Connect your Google Sheet to start saving</span>
            <button onClick={() => setGateOpen(true)}>Set up</button>
          </div>
        )}
        {gate === 'outdated' && (
          <div className="b-demo b-gate-banner" role="alert">
            <span><i aria-hidden="true" />Your Sheet&apos;s script is out of date, so saving is paused</span>
            <button onClick={() => { void recheckNow(); }}>Check again</button>
          </div>
        )}
        {(store.state.dataBlocked || store.state.issue) && <p className="b-warn" role="alert">{store.state.issue}</p>}
        {store.saveError && !sample && <p className="b-warn" role="alert">This browser could not save the change. Check that browser storage is available.</p>}
        <div key={page} className={`b-page b-page-from-${pageFrom}`}>
        {page === 'home' ? (
          <HomeView
            entries={entries} prefs={{ ...active.prefs, hideAmounts }} month={month} now={now} onMonth={setMonth} onEdit={openEdit} onAdd={openAdd} onCalendar={openCalendar}
            onSeeAll={() => setPage('activity')} onPlan={() => setLimitOpen(true)}
            onToggleHide={() => store.dispatch(actions.setPrefs({ hideAmounts: !hideAmounts }))}
            game={{ report, onOpen: openGame }}
          />
        ) : page === 'activity' ? (
          <ActivityView entries={entries} month={month} now={now} currentMonth={currentMonth} filters={filters} onFilters={setFilters} onMonth={setMonth} onEdit={openEdit} onAdd={openAdd} onCalendar={openCalendar}
            fixed={<FixedCostsCard fixedCosts={fixedCosts} entries={entries} month={month} now={now} locked={locked} onAdd={() => openFixed(null)} onEdit={openFixed} onToggle={toggleFixed} />}
            fixedLeft={(() => { const s = fixedStatus(fixedCosts, entries, month); return s.total - s.paid; })()}
          />
        ) : page === 'plan' ? (
          <PlanView
            entries={entries}
            funds={funds}
            prefs={active.prefs}
            month={month}
            currentMonth={currentMonth}
            today={now.getDate()}
            locked={locked}
            onMonth={setMonth}
            onCalendar={openCalendar}
            onLimit={() => setLimitOpen(true)}
            onCategory={(k) => openCategory(k, 'month')}
            onAddFund={() => openFund(null)}
            onEditFund={openFund}
            onDeleteFund={askDeleteFund}
          />
        ) : page === 'jars' ? (
          <JarsView
            sheet={sample ? null : !snap.connected ? 'off' : snap.jars === 'on' ? 'sheet' : 'local'}
            onSend={async () => {
              const r = await sync.exportJars();
              if (r.ok) notify('Jars sent 🫙', r.text); // the card goes away once they are in the Sheet
              return r;
            }}
            onConnect={() => (sample ? openSync() : setGateOpen(true))}
            jars={jars} pinned={pinnedJar} drop={jarFx} onOpen={openJar} onNew={openNewJar} />
        ) : (
          <InsightsView entries={entries} month={month} now={now} hideAmounts={hideAmounts} onMonth={setMonth} onBack={() => setPage('home')} onCategory={(k) => openCategory(k, 'all')} />
        )}
        </div>
        <div className={`b-pull b-pull-${pull.phase}`} aria-hidden="true">
          <span className="b-pull-badge">
            <svg className="b-pull-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v5h-5" />
            </svg>
          </span>
        </div>
</main>

      {toast && (
        <div className={`b-toast${detailOpen ? ' jr-above' : ''}`} role="status" aria-live="polite" key={toast.id}>
          <span><b>{toast.text}</b>{toast.detail && <small>{toast.detail}</small>}</span>
          {toast.undo && <button onClick={() => { toast.undo?.(); }}>Undo</button>}
        </div>
      )}

      {coinPop && <span className="g-coinpop" key={coinPop.id} aria-hidden="true">+{coinPop.n} 🪙</span>}
      <Confetti fire={animate ? confetti : 0} />

      <div className="b-tabdock">
        <nav className={`b-tabbar${bubbleArmed ? ' armed' : ''}`} aria-label="KakiBudget pages" ref={tabbarRef}>
          <span className="b-tab-bubble" aria-hidden="true" style={bubble && PAGES.some((p) => p.id === page) ? { transform: `translate3d(${bubble.x}px, 0, 0)`, width: bubble.w, opacity: 1 } : { transform: `translate3d(${bubble?.x ?? 0}px, 0, 0)`, width: bubble?.w ?? 0, opacity: 0 }}>
            <span key={page} className="b-tab-bubble-in" />
          </span>
          {PAGES.slice(0, 2).map((p) => (
            <button key={p.id} ref={(el) => { tabRefs.current[p.id] = el; }} className={`b-tab${page === p.id ? ' on' : ''}`} aria-current={page === p.id ? 'page' : undefined} onClick={() => setPage(p.id)}>
              <span className="b-tab-ico" aria-hidden="true">{p.icon}</span>
              <span className="b-tab-label">{p.label}</span>
            </button>
          ))}
          <button className="b-add" onClick={page === 'jars' ? openNewJar : openAdd} aria-haspopup="dialog" aria-label={page === 'jars' ? 'New jar' : 'Add expense'} disabled={page !== 'jars' && store.state.dataBlocked && !sample}>
            <span aria-hidden="true">+</span>
          </button>
          {PAGES.slice(2).map((p) => (
            <button key={p.id} ref={(el) => { tabRefs.current[p.id] = el; }} className={`b-tab${page === p.id ? ' on' : ''}`} aria-current={page === p.id ? 'page' : undefined} onClick={() => setPage(p.id)}>
              <span className="b-tab-ico" aria-hidden="true">{p.icon}</span>
              <span className="b-tab-label">{p.label}</span>
            </button>
          ))}
        </nav>
      </div>

      <EntrySheet
        open={sheet}
        onClose={() => setSheet(false)}
        entry={editing}
        defaultDate={addDate ?? defaultDate}
        categories={pickable}
        onSaveCategory={saveCategory}
        prefill={prefill}
        sample={sample}
        connected={connected}
        onSave={save}
        onDelete={remove}
      />
      <LimitSheet open={limitOpen} onClose={() => setLimitOpen(false)} month={month} current={limit} sample={sample} onSave={saveLimit} onRemove={removeLimit} />
      <FundSheet open={fundOpen} onClose={() => setFundOpen(false)} fund={fundEditing} sample={sample} onSave={saveFund} />
      <CalendarSheet
        open={calOpen} onClose={() => setCalOpen(false)} month={month} currentMonth={currentMonth} now={now}
        entries={entries} fixedCosts={fixedCosts} hideAmounts={hideAmounts} onMonth={setMonth}
        onAddOn={openAddOn} onOpenDay={openDay}
      />
      <DayExpensesSheet open={dayOpen} onClose={() => setDayOpen(false)} day={dayKey} entries={entries} now={now} onEdit={dayEdit} onAddOn={openAddOn} />
      <FixedPaySheet
        open={fixedPayOpen} onClose={() => setFixedPayOpen(false)} item={fixedPaying} month={month} sample={sample} onPay={payFixed}
        suggested={fixedPaying ? expectedAmount(fixedPaying, entries, month) : 0}
        last={fixedPaying ? lastPaid(fixedPaying, entries, month)?.amount ?? null : null}
      />
      <FixedCostSheet open={fixedOpen} onClose={() => setFixedOpen(false)} item={fixedEditing} categories={pickable} sample={sample} onSave={saveFixed} onDelete={deleteFixed} />
      <CategorySheet open={catOpen} onClose={() => setCatOpen(false)} category={cat.key} scope={cat.scope} entries={entries} month={month} now={now} onEdit={categoryEdit} onActivity={categoryActivity} />
      <SyncSheet open={syncOpen} onClose={() => setSyncOpen(false)} sync={sync} snap={snap} blocked={store.state.dataBlocked} ask={askConfirm} notify={(t) => notify(t)} />
      <BugReportSheet open={bugOpen} onClose={() => setBugOpen(false)} />
      <PaySheet open={qrSheet === 'pay'} onClose={() => setQrSheet(null)} codes={codes} where={qrWhere(snap.connected, snap.qr)} onOpen={showQr} onEdit={showQrForm} onAdd={() => showQrForm(null)} />
      <QrViewSheet open={qrSheet === 'view'} onClose={() => setQrSheet(null)} code={qrCode} onSave={(q) => { void saveQrImageNow(q); }} onLog={logOrder} onEdit={(q) => showQrForm(q.id)} />
      <QrFormSheet open={qrSheet === 'form'} onClose={() => setQrSheet(null)} code={qrCode} onSave={saveQr} onDelete={askDeleteQr} />
      <JarDetailSheet
        open={detailOpen} onClose={() => setDetailOpen(false)} jar={detailJar} jars={jars} drop={jarFx}
        onAdd={() => openMove('add', null)} onSpend={() => openMove('spend', null)}
        onEdit={() => { setJarEditing(detailJar); setJarOpen(true); }}
        pinned={!!detailJar && pinnedJar?.id === detailJar.id} onPin={() => { if (detailJar) togglePin(detailJar); }} onMove={(m) => openMove(m.amount < 0 ? 'spend' : 'add', m)}
      />
      <JarSheet open={jarOpen} onClose={() => setJarOpen(false)} jar={jarEditing} sample={sample} onSave={saveJar} onDelete={askDeleteJar} />
      <JarMoveSheet open={moveOpen} onClose={() => setMoveOpen(false)} jar={detailJar} move={moveEditing} kind={moveKind} today={dayKeyOf(new Date())} sample={sample} onSave={saveMove} onDelete={deleteMove} />
      <PanelSheet open={questsOpen} onClose={() => setQuestsOpen(false)} label="Quests">
        <QuestsCard
          month={questMonth}
          quests={questList}
          streak={gameStreak}
          coins={coins}
          current={questMonth === currentMonth}
          daysLeft={daysInMonth(questMonth) - now.getDate()}
          closed={closed.includes(questMonth)}
          canClose={questList[0].done}
          onClose={() => closeMonth(questMonth)}
          onPlan={() => { setQuestsOpen(false); setLimitOpen(true); }}
          onMap={() => { setQuestsOpen(false); openGame(questMonth); }}
        />
      </PanelSheet>
      <CategoriesSheet open={catsOpen} onClose={() => setCatsOpen(false)} saved={savedCategories} onAdd={saveCategory} onRemove={removeCategory} />
      <SettingsSheet
        open={settingsOpen} onClose={() => setSettingsOpen(false)}
        onInsights={() => setPage('insights')} syncLabel={moreLabel(snap, sample)} syncKind={dotKind} onSync={openSync}
        qrCount={codes.length} onPay={() => setQrSheet('pay')} onPlan={() => setLimitOpen(true)} onCategories={() => setCatsOpen(true)}
        motionOn={animate} motionLabel={motionLabel(systemReduced, reduceMotion)} motionLocked={systemReduced}
        onMotion={() => store.dispatch(actions.setPrefs({ reduceMotion: !reduceMotion }))}
        sample={sample} onSample={exploreSample}
        onBackup={() => { void downloadBackup(); }} onImport={(f) => { void importBackup(f); }} onCsv={() => { void exportCsv(); }}
        onSendQr={() => { void sendQr(); }} onImportQr={(f) => { void importQr(f); }} onReset={askReset}
      />
      <GameSheet open={gameOpen} onClose={() => setGameOpen(false)} entries={entries} prefs={active.prefs} month={gameMonth} now={now} onMonth={setGameMonth} />
      <SheetGateSheet open={gateOpen} onClose={() => setGateOpen(false)} gate={realGate === 'outdated' ? 'outdated' : 'setup'} sync={sync} blocked={store.state.dataBlocked} ask={askConfirm} notify={(t) => notify(t)} />
      <ConfirmSheet open={confirmOpen} confirm={confirm} onClose={() => setConfirmOpen(false)} />
    </div>
  );
}
