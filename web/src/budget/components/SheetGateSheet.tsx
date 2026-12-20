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
          <ol className="b-gate-steps">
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

  return (
    <PanelSheet open={open} onClose={onClose} label="Set up your Google Sheet">
      <form className="card panel b-entry b-gate" onSubmit={c.submit} autoComplete="off" noValidate>
        <div className="panel-head">
          <div>
            <p className="b-eyebrow">DO THIS ONCE</p>
            <h3>Set up your Google Sheet</h3>
          </div>
        </div>
        <p className="b-hint">KakiBudget keeps everything in your own Google Sheet, so nothing is lost and every phone shares it. Nothing is saved until this is done.</p>

        <section className="b-gate-step">
          <h4><span className="b-gate-num" aria-hidden="true">1</span>Create my Sheet</h4>
          {SHEET_TEMPLATE_URL ? (
            <>
              <p className="b-hint">This opens a ready-made Sheet. Tap <b>Make a copy</b> in Google.</p>
              <a className="b-btn" href={SHEET_TEMPLATE_URL} target="_blank" rel="noopener noreferrer">Create my Sheet ↗</a>
            </>
          ) : (
            <ol className="b-gate-steps">
              <li>Create a blank Google Sheet.</li>
              <li>Choose <b>Extensions → Apps Script</b>.</li>
              <li>Delete what is there, paste the whole KakiBudget script (<b>Code.gs</b>), and save.</li>
            </ol>
          )}
        </section>

        <section className="b-gate-step">
          <h4><span className="b-gate-num" aria-hidden="true">2</span>Deploy it</h4>
          <ol className="b-gate-steps">
            <li>In the Sheet, open the <b>KakiBudget</b> menu → <b>Show secret key</b>. Allow it when Google asks, and copy the key.</li>
            <li>Choose <b>Extensions → Apps Script → Deploy → New deployment → Web app</b>.</li>
            <li>Set <b>Execute as: Me</b> and <b>Who has access: Anyone</b>, then Deploy.</li>
            <li>Copy the <b>Web app URL</b>.</li>
          </ol>
        </section>

        <section className="b-gate-step">
          <h4><span className="b-gate-num" aria-hidden="true">3</span>Connect</h4>
          <label className="b-field" htmlFor="b-gate-url">Web app link</label>
          <input
            id="b-gate-url" className="b-input" type="url" inputMode="url" placeholder="https://script.google.com/macros/s/.../exec"
            autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            value={c.url} onChange={(e) => c.setUrl(e.target.value)}
          />
          <label className="b-field" htmlFor="b-gate-key">Secret key</label>
          <input
            id="b-gate-key" className="b-input" type="password" placeholder="The key from Show secret key"
            autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            value={c.key} onChange={(e) => c.setKey(e.target.value)}
          />
          <p className="b-hint">The link and key stay on this device.</p>
        </section>

        {c.choice && (
          <div className="b-sync-choice">
            <p>{c.choice.text}</p>
            <button type="button" className="b-btn" onClick={c.useSheet}>Use the Sheet&apos;s data</button>
            <button type="button" className="b-btn" onClick={c.useDevice}>Use this browser&apos;s data</button>
          </div>
        )}

        <p className="b-error b-sync-msg" role="status" aria-live="polite">{shown}</p>
        <div className="b-actions">
          <button type="submit" className="primary" disabled={blocked || c.busy}>Connect my Sheet</button>
        </div>
      </form>
    </PanelSheet>
  );
}
