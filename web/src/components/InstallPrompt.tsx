import { useEffect, useRef, useState } from 'react';
import { isStandalone } from '../lib/reminders';
import { dismissInstall, dismissedThisVisit, installMode, installNow, newVisitAfter, onInstallChange, forcedMode, type InstallMode } from '../lib/install';
import { SheetTop } from './SheetTop';

/**
 * "Add KakiHome to your Home Screen?" sheet, shown to visitors who opened the site in a browser.
 *
 * - Chrome / Edge / Samsung Internet (Android, desktop): "Yes" opens the browser's own install
 *   dialog (`beforeinstallprompt`), which adds the web app in one more tap.
 * - iPhone / iPad: browsers there let no page install itself, so "Yes" shows the two taps to do
 *   (Share → Add to Home Screen).
 * - Other Android browsers (e.g. Firefox): "Yes" shows ⋮ → Add to Home screen.
 * - Safari on a Mac: "Yes" shows File → Add to Dock.
 * Asked on every visit until the app is installed. "Not now" only lasts for this visit (see lib/install).
 * Never shown inside the installed app or in the desktop (Tauri) app.
 */

const SHOW_AFTER_MS = 1200;

function detectMode(): InstallMode | null {
  if (forcedMode()) return forcedMode();
  if (dismissedThisVisit()) return null;
  return installMode();
}

/** `hold`: another overlay (the walkthrough) is open; stay quiet until it closes. */
export function InstallPrompt({ hold = false, name = 'Mizu' }: { hold?: boolean; name?: string }) {
  const [mode, setMode] = useState<InstallMode | null>(null);
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState(false); // after "Yes" where the browser can't install by itself
  const answered = useRef(false);

  useEffect(() => {
    if (hold) return;
    const t = setTimeout(() => {
      const m = detectMode();
      setMode(m);
      if (m) setOpen(true);
    }, SHOW_AFTER_MS);
    // Chrome may fire beforeinstallprompt seconds after load: open then too (unless already answered).
    const off = onInstallChange(() => {
      if (isStandalone()) return setOpen(false);
      const m = detectMode();
      setMode(m);
      if (!m) setOpen(false);
      else if (m === 'native' && !answered.current) setOpen(true);
    });
    // Coming back to the app after a while is a new visit: ask again (phones rarely reload the page).
    let hiddenAt = 0;
    const onVisible = () => {
      if (document.visibilityState === 'hidden') return void (hiddenAt = Date.now());
      if (!hiddenAt || !newVisitAfter(Date.now() - hiddenAt)) return;
      answered.current = false;
      setSteps(false);
      const m = detectMode();
      setMode(m);
      if (m) setOpen(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(t);
      off();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [hold]);

  const notNow = () => {
    answered.current = true;
    dismissInstall();
    setOpen(false);
  };

  const yes = async () => {
    answered.current = true;
    if (mode === 'native') {
      const outcome = await installNow();
      if (outcome === 'accepted') setOpen(false);
      else notNow();
      return;
    }
    setSteps(true);
  };

  if (!mode) return null;

  return (
    <div className={`sheet-wrap install ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="sheet-backdrop" onClick={notNow} />
      <div className="sheet" role="dialog" aria-label="Add KakiHome to your Home Screen">
        <SheetTop onClose={notNow} />
        <div className="install-head">
          <img src="/icons/icon-192.png?v=4" alt="" width={64} height={64} />
          <div>
            <h2>{mode === 'mac-safari' ? 'Add KakiHome to your Dock?' : 'Add KakiHome to your Home Screen?'}</h2>
            <p className="muted">It opens full screen like an app, works offline, and {name} can remind you to drink.</p>
          </div>
        </div>

        {!steps ? (
          <>
            <button className="primary" onClick={yes}>
              Yes, add it
            </button>
            <button className="ghost" onClick={notNow}>
              Not now
            </button>
          </>
        ) : (
          <>
            {mode === 'ios' ? <IosSteps /> : mode === 'android' ? <AndroidSteps /> : <MacSteps />}
            {mode !== 'mac-safari' && <p className="hint">Then open KakiHome from its new Home Screen icon.</p>}
            <button className="primary" onClick={() => setOpen(false)}>
              Got it
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function IosSteps() {
  return (
    <ol className="install-steps">
      <li>
        Tap <b>Share</b> <ShareIcon /> in Safari’s toolbar. In newer Safari it’s inside the <b>•••</b> menu.
      </li>
      <li>
        Scroll down and tap <b>Add to Home Screen</b> <PlusIcon />.
      </li>
      <li>
        Keep <b>Open as Web App</b> on, then tap <b>Add</b>.
      </li>
    </ol>
  );
}

export function AndroidSteps() {
  return (
    <ol className="install-steps">
      <li>
        Tap your browser’s menu <b>⋮</b> (top or bottom right).
      </li>
      <li>
        Tap <b>Add to Home screen</b> or <b>Install</b> <PlusIcon />.
      </li>
      <li>
        Tap <b>Add</b> to confirm.
      </li>
    </ol>
  );
}

export function MacSteps() {
  return (
    <ol className="install-steps">
      <li>
        In the menu bar, choose <b>File</b> → <b>Add to Dock…</b>
      </li>
      <li>
        Click <b>Add</b>.
      </li>
    </ol>
  );
}

function ShareIcon() {
  return (
    <svg className="inline-ic" viewBox="0 0 24 24" width="18" height="18" aria-label="Share icon">
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8 11H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg className="inline-ic" viewBox="0 0 24 24" width="18" height="18" aria-label="Add icon">
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 8v8M8 12h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
