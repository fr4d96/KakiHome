import { useEffect, useState } from 'react';
import { PanelSheet } from '../../components/PanelSheet';
import type { Gate } from '../lib/gate';
import type { SheetSync } from '../lib/sheet';
import { SHEET_TEMPLATE_URL } from '../lib/template';
import type { Confirm } from './ConfirmSheet';
import { useConnect } from './useConnect';

type Props = {
  open: boolean;
  onClose: () => void;
  /** 'setup': no Sheet yet (3 steps). 'outdated': the Sheet's script needs the new version. */
  gate: Gate;
  sync: SheetSync;
  /** Saved data could not be read: connecting is off until it is fixed. */
  blocked: boolean;
  ask: (c: Confirm) => void;
  notify: (text: string) => void;
};

/** "Set up your Google Sheet": nothing real is saved before a Sheet is connected and its script is current (Sheet-first). */
export function SheetGateSheet({ open, onClose, gate, sync, blocked, ask, notify }: Props) {
  const c = useConnect({
    open, sync, blocked, ask,
    onConnected: () => { onClose(); notify('Your Sheet is connected. Everything you save now goes to it.'); },
  });
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState('');
  useEffect(() => { if (open) { setResult(''); setChecking(false); } }, [open]);

  const recheck = async () => {
    setChecking(true);
    setResult('Checking your Sheet...');
    const r = await sync.recheck();
    setChecking(false);
    if (r.ok) { onClose(); notify(r.text); } else setResult(r.text);
  };

  const shown = blocked ? 'Saved data needs attention. Import a valid backup before connecting a Sheet.' : c.msg;

  if (gate === 'outdated') {
    return (
      <PanelSheet open={open} onClose={onClose} label="Update your Sheet's script">
        <div className="card panel b-entry b-gate">
          <div className="panel-head">
            <div>
              <p className="b-eyebrow">ONE QUICK UPDATE</p>
              <h3>Update your Sheet&apos;s script</h3>
            </div>
          </div>
          <p className="b-hint">Saving is paused: your Sheet&apos;s script is older than this app. Nothing is lost. Everything stays on this phone until you update it.</p>
          <ol className="b-steps">
            <li>Open your Google Sheet. Choose <b>Extensions → Apps Script</b>.</li>
            <li>Replace everything with the new <b>Code.gs</b> script, then save.</li>
            <li>Choose <b>Deploy → Manage deployments → ✎ Edit → Version: New version → Deploy</b>.</li>
            <li>Do <b>not</b> choose &quot;New deployment&quot;: that makes a new link.</li>
          </ol>
          <p className="b-error b-sync-msg" role="status" aria-live="polite">{result}</p>
          <div className="b-actions">
            <button type="button" className="primary" onClick={() => { void recheck(); }} disabled={checking}>Check again</button>
          </div>
        </div>
      </PanelSheet>
    );
  }

  // Menu paths as small chips, so the steps read as plain sentences.
  const m = (path: string) => <span className="b-path">{path}</span>;

  return (
    <PanelSheet open={open} onClose={onClose} label="Connect your Google Sheet">
      <form className="card panel b-entry b-gate" onSubmit={c.submit} autoComplete="off" noValidate>
        <h3 className="b-gate-title">Connect your Google Sheet</h3>
        <p className="b-gate-lead">Everything you save goes to your own Sheet, so every phone shares it.</p>

        <div className="b-gate-form">
          <label className="b-field" htmlFor="b-gate-url">Web app link</label>
          <input
            id="b-gate-url" className="b-input" type="url" inputMode="url" placeholder="https://script.google.com/…/exec"
            autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            value={c.url} onChange={(e) => c.setUrl(e.target.value)}
          />
          <label className="b-field" htmlFor="b-gate-key">Secret key</label>
          <input
            id="b-gate-key" className="b-input" type="password" placeholder="From KakiBudget → Show secret key"
            autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            value={c.key} onChange={(e) => c.setKey(e.target.value)}
          />
          {c.choice && (
            <div className="b-sync-choice">
              <p>{c.choice.text}</p>
              <button type="button" className="b-btn" onClick={c.useSheet}>Use the Sheet&apos;s data</button>
              <button type="button" className="b-btn" onClick={c.useDevice}>Use this browser&apos;s data</button>
            </div>
          )}
          <p className="b-error b-sync-msg" role="status" aria-live="polite">{shown}</p>
          <button type="submit" className="primary b-gate-go" disabled={blocked || c.busy}>Connect</button>
          <p className="b-gate-note">The link and key stay on this phone.</p>
        </div>

        <details className="b-gate-how">
          <summary>No Sheet yet? Make one in 4 steps</summary>
          <ol className="b-steps">
            {SHEET_TEMPLATE_URL ? (
              <li>
                <a className="b-btn" href={SHEET_TEMPLATE_URL} target="_blank" rel="noopener noreferrer">Copy the ready-made Sheet ↗</a>
              </li>
            ) : (
              <li>Make a blank Google Sheet. In {m('Extensions › Apps Script')}, replace everything with <b>Code.gs</b> and save.</li>
            )}
            <li>Back in the Sheet, open {m('KakiBudget › Show secret key')} and copy the key.</li>
            <li>In Apps Script, {m('Deploy › New deployment › Web app')}. Run as <b>Me</b>, access <b>Anyone</b>, then copy the link.</li>
            <li>Paste the link and key above, and tap <b>Connect</b>.</li>
          </ol>
        </details>
      </form>
    </PanelSheet>
  );
}
