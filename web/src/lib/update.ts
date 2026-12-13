import { isTauri } from './reminders';

/**
 * Background check for a newer deployed build.
 *
 * Every build carries its own id (__APP_BUILD__) and ships /version.json with the same id. The running app fetches
 * /version.json now and then; when its id differs, the server has a newer build and the app offers to reload.
 * Installed iPhone apps are rarely relaunched, so the check also runs whenever the app comes back to the foreground.
 */

export type RemoteVersion = { version: string; build: string };

const FIRST_CHECK_MS = 4_000;
const EVERY_MS = 30 * 60_000; // while the app stays open
const MIN_GAP_MS = 60_000; // coming back to the app checks again, at most once a minute

export const currentBuild = __APP_BUILD__;
export const currentVersion = __APP_VERSION__;
/** "KakiHome 2.4.1 · build mxletsrl", for the foot of Settings: shows which build this phone is running. */
export const buildLabel = `KakiHome ${currentVersion} · build ${currentBuild.split('+')[1] ?? currentBuild}`;

export async function fetchRemoteVersion(): Promise<RemoteVersion | null> {
  try {
    // `t` keeps older service workers (which skip URLs with ?t=) and any HTTP cache out of the way.
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const v = (await res.json()) as Partial<RemoteVersion>;
    return typeof v.build === 'string' && typeof v.version === 'string' ? { version: v.version, build: v.build } : null;
  } catch {
    return null; // offline, or the server is restarting: try again later
  }
}

/** Calls `onUpdate` once a newer build is live. Returns a stop function. */
export function watchForUpdates(onUpdate: (v: RemoteVersion) => void): () => void {
  if (isTauri) return () => {}; // the desktop app ships its files inside the app; a reload changes nothing
  let last = 0;
  let found = false;
  const check = async () => {
    if (found || document.visibilityState !== 'visible' || Date.now() - last < MIN_GAP_MS) return;
    last = Date.now();
    const v = await fetchRemoteVersion();
    if (v && v.build !== currentBuild) {
      found = true;
      onUpdate(v);
    }
  };
  const first = setTimeout(check, FIRST_CHECK_MS);
  const timer = setInterval(check, EVERY_MS);
  const onVisible = () => void check();
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onVisible);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onVisible);
  };
}

/** Load the new build: let the service worker pick up a new sw.js first, then reload (pages are network-first). */
export async function applyUpdate() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await Promise.race([reg?.update(), new Promise((r) => setTimeout(r, 1500))]);
  } catch {
    /* reload anyway */
  }
  location.reload();
}
