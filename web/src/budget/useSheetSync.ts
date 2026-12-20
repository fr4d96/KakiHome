import { useEffect, useRef, useSyncExternalStore } from 'react';
import { QUEUE_KEY, SYNC_KEY, SheetSync, type FetchFn, type KV, type SyncSnapshot } from './lib/sheet';
import type { BudgetAction } from './lib/store';
import type { Settings } from './lib/settings';
import type { BudgetRecords, FixedCost, Jar, QrCode } from './lib/types';

type Options = {
  /** The records on this device (real data, not the sample). */
  records: BudgetRecords;
  /** Replace this device's expenses and funds with the Sheet's (must not queue anything). */
  apply: (records: BudgetRecords) => void;
  /** This device's payment QR codes (real ones, also in sample mode). */
  qr: QrCode[];
  /** Replace this device's QR codes with the Sheet's (must not queue anything). */
  applyQr: (codes: QrCode[]) => void;
  /** This device's fixed costs (real ones, not the sample's). */
  fixed: FixedCost[];
  /** Replace this device's fixed costs with the Sheet's (must not queue anything). */
  applyFixed: (list: FixedCost[]) => void;
  /** This device's savings jars (real ones, not the sample's). */
  jars: Jar[];
  /** Replace this device's jars with the Sheet's (must not queue anything). */
  applyJars: (list: Jar[]) => void;
  /** This device's limits, saved categories and pinned jar. */
  settings: Settings;
  /** Replace those with the Sheet's (must not queue anything). Only the keys given. */
  applySettings: (s: Partial<Settings>) => void;
  /** Sample mode: never queued, sent or pulled. */
  sample: boolean;
  /** Saved data could not be read: leave it alone, do not overwrite it from the Sheet. */
  blocked: boolean;
};

function safeStorage(): KV | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/**
 * Layers the Google Sheet on top of the store. Saving locally never waits for it: call `sync.queueAction(action)` after
 * dispatching a record action. Starts a sync on open, when the browser comes back online, and when the page becomes
 * visible again; follows connection changes made in another tab. `fetch` and `navigator.onLine` are read when used, so
 * a test can stub `window.fetch` before the first request.
 */
export function useSheetSync({ records, apply, qr, applyQr, fixed, applyFixed, jars, applyJars, settings, applySettings, sample, blocked }: Options): { sync: SheetSync; snap: SyncSnapshot; queueAfterReplace: (a: BudgetAction, settings?: Partial<Settings>) => void } {
  const live = useRef({ records, apply, qr, applyQr, fixed, applyFixed, jars, applyJars, settings, applySettings, sample, blocked });
  live.current = { records, apply, qr, applyQr, fixed, applyFixed, jars, applyJars, settings, applySettings, sample, blocked };

  const ref = useRef<SheetSync | null>(null);
  if (!ref.current) {
    ref.current = new SheetSync({
      storage: safeStorage(),
      fetch: ((url, init) => globalThis.fetch(url, init)) as FetchFn,
      isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
      disabled: () => live.current.sample || live.current.blocked,
      getRecords: () => live.current.records,
      // Skip a pull that changes nothing: no re-render, no write.
      applyRecords: (r) => { if (JSON.stringify(r) !== JSON.stringify(live.current.records)) live.current.apply(r); },
      getQr: () => live.current.qr,
      applyQr: (codes) => { live.current.applyQr(codes); },
      getFixed: () => live.current.fixed,
      applyFixed: (list) => { live.current.applyFixed(list); },
      getJars: () => live.current.jars,
      applyJars: (list) => { live.current.applyJars(list); },
      getSettings: () => live.current.settings,
      applySettings: (s) => { live.current.applySettings(s); },
    });
  }
  const sync = ref.current;
  const snap = useSyncExternalStore(sync.subscribe, sync.getSnapshot, sync.getSnapshot);

  // On start, and when sample mode or unreadable data stops getting in the way (app.js `useRealTracker` flushes).
  const off = sample || blocked;
  useEffect(() => { if (!off) void sync.flush(); }, [sync, off]);

  useEffect(() => {
    const online = () => { void sync.flush(); };
    const offline = () => { sync.wentOffline(); };
    const visible = () => { if (document.visibilityState === 'visible') void sync.flush(); };
    const storage = (e: StorageEvent) => { if (e.key === SYNC_KEY) sync.reloadFromStorage();
      else if (e.key === QUEUE_KEY) sync.reloadFromStorage('queue'); };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    window.addEventListener('storage', storage);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      window.removeEventListener('storage', storage);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [sync]);

  // Importing a backup or starting a fresh page can leave sample mode or clear "unreadable data" in the same tick, but this
  // render still says otherwise: queue the `replace` for the Sheet anyway (app.js `queueOperation` has no such check).
  const queueAfterReplace = (a: BudgetAction, settings?: Partial<Settings>) => {
    const was = { sample: live.current.sample, blocked: live.current.blocked };
    live.current.sample = false;
    live.current.blocked = false;
    try { sync.queueAction(a); if (settings) sync.putSettings(settings); } finally { live.current.sample = was.sample; live.current.blocked = was.blocked; }
  };

  return { sync, snap, queueAfterReplace };
}
