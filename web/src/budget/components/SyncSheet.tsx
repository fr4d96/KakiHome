import { PanelSheet } from '../../components/PanelSheet';
import type { SheetSync, SyncSnapshot } from '../lib/sheet';
import { statusLong } from '../lib/sheet';
import type { Confirm } from './ConfirmSheet';
import { useConnect } from './useConnect';

type Props = {
  open: boolean;
  onClose: () => void;
  sync: SheetSync;
  snap: SyncSnapshot;
  /** Saved data could not be read: connecting is off until it is fixed. */
  blocked: boolean;
  ask: (c: Confirm) => void;
  notify: (text: string) => void;
};

/** "Your Google Sheet": connect, choose a copy when both have data, sync now, disconnect (KakiBudget's `syncDialog`). */
export function SyncSheet({ open, onClose, sync, snap, blocked, ask, notify }: Props) {
  const c = useConnect({
    open, sync, blocked, ask,
    onConnected: () => { onClose(); notify('Your Sheet is connected. Everything you save now goes to it.'); },
  });
  const { url, key, choice, busy } = c;

  const disconnect = () => {
    ask({
      title: 'Keep things on this device?',
      message: 'Disconnecting stops sync. Both copies stay where they are. Any unsent changes remain in this browser but will no longer be queued, and KakiBudget will not save anything new until you connect a Sheet again.',
      accept: 'Disconnect',
      calm: true,
      onAccept: () => {
        const problem = sync.disconnect();
        if (problem) { c.setMsg(problem); return; }
        onClose();
        notify('Disconnected. Your local records are still here.');
      },
    });
  };
  const syncNow = () => { onClose(); void sync.flush(); };

  const shown = blocked ? 'Saved data needs attention. Import a valid backup before connecting a Sheet.' : c.msg;

  return (
    <PanelSheet open={open} onClose={onClose} label="Your Google Sheet">
      <form className="card panel b-entry" onSubmit={c.submit} autoComplete="off" noValidate>
        <div className="panel-head">
          <div>
            <p className="b-eyebrow">KEEP THINGS TOGETHER</p>
            <h3>Your Google Sheet</h3>
          </div>
        </div>
        <p className="b-hint b-sync-status" role="status" aria-live="polite">{statusLong(snap)}</p>

        <label className="b-field" htmlFor="b-sync-url">Apps Script web app link</label>
        <input
          id="b-sync-url" className="b-input" type="url" inputMode="url" placeholder="https://script.google.com/macros/s/.../exec"
          autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          value={url} onChange={(e) => c.setUrl(e.target.value)}
        />

        <label className="b-field" htmlFor="b-sync-key">Secret key</label>
        <input
          id="b-sync-key" className="b-input" type="password" placeholder="Your sheet's KakiBudget secret key"
          autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          value={key} onChange={(e) => c.setKey(e.target.value)}
        />

        <p className="b-hint">The link and key stay on this device. Use your existing KakiBudget Apps Script deployment: same Sheet, same link, same key.</p>

        {choice && (
          <div className="b-sync-choice">
            <p>{choice.text}</p>
            <button type="button" className="b-btn" onClick={c.useSheet}>Use the Sheet&apos;s data</button>
            <button type="button" className="b-btn" onClick={c.useDevice}>Use this browser&apos;s data</button>
          </div>
        )}

        <p className="b-error b-sync-msg" role="status" aria-live="polite">{shown}</p>

        <div className="b-actions">
          <button type="submit" className="primary" disabled={blocked || busy}>{snap.connected ? 'Update connection' : 'Connect my Sheet'}</button>
        </div>
        {snap.connected && (
          <div className="b-sync-secondary">
            <button type="button" className="b-btn" onClick={syncNow}>Sync now</button>
            <button type="button" className="b-btn danger" onClick={disconnect}>Disconnect</button>
          </div>
        )}
      </form>
    </PanelSheet>
  );
}
