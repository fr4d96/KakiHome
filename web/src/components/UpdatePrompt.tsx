import { useEffect, useState } from 'react';
import { applyUpdate, currentVersion, watchForUpdates, type RemoteVersion } from '../lib/update';
import { SheetTop } from './SheetTop';

/**
 * "A new version is ready" sheet. Shown on both homes once the background check (lib/update) finds a newer build.
 * "Update" reloads into it; "Later" hides it until the app is next opened.
 */
export function UpdatePrompt() {
  const [next, setNext] = useState<RemoteVersion | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => watchForUpdates((v) => {
    setNext(v);
    setOpen(true);
  }), []);

  if (!next) return null;
  const sameNumber = next.version === currentVersion;

  return (
    <div className={`sheet-wrap install update ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="sheet-backdrop" onClick={() => setOpen(false)} />
      <div className="sheet" role="dialog" aria-label="New version available">
        <SheetTop onClose={() => setOpen(false)} />
        <div className="install-head">
          <img src="/icons/icon-192.png?v=4" alt="" width={64} height={64} />
          <div>
            <h2>{sameNumber ? 'An update is ready' : `KakiHome ${next.version} is ready`}</h2>
            <p className="muted">
              {sameNumber ? `A fresh build of ${currentVersion} is out.` : `You're on ${currentVersion}.`} Your data stays as it is.
            </p>
          </div>
        </div>
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void applyUpdate();
          }}
        >
          {busy ? 'Updating…' : 'Update now'}
        </button>
        <button className="ghost" onClick={() => setOpen(false)}>
          Later
        </button>
      </div>
    </div>
  );
}
